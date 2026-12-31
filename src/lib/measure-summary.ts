/**
 * Measure's Summary as one screen (2026-12-06, the "Measure" mock-up, the owner's "Build Measure").
 *
 * `/measure` opens on six figures that pick the chart (search impressions, search clicks, key events, social
 * engagement, video views), a chart of the picked figure over time with letters for what happened,
 * one table of what worked and what is slipping with a next step per row, and beside them the
 * goals, each channel, and the notes on the chart.
 *
 * This file is pure — no database, no actions — so `scripts/measure-summary-eval.mts` checks it
 * without a server. It owns:
 *   - the view, which is the address (`parseView`, `measureHref`): the picked figure (`show`), the
 *     table's chip (`only`), a row whose "More like this" is open (`more`), the goals form
 *     (`goals=change`), and the idea just made (`made`);
 *   - the way back for actions (`measureReturn`): `back` only when it is exactly this page;
 *   - the words: the range line, change chips, figure sources, bar labels, goal lines, channels;
 *   - the chart's buckets (`chartPlan`, `bucketSpans`, `seriesEnd`) and its bars (`barsFor`);
 *   - the table's rows (`buildRows`), chips (`chipCounts`, `filterRows`) and the reason an idea
 *     carries (`moreLikeAngle`).
 *
 * ⚠ The screen owns no data. Every number comes from the collectors the Measure tabs already use
 * (`channelOverview`, `decayingPosts`, the snapshot tables, the stored YouTube audit), and every
 * write is an existing action's (refresh ideas, goals, notes) or makes an idea a person titled.
 * ⚠ A dash is never a zero. An unmeasured figure, bar or row says so and why; a measured zero is 0.
 */

import type { MarkKind, PlacedMark } from "@/lib/chart-marks";
import type { GoalMetric, GoalPeriod, PaceStatus } from "@/lib/goals";

export const MEASURE_PATH = "/measure";
const DAY = 86_400_000;

// ── Figures ────────────────────────────────────────────────────────────────────

// keyEvents (2026-12-17, roadmap step 1a): GA4's key events in the visits that began on an article.
// followers (2026-12-28): a level, so it is set against the period's start, never the period before.
export type MetricKey = "impressions" | "clicks" | "keyEvents" | "engagement" | "followers" | "views";
export const METRIC_KEYS: MetricKey[] = ["impressions", "clicks", "keyEvents", "engagement", "followers", "views"];
export const DEFAULT_METRIC: MetricKey = "clicks";

export const METRICS: Record<MetricKey, { label: string; noun: string; one: string; source: string }> = {
  impressions: { label: "Search impressions", noun: "impressions", one: "impression", source: "Search Console" },
  clicks: { label: "Search clicks", noun: "clicks", one: "click", source: "Search Console" },
  keyEvents: { label: "Key events", noun: "key events", one: "key event", source: "GA4, visits that began on an article" },
  engagement: { label: "Social engagement", noun: "engagements", one: "engagement", source: "the networks" },
  followers: { label: "Followers", noun: "followers", one: "follower", source: "the networks, since the period began" },
  views: { label: "Video views", noun: "views", one: "view", source: "YouTube Analytics" },
};

export const isMetric = (v: unknown): v is MetricKey => typeof v === "string" && (METRIC_KEYS as string[]).includes(v);

export type RowFilter = "all" | "article" | "social" | "video" | "slipping";
export const ROW_FILTERS: Array<{ key: RowFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "article", label: "Articles" },
  { key: "social", label: "Social" },
  { key: "video", label: "Video" },
  { key: "slipping", label: "Slipping" },
];
export const isFilter = (v: unknown): v is RowFilter => typeof v === "string" && ROW_FILTERS.some((f) => f.key === v);

/** "1,930" — one number style for the page. */
export const fmt = (n: number) => Math.round(n).toLocaleString("en-GB");
/** "1 click" / "412 clicks". */
export const amount = (n: number, one: string, many: string) => `${fmt(n)} ${Math.round(n) === 1 ? one : many}`;

export type Tone = "up" | "down" | "flat";
/** A change smaller than this many percent is shown in grey, not green or red. */
export const SMALL_CHANGE_PCT = 5;
/** From this many times the figure before, a rise is said as a multiple. */
export const MULTIPLE_FROM = 10;
export type Chip = { text: string; tone: Tone };

