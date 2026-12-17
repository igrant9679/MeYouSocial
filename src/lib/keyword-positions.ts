import { db } from "@/lib/db";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { normQuery } from "@/lib/search-queries";
import type { GscRow } from "@/lib/analytics/gsc";

/**
 * Keywords week by week (2026-12-17, Publisher roadmap step 1b). The 28-day snapshot of what people searched
 * (E-MEA-08) says where a keyword ranks NOW; nothing said whether it was rising or falling. Once a week this keeps
 * each active keyword's Search Console position — the keyword as a search, over the whole site, Monday to Sunday —
 * and never replaces it: `KeywordWeek` is a history.
 *
 * - A week is kept once it is complete in Search Console (its Sunday at least LAG_DAYS ago).
 * - The last WEEKS_KEPT complete weeks are filled in for every active keyword, so a keyword added today has its
 *   history at once; a week with no row for the keyword is kept with a null position ("not seen that week").
 * - Measure lists the biggest movers; a keyword that falls off page one (POSITION_PAGE_ONE) reaches the Inbox —
 *   only when it had MIN_IMPRESSIONS the week before, since a thin keyword's position is noise.
 */

const DAY = 86_400_000;
/** Search Console's figures for a day settle about three days later. */
export const LAG_DAYS = 3;
/** Complete weeks kept filled in. */
export const WEEKS_KEPT = 8;
/** A week's query read is capped; keywords are a few hundred phrases at most. */
export const MAX_WEEK_ROWS = 50_000;
export const POSITION_PAGE_ONE = 10;
export const MIN_IMPRESSIONS = 20;
/** Smallest move worth listing (positions). */
export const MIN_MOVE = 1;
export const MOVERS_SHOWN = 3;

/** Monday 00:00 UTC of the week a moment falls in. */
export function weekStartOf(at: Date): Date {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const back = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(d.getTime() - back * DAY);
}

