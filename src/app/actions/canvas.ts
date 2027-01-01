"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/acl";
import { stopWithoutAi } from "@/lib/press-says";
import { db } from "@/lib/db";
import { readJson, writeJson } from "@/lib/db/json";
import { llm, modelChoiceProblem } from "@/lib/llm";
import { sourceArticle } from "@/lib/article-script";
import { softLimitProblem } from "@/lib/soft-limits";
import { passStamp } from "@/lib/provenance";
import { STUDIO_TIMEOUT_MS, placeholderProblem, templateBlock } from "@/lib/studio-ai";
import { countWords, durationSeconds, MAX_WORDS } from "@/lib/canvas/duration";
import { spokenWords } from "@/lib/script-outline";
import { systemForOutline, systemForScript, systemForImprove, HUMANIZE_SYSTEM } from "@/lib/canvas/prompts";
import { pickWriterVoice, voiceForWriter } from "@/lib/voice-brief";
import { outlineForRestore, snapshotScript } from "@/lib/script-versions";
import { bodyHash } from "@/lib/blog-gates";
import { backedScript } from "@/lib/script-claims-run";

// Helper — load + authorize a script.
async function load(scriptId: string) {
  const { workspace, user } = await requireRole("EDITOR");
  const script = await db.script.findFirst({
    where: { id: scriptId, channel: { workspaceId: workspace.id } },
    include: {
      channel: { include: { voiceProfiles: true, audience: true, memory: { orderBy: { createdAt: "asc" } } } },
      template: true,
    },
  });
  if (!script) throw new Error("not found");
  return { script, workspace, user };
}

/** The script's own voice, else the channel's default, in plain words, as every script path tells it (lib/voice-brief.ts). */
function voiceText(script: { voiceProfileId: string | null; channel: { voiceProfiles: { id: string; isDefault: boolean; data: string }[] } }): string {
  return voiceForWriter(pickWriterVoice(script.channel.voiceProfiles, script.voiceProfileId)?.data);
}

/** The template as the writer sees it: name and structure (VID-13). */
function templateName(script: { template: { name: string; structure: string } | null }): string {
  return templateBlock(script.template);
}

// ── Creating a script ─────────────────────────────────────────────────────

/**
 * Create a blank script and open its editor. The "+ New script" buttons had
 * always pointed at /scripts/new, which never existed — every script before
 * this was born from an idea, a chat, or the API, and the buttons 404'd
 * (reported by the owner 2026-08-22). This is the page's action.
 */
export async function createScriptAction(formData: FormData) {
  const { user, workspace } = await requireRole("EDITOR");
  const channelId = String(formData.get("channelId") ?? "");
  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!channel) redirect("/scripts");
  const title = String(formData.get("title") ?? "").trim().slice(0, 200) || "Untitled script";
  const workflow = String(formData.get("workflow")) === "builder" ? "builder" : "canvas";
  const limit = await softLimitProblem("script", workspace.id, user.id);
  if (limit) redirect(`/scripts/new?flashErr=${encodeURIComponent(limit)}`);

  const script = await db.script.create({
    data: {
      channelId: channel!.id,
      authorId: user.id,
      title,
      workflow,
      language: channel!.defaultLanguage,
      templateId: channel!.defaultTemplateId,
      model: channel!.defaultModel,
    },
  });
  if (workflow === "canvas") {
    // One-chat-one-script, same as the idea → Canvas path: the chat pane is
    // the canvas's left rail, so a fresh script gets its thread up front.
    await db.chat.create({
      data: {
        channelId: channel!.id,
        userId: user.id,
        type: "canvas",
        scriptId: script.id,
        title,
        messages: {
          create: {
            role: "assistant",
            content: `New script: **${title}**\n\nAnswer the planning questions under Plan and generate an outline — or just start writing.`,
          },
        },
      },
    });
  }
  revalidatePath("/scripts");
  redirect(workflow === "builder" ? `/scripts/${script.id}/builder` : `/scripts/${script.id}`);
}

// ── Plan Q&A ──────────────────────────────────────────────────────────────
const planSchema = z.object({
  scriptId: z.string(),
  takeaway: z.string().max(2000).optional(),
  concerns: z.string().max(2000).optional(),
  points: z.string().max(4000).optional(),
  action: z.string().max(1000).optional(),
});