/**
 * A figure against the period before: "▲ 14%", "▼ 6%", "No change". Unmeasured now is "Not
 * measured"; unmeasured before is "No earlier figure" — never a percentage against a dash. Ten times
 * the figure before or more is said as a multiple ("▲ 210×", not "▲ 20,933%"): true, and readable.
 */
export function changeChip(value: number | null, previous: number | null): Chip {
  if (value === null) return { text: "Not measured", tone: "flat" };
  if (previous === null) return { text: "No earlier figure", tone: "flat" };
  if (previous === 0) return value === 0 ? { text: "No change", tone: "flat" } : { text: "▲ from 0", tone: "up" };
  if (value / previous >= MULTIPLE_FROM) return { text: `▲ ${fmt(value / previous)}×`, tone: "up" };
  const pct = Math.round(((value - previous) / previous) * 100);
  if (pct === 0) return { text: "No change", tone: "flat" };
  // Under 5% either way is said but not coloured: it is not news.
  const tone: Tone = Math.abs(pct) < SMALL_CHANGE_PCT ? "flat" : pct > 0 ? "up" : "down";
  return pct > 0 ? { text: `▲ ${fmt(pct)}%`, tone } : { text: `▼ ${fmt(-pct)}%`, tone };
}

/**
 * One item against the median item of its format in the same period: "2.1× median". For social
 * posts and videos, whose numbers have no "before" (a post's engagement is a lifetime count;
 * YouTube gives each video's views for the window only). When the median one earned nothing there
 * is no ratio to give, and the chip says so ("Median post: 0") — never a bare dash.
 */
export function ratioChip(value: number | null, median: number | null, noun = "item"): Chip {
  if (value === null) return { text: "Not measured", tone: "flat" };
  if (median === null) return { text: "—", tone: "flat" };
  if (median <= 0) return { text: `Median ${noun}: 0`, tone: "flat" };
  const r = value / median;
  const text = r >= 10 ? `${fmt(r)}× median` : `${(Math.round(r * 10) / 10).toFixed(1)}× median`;
  return { text, tone: r >= 1.5 ? "up" : r <= 0.5 ? "down" : "flat" };
}

/** The middle value of the measured ones; null when none is measured. */
export function median(values: Array<number | null>): number | null {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** `chip` when the change isn't against the period before; `source` when a measured figure needs more than its usual line. */
export type FigureInput = { value: number | null; previous: number | null; note: string | null; chip?: Chip; source?: string };
export type Figure = { key: MetricKey; label: string; value: string; chip: Chip; source: string; on: boolean };

/** Which figure the page opens on when nobody picked one: search clicks, else the first that was measured. */
const OPENS_ON: MetricKey[] = [DEFAULT_METRIC, "engagement", "followers", "views", "impressions", "keyEvents"];
export const openingMetric = (input: Record<MetricKey, Pick<FigureInput, "value">>): MetricKey => OPENS_ON.find((k) => input[k].value !== null) ?? DEFAULT_METRIC;

/** The six buttons. A dash's source line is its reason; a measured figure names where it came from. */
export function figuresFor(input: Record<MetricKey, FigureInput>, show: MetricKey): Figure[] {
  return METRIC_KEYS.map((key) => {
    const f = input[key];
    return {
      key,
      label: METRICS[key].label,
      value: f.value === null ? "—" : fmt(f.value),
      chip: f.value !== null && f.chip ? f.chip : changeChip(f.value, f.previous),
      source: f.value === null ? (f.note ?? `Nothing from ${METRICS[key].source} in this period`) : f.source ?? METRICS[key].source,
      on: key === show,
    };
  });
}

// ── The range line ─────────────────────────────────────────────────────────────

/** "Sat 6 Dec" in the posting zone. */
export const weekdayDay = (at: Date, tz: string) => at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
/** "25 Nov" in the posting zone. */
export const shortDay = (at: Date, tz: string) => at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: tz });

export type RangeLike = { days: number; preset: number | null; since: Date; until?: Date };

/** The period the page shows, in words: "28 days to Sat 6 Dec, against the 28 days before." */
export function periodWords(r: RangeLike): { length: string; before: string } {
  const length = r.preset === 365 ? "12 months" : `${fmt(r.days)} day${r.days === 1 ? "" : "s"}`;
  return { length, before: `the ${length} before` };
}

