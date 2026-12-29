"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { jobs } from "@/lib/jobs";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { registerOnboardingJobs } from "@/lib/jobs/onboarding";
import { addBlogIdeaAction } from "@/app/actions/blog-ideas";
import { addSocialIdeaAction } from "@/app/actions/social-ideas";
import { cleanTitle } from "@/lib/list-marker";
import { ownTopicId } from "@/lib/topics";
import { isIdeaFormat } from "@/lib/ideas-board";
import { writeAudit } from "@/lib/governance";
import { softLimitProblem } from "@/lib/soft-limits";
import { researchReturn } from "@/lib/research-search";
import { topicsReturn, withMessage } from "@/lib/research-tabs-view";

registerOnboardingJobs();

// Video-idea actions. Since One-Loop step 4 the board is ONE page (/ideas) for
// article and video ideas alike, so every write revalidates it as well as the
// channel page that still lists a channel's own ideas.

function revalidateBoards(channelId?: string) {
  revalidatePath("/ideas");
  if (channelId) revalidatePath(`/channels/${channelId}`);
}

/**
 * One add form for all three formats. `format` is "article", "social" or
 * "video:<channelId>"; an article idea goes through the existing blog-idea
 * path (keyword, topic, scoring), a social idea through social-ideas.ts, a
 * video idea lands on its channel as `new`.
 */
