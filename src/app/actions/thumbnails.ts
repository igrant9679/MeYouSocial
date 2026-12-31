"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { llm } from "@/lib/llm";
import { images } from "@/lib/images";
import { describeImageStyle, fetchReferenceImage } from "@/lib/vision";
import { readJson, writeJson } from "@/lib/db/json";
import { stripListMarker } from "@/lib/list-marker";
import { monthStartUtc, softLimitProblem } from "@/lib/soft-limits";
import { placeholderProblem } from "@/lib/studio-ai";
import { failureSays, pressSays, aiStop, stopWithoutAi } from "@/lib/press-says";

/** The channel's thumbnail brand settings as one prompt line (VID-13), or "". */
function brandLine(config: string | null): string {
  const c = readJson<Record<string, string>>(config, {});
  const parts = [
    c.palette && `palette ${c.palette}`,
    c.typography && `typography ${c.typography}`,
    c.facePosition && `face position ${c.facePosition}`,
    c.styleNotes && `style: ${c.styleNotes}`,
  ].filter(Boolean);
  return parts.length ? `Channel brand — ${parts.join("; ")}.` : "";
}

/** The channel's own monthly thumbnail cap (Channel settings), as a refusal or null. */
async function channelCapProblem(channel: { id: string; limitThumbnailsPerMonth: number | null }): Promise<string | null> {
  if (!channel.limitThumbnailsPerMonth) return null;
  const n = await db.thumbnail.count({ where: { channelId: channel.id, createdAt: { gte: monthStartUtc() } } });
  return n >= channel.limitThumbnailsPerMonth ? `This channel is at its limit of ${channel.limitThumbnailsPerMonth} thumbnail sets this month (set in its thumbnail settings).` : null;
}

type Concept = { id: string; label: string; description: string; url: string; sawReference?: boolean };

/** Brainstorm: 4 concept sketches from title (+ optional topic). */
export async function brainstormThumbnailsAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const channelId = String(formData.get("channelId"));
  const title = String(formData.get("title") ?? "").trim();
  const topic = String(formData.get("topic") ?? "").trim();
  if (!title) return;

  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!channel) return;
  await stopWithoutAi(workspace.id, "/thumbnails");
  const limit = (await softLimitProblem("thumbnail", workspace.id, user.id)) ?? (await channelCapProblem(channel));
  if (limit) (await import("next/navigation")).redirect(`/thumbnails?flashErr=${encodeURIComponent(limit)}`);
  const brand = brandLine(channel.thumbnailConfig);

  // 1) Generate four concept descriptions via the LLM router.
  const completion = await llm.complete({
    purpose: "thumbnails",
    model: channel.defaultModel ?? "",
    system: `Produce 4 sharply distinct YouTube thumbnail concepts for the given video.
Return EXACTLY 4 numbered lines: "LABEL — short visual brief".
LABELs should cover 4 proven formats: 1) Face + reaction, 2) Object + tight crop, 3) Big text + arrow, 4) Before/After split.`,
    messages: [{ role: "user", content: `Title: ${title}\nTopic: ${topic}\nNiche: ${channel.nicheDescription}${brand ? `\n${brand}` : ""}` }],
    workspaceId: workspace.id,
  });
  // Mock concepts would be drawn — and paid for — as four real images (VID-05).
  const problem = await placeholderProblem(completion, "No concepts were drawn and nothing was paid for.", workspace.id);
  if (problem) (await import("next/navigation")).redirect(`/thumbnails?flashErr=${encodeURIComponent(problem)}`);

  // stripListMarker, not the greedy class: the em-dash split below needs the
  // rest of the line intact (audit A3).
  const lines = completion.content
    .split("\n")
    .map((l) => stripListMarker(l))
    .filter(Boolean)
    .slice(0, 4);

  // 2) For each concept, render a thumbnail via the image provider (mocked).
  const concepts: Concept[] = [];
  let failed: unknown = null;
  for (const line of lines) {
    const [labelRaw, briefRaw] = line.split("—").map((s) => s.trim());
    const label = labelRaw || "Concept";
    const brief = briefRaw || line;
    const img = await images.generate({
      prompt: `YouTube thumbnail, 1280x720. Concept: ${label}. Visual brief: ${brief}. Video title: ${title}.${brand ? ` ${brand}` : ""}`,
      aspectRatio: "16:9",
      workspaceId: workspace.id,
    }).catch((e: unknown) => { failed = e; return null; });
    // The ones already drawn are paid for: they are kept, and the rest isn't tried against a provider that refuses.
    if (!img) break;
    concepts.push({
      id: Math.random().toString(36).slice(2, 10),
      label,
      description: brief,
      url: img.url,
    });
  }

  if (!concepts.length) return pressSays("/thumbnails", "err", failed ? failureSays("No concept was drawn.", failed) : "The AI's answer held no concepts, so nothing was drawn. Try again.");

  const thumb = await db.thumbnail.create({
    data: {
      channelId,
      title,
      mode: "brainstorm",
      concepts: writeJson(concepts),
    },
  });

  await db.usageLog.create({
    data: { workspaceId: workspace.id, actorId: user.id, action: "thumbnail.brainstorm", words: completion.outputTokens ?? 0 },
  });

  revalidatePath(`/thumbnails`);
  if (failed) pressSays(`/thumbnails/${thumb.id}`, "err", failureSays(`${concepts.length} of ${lines.length} concepts were drawn, then it stopped.`, failed));
  const { redirect } = await import("next/navigation");
  redirect(`/thumbnails/${thumb.id}`);
}