/** "28 days to Sat 6 Dec" / "1 Nov to Sun 30 Nov (30 days)". */
export function periodSpan(r: RangeLike, tz: string, now: Date): string {
  const end = new Date((r.until ?? now).getTime() - 1);
  const { length } = periodWords(r);
  return r.preset ? `${length} to ${weekdayDay(end, tz)}` : `${shortDay(r.since, tz)} to ${weekdayDay(end, tz)} (${length})`;
}

export function rangeLine(r: RangeLike, tz: string, now: Date): string {
  return `${periodSpan(r, tz, now)}, against ${periodWords(r).before}. A dash means not measured, never zero.`;
}

// ── The chart ──────────────────────────────────────────────────────────────────

export type ChartPlan = {
  /** Each bar's length in days. */
  bucketDays: 7 | 28;
  /** Bars drawn. At least 12, so a short period still shows what came before it. */
  count: number;
  /** The last this-many bars are the period itself; the rest are what led up to it. */
  inPeriod: number;
  /** "week" / "four weeks", for the words. */
  unit: string;
};

export const MIN_BARS = 12;
export const MAX_BARS = 26;

/**
 * Weeks up to about four months, four-week bars beyond (a 12-month period is 13 of them, every bar
 * the same length — a calendar month's partial last bar would read as a drop). At least 12 bars.
 */
export function chartPlan(days: number): ChartPlan {
  const bucketDays: 7 | 28 = days > 120 ? 28 : 7;
  const period = Math.max(1, Math.round(days / bucketDays));
  const count = Math.min(MAX_BARS, Math.max(MIN_BARS, period));
  return { bucketDays, count, inPeriod: Math.min(period, count), unit: bucketDays === 7 ? "week" : "four weeks" };
}

/**
 * Where a series' last bar ends: the day after the latest reading when that reading falls inside the
 * span the chart covers (Search Console lags about two days; a bar ending "now" would always dip),
 * else now.
 */
export function seriesEnd(latest: Date | null, now: Date, plan: ChartPlan): Date {
  const span = plan.count * plan.bucketDays * DAY;
  if (latest && now.getTime() - latest.getTime() < span) return new Date(Math.min(now.getTime(), latest.getTime() + DAY));
  return now;
}

/** The bars' spans, oldest first, the last ending at `end`. */
export function bucketSpans(end: Date, plan: ChartPlan): Array<{ from: Date; to: Date }> {
  const len = plan.bucketDays * DAY;
  return Array.from({ length: plan.count }, (_, i) => {
    const to = new Date(end.getTime() - (plan.count - 1 - i) * len);
    return { from: new Date(to.getTime() - len), to };
  });
}

/** Sum dated values into spans. A span with no measured value is null — not measured, never 0. */
export function sumIntoSpans(spans: Array<{ from: Date; to: Date }>, rows: Array<{ at: Date; value: number | null }>): Array<number | null> {
  return spans.map((s) => {
    const inside = rows.filter((r) => r.at >= s.from && r.at < s.to && r.value !== null);
    return inside.length ? inside.reduce((a, r) => a + (r.value ?? 0), 0) : null;
  });
}

/** The letter a kind of event has over a bar. */
export const MARK_LETTER: Record<MarkKind, string> = { publish: "P", social: "S", autonomy: "A", note: "N" };
export const MARK_WORDS: Record<MarkKind, string> = {
  publish: "an article was published",
  social: "social posts were sent",
  autonomy: "automation was changed",
  note: "a note of yours",
};
const LETTER_ORDER: MarkKind[] = ["publish", "social", "autonomy", "note"];

/** The letters over each bar, in a fixed order: "PS", "N", "". */
export function lettersFor(marks: PlacedMark[], count: number): string[] {
  const out = Array.from({ length: count }, () => "");
  for (const m of marks) {
    if (m.index < 0 || m.index >= count) continue;
    out[m.index] = LETTER_ORDER.filter((k) => m.kinds.includes(k)).map((k) => MARK_LETTER[k]).join("");
  }
  return out;
}

export type Bar = {
  label: string;
  value: number | null;
  /** What is printed over the bar: the number, or a dash. */
  text: string;
  /** Height in px of a 120 px tallest bar. 0 for unmeasured; a measured zero is a 2 px line. */
  h: number;
  inPeriod: boolean;
  latest: boolean;
  letters: string;
};

export const BAR_MAX_PX = 120;

