/**
 * The Ideas review screen's own arithmetic (2026-12-05, the owner's "Ideas
 * review" after the mock-up): which idea is shown, which comes next, and what
 * the address carries. Pure — the page (app/(app)/ideas/review), the two draft
 * actions that may come back to it and scripts/ideas-review-eval.mts read it.
 *
 * The screen keeps NO state of its own: the queue is every idea still
 * Discovered, and a pass is the address — `at` (the idea shown), `did` (the
 * one just decided, for the notice and Undo), `skip` (the ones passed over
 * with "Not yet") and `later` (the one just passed over).
 */

export const REVIEW_PATH = "/ideas/review";
/** All the waiting ideas with a suggested yes or no (lib/idea-sort.ts). */
export const SORT_PATH = "/ideas/review/all";
/** The board's filters the review keeps; a link built on the screen carries all of these. */
export const REVIEW_KEPT = ["format", "channel", "topic", "q"] as const;
/** "Not yet" lives in the address, so it is bounded: the newest this many are remembered. */
export const SKIP_MAX = 40;
/** Queue rows shown at once — the page of the list the current idea is on. */
export const QUEUE_SHOW = 25;

const KEY = /^(article|video|social):[A-Za-z0-9_-]{1,64}$/;

/** "<format>:<id>" — the same value the board's boxes carry (actions/ideas-bulk.ts `sel`). */
export const reviewKey = (c: { format: string; row: { id: string } }): string => `${c.format}:${c.row.id}`;
export const isReviewKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);

/** The ideas passed over in this pass, oldest first; anything malformed or repeated is dropped. */
export function parseSkip(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of (raw ?? "").split(",")) {
    if (isReviewKey(part) && !out.includes(part)) out.push(part);
  }
  return out.slice(-SKIP_MAX);
}
export const withSkip = (skip: string[], key: string): string[] => [...skip.filter((k) => k !== key), key].slice(-SKIP_MAX);
export const withoutSkip = (skip: string[], key: string): string[] => skip.filter((k) => k !== key);

/**
 * Where a press moves on to: the next idea after `key` that is still waiting
 * and not passed over; failing that the first such before it; null when
 * nothing is left. `key` itself never counts, whether or not it is in the queue.
 */
export function nextWaiting(queue: string[], key: string, skip: Iterable<string>): string | null {
  const out = new Set(skip);
  const free = (k: string) => k !== key && !out.has(k);
  const i = queue.indexOf(key);
  return queue.slice(i + 1).find(free) ?? queue.slice(0, Math.max(i, 0)).find(free) ?? null;
}

export type QueueItem = { key: string; createdAt: number };

/**
 * The idea the screen shows.
 *  1. `did` still waiting — its action failed, or it was undone: stay on it.
 *  2. `at`, when it is waiting.
 *  3. `at` has left the queue (merged here, decided by someone else): the
 *     first idea not passed over at or after its place — the queue is newest
 *     first, so that is the first one no newer than it (`goneCreatedAt`).
 *  4. The first idea not passed over. Null when there is none.
 */
export function currentKey(queue: QueueItem[], o: { at?: string | null; did?: string | null; skip: string[]; goneCreatedAt?: number | null }): string | null {
  const has = (k: string | null | undefined): k is string => !!k && queue.some((q) => q.key === k);
  if (has(o.did)) return o.did;
  if (has(o.at)) return o.at;
  const out = new Set(o.skip);
  const free = queue.filter((q) => !out.has(q.key));
  if (o.goneCreatedAt != null) {
    const after = free.find((q) => q.createdAt <= o.goneCreatedAt!);
    if (after) return after.key;
  }
  return free[0]?.key ?? null;
}

/** The slice of the queue the list shows: the page of QUEUE_SHOW the current idea is on. */
export function queueWindow(length: number, index: number): { start: number; end: number } {
  const start = index < 0 ? 0 : Math.floor(index / QUEUE_SHOW) * QUEUE_SHOW;
  return { start, end: Math.min(length, start + QUEUE_SHOW) };
}

/** An address on the review screen: the kept filters plus what this link sets. Empty and null values are left out. */
export function reviewHref(kept: Partial<Record<(typeof REVIEW_KEPT)[number], string | undefined>>, over: { at?: string | null; did?: string | null; later?: string | null; skip?: string[] } = {}): string {
  const q = new URLSearchParams();
  for (const k of REVIEW_KEPT) if (kept[k]) q.set(k, kept[k]!);
  if (over.at) q.set("at", over.at);
  if (over.did) q.set("did", over.did);
  if (over.later) q.set("later", over.later);
  if (over.skip?.length) q.set("skip", over.skip.join(","));
  const s = q.toString();
  return s ? `${REVIEW_PATH}?${s}` : REVIEW_PATH;
}

/**
 * A form's `back` when — and only when — it is the review screen's own
 * address, with a message put on it; null for anything else, so an action
 * that takes `back` keeps its own destination by default. Held to this one
 * path: no other site, no other page, no path tricks.
 */
export function reviewReturn(raw: unknown, kind: "ok" | "err", msg: string): string | null {
  if (typeof raw !== "string" || !(raw === REVIEW_PATH || raw.startsWith(`${REVIEW_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://review.local"); } catch { return null; }
  if (u.origin !== "http://review.local" || u.pathname !== REVIEW_PATH) return null;
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  u.searchParams.set(kind, msg.slice(0, 300));
  return u.pathname + u.search;
}

/**
 * Where a refused Draft now lands: the board as the person had it (search, chips, Topic), or the idea's own page, with
 * why. ⚠ Only the board or an idea's page; anything else is the plain board. The layout draws `flashErr`.
 */
export function refusedDraft(raw: unknown, why: string): string {
  const plain = `/ideas?flashErr=${encodeURIComponent(why)}`;
  if (typeof raw !== "string" || !raw.startsWith("/ideas")) return plain;
  let u: URL;
  try { u = new URL(raw, "http://board.local"); } catch { return plain; }
  if (u.origin !== "http://board.local" || !/^\/ideas(\/(article|social)\/[\w-]+)?$/.test(u.pathname)) return plain;
  for (const k of ["ok", "err", "flash", "flashErr"]) u.searchParams.delete(k);
  u.searchParams.set("flashErr", why);
  return u.pathname + u.search;
}
