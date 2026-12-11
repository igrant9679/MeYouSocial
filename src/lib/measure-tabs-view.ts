// Measure's tabs, one screen each (2026-12-11, the owner's "2. Measures … all the way through without needing
// intervention from me"): Reports, Insights, Article analytics, Article report, Social performance, YouTube audit,
// Site audit, By Topic. PURE — what each screen shows and which controls a row keeps, decided here and checked by
// `npm run eval:measure-tabs` (MEASURE_TABS_MODULE points the checks at a mutated copy). A redesign moves
// functions: every control is the old page's, under the old page's conditions.
//
// ⚠ The range is NOT in these addresses: Measure keeps it in a cookie (`measureRange`), so a chip keeps the range
// without carrying it. The view is only what this page adds — a chip, an opened row, a page of a list.

import { pickOpen, withMessage } from "./research-tabs-view";
export { pickOpen, withMessage };

const CUID = /^[a-z0-9]{8,40}$/i;
const one = (v: string | string[] | undefined): string => String(Array.isArray(v) ? v[0] ?? "" : v ?? "").trim();
const plural = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;

function query(pairs: Array<[string, string | number | null | undefined | false]>): string {
  const q = new URLSearchParams();
  for (const [k, v] of pairs) if (v !== null && v !== undefined && v !== false && v !== "") q.set(k, String(v));
  return q.toString();
}
const at = (path: string, qs: string) => (qs ? `${path}?${qs}` : path);

// ─── Reports ────────────────────────────────────────────────────────────────

export const REPORT_CHIPS = [["all", "All"], ["stock", "Stock"], ["custom", "Your own"]] as const;
export type ReportChip = (typeof REPORT_CHIPS)[number][0];
const REPORT_KEYS = REPORT_CHIPS.map(([k]) => k) as string[];

export function readReportsState(sp: { only?: string; add?: string }): { only: ReportChip; add: boolean } {
  const only = one(sp.only);
  return { only: (REPORT_KEYS.includes(only) ? only : "all") as ReportChip, add: one(sp.add) === "1" };
}

export function reportsHref(v: { only?: ReportChip; add?: boolean }): string {
  return at("/reports", query([["only", v.only && v.only !== "all" ? v.only : null], ["add", v.add ? "1" : null]]));
}

export function reportCounts(list: Array<{ isCustom: boolean }>): Record<ReportChip, number> {
  const custom = list.filter((r) => r.isCustom).length;
  return { all: list.length, stock: list.length - custom, custom };
}

export function reportShown(isCustom: boolean, only: ReportChip): boolean {
  return only === "all" || (only === "custom" ? isCustom : !isCustom);
}

/** The new-report form opens when asked for — editors only (the old dashed tile was theirs). */
export function reportAddOpen(editor: boolean, add: boolean): boolean {
  return editor && add;
}

export function reportsSentence(stock: number, custom: number): string {
  const own = custom > 0 ? ` and ${plural(custom, "report")} of your own` : "";
  return `${plural(stock, "stock report")}${own} — each customizable block by block. A blank is not measured, never zero.`;
}

// ─── Insights ───────────────────────────────────────────────────────────────

export const INSIGHT_SECTIONS = [
  ["recommendations", "Recommendations"],
  ["pipeline", "Pipeline"],
  ["momentum", "Momentum"],
  ["topics", "Topics"],
  ["distribution", "Distribution & AI"],
  ["search", "Search & traffic"],
  ["social", "Social"],
] as const;
export type InsightSection = (typeof INSIGHT_SECTIONS)[number][0];
const INSIGHT_KEYS = INSIGHT_SECTIONS.map(([k]) => k) as string[];

export function readInsightsState(sp: { show?: string; open?: string }): { show: InsightSection | null; open: string | null } {
  const show = one(sp.show);
  const open = one(sp.open);
  return { show: INSIGHT_KEYS.includes(show) ? (show as InsightSection) : null, open: CUID.test(open) ? open : null };
}

/** The section shown: the one asked for; else Recommendations while any is open, else Pipeline. */
export function insightsShow(asked: InsightSection | null, openRecs: number): InsightSection {
  return asked ?? (openRecs > 0 ? "recommendations" : "pipeline");
}

export function insightsHref(v: { show?: InsightSection | null; open?: string | null }): string {
  return at("/insights", query([["show", v.show ?? null], ["open", v.open ?? null]]));
}

