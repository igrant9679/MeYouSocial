// Production's eight pages other than the board, one screen each (2026-12-11, the owner's "3. Smaller leftovers"):
// Writer's Room, Film Queue, Edit Bay, Calendar, Tasks, Assets, Swipes, Wiki. What each page reads from its address
// and the small decisions it makes, pure, so `npm run eval:production-tabs` can hold them.

import { openOrFirst } from "./research-tabs-view";

const one = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? String(v[0] ?? "") : "");
/** A row id is a cuid: lowercase letters and digits. Anything else opens nothing. */
const asId = (v: unknown): string | null => (/^[a-z0-9]{6,40}$/.test(one(v)) ? one(v) : null);
const query = (parts: Array<[string, string | null | undefined | false]>): string => {
  const q = parts.filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
  return q ? `?${q}` : "";
};

// ── Writer's Room and Film Queue: Everyone's · Mine, a list, the project opened beside it ──

export const MINE_CHIPS = [["all", "Everyone's"], ["mine", "Mine"]] as const;
export type MineChip = (typeof MINE_CHIPS)[number][0];

export type QueueState = { mine: boolean; open: string | null };

export function readQueueState(sp: { mine?: string; open?: string }): QueueState {
  return { mine: one(sp.mine) === "1", open: asId(sp.open) };
}

export function queueHref(path: string, s: { mine?: boolean; open?: string | null }): string {
  return `${path}${query([["mine", s.mine ? "1" : null], ["open", s.open ?? null]])}`;
}

/** The project opened: the one asked for while it is still in this queue, else the first (moved on = gone from here). */
export function queueOpen<T extends { id: string }>(rows: T[], open: string | null): T | null {
  return openOrFirst(rows, open);
}

const DAY = 86_400_000;
/** Due within five days (or overdue) — the old "soon" tag, unchanged. A project with no date is never due soon. */
export function dueSoon(date: Date | null, now: number): boolean {
  return !!date && date.getTime() - now < 5 * DAY;
}

/** Film Queue's day key: the publish date's ISO day, or "Unscheduled". */
export function shootDay(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "Unscheduled";
}

/** A shot is filmed once a file is attached to its asset (E-VID-09). */
export function shotsToFilm(assets: Array<{ url: string | null; uploadKey: string | null }>): number {
  return assets.filter((a) => !(a.url || a.uploadKey)).length;
}

// ── Calendar: one month ──

/** The month shown: `y` and `m` (0–11) when both read as a real month, else this month. Garbage no longer throws. */
export function readMonth(sp: { y?: string; m?: string }, now: Date): { y: number; m: number } {
  const y = Number(one(sp.y));
  const m = Number(one(sp.m));
  const okY = one(sp.y) !== "" && Number.isInteger(y) && y >= 2000 && y <= 2100;
  const okM = one(sp.m) !== "" && Number.isInteger(m) && m >= 0 && m <= 11;
  if (okY && okM) return { y, m };
  if (okM && one(sp.y) === "") return { y: now.getFullYear(), m };
  return { y: now.getFullYear(), m: now.getMonth() };
}

export function monthHref(y: number, m: number, shift: number): string {
  const t = y * 12 + m + shift;
  return `/production/calendar?y=${Math.floor(t / 12)}&m=${t % 12}`; // t ≥ 0: a year reads only from 2000 on
}

// ── Tasks ──

export function readTasksState(sp: { mine?: string; add?: string }): { mine: boolean; add: boolean } {
  return { mine: one(sp.mine) === "1", add: one(sp.add) === "1" };
}

export function tasksHref(s: { mine?: boolean; add?: boolean }): string {
  return `/production/tasks${query([["mine", s.mine ? "1" : null], ["add", s.add ? "1" : null]])}`;
}

/** The add form shows when asked for, or when there is no task at all (an empty board's one thing to do) — editors only. */
export function taskAddOpen(editor: boolean, asked: boolean, total: number): boolean {
  return editor && (asked || total === 0);
}

// ── Assets ──

export const ASSET_CHIPS = [["all", "All"], ["favs", "Favourites"]] as const;
export type AssetChip = (typeof ASSET_CHIPS)[number][0];

export type AssetsState = { q: string; favs: boolean; channelId: string | null; add: boolean };

export function readAssetsState(sp: { q?: string; favs?: string; channelId?: string; add?: string }): AssetsState {
  return { q: one(sp.q).trim().slice(0, 120), favs: one(sp.favs) === "1", channelId: asId(sp.channelId), add: one(sp.add) === "1" };
}

export function assetsHref(s: Partial<AssetsState>): string {
  return `/production/assets${query([["q", s.q || null], ["favs", s.favs ? "1" : null], ["channelId", s.channelId ?? null], ["add", s.add ? "1" : null]])}`;
}

// ── Swipes ──

export const SWIPE_CHIPS = [["all", "All"], ["thumbnail", "Thumbnails"], ["set", "Sets"], ["landing", "Landing pages"]] as const;
export type SwipeChip = (typeof SWIPE_CHIPS)[number][0];
const SWIPE_KEYS = SWIPE_CHIPS.map(([k]) => k) as string[];

export function readSwipesState(sp: { kind?: string; add?: string }): { kind: SwipeChip; add: boolean } {
  const k = one(sp.kind);
  return { kind: SWIPE_KEYS.includes(k) ? (k as SwipeChip) : "all", add: one(sp.add) === "1" };
}

export function swipesHref(s: { kind?: SwipeChip; add?: boolean }): string {
  return `/production/swipes${query([["kind", s.kind && s.kind !== "all" ? s.kind : null], ["add", s.add ? "1" : null]])}`;
}

/** All counts every row; a kind counts its own (a swipe with no kind is in All only). */
export function swipeCounts(rows: Array<{ kind: string | null }>): Record<SwipeChip, number> {
  const c = { all: rows.length, thumbnail: 0, set: 0, landing: 0 } as Record<SwipeChip, number>;
  for (const r of rows) if (r.kind && r.kind in c && r.kind !== "all") c[r.kind as SwipeChip] += 1;
  return c;
}

// ── Wiki ──

export function readWikiState(sp: { channelId?: string }): { channelId: string | null } {
  return { channelId: asId(sp.channelId) };
}

export function wikiHref(channelId: string | null): string {
  return `/production/wiki${query([["channelId", channelId]])}`;
}
