/**
 * The Competitors table's own logic (2026-12-05, the "Competitors" mock-up; the
 * owner's "proceed on all the way thru"): which uploads a figure is measured
 * over, the order, the filter, and the one address a form may come back to.
 *
 * Pure on purpose: no database and no server import, so
 * scripts/competitors-eval.mts can pin it and the page stays a loader plus
 * markup. ⚠ Nothing here invents a figure. A measure with nothing read behind
 * it is `null`, and the page prints a dash with the reason.
 */

export const competitorsPath = (channelId: string) => `/channels/${channelId}/competitors`;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const SORTS = ["outliers", "subs", "name"] as const;
export type Sort = (typeof SORTS)[number];
export const isSort = (s: string | null | undefined): s is Sort => !!s && (SORTS as readonly string[]).includes(s);

/** The window "Outliers" counts over, in days. */
export const OUTLIER_DAYS = 30;
/** A video at this many times its channel's own average, or more, is an outlier (the app-wide line). */
export const OUTLIER_MIN_SCORE = 2;

/** One upload as Intel last read it. Times are ms; null = not known (views too: never a zero). */
export type ReadVideo = {
  views: number | null;
  outlierScore: number | null;
  publishedAt: number | null;
  measuredAt: number | null;
};

export type Measures = {
  /** How many uploads of the channel's last read have a view count; 0 = none. */
  base: number;
  /** Mean views over those uploads. Null when there are none. */
  avgViews: number | null;
  /** Outliers among the read uploads published in the last OUTLIER_DAYS. Null with none read. */
  outliers: number | null;
  /** How many read uploads were published in that window (what `outliers` is a count out of). */
  recent: number;
  /** The newest read upload's publish time. Null with none read, or none dated. */
  lastUpload: number | null;
  /** When that last read happened. Null when the rows carry no time (read before reads were stamped). */
  readAt: number | null;
};

/**
 * What the table shows for one channel, from the uploads Intel holds for it.
 *
 * A read re-measures the channel's latest uploads and stamps them all with ONE
 * `measuredAt`, so "the last read" is the rows sharing the newest stamp: the
 * average is over those and never mixes in an upload last looked at months
 * ago. Outliers count every read upload published in the window, because an
 * upload read three weeks ago is still one of the last 30 days' uploads.
 */
export function measure(videos: readonly ReadVideo[], now: number, minViews: number): Measures {
  if (!videos.length) return { base: 0, avgViews: null, outliers: null, recent: 0, lastUpload: null, readAt: null };
  const newest = videos.reduce((m, v) => Math.max(m, v.measuredAt ?? 0), 0);
  const last = videos.filter((v): v is ReadVideo & { views: number } => (v.measuredAt ?? 0) === newest && v.views != null);
  const from = now - OUTLIER_DAYS * 86_400_000;
  const recent = videos.filter((v) => v.publishedAt != null && v.publishedAt >= from && v.publishedAt <= now);
  const dated = videos.map((v) => v.publishedAt).filter((t): t is number => t != null);
  return {
    base: last.length,
    avgViews: last.length ? Math.round(last.reduce((a, v) => a + v.views, 0) / last.length) : null,
    outliers: recent.filter((v) => isOutlier(v, minViews)).length,
    recent: recent.length,
    lastUpload: dated.length ? Math.max(...dated) : null,
    readAt: newest > 0 ? newest : null,
  };
}

export const isOutlier = (v: Pick<ReadVideo, "views" | "outlierScore">, minViews: number) =>
  v.outlierScore != null && v.outlierScore >= OUTLIER_MIN_SCORE && v.views != null && v.views >= minViews;

/** What the order and the filter need to know about a row. */
export type Listed = {
  id: string;
  name: string;
  handle: string | null;
  /** Null = never read. */
  subs: number | null;
  /** Null = no upload read. */
  outliers: number | null;
};

const byName = (a: Listed, b: Listed) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Bigger first; a row with no figure goes after every row that has one. */
const desc = (a: number | null, b: number | null) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : b - a);

export function sortRows<T extends Listed>(rows: readonly T[], sort: Sort): T[] {
  const out = [...rows];
  if (sort === "name") return out.sort(byName);
  if (sort === "subs") return out.sort((a, b) => desc(a.subs, b.subs) || byName(a, b));
  return out.sort((a, b) => desc(a.outliers, b.outliers) || desc(a.subs, b.subs) || byName(a, b));
}

/** The filter's words, lower-cased; a leading @ is dropped so "@acme" finds the handle and the name. */
export function filterWords(f: string | null | undefined): string[] {
  return (f ?? "").toLowerCase().split(/\s+/).map((w) => w.replace(/^@+/, "")).filter(Boolean).slice(0, 8);
}

/** Every word must be in the channel's name or handle. */
export function filterRows<T extends Pick<Listed, "name" | "handle">>(rows: readonly T[], f: string | null | undefined): T[] {
  const words = filterWords(f);
  if (!words.length) return [...rows];
  return rows.filter((r) => {
    const hay = `${r.name} ${r.handle ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * The Topics a channel's read uploads matched, most uploads first (ties keep
 * the order they were first seen in). `ids` is one entry per upload: the
 * matched Topic's id, or null.
 */
export function topTopics(ids: readonly (string | null | undefined)[]): { id: string; count: number }[] {
  const tally = new Map<string, number>();
  for (const id of ids) if (id) tally.set(id, (tally.get(id) ?? 0) + 1);
  return [...tally].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count);
}

/** A YouTube channel id or a stored reference, as the address may carry one. */
export const isChannelRef = (s: string | null | undefined): s is string => !!s && /^[A-Za-z0-9_-]{4,64}$/.test(s);

/** What the page keeps in its address. `q` = the YouTube search, `f` = the list filter, `again` = a channel just removed. */
export const VIEW_KEYS = ["q", "f", "sort", "again"] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];
export type CompetitorsView = Partial<Record<ViewKey, string | null | undefined>>;

export function competitorsHref(channelId: string, view: CompetitorsView, over: CompetitorsView = {}): string {
  const q = new URLSearchParams();
  for (const k of VIEW_KEYS) {
    const v = (k in over ? over[k] : view[k]) ?? "";
    const value = String(v).trim();
    if (!value || (k === "sort" && value === SORTS[0])) continue;
    q.set(k, value);
  }
  const qs = q.toString();
  return qs ? `${competitorsPath(channelId)}?${qs}` : competitorsPath(channelId);
}

/**
 * Where a Competitors form goes back to, with its message: the address the
 * form was sent from, honoured ONLY when it is this channel's Competitors page
 * (one path, parsed, no other origin). Anything else is null, and the action
 * falls back to the bare page. `extra` sets or (with null) removes a field.
 */
export function competitorsReturn(
  raw: unknown,
  channelId: string,
  kind: "flash" | "flashErr",
  msg: string,
  extra: Partial<Record<ViewKey, string | null>> = {},
): string | null {
  if (!ID.test(channelId)) return null;
  const path = competitorsPath(channelId);
  if (typeof raw !== "string" || !(raw === path || raw.startsWith(`${path}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://competitors.local"); } catch { return null; }
  if (u.origin !== "http://competitors.local" || u.pathname !== path) return null;
  u.searchParams.delete("flash");
  u.searchParams.delete("flashErr");
  u.searchParams.delete("again");
  for (const [k, v] of Object.entries(extra)) {
    if (v == null || v === "") u.searchParams.delete(k);
    else u.searchParams.set(k, v);
  }
  u.searchParams.set(kind, msg.slice(0, 300));
  return u.pathname + u.search;
}