export function barsFor(spans: Array<{ from: Date }>, values: Array<number | null>, plan: ChartPlan, tz: string, letters: string[] = []): Bar[] {
  const top = Math.max(0, ...values.filter((v): v is number => v !== null));
  return spans.map((s, i) => {
    const v = values[i] ?? null;
    const h = v === null ? 0 : v === 0 || top === 0 ? 2 : Math.max(4, Math.round((v / top) * BAR_MAX_PX));
    return {
      label: shortDay(s.from, tz),
      value: v,
      text: v === null ? "—" : fmt(v),
      h,
      inPeriod: i >= spans.length - plan.inPeriod,
      latest: i === spans.length - 1,
      letters: letters[i] ?? "",
    };
  });
}

/** How many bars measured nothing. */
export const unmeasuredBars = (bars: Bar[]) => bars.filter((b) => b.value === null).length;

/** The chart's label for a screen reader. */
export function chartAlt(metric: MetricKey, bars: Bar[], plan: ChartPlan): string {
  const measured = bars.filter((b) => b.value !== null).map((b) => b.value as number);
  const what = `${METRICS[metric].label} for ${bars.length} ${plan.bucketDays === 7 ? "weeks" : "four-week periods"}`;
  if (!measured.length) return `${what}: nothing measured.`;
  const gaps = bars.length - measured.length;
  return `${what}, lowest ${fmt(Math.min(...measured))}, highest ${fmt(Math.max(...measured))}${gaps ? `; ${gaps} not measured` : ""}.`;
}

/** The line beside the chart's title. */
export function chartNote(metric: MetricKey, plan: ChartPlan, end: Date, tz: string): string {
  const each = `Each bar is ${plan.bucketDays === 7 ? "a week" : "four weeks"}`;
  if (metric === "engagement") return `${each} of posts sent, with the engagement they have earned so far, from the networks.`;
  if (metric === "followers") return `${each}, with the followers all your accounts had at its end, as each network last counted them.`;
  if (metric === "views") return `${each}, from YouTube Analytics as last read.`;
  if (metric === "keyEvents") return `${each}: the key events in visits that began on an article, from GA4, to its latest reading on ${weekdayDay(new Date(end.getTime() - 1), tz)}.`;
  return `${each}, from Search Console, to its latest reading on ${weekdayDay(new Date(end.getTime() - 1), tz)}.`;
}

// ── The table ──────────────────────────────────────────────────────────────────

export type Format = "article" | "social" | "video";
export const FORMAT_LABEL: Record<Format, string> = { article: "Article", social: "Social", video: "Video" };
/** Rows per format in the table: the best of each, then everything slipping. */
export const TOP_PER_FORMAT = 8;

export type ArticleResult = {
  id: string; title: string; topic: string | null; clicks: number | null; prevClicks: number | null;
  /** GA4 (roadmap step 1a): key events in visits that began on it, how many of those visits had one, and the visits. Null = not measured. */
  keyEvents?: number | null; keySessions?: number | null; landings?: number | null;
};

/** "3 key events · 2.1% of its visits" under an article's clicks; null when its key events weren't measured. */
export function keyEventNote(a: Pick<ArticleResult, "keyEvents" | "keySessions" | "landings">): string | null {
  if (a.keyEvents == null) return null;
  const share = a.keySessions != null && a.landings ? (a.keySessions / a.landings) * 100 : null;
  const pct = share == null ? "" : ` · ${share > 0 && share < 0.1 ? "<0.1" : share.toFixed(1)}% of the visits that began there`;
  return `${amount(a.keyEvents, "key event", "key events")}${pct}`;
}
export type SocialResult = { id: string; text: string; topic: string | null; engagement: number | null };
export type VideoResult = { id: string; title: string; url: string; views: number | null };
export type SlipResult = {
  postId: string;
  title: string;
  topic: string | null;
  recentClicks: number;
  priorClicks: number;
  drop: number;
  windowEnd: Date;
  refreshable: boolean;
  protectedFromRewrite: boolean;
  refreshIdea: { id: string; status: string } | null;
};

export type NextStep =
  | { kind: "more" }
  | { kind: "refresh" }
  | { kind: "link"; href: string; text: string }
  | { kind: "note"; text: string }
  | { kind: "none" };

