/**
 * Media as one screen (2026-12-09, the "Media" mock-up, the owner's "Build Media"): the library as a grid of
 * pictures, ONE primary button (Add to the library, which unfolds the upload), and the picture pressed opened beside
 * the grid with its name, description, Save, Use in a new post and Delete. The page's decisions live here, pure, so
 * `scripts/media-eval.mts` checks the page's own rules.
 *
 * ⚠ A redesign moves functions; it never adds or removes one. Every control the old tile had is on this screen under
 *   the same role — `pictureParts` — checked against the old page for an editor and a viewer, an image and a video.
 * ⚠ A name that is only the storage address (what Compose stores for a picture it uploads: `gdrive:…`) is no name:
 *   `nameFor` says so and the page shows "No name yet" — never the address.
 * ⚠ No server code here: the ticked bar (a client component) reads `bulkNote` from this file.
 */

export const MEDIA_PATH = "/social/media";
/** The page lists the newest this many (as it always did); `shownNote` says so when the library holds more. */
export const SHOWN = 120;
/** Compose takes this many of the `media` ids it is given (`compose/page.tsx` slices them). */
export const POST_TAKES = 4;

export type MediaState = { open: string | null; add: boolean };
export const NO_STATE: MediaState = { open: null, add: false };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
/** A MediaItem id is a cuid; anything else in the address opens nothing. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The view, read from the address: the picture open (`open`) and whether the upload is unfolded (`add=1`). */
export function readState(sp: SP): MediaState {
  const o = (one(sp.open) ?? "").trim();
  return { open: ID.test(o) ? o : null, add: one(sp.add) === "1" };
}

/** The address of a view: the one way every tile, Close, Cancel and action's `back` on this screen is written. */
export function mediaHref(state: MediaState, patch: Partial<MediaState> = {}): string {
  const s = { ...state, ...patch };
  const q = new URLSearchParams();
  if (s.open) q.set("open", s.open);
  if (s.add) q.set("add", "1");
  const qs = q.toString();
  return qs ? `${MEDIA_PATH}?${qs}` : MEDIA_PATH;
}

/**
 * Where a Media action comes back to: the view it was pressed on, with what happened. Only ever this page — any other
 * value (another path, another origin, `/social/media-x`) is refused and the action lands where it always did. An old
 * answer is left behind (the delete's `flash` / `flashErr` too), and `drop` names view keys to leave behind as well:
 * a finished upload folds the form away.
 */