/** Save the planning answers (one-takeaway, concerns, points, action). */
export async function savePlanQuestionsAction(formData: FormData) {
  const parsed = planSchema.safeParse({
    scriptId: formData.get("scriptId"),
    takeaway: formData.get("takeaway") ?? undefined,
    concerns: formData.get("concerns") ?? undefined,
    points: formData.get("points") ?? undefined,
    action: formData.get("action") ?? undefined,
  });
  // Said, not swallowed (tracker #13): a too-long answer used to save nothing, silently.
  if (!parsed.success) {
    const id = String(formData.get("scriptId") ?? "");
    if (!id) return;
    redirect(`/scripts/${encodeURIComponent(id)}?tab=plan&flashErr=${encodeURIComponent("Nothing was saved — an answer is too long (takeaway and worries 2,000 characters, key points 4,000, the action 1,000).")}`);
  }
  const { script } = await load(parsed.data.scriptId);

  const outline = readJson<{ questions?: Record<string, string>; sections?: unknown }>(script.outline ?? null, {});
  outline.questions = {
    takeaway: parsed.data.takeaway ?? "",
    concerns: parsed.data.concerns ?? "",
    points: parsed.data.points ?? "",
    action: parsed.data.action ?? "",
  };
  await db.script.update({ where: { id: script.id }, data: { outline: writeJson(outline) } });
  revalidatePath(`/scripts/${script.id}`);
  redirect(`/scripts/${script.id}?tab=plan&flash=${encodeURIComponent("Answers saved — the outline uses them the next time it's generated.")}`);
}

/** Generate (or regenerate) the outline using planning answers. */
export async function generateOutlineAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const { script } = await load(scriptId);
  await stopWithoutAi(script.channel.workspaceId, `/scripts/${script.id}?tab=plan`);

  const outline = readJson<{ questions?: Record<string, string>; markdown?: string }>(script.outline ?? null, {});
  const audienceKQ = readJson<string[]>(script.channel.audience?.keyQuestions ?? null, []);
  // A title that states what nobody has backed says so to the writer (lib/script-claims.ts).
  const working = (await backedScript(script.channel.workspaceId, script.id)).title;

  const result = await llm.complete({
    purpose: "script.canvas",
    model: script.model ?? script.channel.defaultModel ?? "",
    system: systemForOutline({
      channelName: script.channel.name,
      niche: script.channel.nicheDescription ?? "",
      differentiation: script.channel.differentiation ?? "",
      audienceKQ,
      voice: voiceText(script),
      template: templateName(script),
      memory: script.channel.memory.map((m) => m.body),
    }),
    messages: [
      { role: "user", content: [
        `Title: ${working}`,
        outline.questions?.takeaway ? `Main takeaway: ${outline.questions.takeaway}` : "",
        outline.questions?.concerns ? `Audience concerns: ${outline.questions.concerns}` : "",
        outline.questions?.points ? `Points to cover: ${outline.questions.points}` : "",
        outline.questions?.action ? `Desired viewer action: ${outline.questions.action}` : "",
      ].filter(Boolean).join("\n") + (await sourceArticle(script.id)) },
    ],
    workspaceId: script.channel.workspaceId,
    timeoutMs: STUDIO_TIMEOUT_MS.outline,
  });
  const problem = await placeholderProblem(result, "The outline is unchanged.", script.channel.workspaceId);
  if (problem) redirect(`/scripts/${script.id}?tab=plan&flashErr=${encodeURIComponent(problem)}`);

  // Keep what was there (hand edits included) before the new outline lands.
  await snapshotScript(script, "before outline regenerate");
  await db.scriptVersion.create({
    data: { scriptId: script.id, label: "outline", outline: result.content },
  });

  await db.script.update({
    where: { id: script.id },
    data: {
      outline: writeJson({ ...outline, markdown: result.content }),
      outlineBy: passStamp(result),
      status: "planning",
    },
  });
  revalidatePath(`/scripts/${script.id}`);
}

/** Save manual edits to the outline markdown. */
export async function saveOutlineAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const markdown = String(formData.get("markdown") ?? "");
  const { script } = await load(scriptId);
  const outline = readJson<{ markdown?: string; questions?: unknown }>(script.outline ?? null, {});
  outline.markdown = markdown;
  await db.script.update({ where: { id: script.id }, data: { outline: writeJson(outline) } });
  revalidatePath(`/scripts/${script.id}`);
}