/** The last `count` weeks complete in Search Console, newest first (each its Monday). */
export function completeWeeks(now: Date, count = WEEKS_KEPT): Date[] {
  // The newest week whose Sunday is at least LAG_DAYS old.
  const lastSettled = new Date(now.getTime() - LAG_DAYS * DAY);
  let monday = weekStartOf(lastSettled);
  if (lastSettled.getTime() < monday.getTime() + 6 * DAY) monday = new Date(monday.getTime() - 7 * DAY);
  return Array.from({ length: count }, (_, i) => new Date(monday.getTime() - i * 7 * DAY));
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** The week's first and last day, as Search Console's dates. */
export const weekDates = (monday: Date) => ({ startDate: ymd(monday), endDate: ymd(new Date(monday.getTime() + 6 * DAY)) });

export type WeekFigure = { position: number | null; clicks: number; impressions: number };

/**
 * Each keyword's figure for a week from Search Console's query rows (dimensions ["query"]): case and spacing
 * variants are one search (`normQuery`), positions impression-weighted. A keyword with no row: null position, 0, 0.
 * Pure, for the sync and its check.
 */
export function pickKeywordWeek(rows: GscRow[], keywords: Array<{ id: string; phrase: string }>): Map<string, WeekFigure> {
  const byQuery = new Map<string, WeekFigure & { w: number }>();
  for (const r of rows) {
    const q = normQuery(r.keys?.[0] ?? "");
    if (!q) continue;
    const cur = byQuery.get(q) ?? { position: null, clicks: 0, impressions: 0, w: 0 };
    const imp = r.impressions ?? 0;
    cur.clicks += r.clicks ?? 0;
    cur.impressions += imp;
    if (typeof r.position === "number" && imp > 0) {
      cur.position = ((cur.position ?? 0) * cur.w + r.position * imp) / (cur.w + imp);
      cur.w += imp;
    }
    byQuery.set(q, cur);
  }
  const out = new Map<string, WeekFigure>();
  for (const k of keywords) {
    const f = byQuery.get(normQuery(k.phrase));
    out.set(k.id, f ? { position: f.position == null ? null : Math.round(f.position * 10) / 10, clicks: f.clicks, impressions: f.impressions } : { position: null, clicks: 0, impressions: 0 });
  }
  return out;
}

/**
 * Fill in the complete weeks the active keywords are missing — one Search Console read per week missing anything,
 * at most WEEKS_KEPT a run. Steady state: one read a week. Called by the analytics sync's Search Console pass.
 */
export async function syncKeywordWeeks(
  workspaceId: string,
  fetchRows: (startDate: string, endDate: string) => Promise<GscRow[]>,
  now = new Date(),
): Promise<{ weeksRead: number; rows: number }> {
  const keywords = await db.keyword.findMany({ where: { workspaceId, status: "active" }, select: { id: true, phrase: true }, take: 2000 });
  if (!keywords.length) return { weeksRead: 0, rows: 0 };
  const weeks = completeWeeks(now);
  const have = await db.keywordWeek.findMany({
    where: { workspaceId, weekStart: { in: weeks } },
    select: { keywordId: true, weekStart: true },
  });
  const seen = new Set(have.map((h) => `${h.keywordId}|${h.weekStart.getTime()}`));
  let weeksRead = 0;
  let rows = 0;
  for (const monday of weeks) {
    const missing = keywords.filter((k) => !seen.has(`${k.id}|${monday.getTime()}`));
    if (!missing.length) continue;
    const { startDate, endDate } = weekDates(monday);
    const figures = pickKeywordWeek(await fetchRows(startDate, endDate), missing);
    weeksRead++;
    const res = await db.keywordWeek.createMany({
      data: missing.map((k) => ({ workspaceId, keywordId: k.id, weekStart: monday, ...figures.get(k.id)! })),
      skipDuplicates: true,
    });
    rows += res.count;
  }
  return { weeksRead, rows };
}

export type WeekPoint = { weekStart: Date; position: number | null; clicks: number; impressions: number };
export type Mover = {
  keywordId: string; phrase: string; week: Date;
  before: number | null; after: number | null;
  /** Positions gained (positive) or lost (negative); null when one side wasn't seen. */
  change: number | null;
  impressionsBefore: number; impressionsAfter: number;
};

/**
 * The latest complete week against the one before, per keyword (pure): who rose and fell the most, and who fell off
 * page one — on it the week before with enough impressions to mean it, and below it (or not seen) now.
 */
export function movers(
  history: Array<{ keywordId: string; phrase: string; weeks: WeekPoint[] }>,
  latest: Date,
): { up: Mover[]; down: Mover[]; fellOff: Mover[] } {
  const prevWeek = latest.getTime() - 7 * DAY;
  const all: Mover[] = [];
  for (const h of history) {
    const now = h.weeks.find((w) => w.weekStart.getTime() === latest.getTime());
    const before = h.weeks.find((w) => w.weekStart.getTime() === prevWeek);
    if (!now || !before) continue;
    all.push({
      keywordId: h.keywordId, phrase: h.phrase, week: latest,
      before: before.position, after: now.position,
      change: before.position != null && now.position != null ? Math.round((before.position - now.position) * 10) / 10 : null,
      impressionsBefore: before.impressions, impressionsAfter: now.impressions,
    });
  }
  const fellOff = all
    .filter((m) => m.before != null && m.before <= POSITION_PAGE_ONE && m.impressionsBefore >= MIN_IMPRESSIONS && (m.after == null || m.after > POSITION_PAGE_ONE))
    .sort((a, b) => b.impressionsBefore - a.impressionsBefore);
  const fell = new Set(fellOff.map((m) => m.keywordId));
  const moved = all.filter((m) => m.change != null && Math.abs(m.change) >= MIN_MOVE);
  return {
    up: moved.filter((m) => m.change! > 0).sort((a, b) => b.change! - a.change!).slice(0, MOVERS_SHOWN),
    // One that fell off page one is listed there, not twice.
    down: moved.filter((m) => m.change! < 0 && !fell.has(m.keywordId)).sort((a, b) => a.change! - b.change!).slice(0, MOVERS_SHOWN),
    fellOff,
  };
}

/** Each active keyword's kept weeks, newest week first, and the newest complete week kept. */
export async function keywordHistory(workspaceId: string, weeks = WEEKS_KEPT) {
  const rows = await db.keywordWeek.findMany({
    where: { workspaceId, keyword: { status: "active" } },
    orderBy: { weekStart: "desc" },
    take: 20_000,
    select: { keywordId: true, weekStart: true, position: true, clicks: true, impressions: true, keyword: { select: { phrase: true } } },
  });
  const latest = rows[0]?.weekStart ?? null;
  const cutoff = latest ? latest.getTime() - (weeks - 1) * 7 * DAY : 0;
  const by = new Map<string, { keywordId: string; phrase: string; weeks: WeekPoint[] }>();
  for (const r of rows) {
    if (r.weekStart.getTime() < cutoff) continue;
    const cur = by.get(r.keywordId) ?? { keywordId: r.keywordId, phrase: r.keyword.phrase, weeks: [] };
    cur.weeks.push({ weekStart: r.weekStart, position: r.position, clicks: r.clicks, impressions: r.impressions });
    by.set(r.keywordId, cur);
  }
  return { latest, history: [...by.values()] };
}

/** The movers for Measure and the Inbox, or null before two weeks are kept. */
export async function keywordMovers(workspaceId: string) {
  const { latest, history } = await keywordHistory(workspaceId, 2);
  if (!latest) return null;
  const m = movers(history, latest);
  const compared = history.some((h) => h.weeks.length >= 2);
  return compared ? { latest, ...m } : null;
}

/** "8.2 → 12.5" — a position pair as a person reads it; "not seen" for a week Search Console had no row. */
export const posText = (p: number | null) => (p == null ? "not seen" : p.toFixed(1));

const weekDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * The Keywords table's Week cell (pure): the latest kept week's position, the change from the week before ("▲ 2.0"
 * = two places higher in Google), and every kept week for the hover. Null when the phrase has no row for the latest
 * kept week (added since, or the site isn't read).
 */
export function weekLine(weeks: WeekPoint[], latest: Date | null): { now: string; change: string | null; title: string } | null {
  if (!latest) return null;
  const sorted = [...weeks].sort((a, b) => b.weekStart.getTime() - a.weekStart.getTime());
  const cur = sorted.find((w) => w.weekStart.getTime() === latest.getTime());
  if (!cur) return null;
  const prev = sorted.find((w) => w.weekStart.getTime() === latest.getTime() - 7 * DAY);
  const d = cur.position != null && prev?.position != null ? Math.round((prev.position - cur.position) * 10) / 10 : null;
  return {
    now: cur.position == null ? "not seen" : `#${cur.position.toFixed(1)}`,
    change: d == null || d === 0 ? null : d > 0 ? `▲ ${d.toFixed(1)}` : `▼ ${Math.abs(d).toFixed(1)}`,
    title: `Week by week, from Search Console (a lower number is higher in Google): ${sorted.map((w) => `${weekDay(w.weekStart)} ${posText(w.position)}`).join(" · ")}`,
  };
}

// ── Volumes, once a month by themselves ─────────────────────────────────────────

export const VOLUMES_AUTO_KEY = "keywords:volumes_auto_at";
export const VOLUME_DAYS = 30;
/** After a failed automatic refresh, try again this much later — not every sync (each call is billed by the vendor). */
export const VOLUME_RETRY_DAYS = 3;

/** Whether the monthly refresh is due: some active keyword's volume is older than a month (or never fetched). Pure. */
export function volumesDue(input: { lastAuto: { at: Date; ok: boolean } | null; oldestVolumeAt: Date | null; anyUnfetched: boolean }, now: Date): boolean {
  const stale = input.anyUnfetched || (input.oldestVolumeAt != null && now.getTime() - input.oldestVolumeAt.getTime() >= VOLUME_DAYS * DAY);
  if (!stale) return false;
  if (!input.lastAuto) return true;
  const wait = (input.lastAuto.ok ? VOLUME_DAYS : VOLUME_RETRY_DAYS) * DAY;
  return now.getTime() - input.lastAuto.at.getTime() >= wait;
}

/**
 * Refresh the keyword volumes when a month has passed — only for a workspace with a keyword-data provider and active
 * keywords. Each refresh is one paid call to the workspace's own vendor, so an attempt is recorded either way.
 */
export async function refreshVolumesMonthly(workspaceId: string, now = new Date()): Promise<"refreshed" | "failed" | "not-due" | "no-provider"> {
  const [oldest, unfetched] = await Promise.all([
    db.keyword.findFirst({ where: { workspaceId, status: "active", volumeAt: { not: null } }, orderBy: { volumeAt: "asc" }, select: { volumeAt: true } }),
    db.keyword.count({ where: { workspaceId, status: "active", volumeAt: null } }),
  ]);
  if (!oldest && !unfetched) return "not-due";
  let lastAuto: { at: Date; ok: boolean } | null = null;
  try {
    const raw = await getSetting(VOLUMES_AUTO_KEY, workspaceId);
    const v = raw ? (JSON.parse(raw) as { at: string; ok: boolean }) : null;
    lastAuto = v ? { at: new Date(v.at), ok: !!v.ok } : null;
  } catch {
    lastAuto = null;
  }
  if (!volumesDue({ lastAuto, oldestVolumeAt: oldest?.volumeAt ?? null, anyUnfetched: unfetched > 0 }, now)) return "not-due";
  const { syncKeywordVolumes } = await import("@/lib/keyword-volumes");
  const out = await syncKeywordVolumes(workspaceId);
  if (!out.ok && out.reason === "no_provider") return "no-provider";
  if (!out.ok && out.reason === "nothing_to_fetch") return "not-due";
  await setWorkspaceSetting(workspaceId, VOLUMES_AUTO_KEY, JSON.stringify({ at: now.toISOString(), ok: out.ok }));
  return out.ok ? "refreshed" : "failed";
}