export type ResultRow = {
  key: string;
  format: Format;
  id: string;
  title: string;
  href: string;
  external: boolean;
  topic: string | null;
  value: number | null;
  result: string;
  /** A second, quieter line under the result — the window a slipping row is measured over. */
  resultNote: string | null;
  against: Chip;
  slipping: boolean;
  next: NextStep;
};

/** One line of a post, for a title: whitespace folded, at most 90 characters. */
export function postLine(text: string, n = 90): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t || "(a post with no text)";
}

const byValue = <T>(pick: (x: T) => number | null) => (a: T, b: T) => (pick(b) ?? -1) - (pick(a) ?? -1);

/**
 * The rows, grouped by format (their numbers are in different units, so ranking across formats would
 * mean nothing): the best articles by clicks, posts by engagement, videos by views, then every slipping
 * article. A slipping article is shown once, with the numbers that make it slipping.
 */
export function buildRows(
  input: { articles: ArticleResult[]; social: SocialResult[]; videos: VideoResult[]; slipping: SlipResult[] },
  opts: { editor: boolean; tz: string; videoHref?: string },
): ResultRow[] {
  const slipIds = new Set(input.slipping.map((s) => s.postId));
  const articles = input.articles
    .filter((a) => !slipIds.has(a.id) && a.clicks !== null && a.clicks > 0)
    .sort(byValue((a) => a.clicks))
    .slice(0, TOP_PER_FORMAT);
  const social = input.social.filter((s) => s.engagement !== null).sort(byValue((s) => s.engagement)).slice(0, TOP_PER_FORMAT);
  const socialMedian = median(input.social.map((s) => s.engagement));
  const videos = input.videos.filter((v) => v.views !== null && v.views > 0).sort(byValue((v) => v.views)).slice(0, TOP_PER_FORMAT);
  const videoMedian = median(input.videos.map((v) => v.views));
  const more: NextStep = opts.editor ? { kind: "more" } : { kind: "none" };

  const rows: ResultRow[] = [
    ...articles.map((a): ResultRow => ({
      key: `article:${a.id}`, format: "article", id: a.id, title: a.title, href: `/blog/${a.id}`, external: false, topic: a.topic,
      value: a.clicks, result: a.clicks === null ? "—" : amount(a.clicks, "click", "clicks"), resultNote: keyEventNote(a),
      against: changeChip(a.clicks, a.prevClicks), slipping: false, next: more,
    })),
    ...social.map((s): ResultRow => ({
      key: `social:${s.id}`, format: "social", id: s.id, title: postLine(s.text), href: `/social/${s.id}`, external: false, topic: s.topic,
      value: s.engagement, result: s.engagement === null ? "—" : amount(s.engagement, "engagement", "engagements"), resultNote: null,
      against: ratioChip(s.engagement, socialMedian, "post"), slipping: false, next: more,
    })),
    ...videos.map((v): ResultRow => ({
      key: `video:${v.id}`, format: "video", id: v.id, title: v.title, href: v.url, external: true, topic: null,
      value: v.views, result: v.views === null ? "—" : amount(v.views, "view", "views"), resultNote: null,
      against: ratioChip(v.views, videoMedian, "video"), slipping: false,
      next: opts.videoHref ? { kind: "link", href: opts.videoHref, text: "Open the YouTube audit" } : { kind: "none" },
    })),
    ...input.slipping.map((s): ResultRow => ({
      key: `article:${s.postId}`, format: "article", id: s.postId, title: s.title, href: `/blog/${s.postId}`, external: false, topic: s.topic,
      value: s.recentClicks, result: amount(s.recentClicks, "click", "clicks"),
      resultNote: `28 days to ${shortDay(s.windowEnd, opts.tz)}, against ${fmt(s.priorClicks)} in the 28 before`,
      against: { text: `▼ ${fmt(Math.round(s.drop * 100))}%`, tone: "down" }, slipping: true,
      next: s.refreshIdea
        ? { kind: "link", href: `/ideas/article/${s.refreshIdea.id}`, text: `Refresh idea ${s.refreshIdea.status}` }
        : !s.refreshable
          ? { kind: "note", text: s.protectedFromRewrite ? "Protected from rewrites" : "No live link to refresh" }
          : opts.editor ? { kind: "refresh" } : { kind: "none" },
    })),
  ];
  return rows;
}

export function filterRows(rows: ResultRow[], only: RowFilter): ResultRow[] {
  if (only === "all") return rows;
  if (only === "slipping") return rows.filter((r) => r.slipping);
  return rows.filter((r) => r.format === only);
}

