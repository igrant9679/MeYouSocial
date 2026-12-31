"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { assembleRenderCore, packageVideoCore } from "@/lib/blog-autopilot";
import { estimateRenderUsd, loadVideoImage } from "@/lib/video";
import { readJson } from "@/lib/db/json";
import { parseScenes, scenesToNarration, scenesToSrt, scriptToNarration, snapSceneSeconds, wordsToSrt, type StoryScene, type TimedWord } from "@/lib/captions";
import { getTtsProvider } from "@/lib/tts";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { failureSays, noAnswerSays, PAUSED_SAYS, pressSays } from "@/lib/press-says";
import { articleHref } from "@/lib/articles-view";
import { jobs } from "@/lib/jobs";
import { registerVideoRenderJobs, VIDEO_EXTEND_JOB, VIDEO_RENDER_JOB } from "@/lib/jobs/video-render";

/**
 * Phase 4 video actions. Packaging is cheap (one LLM call); rendering costs
 * real money on a live provider, so manual processing is ADMIN-only and the
 * daily cap applies in the core either way.
 */

export async function createVideoPackageAction(formData: FormData) {
  const blogPostId = String(formData.get("blogPostId"));
  const { workspace } = await requireRole("EDITOR");
  const to = articleHref(blogPostId, "going");
  if (await isGloballyPaused(workspace.id)) pressSays(to, "err", PAUSED_SAYS);
  const made = await packageVideoCore(workspace.id, blogPostId);
  if (!made) pressSays(to, "err", await noAnswerSays(workspace.id, "No storyboard was written.", true));
  revalidatePath("/videos");
  revalidatePath(`/blog/${blogPostId}`);
  pressSays(to, "ok", "The storyboard is written and waits under Video → Renders.");
}

/**
 * Assign (or clear) the workspace Topic on a render. Renders packaged from a
 * blog post inherit that post's topic; this lets it be set or corrected by hand
 * (and is the only way to set one on a render with no source post).
 */