// ── Script body ───────────────────────────────────────────────────────────

/** Expand the approved outline into full prose. */
export async function generateScriptAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const { script } = await load(scriptId);
  await stopWithoutAi(script.channel.workspaceId, `/scripts/${script.id}?tab=script`);
  const outline = readJson<{ markdown?: string }>(script.outline ?? null, {});

  if (!outline.markdown) {
    // No outline yet — short-circuit; the UI shouldn't allow this.
    return;
  }

  const result = await llm.complete({
    purpose: "script.canvas",
    model: script.model ?? script.channel.defaultModel ?? "",
    system: systemForScript({
      channelName: script.channel.name,
      niche: script.channel.nicheDescription ?? "",
      voice: voiceText(script),
      template: templateName(script),
      lengthGuide: "8-12 minutes (~1500-2400 words)",
      memory: script.channel.memory.map((m) => m.body),
    }),
    messages: [{ role: "user", content: `Outline:\n\n${outline.markdown}${await sourceArticle(script.id)}\n\nExpand the outline into a full script.` }],
    workspaceId: script.channel.workspaceId,
    timeoutMs: STUDIO_TIMEOUT_MS.script,
    maxTokens: 8000,
  });
  const problem = await placeholderProblem(result, "The script is unchanged.", script.channel.workspaceId);
  if (problem) redirect(`/scripts/${script.id}?tab=script&flashErr=${encodeURIComponent(problem)}`);

  const words = countWords(result.content);
  await snapshotScript(script, "before script regenerate");
  await db.scriptVersion.create({
    data: { scriptId: script.id, label: "script-generated", body: result.content, wordCount: words },
  });

  await db.script.update({
    where: { id: script.id },
    data: {
      body: result.content,
      bodyBy: passStamp(result),
      wordCount: Math.min(words, MAX_WORDS),
      durationSeconds: durationSeconds(spokenWords(result.content)),
      status: "draft",
    },
  });
  revalidatePath(`/scripts/${script.id}`);
}

/** Autosave the body. Called from the client editor on debounce. */
export type SaveBodyResult =
  | { ok: true; hash: string }
  /** The stored text changed since this editor last saw it; the editor's text was kept as a version. */
  | { ok: false; conflict: true; hash: string }
  /** An agent run is writing this script now; nothing was saved. */
  | { ok: false; busy: true };

/**
 * The editor's autosave (E-VID-01). It sends the hash of the stored text it
 * started from; if the stored text has changed since — an agent run, Humanize in
 * another tab, a restore — the save is refused rather than written over it, and
 * the editor's text is kept as a version ("your edit, kept") for the person to
 * choose. `force` is that choice: "keep mine" (the newer stored text becomes a
 * version first). While an agent run is going, saves wait.
 */
export async function saveBodyAction(formData: FormData): Promise<SaveBodyResult> {
  const scriptId = String(formData.get("scriptId"));
  const body = String(formData.get("body") ?? "");
  const baseHash = String(formData.get("baseHash") ?? "");
  const force = formData.get("force") === "1";
  const { script } = await load(scriptId);
  const running = await db.agentRun.count({ where: { scriptId: script.id, status: { in: ["queued", "running"] } } });
  if (running) return { ok: false, busy: true };
  const stored = bodyHash(script.body);
  if (baseHash && baseHash !== stored && script.body !== body) {
    if (!force) {
      await snapshotScript({ id: script.id, body, outline: script.outline, wordCount: countWords(body) }, "your edit, kept (the script changed elsewhere)");
      return { ok: false, conflict: true, hash: stored };
    }
    await snapshotScript(script, "before keeping an editor's text over a newer one");
  }
  const words = countWords(body);
  // Conditional on the text read above, so a write landing between the read and this one isn't lost.
  const r = await db.script.updateMany({
    where: { id: script.id, body: script.body },
    data: {
      body,
      wordCount: Math.min(words, MAX_WORDS),
      durationSeconds: durationSeconds(spokenWords(body)),
    },
  });
  if (!r.count) {
    const now = await db.script.findUnique({ where: { id: script.id }, select: { body: true } });
    await snapshotScript({ id: script.id, body, outline: script.outline, wordCount: words }, "your edit, kept (the script changed elsewhere)");
    return { ok: false, conflict: true, hash: bodyHash(now?.body ?? null) };
  }
  // No revalidate — autosave shouldn't bounce the UI.
  return { ok: true, hash: bodyHash(body) };
}