/** Render a publish-ready thumbnail from a selected concept. */
export async function renderThumbnailAction(formData: FormData) {
  const thumbId = String(formData.get("thumbnailId"));
  const conceptId = String(formData.get("conceptId"));

  const { workspace } = await requireRole("EDITOR");
  const thumb = await db.thumbnail.findFirst({
    where: { id: thumbId, channel: { workspaceId: workspace.id } },
  });
  if (!thumb) return;

  const concepts = readJson<Concept[]>(thumb.concepts, []);
  const concept = concepts.find((c) => c.id === conceptId);
  if (!concept) return pressSays(`/thumbnails/${thumb.id}`, "err", "That concept isn't on this thumbnail any more.");

  let failed: unknown = null;
  const img = await images.generate({
    prompt: `Final-quality YouTube thumbnail, 1280x720, high contrast. ${concept.label} — ${concept.description}. Title: ${thumb.title}.`,
    aspectRatio: "16:9",
    workspaceId: workspace.id,
  }).catch((e: unknown) => { failed = e; return null; });
  if (!img) return pressSays(`/thumbnails/${thumb.id}`, "err", failureSays("The thumbnail wasn't rendered.", failed));

  await db.thumbnail.update({
    where: { id: thumb.id },
    data: { renderUrl: img.url },
  });
  revalidatePath(`/thumbnails/${thumb.id}`);
}

/** Where "Copy a thumbnail's style" stands: the bare page opens the other form, and what was typed is gone. */
const CLONE = "/thumbnails?mode=clone";
const cloneSchema = z.object({
  channelId: z.string(),
  title: z.string().min(1).max(200),
  referenceUrl: z.string().min(1).max(2000),
});

/** Clone/Remix: analyze a reference and render in that style. */
export async function cloneThumbnailAction(formData: FormData) {
  const parsed = cloneSchema.safeParse({
    channelId: formData.get("channelId"),
    title: formData.get("title"),
    referenceUrl: formData.get("referenceUrl"),
  });
  if (!parsed.success) return pressSays(CLONE, "err", "Nothing was drawn: give the thumbnail to copy (a link of up to 2,000 characters) and a title of up to 200.");
  const { workspace, user } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({ where: { id: parsed.data.channelId, workspaceId: workspace.id } });
  if (!channel) return;
  const stopped = await aiStop(workspace.id, "image");
  if (stopped) pressSays(CLONE, "err", stopped);
  const limit = (await softLimitProblem("thumbnail", workspace.id, user.id)) ?? (await channelCapProblem(channel));
  if (limit) pressSays(CLONE, "err", limit);

  // ── Actually LOOK at the reference ────────────────────────────────────────
  // This used to hand the URL to llm.complete() as a plain string. A text model
  // can't fetch a URL, so the "analysis" was recall or invention — convincing
  // for a famous video the model already knows, and quietly wrong for the real
  // use case (a competitor's thumbnail nobody has memorised). Now the bytes are
  // fetched and passed to a vision model, and when they CAN'T be fetched we say
  // we're working from the title alone rather than describing nothing.
  const reference = await fetchReferenceImage(parsed.data.referenceUrl);
  let styleNote: string;
  let sawReference = false;
  if (reference) {
    try {
      styleNote = await describeImageStyle(reference, workspace.id);
      sawReference = true;
    } catch {
      styleNote = "";
    }
  } else {
    styleNote = "";
  }

  const prompt = sawReference
    ? `Render a YouTube thumbnail in this reference style:\n${styleNote.slice(0, 1200)}\nVideo title: ${parsed.data.title}.`
    : `Render a bold, high-contrast YouTube thumbnail for the video title: ${parsed.data.title}.`;
  const brand = brandLine(channel.thumbnailConfig);

  let failed: unknown = null;
  const img = await images.generate({
    prompt: brand ? `${prompt}\n${brand}` : prompt,
    aspectRatio: "16:9",
    referenceUrl: parsed.data.referenceUrl,
    workspaceId: workspace.id,
  }).catch((e: unknown) => { failed = e; return null; });
  if (!img) return pressSays(CLONE, "err", failureSays("The thumbnail wasn't made.", failed));

  // Recorded so the UI can distinguish a real style match from a title-only
  // render. Without this the two are indistinguishable on screen, which is how
  // the old behaviour went unnoticed.
  const description = sawReference
    ? styleNote.slice(0, 400)
    : `Could not open the reference, so this was rendered from the title alone — its style is not based on ${parsed.data.referenceUrl.slice(0, 80)}. Paste a direct image URL or a YouTube video link to match a style.`;

  const thumb = await db.thumbnail.create({
    data: {
      channelId: parsed.data.channelId,
      title: parsed.data.title,
      mode: "clone",
      concepts: writeJson([
        { id: "ref", label: sawReference ? "Clone" : "Title only", description, url: img.url, sawReference },
      ]),
      renderUrl: img.url,
    },
  });
  // Counted by the thumbnail soft limit (SET-02), like the brainstorm's row.
  await db.usageLog.create({ data: { workspaceId: workspace.id, actorId: user.id, action: "thumbnail.clone" } });
  const { redirect } = await import("next/navigation");
  redirect(`/thumbnails/${thumb.id}`);
}