export async function setRenderTopicAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const raw = String(formData.get("topicId") ?? "").trim();
  const { workspace } = await requireRole("EDITOR");
  const render = await db.videoRender.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true } });
  if (!render) return;
  const topicId = raw
    ? (await db.topic.findFirst({ where: { id: raw, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  await db.videoRender.update({ where: { id: render.id }, data: { topicId } });
  revalidatePath("/videos");
  revalidatePath(`/videos/${render.id}`);
}

/**
 * "Render now" (ADMIN — it spends provider money). Queued as a background job
 * (E-VID-07) instead of holding the request open for minutes; the board's page
 * refreshes while it renders scene by scene. One job per board at a time.
 */
export async function processRenderNowAction(formData: FormData) {
  const id = String(formData.get("id"));
  const back = String(formData.get("back") ?? "") === "list" ? "/videos" : `/videos/${id}`;
  const { workspace, user } = await requireRole("ADMIN");
  const render = await db.videoRender.findFirst({ where: { id, workspaceId: workspace.id }, select: { id: true, status: true } });
  if (!render) return;
  const go = (k: "flash" | "flashErr", m: string): never => redirect(`${back}?${k}=${encodeURIComponent(m)}`);
  // Cost before spending (E-VID-06): the first press shows the total on the
  // board and asks; only that confirmation renders.
  if (String(formData.get("intent") ?? "") !== "confirmed") redirect(`/videos/${render.id}?confirmRender=1#render-confirm`);
  if (render.status !== "queued") go("flashErr", render.status === "rendering" ? "It's already rendering." : "Only a queued board can be rendered — Retry a stopped one first.");
  if (await isGloballyPaused(workspace.id)) go("flashErr", "Automation is paused for this workspace, so nothing renders until it's resumed.");
  const noKey = await (await import("@/lib/video")).videoKeyStop(workspace.id);
  if (noKey) go("flashErr", noKey);
  registerVideoRenderJobs();
  const last = await jobs.latestFor(VIDEO_RENDER_JOB, render.id);
  if (last && (last.state === "queued" || last.state === "running")) go("flashErr", "A render of this board is already on its way.");
  await jobs.enqueue(VIDEO_RENDER_JOB, { workspaceId: workspace.id, renderId: render.id }, { refId: render.id, workspaceId: workspace.id, maxAttempts: 1 });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "video.render_started", entityType: "video_render", entityId: render.id });
  revalidatePath("/videos");
  go("flash", "Rendering in the background — this page updates as each scene finishes.");
}

/**
 * Render one finished scene again (E-VID-07), keeping every other clip: the
 * scene is reset and the board queued, so the next render — Render now or the
 * engine's video step — pays for that scene only. The stitched cut is cleared;
 * it would no longer match the clips.
 */
export async function rerenderSceneAction(formData: FormData) {
  const id = String(formData.get("id"));
  const index = Number(formData.get("index"));
  const { workspace, user } = await requireRole("EDITOR");
  const render = await db.videoRender.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!render || (render.status !== "done" && render.status !== "failed")) return;
  const scenes = parseScenes(render.scenes);
  const scene = Number.isInteger(index) ? scenes[index] : undefined;
  const single = scenes.length <= 1;
  if (!single && !(scene && scene.status === "done" && scene.outputUrl)) return;
  // A scene rendered again starts from a scene's length again — an extension belonged to the old clip.
  const reset = (s: StoryScene): StoryScene => ({ ...s, outputUrl: null, status: "planned", ref: null, extendError: null, ...(s.extended ? { extended: false, seconds: snapSceneSeconds(s.seconds, { framed: !!s.firstFrameKey }) } : {}) });
  if (!single) scenes[index] = reset(scene!);
  else if (scenes[0]) scenes[0] = reset(scenes[0]);
  // Conditional on the status read, so it can't re-queue a board that started rendering meanwhile.
  const r = await db.videoRender.updateMany({
    where: { id: render.id, status: render.status },
    data: {
      status: "queued",
      error: null,
      ...(single ? { outputUrl: null, storedUrl: null } : {}),
      scenes: JSON.stringify(scenes),
      seconds: scenes.reduce((a, s) => a + s.seconds, 0) || render.seconds,
      assembledUrl: null,
      assemblyStatus: null,
      assemblyError: null,
    },
  });
  if (r.count) {
    await writeAudit({
      workspaceId: workspace.id, actorId: user.id, action: "video.scene_rerender_queued",
      entityType: "video_render", entityId: render.id, meta: { scene: single ? 1 : index + 1 },
    });
  }
  revalidatePath("/videos");
  redirect(`/videos/${render.id}?flash=${encodeURIComponent(r.count ? `Scene ${single ? 1 : index + 1} will render again; the other clips are kept. The board is queued.` : "The board changed meanwhile — nothing was queued.")}`);
}

/**
 * Stitch the board's clips into one file. EDITOR-level: unlike rendering this
 * costs no provider money, only local CPU. Re-runnable — a fresh voiceover or a
 * re-render is a legitimate reason to assemble again.
 */
export async function assembleRenderAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  // E-VID-08: the (re-)assemble form says whether the captions go into the picture.
  if (formData.has("burnChoice")) {
    await db.videoRender.updateMany({ where: { id, workspaceId: workspace.id }, data: { burnCaptions: formData.get("burn") === "on" } });
  }
  await assembleRenderCore(workspace.id, id);
  revalidatePath("/videos");
  revalidatePath(`/videos/${id}`);
}

export async function deleteRenderAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("ADMIN");
  await db.videoRender.deleteMany({ where: { id, workspaceId: workspace.id } });
  revalidatePath("/videos");
}