/** The opened recommendation's buttons — the old card's, under its conditions (editors only). */
export function recControls(v: { editor: boolean; status: string; actionKey: string | null }): Array<"apply" | "accept" | "snooze" | "dismiss"> {
  if (!v.editor) return [];
  const out: Array<"apply" | "accept" | "snooze" | "dismiss"> = [];
  if (v.actionKey && v.status !== "applied") out.push("apply");
  if (v.status === "open") out.push("accept");
  out.push("snooze", "dismiss");
  return out;
}

/** The opened recommendation: the one asked for, else the first — deciding one opens the next. */
export function openRec<T extends { id: string }>(recs: T[], open: string | null): T | null {
  return pickOpen(recs, open) ?? recs[0] ?? null;
}

// ─── Article analytics ──────────────────────────────────────────────────────

export const ANALYTICS_PATH = "/blog/analytics";
export const ANALYTICS_CHIPS = [
  ["all", "All"],
  ["slipping", "Below 10th"],
  ["top", "Most clicks"],
  ["protected", "Protected"],
  ["unrecorded", "No numbers yet"],
] as const;
export type AnalyticsChip = (typeof ANALYTICS_CHIPS)[number][0];
const ANALYTICS_KEYS = ANALYTICS_CHIPS.map(([k]) => k) as string[];

export type AnalyticsRow = { id: string; position: number | null; clicks: number | null; isProtected: boolean; recorded: boolean };

export function readAnalyticsState(sp: { only?: string; open?: string }): { only: AnalyticsChip; open: string | null } {
  const only = one(sp.only);
  const open = one(sp.open);
  return { only: (ANALYTICS_KEYS.includes(only) ? only : "all") as AnalyticsChip, open: CUID.test(open) ? open : null };
}

export function analyticsHref(v: { only?: AnalyticsChip; open?: string | null }): string {
  return at(ANALYTICS_PATH, query([["only", v.only && v.only !== "all" ? v.only : null], ["open", v.open ?? null]]));
}

/** Where a Save or Protect returns: this page's chip and row, nothing else; anything else → the bare page. */
export function analyticsReturn(raw: string | null | undefined): string {
  const [path, qs = ""] = String(raw ?? "").split("#")[0].split("?");
  if (path !== ANALYTICS_PATH) return ANALYTICS_PATH;
  return analyticsHref(readAnalyticsState(Object.fromEntries(new URLSearchParams(qs))));
}

/**
 * A chip's rows, in its order. Below 10th = a recorded position worse than 10, worst first (the old "Refresh
 * candidates", which showed five); Most clicks = recorded rows by clicks (the old "Top performers", five) — a row
 * with no clicks figure sorts last, never as a zero above a measured one.
 */
export function analyticsRows<T extends AnalyticsRow>(rows: T[], only: AnalyticsChip): T[] {
  switch (only) {
    case "slipping": return rows.filter((r) => r.recorded && (r.position ?? 0) > 10).sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
    case "top": return rows.filter((r) => r.recorded).sort((a, b) => (b.clicks ?? -1) - (a.clicks ?? -1));
    case "protected": return rows.filter((r) => r.isProtected);
    case "unrecorded": return rows.filter((r) => !r.recorded);
    default: return rows;
  }
}

export function analyticsCounts(rows: AnalyticsRow[]): Record<AnalyticsChip, number> {
  const out = {} as Record<AnalyticsChip, number>;
  for (const [k] of ANALYTICS_CHIPS) out[k] = analyticsRows(rows, k).length;
  return out;
}

// ─── Social performance ─────────────────────────────────────────────────────

export const PERF_PATH = "/social/performance";
export const PERF_CHIPS = [
  ["all", "All"],
  ["posted", "Posted"],
  ["partial", "Partly sent"],
  ["failed", "Failed"],
  ["publishing", "Sending"],
] as const;
export type PerfChip = (typeof PERF_CHIPS)[number][0];
const PERF_KEYS = PERF_CHIPS.map(([k]) => k) as string[];
/** The statuses the history lists — the old page's `where`. */
export const PERF_STATUSES = ["posted", "partial", "failed", "publishing"] as const;

export function readPerfState(sp: { only?: string; open?: string; page?: string }): { only: PerfChip; open: string | null; page: number } {
  const only = one(sp.only);
  const open = one(sp.open);
  const page = Math.max(1, Math.min(10_000, parseInt(one(sp.page) || "1", 10) || 1));
  return { only: (PERF_KEYS.includes(only) ? only : "all") as PerfChip, open: CUID.test(open) ? open : null, page };
}