export function chipCounts(rows: ResultRow[]): Record<RowFilter, number> {
  return {
    all: rows.length,
    article: rows.filter((r) => r.format === "article").length,
    social: rows.filter((r) => r.format === "social").length,
    video: rows.filter((r) => r.format === "video").length,
    slipping: rows.filter((r) => r.slipping).length,
  };
}

/** What the table says when the chip it is on has no rows. */
export function emptyRowsLine(only: RowFilter, period: string): string {
  switch (only) {
    case "article": return `No article has a measured click in the ${period}.`;
    case "social": return `No post sent in the ${period} has engagement pulled back from the networks yet.`;
    case "video": return "No video views have been read from YouTube for this period.";
    case "slipping": return "Nothing is slipping: no article's clicks are down enough, on enough days of readings, to count.";
    default: return `Nothing was measured in the ${period}, so there is nothing to rank.`;
  }
}

/**
 * The reason a "More like this" idea carries: the item's own measured numbers, said plainly. At most
 * 300 characters (a social idea's angle). Built on the server from numbers it measured itself.
 */
export function moreLikeAngle(
  item: { format: "article" | "social"; title: string; value: number; previous?: number | null; median?: number | null },
  words: { span: string; before: string },
): string {
  const t = postLine(item.title, 110);
  let s: string;
  if (item.format === "article") {
    const ch = changeChip(item.value, item.previous ?? null);
    const vs = ch.text.endsWith("×")
      ? `, ${ch.text.slice(2, -1)} times as many as in ${words.before}`
      : ch.tone === "up" || ch.tone === "down" ? `, ${ch.text.replace("▲ ", "up ").replace("▼ ", "down ")} on ${words.before}` : "";
    s = `“${t}” earned ${amount(item.value, "click", "clicks")} from search in the ${words.span}${vs}. More on the same subject could do as well.`;
  } else {
    const r = item.median && item.median > 0 ? ` (${(Math.round((item.value / item.median) * 10) / 10).toFixed(1)}× the median post)` : "";
    s = `“${t}” earned ${amount(item.value, "engagement", "engagements")} on the networks, sent in the ${words.span}${r}. More like it could do as well.`;
  }
  return s.length > 300 ? `${s.slice(0, 299)}…` : s;
}

// ── Goals ──────────────────────────────────────────────────────────────────────

export type GoalLike = {
  metric: GoalMetric;
  period: GoalPeriod;
  target: number;
  actual: number | null;
  status: PaceStatus;
  projected: number | null;
  start: Date;
  end: Date;
};

const GOAL_NOUN: Record<GoalMetric, { one: string; many: string }> = {
  search_clicks: { one: "search click", many: "search clicks" },
  articles_published: { one: "article published", many: "articles published" },
  social_posts_sent: { one: "social post sent", many: "social posts sent" },
  social_engagement: { one: "social engagement", many: "social engagements" },
};
const nounFor = (m: GoalMetric) => GOAL_NOUN[m];

/** "4 articles published", "2,500 search clicks". */
export const goalName = (g: Pick<GoalLike, "metric" | "target">) => amount(g.target, nounFor(g.metric).one, nounFor(g.metric).many);

export const PACE_WORDS: Record<PaceStatus, string> = {
  met: "Met",
  on_pace: "On pace",
  slightly_behind: "A little behind",
  behind: "Behind",
  not_measured: "Not measured yet",
};

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** The last day of a goal's period, as a person says it: "the 31st" for a month, "Sunday" for a week. */
export function periodEndWords(g: Pick<GoalLike, "period" | "end">, tz: string): string {
  const last = new Date(g.end.getTime() - 1);
  if (g.period === "week") return last.toLocaleDateString("en-GB", { weekday: "long", timeZone: tz });
  return `the ${ordinal(Number(last.toLocaleDateString("en-GB", { day: "numeric", timeZone: tz })))}`;
}

/**
 * A goal's line. Counts the app makes (articles, posts) say how many days are left: "1 of 4 so far
 * this month, with 25 days left." Flows (clicks, engagement) say where the rate leads: "370 so far
 * this month. At this rate about 1,900 by the 31st." — paced to the data for search (lib/goals).
 */