/**
 * Stop a queued or rendering board (audit VID-09). It becomes "failed" with a
 * reason, so Retry picks it up later and renders only the scenes that didn't
 * finish; a board mid-render stops before its next scene (processRenderCore
 * checks between scenes and won't mark a cancelled board done).
 */
export async function cancelRenderAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const r = await db.videoRender.updateMany({
    where: { id, workspaceId: workspace.id, status: { in: ["queued", "rendering"] } },
    data: { status: "failed", error: `Cancelled by ${user.name ?? user.email}. Retry renders only the scenes that didn't finish.` },
  });
  if (r.count) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "video.render_cancelled", entityType: "video_render", entityId: id });
  revalidatePath("/videos");
  revalidatePath(`/videos/${id}`);
}

/** Failed → queued again (clears the error; the daily cap still applies). */
export async function retryRenderAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  await db.videoRender.updateMany({
    where: { id, workspaceId: workspace.id, status: "failed" },
    data: { status: "queued", error: null },
  });
  revalidatePath("/videos");
  revalidatePath(`/videos/${id}`);
}

// ---- Storyboard editing --------------------------------------------------------

async function loadEditableRender(workspaceId: string, id: string) {
  const render = await db.videoRender.findFirst({ where: { id, workspaceId } });
  // Scenes are only editable before rendering starts — editing a done board
  // would silently desync the SRT and the clips.
  if (!render || (render.status !== "queued" && render.status !== "failed")) return null;
  return render;
}

export async function updateSceneAction(formData: FormData) {
  const id = String(formData.get("id"));
  const index = parseInt(String(formData.get("index")), 10);
  const { workspace } = await requireRole("EDITOR");
  const render = await loadEditableRender(workspace.id, id);
  if (!render || !Number.isFinite(index)) return;
  const scenes = parseScenes(render.scenes);
  if (index < 0 || index >= scenes.length) return;
  const secondsRaw = parseInt(String(formData.get("seconds")), 10);
  const prompt = String(formData.get("prompt") ?? "").trim().slice(0, 2000) || scenes[index].prompt;
  const seconds = Number.isFinite(secondsRaw) ? snapSceneSeconds(secondsRaw, { framed: !!scenes[index].firstFrameKey }) : scenes[index].seconds;
  // A retry skips finished clips; a scene whose picture changed isn't finished.
  const changed = prompt !== scenes[index].prompt || seconds !== scenes[index].seconds;
  scenes[index] = {
    ...scenes[index],
    prompt,
    text: String(formData.get("text") ?? "").trim().slice(0, 120) || null,
    seconds,
    ...(changed ? { outputUrl: null, status: "planned" } : {}),
  };
  await persistScenes(render.id, scenes);
  revalidatePath(`/videos/${id}`);
}

export async function addSceneAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const render = await loadEditableRender(workspace.id, id);
  if (!render) return;
  const scenes = parseScenes(render.scenes);
  if (scenes.length >= 6) return;
  scenes.push({
    prompt: String(formData.get("prompt") ?? "").trim().slice(0, 2000) || "A concrete visual scene continuing the story",
    seconds: 6,
    text: String(formData.get("text") ?? "").trim().slice(0, 120) || null,
    outputUrl: null,
    status: "planned",
  });
  await persistScenes(render.id, scenes);
  revalidatePath(`/videos/${id}`);
}

export async function deleteSceneAction(formData: FormData) {
  const id = String(formData.get("id"));
  const index = parseInt(String(formData.get("index")), 10);
  const { workspace } = await requireRole("EDITOR");
  const render = await loadEditableRender(workspace.id, id);
  if (!render || !Number.isFinite(index)) return;
  const scenes = parseScenes(render.scenes);
  if (scenes.length <= 1 || index < 0 || index >= scenes.length) return;
  scenes.splice(index, 1);
  await persistScenes(render.id, scenes);
  revalidatePath(`/videos/${id}`);
}

// ---- Pictures a board is made from (2026-11-24, Gemini Omni Flash) ----------------

