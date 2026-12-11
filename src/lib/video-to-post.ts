import { parseScenes } from "@/lib/captions";
import { keyFromStoredUrl } from "@/lib/youtube/upload";

/**
 * Use in a post (2026-12-11, the owner's "Yes, build it" after asking where the video for social posts was): a
 * finished video made here — a render on Video → Renders or a branded short — joins Media and opens Compose with it
 * attached, so it can go out as a Reel without being downloaded and uploaded again. Pure: the action
 * (`app/actions/video-to-post.ts`) loads the row, asks these, stores the Media row and redirects.
 *
 * Only a file the app STORES can be posted: a provider's link (Google's, HeyGen's) expires and is never ours to send.
 */

export type PostableVideo = { ok: true; key: string; which: "cut" | "clip" | "short" } | { ok: false; reason: string };

/**
 * The whole video of a render, as one stored file, or why there isn't one. A board of several scenes is whole only
 * once assembled — its `storedUrl` is the FIRST scene's clip, so it never stands in for the video. A one-scene render
 * is its stored clip. The mock's output is the sample film shown without a video key, never posted.
 */
export function renderVideoForPost(r: {
  status: string;
  provider: string;
  scenes: string | null;
  assembledUrl: string | null;
  storedUrl: string | null;
  assemblyStatus: string | null;
}): PostableVideo {
  if (r.status !== "done") return { ok: false, reason: "That video isn't finished yet — it can go into a post once it's done." };
  if (r.provider === "mock") return { ok: false, reason: "That's the sample film shown while no video key is set, not a video made for you, so it can't be posted." };
  const cut = keyFromStoredUrl(r.assembledUrl);
  if (parseScenes(r.scenes).length > 1) {
    if (cut) return { ok: true, key: cut, which: "cut" };
    if (r.assemblyStatus === "assembling") return { ok: false, reason: "Its scenes are still being joined into one file — try again in a minute." };
    return { ok: false, reason: "Its scenes are separate clips. Press Assemble full video on its page first; the post takes the one file that makes." };
  }
  const clip = cut ?? keyFromStoredUrl(r.storedUrl);
  if (clip) return { ok: true, key: clip, which: "clip" };
  return { ok: false, reason: "That video is only at Google's address, which expires, and was never stored here — render it again to post it." };
}

/** A branded short's stored file, or why there isn't one. Its `videoUrl` is HeyGen's signed link, which expires. */
export function brandedShortForPost(s: { status: string; storedUrl: string | null }): PostableVideo {
  if (s.status !== "done") return { ok: false, reason: "That branded short isn't finished yet — it can go into a post once it's done." };
  const key = keyFromStoredUrl(s.storedUrl);
  if (key) return { ok: true, key, which: "short" };
  return { ok: false, reason: "That branded short is only at HeyGen's address, which expires, and was never stored here — render it again to post it." };
}

/** The Media name of a video made here: its title, as Media and Compose show it. */
export function mediaNameFor(title: string | null | undefined): string {
  return (title ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || "Video";
}

/** The type Media records, from what the bytes are (`videoKind`): Drive keys carry no extension, so this is what says "video". */
export function contentTypeFor(kind: "webm" | "mp4"): string {
  return kind === "webm" ? "video/webm" : "video/mp4";
}

/**
 * What Compose says above the attached video: which video, and how it becomes a Reel (Facebook has a Reel choice;
 * Instagram makes a video a Reel by itself). A landscape video is told so — Reels and Stories show vertical video.
 */
export function postNote(v: { title: string; durationSec: number | null; width: number | null; height: number | null; aspect?: string | null }): string {
  const len = v.durationSec != null && v.durationSec > 0 ? ` (${Math.round(v.durationSec)} s)` : "";
  const landscape = v.width != null && v.height != null ? v.width > v.height : v.aspect === "16:9";
  return (
    `The video “${mediaNameFor(v.title)}”${len} is attached and kept in Media. Pick the accounts — for a Reel, choose Reel under Facebook; Instagram makes a video a Reel by itself.` +
    (landscape ? " It's landscape, and Reels and Stories show vertical video, so it suits a feed post better." : "")
  );
}

/** Compose with the Media item attached and the note above it. */
export function composeHref(mediaId: string, note: string): string {
  return `/social/compose?media=${encodeURIComponent(mediaId)}&ok=${encodeURIComponent(note)}`;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Where a refusal lands: the render's page, the article's Going out group, or the Renders list — with the reason.
 * Ids that don't look like ids go to the list.
 */
export function postBack(from: unknown, ids: { renderId?: string | null; blogPostId?: string | null }, reason: string): string {
  const msg = `flashErr=${encodeURIComponent(reason)}`;
  if (from === "render" && ids.renderId && ID.test(ids.renderId)) return `/videos/${ids.renderId}?${msg}`;
  if (from === "article" && ids.blogPostId && ID.test(ids.blogPostId)) return `/blog/${ids.blogPostId}?open=going&${msg}`;
  return `/videos?${msg}`;
}