export function mediaReturn(raw: unknown, kind: "ok" | "err", msg: string, drop: Array<keyof MediaState> = []): string | null {
  if (typeof raw !== "string" || !(raw === MEDIA_PATH || raw.startsWith(`${MEDIA_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://media.local"); } catch { return null; }
  if (u.origin !== "http://media.local" || u.pathname !== MEDIA_PATH) return null;
  for (const k of ["ok", "err", "flash", "flashErr", ...drop]) u.searchParams.delete(k);
  u.searchParams.set(kind, msg.slice(0, 300));
  return u.pathname + u.search;
}

// ── One picture ───────────────────────────────────────────────────────────────────────────────────────────────

export type MediaLike = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  contentType: string | null;
  durationSec: number | null;
  width: number | null;
  height: number | null;
};

export type MediaKind = "image" | "video";
/** As the old page decided: a `video/…` type is a video, everything else is drawn as an image. */
export function kindOf(contentType: string | null | undefined): MediaKind {
  return contentType?.startsWith("video/") ? "video" : "image";
}

/**
 * The picture's name, or null when it has none a person gave it. Compose stores a picture it uploads under its
 * storage key's last part (`social.ts`: `key.split("/").pop()`), which on Drive is the whole key — every one of LSI
 * Media's 15 library pictures was named `gdrive:…` on 9 Dec 2026. A blank name is no name either.
 */
export function nameFor(m: Pick<MediaLike, "key" | "name">): string | null {
  const n = m.name.trim();
  if (!n) return null;
  if (n === m.key || n === m.key.split("/").pop()) return null;
  return n;
}

/** What a screen reader hears for the picture itself: its description, else its name, else what it is. */
export function altFor(m: Pick<MediaLike, "key" | "name" | "description" | "contentType">): string {
  const d = m.description?.trim();
  if (d) return d;
  return nameFor(m) ?? (kindOf(m.contentType) === "video" ? "A video with no name or description yet" : "A picture with no name or description yet");
}

/** m:ss, as Media has always written a length (`media-probe.ts` `formatSeconds`; the eval holds them equal). */
export function clock(s: number): string {
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * The line under a tile and in the open picture: what it is, and for a video what Media measured when it was stored
 * — the old page's words ("length not read" when the length couldn't be read).
 */
export function factsLine(m: Pick<MediaLike, "contentType" | "durationSec" | "width" | "height">): string {
  if (kindOf(m.contentType) === "image") return "Image";
  const len = m.durationSec != null ? ` · ${clock(m.durationSec)}` : " · length not read";
  const size = m.width && m.height ? ` · ${m.width}×${m.height}` : "";
  return `Video${len}${size}`;
}

/** The tile's accessible name: the name (or that it has none), what it is, and whether it is the one open. */
export function tileLabel(m: MediaLike, open: boolean): string {
  return `${nameFor(m) ?? "No name yet"}, ${factsLine(m)}${open ? ", open" : ""}`;
}

// ── The library ───────────────────────────────────────────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The chip beside the heading: what the library holds. Null when it is empty (the empty state says so). */
export function countLine(images: number, videos: number): string | null {
  const parts = [images ? plural(images, "image", "images") : "", videos ? plural(videos, "video", "videos") : ""].filter(Boolean);
  return parts.length ? `${parts.join(" · ")} · newest first` : null;
}

/** Under the grid, only when the library holds more than the page lists. */
export function shownNote(shown: number, total: number): string | null {
  return total > shown ? `The newest ${shown} of ${total} are shown.` : null;
}

/** Compose's address with these pictures attached — the first `POST_TAKES`, as Compose takes them. */
export function composeHref(ids: string[]): string {
  const q = new URLSearchParams();
  for (const id of ids.slice(0, POST_TAKES)) q.append("media", id);
  const qs = q.toString();
  return qs ? `/social/compose?${qs}` : "/social/compose";
}

/** The ticked bar's count. */
export function bulkLine(n: number): string {
  return `${n} ticked`;
}

/** Said on the bar only when it is true: more are ticked than a new post takes. */
export function bulkNote(n: number): string | null {
  return n > POST_TAKES ? `A new post takes the first ${POST_TAKES}, in the order shown.` : null;
}

/**
 * The open picture, if the address names one: from the page's list, else looked up (an older picture than the
 * newest 120, opened from a link). `missing` when the address names a picture this library doesn't hold.
 */
export function openOf<T extends { id: string }>(state: MediaState, shown: T[], lookedUp: T | null): { item: T | null; missing: boolean } {
  if (!state.open) return { item: null, missing: false };
  const item = shown.find((m) => m.id === state.open) ?? (lookedUp?.id === state.open ? lookedUp : null);
  return { item, missing: !item };
}

/** Whether the upload is unfolded: asked for, or the library is empty (there is nothing else to do). */
export function addOpen(state: MediaState, total: number, editor: boolean): boolean {
  return editor && (state.add || total === 0);
}

// ── What a person can do with a picture ───────────────────────────────────────────────────────────────────────

export type PicturePart =
  | "full-size"   // an image opens full size in a new tab
  | "player"      // a video plays, with what was measured
  | "name-edit"   // the name in a box
  | "desc-edit"   // the description in a box
  | "save"
  | "tick"        // ticked for a new post
  | "use"         // Use in a new post
  | "delete"
  | "read-only";  // the description (or that there is none) as text

/**
 * What the screen offers for one picture: the old tile's controls, under the old conditions (an editor edits, ticks,
 * saves and deletes; a viewer reads). The tick sits on the tile and "use" on the bar — and, for one picture, in the
 * open picture too (ticking just it and pressing the bar's button did the same).
 */
export function pictureParts(editor: boolean, kind: MediaKind): PicturePart[] {
  const look: PicturePart = kind === "video" ? "player" : "full-size";
  return editor ? [look, "name-edit", "desc-edit", "save", "tick", "use", "delete"] : [look, "read-only"];
}