const MAX_REFERENCES = 6;
const PICTURE_MAX_BYTES = 15 * 1024 * 1024;

/**
 * A picture for a board, from the form: an uploaded file (checked by its bytes, stored as this workspace's) or a
 * Media library image of this workspace. Returns its storage key, or what's wrong in words.
 */
async function pictureFromForm(formData: FormData, workspaceId: string): Promise<{ key: string } | { error: string }> {
  const file = formData.get("file");
  const mediaKey = String(formData.get("mediaKey") ?? "").trim();
  if (file instanceof File && file.size > 0) {
    if (file.size > PICTURE_MAX_BYTES) return { error: "That picture is over 15 MB — use a smaller copy." };
    const bytes = Buffer.from(await file.arrayBuffer());
    const sharp = (await import("sharp")).default;
    const format = (await sharp(bytes).metadata().catch(() => null))?.format ?? "";
    if (!["jpeg", "png", "webp", "heif", "avif", "tiff"].includes(format)) return { error: "Only pictures can be used (JPEG, PNG or WebP)." };
    const { storage } = await import("@/lib/storage");
    const stored = await storage.put(`video-picture.${format === "jpeg" ? "jpg" : format}`, bytes, `image/${format}`, workspaceId);
    return { key: stored.key };
  }
  if (mediaKey) {
    const { ownsStoredKey } = await import("@/lib/social/post-image");
    if (!(await ownsStoredKey(workspaceId, mediaKey))) return { error: "That picture isn't in this workspace's Media library." };
    if (!(await loadVideoImage(mediaKey))) return { error: "That Media item isn't a picture that can be read." };
    return { key: mediaKey };
  }
  return { error: "Choose a picture to upload, or one from Media." };
}

function back(id: string, err?: string): never {
  redirect(`/videos/${id}${err ? `?flashErr=${encodeURIComponent(err)}` : ""}`);
}

/** Add a reference image to a board: every scene rendered from now on keeps that person or product the same. */
export async function addReferenceImageAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("EDITOR");
  const render = await loadEditableRender(workspace.id, id);
  if (!render) back(id, "This board can't be changed while it renders or once it's done.");
  const keys = readJson<string[]>(render.referenceKeys, []);
  if (keys.length >= MAX_REFERENCES) back(id, `A board takes up to ${MAX_REFERENCES} reference images — remove one first.`);
  const got = await pictureFromForm(formData, workspace.id);
  if ("error" in got) back(id, got.error);
  if (!keys.includes(got.key)) keys.push(got.key);
  await db.videoRender.update({ where: { id: render.id }, data: { referenceKeys: JSON.stringify(keys) } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "video.references_changed", entityType: "video_render", entityId: render.id, meta: { added: got.key, count: keys.length } });
  revalidatePath(`/videos/${id}`);
}

export async function removeReferenceImageAction(formData: FormData) {
  const id = String(formData.get("id"));
  const key = String(formData.get("key") ?? "");
  const { workspace, user } = await requireRole("EDITOR");
  const render = await loadEditableRender(workspace.id, id);
  if (!render) back(id, "This board can't be changed while it renders or once it's done.");
  const keys = readJson<string[]>(render.referenceKeys, []).filter((k) => k !== key);
  await db.videoRender.update({ where: { id: render.id }, data: { referenceKeys: JSON.stringify(keys) } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "video.references_changed", entityType: "video_render", entityId: render.id, meta: { removed: key, count: keys.length } });
  revalidatePath(`/videos/${id}`);
}

/**
 * A scene's start or end image (or `clear`): the scene is made to begin — and end — exactly on it, instead of from the
 * board's reference images. A changed picture means a changed clip, so a finished scene goes back to planned. An end
 * image needs a start image (Google reads two images as start then end); clearing the start clears both. Framed
 * scenes are at most 10 seconds (Google's limit).
 */