export function perfHref(v: { only?: PerfChip; open?: string | null; page?: number }): string {
  return at(PERF_PATH, query([["only", v.only && v.only !== "all" ? v.only : null], ["page", v.page && v.page > 1 ? v.page : null], ["open", v.open ?? null]]));
}

/** The statuses a chip asks the database for. */
export function perfStatuses(only: PerfChip): string[] {
  return only === "all" ? [...PERF_STATUSES] : [only];
}

/** Pull engagement — the head's one filled button: editors, once something has gone out. */
export function perfPull(editor: boolean, sent: number): boolean {
  return editor && sent > 0;
}

// ─── YouTube audit ──────────────────────────────────────────────────────────

export const YT_SECTIONS = [["fix", "What needs work"], ["keep", "What to keep doing"], ["videos", "Videos"]] as const;
export type YtSection = (typeof YT_SECTIONS)[number][0];
const YT_KEYS = YT_SECTIONS.map(([k]) => k) as string[];

export function readYoutubeState(sp: { show?: string }): YtSection | null {
  const s = one(sp.show);
  return YT_KEYS.includes(s) ? (s as YtSection) : null;
}

/** The section shown: the one asked for; else What needs work when it has anything, else What to keep doing when it has, else Videos. */
export function youtubeShow(asked: YtSection | null, n: { fix: number; keep: number }): YtSection {
  if (asked) return asked;
  if (n.fix > 0) return "fix";
  if (n.keep > 0) return "keep";
  return "videos";
}

/** `days` is the audit's window (an old `?days=` link still wins over the range); kept on every chip. */
export function youtubeHref(v: { show?: YtSection | null; days?: number | null }): string {
  return at("/youtube", query([["days", v.days ?? null], ["show", v.show ?? null]]));
}

// ─── Site audit ─────────────────────────────────────────────────────────────

export const SITE_SECTIONS = [["found", "What it found"], ["pages", "Pages"], ["site", "The site as a whole"], ["speed", "Page speed"], ["history", "Earlier audits"]] as const;
export type SiteSection = (typeof SITE_SECTIONS)[number][0];
const SITE_KEYS = SITE_SECTIONS.map(([k]) => k) as string[];
const CODE = /^[a-z][a-z0-9_-]{1,60}$/;

export function readSiteState(sp: { show?: string; open?: string; audit?: string }): { show: SiteSection; open: string | null; audit: string | null } {
  const show = one(sp.show);
  const open = one(sp.open);
  const audit = one(sp.audit);
  return { show: (SITE_KEYS.includes(show) ? show : "found") as SiteSection, open: CODE.test(open) ? open : null, audit: CUID.test(audit) ? audit : null };
}

export function siteHref(v: { show?: SiteSection; open?: string | null; audit?: string | null }): string {
  return at("/measure/site-audit", query([["audit", v.audit ?? null], ["show", v.show && v.show !== "found" ? v.show : null], ["open", v.open ?? null]]));
}

/** The finding opened: the code asked for when this audit found it, else the first (the most severe). */
export function siteOpen(codes: string[], open: string | null): string | null {
  return open && codes.includes(open) ? open : codes[0] ?? null;
}

/** Which sections have a chip: Earlier audits only with more than one finished audit (the old section's condition). */
export function siteSections(finished: number): SiteSection[] {
  return SITE_SECTIONS.map(([k]) => k).filter((k) => k !== "history" || finished > 1);
}

// ─── By Topic ───────────────────────────────────────────────────────────────

export const TOPIC_MEASURE_CHIPS = [["all", "All"], ["active", "Active"], ["archived", "Archived"]] as const;
export type TopicMeasureChip = (typeof TOPIC_MEASURE_CHIPS)[number][0];
const TM_KEYS = TOPIC_MEASURE_CHIPS.map(([k]) => k) as string[];

export function readTopicMeasureState(sp: { only?: string }): TopicMeasureChip {
  const o = one(sp.only);
  return (TM_KEYS.includes(o) ? o : "all") as TopicMeasureChip;
}

export function topicMeasureHref(only: TopicMeasureChip): string {
  return at("/measure/topics", query([["only", only !== "all" ? only : null]]));
}

export function topicMeasureShown(status: string, only: TopicMeasureChip): boolean {
  return only === "all" || (only === "active" ? status === "active" : status !== "active");
}

