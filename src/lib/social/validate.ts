import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { networkFor } from "@/lib/social/networks";
import { subFormatsFor } from "@/lib/social/sub-formats";
import { readTargetOptions, tiktokRefusal, trialProblem } from "@/lib/social/platform-options";
import { extrasProblem, legFiles } from "@/lib/social/post-extras";
import { lengthNote, postLength } from "@/lib/social/text-length";
import { takesThread, threadFor, threadProblem } from "@/lib/social/thread";
import { formatSeconds } from "@/lib/media-probe";

/**
 * One set of network rules for every path that schedules or sends a post
 * (SOC-13, SOC-14). They used to live only in the composer, so Post now, the
 * calendar drag, Queue, bulk queue, approval, the assistant and full autonomy
 * all scheduled posts a network was certain to reject — and the leg failed
 * hours later at send. The send itself checks too (lib/social/publish.ts),
 * so nothing that can't succeed is ever handed to Zernio.
 *
 * Only certainties: a network that needs an image or a video and has none, a
 * Story/Reel without the media it requires, TikTok with no audience chosen
 * (TikTok forbids a default), text past the network's own limit, and X's
 * video rules (E-SOC-08): one video on its own, at most 2 minutes 20 seconds —
 * the length checked only when it was measured (`videosAmong`), never guessed;
 * more than 4 pictures on X or Bluesky;
 * and a Trial reel that isn't one video, which Instagram would post to followers.
 */

export type LegInput = {
  provider: string;
  /** The leg's own text, else the post's. */
  text: string | null;
  /** The leg's own media, else the post's. */
  mediaKeys: string | null;
  subFormat: string | null;
  options: string | null;
};

export type LegProblem = { provider: string; label: string; reason: string };

const VIDEO_EXT = /\.(mp4|mov|webm|avi|mpeg|m4v)$/i;
const X_VIDEO_MAX_SEC = 140;

/**
 * The videos among `keys`, each with its measured length (null when it wasn't
 * measured). Drive keys carry no extension, so Media's record of the file — its
 * type, its length — is what says a key is a video; a local key's extension
 * says it too. A video deleted from Media is still the post's: what was known of
 * it stays with the stored file (`keepVideoFacts`).
 */
export async function videosAmong(workspaceId: string, keys: string[]): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  for (const k of keys) if (VIDEO_EXT.test(k)) out[k] = null;
  if (!keys.length) return out;
  const read = { where: { workspaceId, key: { in: [...new Set(keys)] } }, select: { key: true, contentType: true, durationSec: true } };
  const [deleted, rows] = await Promise.all([db.storedObject.findMany({ ...read, where: { ...read.where, contentType: { startsWith: "video/" } } }), db.mediaItem.findMany(read)]);
  // Media's own record last: it wins where both speak.
  for (const r of [...deleted, ...rows]) if (isVideoRecord(r)) out[r.key] = r.durationSec;
  return out;
}

type FileRecord = { key: string; contentType: string | null; durationSec: number | null };
const isVideoRecord = (r: FileRecord) => r.durationSec != null || !!r.contentType?.startsWith("video/") || VIDEO_EXT.test(r.key);

/**
 * Before Media's record of a video is deleted: its type and length go on the stored file's own row, where
 * `videosAmong` finds them. A picture needs nothing — a post's file is a picture unless something says video.
 */
export async function keepVideoFacts(workspaceId: string, item: FileRecord): Promise<void> {
  if (!isVideoRecord(item)) return;
  const facts = { contentType: item.contentType?.startsWith("video/") ? item.contentType : "video/mp4", durationSec: item.durationSec };
  await db.storedObject.upsert({ where: { key: item.key }, update: facts, create: { key: item.key, workspaceId, ...facts } });
}