export function goalLine(g: GoalLike, tz: string, now: Date): string {
  if (g.status === "not_measured" || g.actual === null) return `Nothing measured since ${shortDay(g.start, tz)} yet.`;
  if (g.status === "met") return `Met: ${fmt(g.actual)} of ${fmt(g.target)} this ${g.period}.`;
  const left = Math.max(0, Math.ceil((g.end.getTime() - now.getTime()) / DAY));
  const days = `${left} day${left === 1 ? "" : "s"} left`;
  if (g.metric === "articles_published" || g.metric === "social_posts_sent") return `${fmt(g.actual)} of ${fmt(g.target)} so far this ${g.period}, with ${days}.`;
  return g.projected !== null
    ? `${fmt(g.actual)} so far this ${g.period}. At this rate about ${fmt(g.projected)} by ${periodEndWords(g, tz)}.`
    : `${fmt(g.actual)} so far this ${g.period}, with ${days}; too early to tell the pace.`;
}

/** The bar's filled share, 0–100. */
export const goalPct = (g: Pick<GoalLike, "actual" | "target">) => (g.actual === null || g.target <= 0 ? 0 : Math.min(100, Math.round((g.actual / g.target) * 100)));

/** "Goals for December" when every goal is monthly, "Goals this week" when every one is weekly, else "Goals". */
export function goalsTitle(goals: Array<Pick<GoalLike, "period" | "start">>, tz: string): string {
  if (goals.length && goals.every((g) => g.period === "month")) return `Goals for ${goals[0].start.toLocaleDateString("en-GB", { month: "long", timeZone: tz })}`;
  if (goals.length && goals.every((g) => g.period === "week")) return "Goals this week";
  return "Goals";
}

// ── By channel ─────────────────────────────────────────────────────────────────

export type ChannelRow = { key: string; name: string; value: string; chip: Chip };

/**
 * The website, each network a post went to or an account is connected for, and the YouTube channel.
 * A dash carries its reason in the chip.
 */
export function channelRows(input: {
  search: { value: number | null; previous: number | null };
  networks: Array<{ slug: string; name: string; engagement: number | null; previous: number | null; connected: boolean; measured: boolean }>;
  youtube: { value: number | null; previous: number | null; reason: string | null };
}): ChannelRow[] {
  const rows: ChannelRow[] = [];
  rows.push({
    key: "website",
    name: "Website",
    value: input.search.value === null ? "—" : amount(input.search.value, "click", "clicks"),
    chip: input.search.value === null ? { text: "No Search Console readings", tone: "flat" } : changeChip(input.search.value, input.search.previous),
  });
  const nets = [...input.networks].sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1) || a.name.localeCompare(b.name));
  for (const n of nets) {
    rows.push({
      key: `net:${n.slug}`,
      // The YouTube account posts go out through is not the channel the audit reads (the last row):
      // named apart, so By channel never seems to list one thing twice.
      name: n.slug === "youtube" ? "YouTube posts" : n.name,
      value: n.engagement === null ? "—" : amount(n.engagement, "engagement", "engagements"),
      chip: n.engagement !== null
        ? changeChip(n.engagement, n.previous)
        : { text: n.measured ? "Not reported by the network" : n.connected ? "Nothing measured this period" : "Not connected", tone: "flat" },
    });
  }
  rows.push({
    key: "youtube",
    name: "YouTube channel",
    value: input.youtube.value === null ? "—" : amount(input.youtube.value, "view", "views"),
    chip: input.youtube.value === null ? { text: input.youtube.reason ?? "Not read yet", tone: "flat" } : changeChip(input.youtube.value, input.youtube.previous),
  });
  return rows;
}

/** "Made in this period: 3 articles published, 12 social posts and 1 video board finished." */
export function productionLine(made: { articles: number; social: number; videos: number }): string {
  const parts = [
    amount(made.articles, "article published", "articles published"),
    amount(made.social, "social post made", "social posts made"),
    amount(made.videos, "video board finished", "video boards finished"),
  ];
  return `Made in this period: ${parts[0]}, ${parts[1]} and ${parts[2]}.`;
}

// ── The address ────────────────────────────────────────────────────────────────

export type MeasureView = {
  show: MetricKey;
  /** A person picked `show` (it is in the address); without it the page opens on a figure that has something to draw. */
  chosen: boolean;
  only: RowFilter;
  /** The row whose "More like this" title box is open: "article:<id>" | "social:<id>". */
  more: string | null;
  /** The goals form is open. */
  goals: boolean;
  /** The idea just made: "article:<id>" | "social:<id>" | "refresh:<id>". */
  made: string | null;
  /** The range as the URL carries it, kept on every link so a view stays a link. */
  range: Record<string, string>;
};