export async function setSceneFrameAction(formData: FormData) {
  const id = String(formData.get("id"));
  const index = parseInt(String(formData.get("index")), 10);
  const which = String(formData.get("which")) === "last" ? "last" : "first";
  const { workspace } = await requireRole("EDITOR");
  const render = await loadEditableRender(workspace.id, id);
  if (!render) back(id, "This board can't be changed while it renders or once it's done.");
  const scenes = parseScenes(render.scenes);
  if (!Number.isFinite(index) || index < 0 || index >= scenes.length) back(id, "That scene isn't on the board any more.");
  const scene: StoryScene = { ...scenes[index] };
  if (String(formData.get("clear") ?? "") === "1") {
    if (which === "first") {
      scene.firstFrameKey = null;
      scene.lastFrameKey = null;
    } else scene.lastFrameKey = null;
  } else {
    if (which === "last" && !scene.firstFrameKey) back(id, "Give the scene a start image first — an end image needs one.");
    const got = await pictureFromForm(formData, workspace.id);
    if ("error" in got) back(id, got.error);
    if (which === "first") scene.firstFrameKey = got.key;
    else scene.lastFrameKey = got.key;
  }
  scene.seconds = snapSceneSeconds(scene.seconds, { framed: !!scene.firstFrameKey });
  scenes[index] = { ...scene, outputUrl: null, status: "planned" };
  await persistScenes(render.id, scenes);
  revalidatePath(`/videos/${id}`);
}

/**
 * "Extend" a finished clip (2026-11-24): ADMIN — it spends provider money. The first press shows what it adds and costs
 * on the board (`?confirmExtend=`); only that confirmation queues the background job (lib/video/extend.ts).
 */
export async function extendSceneAction(formData: FormData) {
  const id = String(formData.get("id"));
  const index = parseInt(String(formData.get("index")), 10);
  const { extendSeconds } = await import("@/lib/video/omni");
  const seconds = extendSeconds(parseInt(String(formData.get("seconds")), 10));
  const direction = String(formData.get("direction") ?? "").trim().slice(0, 300);
  const { workspace, user } = await requireRole("ADMIN");
  const render = await db.videoRender.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!render) back(id, "That video isn't here any more.");
  const scenes = parseScenes(render.scenes);
  const { extendRefusal } = await import("@/lib/video/extend");
  const refused = extendRefusal(Number.isFinite(index) ? scenes[index] : undefined, render.status, seconds);
  if (refused) back(id, refused);
  if (String(formData.get("intent") ?? "") !== "confirmed") {
    redirect(`/videos/${render.id}?confirmExtend=${index}&s=${seconds}${direction ? `&d=${encodeURIComponent(direction)}` : ""}#extend-confirm`);
  }
  if (await isGloballyPaused(workspace.id)) back(id, "Automation is paused for this workspace, so nothing renders until it's resumed.");
  const noKey = await (await import("@/lib/video")).videoKeyStop(workspace.id);
  if (noKey) back(id, noKey);
  registerVideoRenderJobs();
  const live = await jobs.latestFor(VIDEO_EXTEND_JOB, render.id);
  if (live && (live.state === "queued" || live.state === "running")) back(id, "A clip on this board is being extended already.");
  await jobs.enqueue(VIDEO_EXTEND_JOB, { workspaceId: workspace.id, renderId: render.id, index, seconds, direction: direction || null }, { refId: render.id, workspaceId: workspace.id, maxAttempts: 1 });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "video.scene_extend_started", entityType: "video_render", entityId: render.id, meta: { scene: index + 1, seconds } });
  revalidatePath(`/videos/${render.id}`);
  redirect(`/videos/${render.id}?flash=${encodeURIComponent(`Extending scene ${index + 1} by ${seconds} seconds in the background — this page updates when it's done.`)}`);
}