export async function addIdeaAction(formData: FormData) {
  const raw = String(formData.get("format") ?? "article");
  if (raw === "social") return addSocialIdeaAction(formData);
  if (!raw.startsWith("video:")) return addBlogIdeaAction(formData);
  const channelId = raw.slice("video:".length);
  const title = cleanTitle(String(formData.get("title") ?? ""), 200);
  if (!title) return;
  const { workspace } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id }, select: { id: true } });
  if (!channel) return;
  const rawTopic = String(formData.get("topicId") ?? "").trim();
  const topicId = rawTopic
    ? (await db.topic.findFirst({ where: { id: rawTopic, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  await db.idea.create({ data: { channelId: channel.id, title, topicId, status: "new" } });
  revalidateBoards(channel.id);
}

/** On-demand regeneration of the idea pipeline. */
export async function regenerateIdeasAction(formData: FormData) {
  const channelId = String(formData.get("channelId"));
  const { workspace } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!channel) return;
  const { ownKeyStop } = await import("@/lib/own-key");
  const noKey = await ownKeyStop(workspace.id);
  if (noKey) redirect(`/ideas?err=${encodeURIComponent(noKey)}`);
  // One attempt: a refusing provider (out of credits) shouldn't be asked three times.
  await jobs.enqueue("onboarding.ideas", { channelId: channel.id, onDemand: true }, { refId: channel.id, workspaceId: workspace.id, maxAttempts: 1 });
  revalidateBoards(channelId);
  // Said, not silent (tracker #27): the ideas arrive from a background job.
  redirect(`/ideas?ok=${encodeURIComponent(`Writing 10 video ideas for ${channel.name} — they appear on the board in a minute or two. If the AI can't answer, the activity light at the top right says why.`)}`);
}

/**
 * Assign (or clear) the workspace Topic on a channel idea. Both the idea and
 * the topic are validated through the caller's workspace — a channel idea can
 * only take a topic owned by the same company.
 */
export async function setIdeaTopicAction(formData: FormData) {
  const ideaId = String(formData.get("ideaId") ?? "");
  const raw = String(formData.get("topicId") ?? "").trim();
  const { workspace } = await requireRole("EDITOR");
  const idea = await db.idea.findFirst({
    where: { id: ideaId, channel: { workspaceId: workspace.id } },
    select: { id: true, channelId: true },
  });
  if (!idea) return;
  const topicId = raw
    ? (await db.topic.findFirst({ where: { id: raw, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  await db.idea.update({ where: { id: idea.id }, data: { topicId } });
  revalidateBoards(idea.channelId);
}

/**
 * The board's one "tag it" control, for any format: set (or clear) the Topic
 * on an article, video or social idea. This is how the "No topic yet" lane
 * empties — 92 legacy ideas on the two tenants had no Topic when lanes
 * arrived (2026-09-21). Tenant boundary on both the idea and the topic.
 */
export async function setBoardIdeaTopicAction(formData: FormData) {
  const format = String(formData.get("format") ?? "");
  const id = String(formData.get("id") ?? "");
  if (!isIdeaFormat(format) || !id) return;
  const { workspace } = await requireRole("EDITOR");
  const topicId = await ownTopicId(workspace.id, formData.get("topicId"));
  if (format === "article") {
    await db.blogIdea.updateMany({ where: { id, workspaceId: workspace.id }, data: { topicId } });
  } else if (format === "social") {
    await db.socialIdea.updateMany({ where: { id, workspaceId: workspace.id }, data: { topicId } });
  } else {
    const idea = await db.idea.findFirst({ where: { id, channel: { workspaceId: workspace.id } }, select: { id: true, channelId: true } });
    if (!idea) return;
    await db.idea.update({ where: { id: idea.id }, data: { topicId } });
    revalidatePath(`/channels/${idea.channelId}`);
  }
  revalidatePath("/ideas", "layout");
}

/**
 * Research → the board, in any format, with its Topic and its source
 * (components/ResearchIdeaForm.tsx, and Research's search screen). `format` is
 * "article", "social" or "video:<channelId>". The idea keeps `sourceVideoId` so
 * it always points back at the evidence; a video idea also carries the
 * measured outlier.
 *
 * Since 2026-12-05 it also takes `sourceId` in place of `videoId`: a source
 * saved in a channel's research library (a page, a thread, a file, a report).
 * That idea has no video behind it, so its link back is the stored `evidence`
 * JSON every idea table already has — the source's own link, when it has one.
 * ⚠ The saved title is outside text: it goes into `evidence` (shown, never
 * sent to a model) and into the title box a person reads before pressing —
 * never into the angle.
 *
 * `back` is honoured with its query only when it is Research's search screen
 * (`researchReturn`: one path, parsed), so making an idea keeps the search.
 */
export async function ideaFromResearchAction(formData: FormData) {
  const { user, workspace } = await requireRole("EDITOR");
  const videoId = String(formData.get("videoId") ?? "").trim();
  const sourceId = String(formData.get("sourceId") ?? "").trim();
  const back = String(formData.get("back") ?? "/research");
  const video = videoId
    ? await db.intelVideo.findFirst({
        where: { id: videoId, intelChannel: { workspaceId: workspace.id } },
        select: { id: true, title: true, outlierScore: true, intelChannel: { select: { name: true } } },
      })
    : null;
  const saved = !video && sourceId
    ? await db.researchSource.findFirst({
        where: { id: sourceId, scriptId: null, channel: { workspaceId: workspace.id } },
        select: { id: true, title: true, ref: true, kind: true },
      })
    : null;
  if (!video && !saved) return;
  const topicId = await ownTopicId(workspace.id, formData.get("topicId"));
  const raw = String(formData.get("format") ?? "article");
  // A remixed title the person picked (E-IDE-21), or one they typed on the
  // search screen; the competitor's own stays in the angle as the evidence, so
  // the idea still says where it came from.
  const original = (video?.title ?? saved?.title ?? "").trim();
  const picked = cleanTitle(String(formData.get("title") ?? ""), 200);
  const title = picked || cleanTitle(original, 200);
  if (!title) {
    const to = researchReturn(back, "err", "Give the idea a title first — this source was saved without one.");
    if (to) redirect(to);
    return;
  }
  const changed = !!picked && picked.toLowerCase() !== original.toLowerCase();
  const typed = changed && formData.get("typed") === "1";
  const remixed = changed && !typed;

  let angle: string;
  let evidence: string | null = null;
  if (video) {
    const source = video.outlierScore != null
      ? `Beat ${video.intelChannel.name ?? "its channel"}'s average by ${video.outlierScore.toFixed(1)}×`
      : `From ${video.intelChannel.name ?? "a competitor"}`;
    angle = remixed
      ? `${source} with “${cleanTitle(video.title, 160)}” — this title keeps its hook on a new subject.`
      : typed
        ? `${source} with “${cleanTitle(video.title, 160)}” — a person wrote this idea's title.`
        : `${source} — remix the hook, not the subject.`;
  } else {
    const link = /^https?:\/\//i.test(saved!.ref) ? saved!.ref : null;
    let host = "";
    if (link) { try { host = new URL(link).hostname.replace(/^www\./, "").replace(/[^a-z0-9.-]/gi, "").slice(0, 80); } catch { host = ""; } }
    const what = saved!.kind === "ai_research" ? "a research report" : link ? "a source" : "a file";
    angle = `From ${what} saved in research${host ? ` (${host})` : ""}.`;
    if (link) {
      const { linkKind } = await import("@/lib/reach");
      evidence = JSON.stringify([{ title: cleanTitle(original, 200) || host || "Saved source", url: link, source: linkKind(link) }]);
    }
  }

  let made = "article idea";
  if (raw.startsWith("video:")) {
    const channel = await db.channel.findFirst({ where: { id: raw.slice("video:".length), workspaceId: workspace.id }, select: { id: true } });
    if (!channel) return;
    await db.idea.create({ data: { channelId: channel.id, title, strategy: angle, sourceVideoId: video?.id ?? null, outlierScore: video?.outlierScore ?? null, evidence, topicId, status: "new" } });
    revalidatePath(`/channels/${channel.id}`);
    made = "video idea";
  } else if (raw === "social") {
    await db.socialIdea.create({ data: { workspaceId: workspace.id, hook: picked || cleanTitle(original, 240), angle, sourceVideoId: video?.id ?? null, evidence, topicId, source: "research", createdById: user.id } });
    made = "social idea";
  } else {
    await db.blogIdea.create({ data: { workspaceId: workspace.id, title, angle, sourceVideoId: video?.id ?? null, evidence, topicId, source: "research" } });
  }
  revalidatePath("/ideas", "layout");
  revalidatePath("/inbox");
  const msg = `Added as ${made === "article idea" ? "an" : "a"} ${made}${topicId ? " with its Topic" : ""}${remixed ? ", with the remixed title" : typed ? ", with your title" : ""} — it is on the board as discovered.`;
  // The search screen comes back to the same search; every other page to itself, without a query.
  const to = researchReturn(back, "ok", msg)
    ?? `${/^\/(research|intel)(\/|$)/.test(back) ? back.split("?")[0] : "/research"}?ok=${encodeURIComponent(msg)}`;
  redirect(to);
}

/**
 * Remixed titles for a Research video (E-IDE-21) — plain arguments, called by
 * the form's TitleRemix. Needs the Topic: the remix moves the hook onto it.
 */
export async function remixTitlesAction(videoId: string, topicId: string): Promise<{ titles: string[] } | { error: string }> {
  const { workspace } = await requireRole("EDITOR");
  const video = await db.intelVideo.findFirst({ where: { id: videoId, intelChannel: { workspaceId: workspace.id } }, select: { title: true } });
  if (!video) return { error: "That video isn't in this workspace's research." };
  const topic = topicId ? await db.topic.findFirst({ where: { id: topicId, workspaceId: workspace.id }, select: { name: true } }) : null;
  if (!topic) return { error: "Pick a Topic first — the remix moves the hook onto it." };
  const { remixTitles } = await import("@/lib/title-remix");
  return remixTitles({ title: video.title, subject: topic.name, workspaceId: workspace.id });
}

/**
 * The board's primary action: discover ideas per Topic. With a `topicId` the
 * run is that one Topic; without, the emptiest Topic × format cells go first
 * (lib/ideation.ts). `formats` is a comma list; default article.
 *
 * ⚠ A person's run has a CEILING the sweep doesn't need: a Topic with
 * MANUAL_CEILING or more open ideas is refused and named, because on
 * 2026-10-15 four presses of this button put 48 ideas onto an LSI board
 * that already held 44 unapproved ones. The audit row carries the person.
 * Lands back where the form was (`back`), with the outcome in the banner.
 */
export async function discoverIdeasAction(formData?: FormData) {
  const { user, workspace } = await requireRole("EDITOR");
  const topicId = await ownTopicId(workspace.id, formData?.get("topicId"));
  const formats = String(formData?.get("formats") ?? "article").split(",").map((s) => s.trim()).filter(isIdeaFormat);
  const rawBack = String(formData?.get("back") ?? "/ideas");
  // The Ideas board, or Articles' own Discover buttons (IDE-03). The Topics tab comes back to its chip and the Topic
  // it was opened on (2026-12-11, `topicsReturn`); everywhere else without a query.
  const back = topicsReturn(rawBack) ?? (/^\/ideas(\/|$)/.test(rawBack) || rawBack === "/blog" ? rawBack.split("?")[0] : "/ideas");
  const { runIdeation, MANUAL_CEILING, PER_CELL } = await import("@/lib/ideation");
  const run = await runIdeation(workspace.id, {
    formats: formats.length ? formats : ["article"],
    maxCells: topicId ? formats.length || 1 : 3,
    topicId,
    ceiling: MANUAL_CEILING,
    actorId: user.id,
  });
  revalidatePath("/ideas", "layout");
  revalidatePath("/inbox");
  const { redirect } = await import("next/navigation");
  const n = (v: number, w: string) => `${v} ${w}${v === 1 ? "" : "s"}`;
  if (run.saturated) {
    const names = run.skipped.map((c) => `“${c.topicName}” (${c.open})`).join(", ");
    redirect(withMessage(back, "err", (
      run.skipped.length === 1
        ? `${names} already has ${run.skipped[0].open} open ideas — approve or reject some before discovering more.`
        : `Every Topic already has ${MANUAL_CEILING}+ open ideas — ${names}. Approve or reject some before discovering more.`
    )));
  }
  if (!run.created) {
    redirect(withMessage(back, "err", run.untargeted ? "Nothing came back — no Topics exist, and the untargeted run returned no usable ideas. Add a Topic first." : "Nothing came back — the model returned no usable ideas, or generation is paused."));
  }
  const per = run.cells.filter((c) => c.created).map((c) => `${c.created} for “${c.topicName}”`).join(", ");
  const skipped = run.skipped.length ? ` Skipped ${run.skipped.map((c) => `“${c.topicName}” (${c.open} open)`).join(", ")} — at the ${MANUAL_CEILING}-idea ceiling.` : "";
  // A count its approval rate changed is said, so a smaller run isn't a mystery (E-IDE-19).
  const tuned = run.cells.filter((c) => c.asked !== PER_CELL).map((c) => ` “${c.topicName}” asked for ${c.asked}, not ${PER_CELL}: ${c.tuning}.`).join("");
  redirect(withMessage(back, "ok", `Discovered ${n(run.created, "idea")}${per ? ` — ${per}` : run.untargeted ? " (untagged: no Topics yet)" : ""}.${skipped}${tuned}`));
}

/** Write action: create a Script with the idea's context pre-loaded; open Canvas. */
export async function writeIdeaToCanvasAction(formData: FormData) {
  const ideaId = String(formData.get("ideaId"));
  const { user, workspace } = await requireRole("EDITOR");
  const idea = await db.idea.findFirst({
    where: { id: ideaId, channel: { workspaceId: workspace.id } },
    include: { channel: true },
  });
  if (!idea) return;
  const limit = await softLimitProblem("script", workspace.id, user.id);
  if (limit) (await import("next/navigation")).redirect(`/channels/${idea.channelId}/ideas/${idea.id}?flashErr=${encodeURIComponent(limit)}`);
  const script = await db.script.create({
    data: {
      channelId: idea.channelId,
      ideaId: idea.id,
      authorId: user.id,
      title: idea.title,
      workflow: "canvas",
      language: idea.channel.defaultLanguage,
      templateId: idea.channel.defaultTemplateId,
      model: idea.channel.defaultModel,
    },
  });
  // Linked Canvas chat ( — one-chat-one-script).
  await db.chat.create({
    data: {
      channelId: idea.channelId,
      userId: user.id,
      type: "canvas",
      scriptId: script.id,
      title: idea.title,
      messages: {
        create: {
          role: "assistant",
          content: `Pulled from idea: **${idea.title}**\n${idea.strategy ? `\nStrategy: ${idea.strategy}` : ""}\n\nWhen you're ready, answer the planning questions under Plan and generate an outline.`,
        },
      },
    },
  });
  await db.idea.update({ where: { id: idea.id }, data: { status: "in_progress" } });
  revalidateBoards(idea.channelId);
  const { redirect } = await import("next/navigation");
  redirect(`/scripts/${script.id}`);
}

/**
 * The board's own vocabulary on a video idea: new (discovered) · approved
 * (chosen, next to write — added in step 4) · in_progress / scripted (drafted)
 * · archived (rejected).
 */
export async function updateIdeaStatusAction(formData: FormData) {
  const ideaId = String(formData.get("ideaId"));
  const status = String(formData.get("status"));
  if (!["new", "approved", "in_progress", "scripted", "archived"].includes(status)) return;
  const { user, workspace } = await requireRole("EDITOR");
  const idea = await db.idea.findFirst({ where: { id: ideaId, channel: { workspaceId: workspace.id } }, select: { id: true, channelId: true, status: true, title: true } });
  if (!idea) return;
  await db.idea.update({ where: { id: idea.id }, data: { status } });
  // Same rows as an article idea's (actions/blog-ideas.ts); archived is the
  // video board's Rejected.
  if (idea.status !== status) {
    await writeAudit({
      workspaceId: workspace.id,
      actorId: user.id,
      action: status === "approved" ? "ideas.approved" : status === "archived" ? "ideas.rejected" : status === "new" ? "ideas.restored" : "ideas.status_changed",
      entityType: "video_idea",
      entityId: idea.id,
      meta: { from: idea.status, to: status, title: idea.title },
    });
  }
  revalidateBoards(idea.channelId);
}