// ── Humanize / Improve ────────────────────────────────────────────────────

/** Humanize: rewrite to strip AI patterns, ~6-7th grade, AI-VO friendly. */
export async function humanizeAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const { script } = await load(scriptId);
  await stopWithoutAi(script.channel.workspaceId, `/scripts/${script.id}?tab=script`);
  if (!script.body) return;

  const result = await llm.complete({
    purpose: "script.canvas",
    model: script.model ?? script.channel.defaultModel ?? "",
    system: HUMANIZE_SYSTEM,
    messages: [
      { role: "user", content: `Voice profile: ${voiceText(script)}\n\nScript to humanize:\n\n${script.body}` },
    ],
    workspaceId: script.channel.workspaceId,
    timeoutMs: STUDIO_TIMEOUT_MS.rewrite,
    maxTokens: 8000,
  });
  const problem = await placeholderProblem(result, "The script is unchanged.", script.channel.workspaceId);
  if (problem) redirect(`/scripts/${script.id}?tab=script&flashErr=${encodeURIComponent(problem)}`);

  await db.scriptVersion.create({
    data: { scriptId: script.id, label: "pre-humanize", body: script.body, wordCount: script.wordCount },
  });

  const words = countWords(result.content);
  await db.script.update({
    where: { id: script.id },
    data: {
      body: result.content,
      bodyBy: passStamp(result),
      wordCount: Math.min(words, MAX_WORDS),
      durationSeconds: durationSeconds(spokenWords(result.content)),
    },
  });
  revalidatePath(`/scripts/${script.id}`);
}

/** Highlight-and-Improve. Replaces the supplied selection range in the body. */
export async function improveSelectionAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const start = Number(formData.get("start"));
  const end = Number(formData.get("end"));
  const instruction = String(formData.get("instruction") ?? "");
  const { script } = await load(scriptId);
  await stopWithoutAi(script.channel.workspaceId, `/scripts/${script.id}?tab=script`);
  if (!script.body) return;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return;

  const selection = script.body.slice(start, end);
  if (!selection.trim()) return;

  const result = await llm.complete({
    purpose: "script.canvas",
    model: script.model ?? script.channel.defaultModel ?? "",
    system: systemForImprove(instruction),
    messages: [{ role: "user", content: selection }],
    workspaceId: script.channel.workspaceId,
    timeoutMs: STUDIO_TIMEOUT_MS.short,
  });
  const problem = await placeholderProblem(result, "The passage is unchanged.", script.channel.workspaceId);
  if (problem) redirect(`/scripts/${script.id}?tab=script&flashErr=${encodeURIComponent(problem)}`);

  const newBody = script.body.slice(0, start) + result.content.trim() + script.body.slice(end);
  const words = countWords(newBody);

  await db.scriptVersion.create({
    data: { scriptId: script.id, label: `improve: ${instruction.slice(0, 40)}`, body: script.body, wordCount: script.wordCount },
  });
  await db.script.update({
    where: { id: script.id },
    data: { body: newBody, bodyBy: passStamp(result), wordCount: Math.min(words, MAX_WORDS), durationSeconds: durationSeconds(spokenWords(newBody)) },
  });
  revalidatePath(`/scripts/${script.id}`);
}

/**
 * Put a snapshot back. What is there now is snapshotted first, so a restore
 * can itself be undone. A snapshot that holds only an outline (or only a
 * body) leaves the other half as it is.
 */