/** Why this leg can't go out, or null. `text` is what will be sent (tagged links included at send). */
export function legProblem(leg: LegInput, post: { text: string; mediaKeys: string | null; videos?: Record<string, number | null> }, sendText?: string): string | null {
  const net = networkFor(leg.provider);
  const label = net?.label ?? leg.provider;
  const own = leg.mediaKeys ? readJson<string[]>(leg.mediaKeys, []) : [];
  const options = readTargetOptions(leg.options);
  const media = legFiles(options, own.length ? own : readJson<string[]>(post.mediaKeys, []));
  const text = sendText ?? leg.text ?? post.text;
  const hasVideo = media.some((k) => VIDEO_EXT.test(k) || (post.videos != null && k in post.videos));
  const sub = leg.subFormat ? subFormatsFor(leg.provider).find((o) => o.value === leg.subFormat) : undefined;

  if (leg.provider.toLowerCase() === "instagram" && options.instagram?.trial) {
    const problem = trialProblem({ story: leg.subFormat === "story", files: media.length, video: hasVideo });
    if (problem) return problem;
  }
  if (net?.requiresVideo && !hasVideo) {
    return `${label} takes a video, and this post has none — attach one (MP4, MOV or WebM), or deselect ${label}.`;
  }
  if (sub?.requiresVideo && !hasVideo) {
    return `A ${label} ${sub.label} needs a video, and this post has none — publish it as a feed post instead.`;
  }
  if ((net?.requiresMedia || sub?.requiresMedia) && media.length === 0) {
    return `${label}${sub ? ` ${sub.label}` : ""} needs an image — attach one, or deselect ${label}.`;
  }
  // Slides from an article are up to 10 pictures (lib/slides.ts); these two take 4 in a post.
  if (["twitter", "bluesky"].includes(leg.provider.toLowerCase()) && !hasVideo && media.length > 4) {
    return `${label} takes 4 pictures in a post, and this one has ${media.length}. Customize the ${label} media, or deselect ${label}.`;
  }
  // X: a video goes on its own, and no longer than 2:20 (its documented limit for standard accounts).
  if (net?.provider === "twitter" && hasVideo) {
    if (media.length > 1) return `${label} takes one video on its own — no other images or videos with it. Customize the ${label} media, or deselect ${label}.`;
    const secs = post.videos?.[media[0]];
    if (secs != null && secs > X_VIDEO_MAX_SEC) return `${label} takes videos up to ${formatSeconds(X_VIDEO_MAX_SEC)}, and this one is ${formatSeconds(secs)}. Trim it, or deselect ${label}.`;
  }
  if (leg.provider.toLowerCase() === "tiktok") {
    const refusal = tiktokRefusal(options.tiktok);
    if (refusal) return refusal;
  }
  // A poll, a PDF, collaborators and tags (post-extras.ts).
  const extras = extrasProblem(leg.provider, label, options, text, leg.subFormat === "story");
  if (extras) return extras;
  // Sent as a thread (roadmap step 4): each post of it is judged, not the whole text.
  const thread = threadFor(leg.provider, text, options.thread);
  if (thread) return threadProblem(leg.provider, thread);
  // As the network counts it — X weighs links as 23 and emoji / most non-Latin letters as 2 (E-SOC-09).
  const length = postLength(leg.provider, text);
  if (net && length > net.charLimit) {
    const how = lengthNote(leg.provider);
    return `Too long for ${label}: ${length} characters${how ? ` (${how})` : ""}, the limit is ${net.charLimit}. ${takesThread(leg.provider) ? `Shorten it, customize the ${label} text, or send it as a thread.` : `Shorten it or customize the ${label} text.`}`;
  }
  return null;
}

/** What a stored post and its legs are read with, for the rules. */
const PROBLEM_SELECT = {
  id: true, workspaceId: true, text: true, mediaKeys: true,
  targets: { select: { provider: true, text: true, mediaKeys: true, subFormat: true, options: true, status: true } },
} as const;
type ProblemPost = { text: string; mediaKeys: string | null; targets: Array<LegInput & { status: string }> };

const mediaKeysOf = (post: ProblemPost) => [...readJson<string[]>(post.mediaKeys, []), ...post.targets.flatMap((t) => (t.mediaKeys ? readJson<string[]>(t.mediaKeys, []) : []))];

/** Every unposted leg's problem, for a post already read with its legs. */
function problemsOf(post: ProblemPost, videos: Record<string, number | null>): LegProblem[] {
  const out: LegProblem[] = [];
  for (const t of post.targets) {
    if (t.status === "posted") continue;
    const reason = legProblem(t, { ...post, videos });
    if (reason) out.push({ provider: t.provider, label: networkFor(t.provider)?.label ?? t.provider, reason });
  }
  return out;
}

/** Every leg's problem, for a post as stored. */
export async function postProblems(postId: string): Promise<LegProblem[]> {
  const post = await db.socialPost.findUnique({ where: { id: postId }, select: PROBLEM_SELECT });
  if (!post) return [];
  return problemsOf(post, await videosAmong(post.workspaceId, mediaKeysOf(post)));
}

/**
 * The same, for many posts of one workspace in two reads — the Drafts list says on each draft why it can't go out
 * (2026-12-08). Posts without a problem are left out of the map.
 */
export async function problemsForPosts(workspaceId: string, ids: string[]): Promise<Map<string, LegProblem[]>> {
  const out = new Map<string, LegProblem[]>();
  if (!ids.length) return out;
  const posts = await db.socialPost.findMany({ where: { workspaceId, id: { in: ids } }, select: PROBLEM_SELECT });
  const videos = await videosAmong(workspaceId, posts.flatMap(mediaKeysOf));
  for (const p of posts) {
    const problems = problemsOf(p, videos);
    if (problems.length) out.set(p.id, problems);
  }
  return out;
}

/** One sentence for a person scheduling the post, or null when it can go. */
export async function scheduleRefusal(postId: string): Promise<string | null> {
  const problems = await postProblems(postId);
  if (!problems.length) return null;
  return problems.length === 1 ? problems[0].reason : `${problems.length} networks would reject it: ${problems.map((p) => p.reason).join(" ")}`;
}