const ROW_KEY = /^(article|social):[A-Za-z0-9_-]{1,64}$/;
const MADE_KEY = /^(article|social|refresh):[A-Za-z0-9_-]{1,64}$/;
const RANGE_KEYS = ["range", "from", "to", "compare"] as const;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function parseView(sp: Params): MeasureView {
  const range: Record<string, string> = {};
  for (const k of RANGE_KEYS) {
    const v = one(sp[k]);
    if (typeof v === "string" && v && v.length <= 20) range[k] = v;
  }
  const more = one(sp.more);
  const made = one(sp.made);
  const show = one(sp.show);
  const only = one(sp.only);
  return {
    show: isMetric(show) ? show : DEFAULT_METRIC,
    chosen: isMetric(show),
    only: isFilter(only) ? only : "all",
    more: typeof more === "string" && ROW_KEY.test(more) ? more : null,
    goals: one(sp.goals) === "change",
    made: typeof made === "string" && MADE_KEY.test(made) ? made : null,
    range,
  };
}

/**
 * The page's address for a view with some parts changed. Defaults are left out, and so is the notice
 * of an idea just made (`made`): it is said once, and any other link on the page leaves it behind.
 */
export function measureHref(view: MeasureView, patch: Partial<Omit<MeasureView, "range">> = {}, hash = ""): string {
  const v = { ...view, ...patch };
  const q = new URLSearchParams();
  for (const k of RANGE_KEYS) if (v.range[k]) q.set(k, v.range[k]);
  if (patch.show || v.chosen) q.set("show", v.show);
  if (v.only !== "all") q.set("only", v.only);
  if (v.more) q.set("more", v.more);
  if (v.goals) q.set("goals", "change");
  if (patch.made) q.set("made", patch.made);
  const s = q.toString();
  return `${MEASURE_PATH}${s ? `?${s}` : ""}${hash}`;
}

export function parseMade(made: string | null): { kind: "article" | "social" | "refresh"; id: string } | null {
  if (!made || !MADE_KEY.test(made)) return null;
  const [kind, id] = made.split(":") as ["article" | "social" | "refresh", string];
  return { kind, id };
}

/** The notice after an idea is made from this page. */
export function madeNotice(kind: "article" | "social" | "refresh", title: string): string {
  const t = postLine(title, 100);
  return kind === "refresh"
    ? `A refresh idea for “${t.replace(/^Refresh: /, "")}” is in Ideas, under Discovered. It carries these numbers as its reason.`
    : `An idea like “${t}” is in Ideas, under Discovered. It carries these numbers as its reason.`;
}

/** Where "Open Ideas" goes for the idea just made. */
export const madeHref = (m: { kind: "article" | "social" | "refresh"; id: string }) => `/ideas/${m.kind === "social" ? "social" : "article"}/${m.id}`;

/**
 * A form's `back` when — and only when — it is this page's own address, with what the action wants
 * said put on it (`ok` / `err` for the banner, `made` for the notice, `more` to keep a title box
 * open after a refusal). The open title box and any earlier message are dropped otherwise. Null for anything else, so an action keeps its own destination.
 */
export function measureReturn(raw: unknown, set: { ok?: string; err?: string; made?: string; more?: string } = {}, hash = ""): string | null {
  if (typeof raw !== "string" || !(raw === MEASURE_PATH || raw.startsWith(`${MEASURE_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://measure.local"); } catch { return null; }
  if (u.origin !== "http://measure.local" || u.pathname !== MEASURE_PATH) return null;
  for (const k of ["ok", "err", "made", "more", "goals"]) u.searchParams.delete(k);
  if (set.ok) u.searchParams.set("ok", set.ok.slice(0, 300));
  if (set.err) u.searchParams.set("err", set.err.slice(0, 300));
  if (set.made && MADE_KEY.test(set.made)) u.searchParams.set("made", set.made);
  // A refused title keeps its box open, so the person can fix it where they were.
  if (set.more && ROW_KEY.test(set.more)) u.searchParams.set("more", set.more);
  return u.pathname + u.search + (hash && /^#[a-z-]{1,40}$/.test(hash) ? hash : "");
}