export async function restoreScriptVersionAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const versionId = String(formData.get("versionId"));
  const { script } = await load(scriptId);
  const v = await db.scriptVersion.findFirst({ where: { id: versionId, scriptId: script.id } });
  if (!v) return;
  // E-VID-01: not while an agent run is writing it — the run would overwrite the restore.
  if (await db.agentRun.count({ where: { scriptId: script.id, status: { in: ["queued", "running"] } } })) {
    redirect(`/scripts/${script.id}/versions?err=${encodeURIComponent("An agent run is writing this script — restore once it finishes.")}`);
  }
  await snapshotScript(script, "before restore");
  const body = v.body ?? script.body;
  const words = countWords(body ?? "");
  await db.script.update({
    where: { id: script.id },
    data: {
      body,
      outline: outlineForRestore(v.outline, script.outline),
      // What a restore puts back has no record of who wrote it (E-VID-13).
      ...(v.body != null ? { bodyBy: null } : {}),
      ...(v.outline != null ? { outlineBy: null } : {}),
      wordCount: Math.min(words, MAX_WORDS),
      durationSeconds: durationSeconds(spokenWords(body ?? "")),
    },
  });
  revalidatePath(`/scripts/${script.id}`);
  if (formData.get("back") === "versions") {
    redirect(`/scripts/${script.id}/versions?ok=${encodeURIComponent(`Restored “${(v.label ?? "a version").slice(0, 60)}”. The text before it is kept as a version.`)}`);
  }
}

// ── Misc ──────────────────────────────────────────────────────────────────

/** Start over (same topic). Wipes outline + body but keeps title/channel. */
export async function startOverAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const { script } = await load(scriptId);
  if (script.body) {
    await db.scriptVersion.create({
      data: { scriptId: script.id, label: "start-over-snapshot", body: script.body, outline: script.outline, wordCount: script.wordCount },
    });
  }
  await db.script.update({
    where: { id: script.id },
    data: { outline: null, body: null, outlineBy: null, bodyBy: null, wordCount: 0, durationSeconds: 0, status: "draft" },
  });
  revalidatePath(`/scripts/${script.id}`);
}

const settingsSchema = z.object({
  scriptId: z.string(),
  title: z.string().min(1).max(200),
  model: z.string().max(80).optional(),
  templateId: z.string().max(80).optional(),
  voiceProfileId: z.string().max(80).optional(),
});

/** + — Title + model + template + voice (switchable mid-script). */
export async function updateScriptSettingsAction(formData: FormData) {
  const parsed = settingsSchema.safeParse({
    scriptId: formData.get("scriptId"),
    title: formData.get("title"),
    model: formData.get("model") || undefined,
    templateId: formData.get("templateId") || undefined,
    voiceProfileId: formData.get("voiceProfileId") || undefined,
  });
  if (!parsed.success) {
    const id = String(formData.get("scriptId") ?? "");
    if (!id) return;
    redirect(`/scripts/${encodeURIComponent(id)}?flashErr=${encodeURIComponent("Nothing was saved — the script needs a title (up to 200 characters).")}`);
  }
  const { script, workspace } = await load(parsed.data.scriptId);
  // Only a model that can write here (audit SET-01); the stored one may stay.
  const problem = await modelChoiceProblem(parsed.data.model, workspace.id, script.model);
  if (problem) redirect(`/scripts/${script.id}?flashErr=${encodeURIComponent(`Nothing was saved. ${problem}`)}`);
  // A template is this channel's or a built-in; a voice is this channel's
  // (audit SEC-18: another workspace's ids were accepted).
  const templateId = parsed.data.templateId
    ? (await db.template.findFirst({ where: { id: parsed.data.templateId, OR: [{ channelId: script.channelId }, { channelId: null }] }, select: { id: true } }))?.id ?? null
    : null;
  const voiceProfileId = parsed.data.voiceProfileId
    ? (await db.voiceProfile.findFirst({ where: { id: parsed.data.voiceProfileId, channelId: script.channelId }, select: { id: true } }))?.id ?? null
    : null;
  await db.script.update({
    where: { id: script.id },
    data: {
      title: parsed.data.title,
      model: parsed.data.model || null,
      templateId,
      voiceProfileId,
    },
  });
  revalidatePath(`/scripts/${script.id}`);
  // Said out loud (tracker #9): the voice looked unsaved because nothing answered.
  const voice = voiceProfileId ? (await db.voiceProfile.findUnique({ where: { id: voiceProfileId }, select: { label: true } }))?.label : null;
  const tab = String(formData.get("tab") ?? "");
  redirect(`/scripts/${script.id}?${/^(plan|script|chat|history|shots)$/.test(tab) ? `tab=${tab}&` : ""}flash=${encodeURIComponent(`Saved — ${voice ? `voice “${voice}”` : "the channel's default voice"}${parsed.data.model ? `, model ${parsed.data.model}` : ""}.`)}`);
}