/** Keep the derived columns (prompt/seconds/cost) in sync with the board. */
async function persistScenes(renderId: string, scenes: ReturnType<typeof parseScenes>) {
  const totalSeconds = scenes.reduce((a, s) => a + s.seconds, 0);
  await db.videoRender.update({
    where: { id: renderId },
    data: {
      scenes: JSON.stringify(scenes),
      prompt: scenes[0]?.prompt.slice(0, 2000) ?? "",
      seconds: totalSeconds,
      costEstimate: await estimateRenderUsd(totalSeconds),
    },
  });
}

export async function generateSrtAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const render = await db.videoRender.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!render) return;
  const scenes = parseScenes(render.scenes);
  // E-VID-08: when the narration came back with word timing, the captions
  // follow the voice word by word; otherwise they're timed from the scenes.
  const words = parseWords(render.voiceWords);
  if (words.length) {
    await db.videoRender.update({ where: { id: render.id }, data: { srt: wordsToSrt(words), captionsTimedBy: "voice" } });
  } else {
    if (!scenes.length) return;
    await db.videoRender.update({ where: { id: render.id }, data: { srt: scenesToSrt(scenes), captionsTimedBy: "scenes" } });
  }
  revalidatePath(`/videos/${id}`);
}

function parseWords(raw: string | null | undefined): TimedWord[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((w): w is TimedWord => !!w && typeof w.word === "string" && Number.isFinite(w.start) && Number.isFinite(w.end)) : [];
  } catch {
    return [];
  }
}

export async function generateVoiceoverAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { user, workspace } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) pressSays(`/videos/${id}`, "err", PAUSED_SAYS);
  const render = await db.videoRender.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!render) return;
  const scenes = parseScenes(render.scenes);
  // E-VID-08: narration from the script itself (its spoken words, directions
  // dropped) when the render has one and that's asked for; else the scenes.
  // The voice is the script's channel's own, else the provider's default.
  const script = render.scriptId
    ? await db.script.findFirst({ where: { id: render.scriptId, channel: { workspaceId: workspace.id } }, select: { body: true, channel: { select: { voiceId: true } } } })
    : null;
  const fromScript = String(formData.get("source") ?? "") === "script" && !!script?.body?.trim();
  const narration = fromScript ? scriptToNarration(script!.body!) : scenesToNarration(render.title, scenes);
  if (narration.trim().length < 10) pressSays(`/videos/${id}`, "err", "There are no words to speak yet. Give the scenes an on-screen text or a prompt first.");
  const tts = await getTtsProvider(workspace.id);
  let failed: unknown = null;
  const out = await tts.speak(narration, { voiceId: script?.channel.voiceId ?? null }).catch((e: unknown) => { failed = e; return null; });
  if (!out) return pressSays(`/videos/${id}`, "err", failureSays("The voiceover wasn't made.", failed));
  await db.videoRender.update({
    where: { id: render.id },
    data: {
      voiceoverUrl: out.url,
      voiceId: out.voice ?? null,
      narrationSource: fromScript ? "script" : "scenes",
      // New narration, new timing: captions timed to the OLD voice would drift.
      voiceWords: out.words?.length ? JSON.stringify(out.words) : null,
      ...(render.captionsTimedBy === "voice" ? { srt: out.words?.length ? wordsToSrt(out.words) : null, captionsTimedBy: out.words?.length ? "voice" : null } : {}),
    },
  });
  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "video.voiceover_generated",
    entityType: "video_render",
    entityId: render.id,
    meta: { provider: out.provider, isAudio: out.isAudio, voice: out.voice ?? null, source: fromScript ? "script" : "scenes", timedWords: out.words?.length ?? 0 },
  });
  revalidatePath(`/videos/${id}`);
  pressSays(`/videos/${id}`, "ok", out.isAudio ? "The voiceover is ready. Listen to it under Voiceover, then render or assemble the video with it." : "No voice provider is set, so the words were kept as text and nothing was spoken. Settings → Keys turns one on.");
}
