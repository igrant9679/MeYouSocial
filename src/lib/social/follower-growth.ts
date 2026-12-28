/**
 * Follower growth (2026-12-28, the owner's "Start follower growth"): what a run of daily counts says about a period.
 * Pure; `npm run eval:followers`. The reading, storing and loading are `lib/social/followers.ts`.
 *
 * ⚠ A count is a LEVEL. Growth is one reading taken from another, never a sum, and an account whose first count falls
 * inside the period has grown only since that count: its followers were added to what we know, not gained.
 * ⚠ The total adds accounts up, so a person who follows two of them is counted twice. Every surface says "across".
 */

export type Reading = { day: Date; followers: number };
export type FollowerSource = {
  id: string;
  provider: string;
  name: string;
  /** Zernio was asked at least once: "no count" is then the network's answer, not ours. */
  asked: boolean;
  /** Oldest first. */
  readings: Reading[];
};
export type Period = { since: Date; until?: Date };
export type AccountFollowers = {
  id: string;
  provider: string;
  name: string;
  value: number | null;
  /** The day `value` is for. */
  day: Date | null;
  growth: number | null;
  /** The count growth is measured from, and its day. */
  base: number | null;
  from: Date | null;
  /** `from` is where the period starts. False: counting only began, or resumed, inside it. */
  whole: boolean;
  /** Why there is no count. */
  reason: string | null;
};
export type FollowerTotal = {
  value: number | null;
  growth: number | null;
  base: number | null;
  /** Accounts in the total, and the ones with no count to add. */
  counted: number;
  uncounted: number;
  /** Every counted account was measured from the period's start. */
  whole: boolean;
};

const DAY = 86_400_000;
/** A count this many days before the period still says where it started: a missed day or two isn't a gap. */
export const START_SLACK_DAYS = 7;
/** Older than this, a count is said with its day. */
export const STALE_DAYS = 3;

/** A network that gives no count can come back as 0 every day; so does an account nobody follows yet. Neither is a figure to add up. */
const counted = (r: Reading[]) => (r.some((x) => x.followers > 0) ? r : []);

export function accountFollowers(a: FollowerSource, period: Period, now: Date): AccountFollowers {
  const until = period.until ?? now;
  const all = counted(a.readings).filter((r) => r.day < until);
  const none = { id: a.id, provider: a.provider, name: a.name, value: null, day: null, growth: null, base: null, from: null, whole: false };
  if (!all.length) return { ...none, reason: !a.asked ? "Not read yet" : counted(a.readings).length ? "Counting began after these days" : "No count from the network yet" };
  const last = all[all.length - 1];
  const out = { ...none, value: last.followers, day: last.day, reason: null };
  const before = all.filter((r) => r.day <= period.since).at(-1);
  const whole = !!before && period.since.getTime() - before.day.getTime() <= START_SLACK_DAYS * DAY;
  const start = whole ? before! : all.find((r) => r.day > period.since);
  if (!start || start.day >= last.day) return out;
  return { ...out, growth: last.followers - start.followers, base: start.followers, from: start.day, whole };
}

/** Biggest first; the ones with no count last. */
export function sortAccounts(rows: AccountFollowers[]): AccountFollowers[] {
  return [...rows].sort((a, b) => (b.value ?? -1) - (a.value ?? -1) || a.name.localeCompare(b.name));
}

export function totalFollowers(rows: AccountFollowers[]): FollowerTotal {
  const has = rows.filter((r) => r.value !== null);
  const grew = has.filter((r) => r.growth !== null);
  const sum = (v: Array<number | null>) => v.reduce<number>((a, x) => a + (x ?? 0), 0);
  return {
    value: has.length ? sum(has.map((r) => r.value)) : null,
    growth: grew.length ? sum(grew.map((r) => r.growth)) : null,
    base: grew.length ? sum(grew.map((r) => r.base)) : null,
    counted: has.length,
    uncounted: rows.length - has.length,
    whole: has.length > 0 && has.every((r) => r.growth !== null && r.whole),
  };
}

/**
 * The total at the end of each span, for a chart. An account counts from its first reading and keeps its last one until
 * a newer comes; a span in which nobody was counted is null. `joined` names the accounts whose first count falls after
 * the chart's first: the bar they arrive in rises by their whole count.
 */
export function followerSeries(sources: FollowerSource[], spans: Array<{ from: Date; to: Date }>): { values: Array<number | null>; joined: Array<{ name: string; provider: string; day: Date }> } {
  const list = sources.map((s) => ({ ...s, readings: counted(s.readings) })).filter((s) => s.readings.length);
  const values = spans.map(({ from, to }) => {
    if (!list.some((s) => s.readings.some((r) => r.day >= from && r.day < to))) return null;
    return list.reduce((sum, s) => sum + (s.readings.filter((r) => r.day < to).at(-1)?.followers ?? 0), 0);
  });
  const first = values.findIndex((v) => v !== null);
  const joined = first < 0 ? [] : list.map((s) => ({ name: s.name, provider: s.provider, day: s.readings[0].day })).filter((j) => j.day >= spans[first].to && j.day < spans[spans.length - 1].to);
  return { values, joined };
}

// ── Words ────────────────────────────────────────────────────────────────────

const n = (v: number) => v.toLocaleString("en-GB");
/** A reading's day is a calendar day, kept at UTC midnight. */
export const readingDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "2.6%", "under 0.1%"; nothing against a start of 0. */
export function growthPct(growth: number, base: number | null): string | null {
  if (!base || !growth) return null;
  const p = Math.abs((growth / base) * 100);
  return p < 0.1 ? "under 0.1%" : `${p >= 100 ? n(Math.round(p)) : p.toFixed(1).replace(/\.0$/, "")}%`;
}

export type GrowthTone = "up" | "down" | "flat";
/** "▲ 130 (2.6%)" */
export function growthChip(r: { growth: number | null; base: number | null }): { text: string; tone: GrowthTone } {
  if (r.growth === null) return { text: "No earlier count", tone: "flat" };
  if (r.growth === 0) return { text: "No change", tone: "flat" };
  const pct = growthPct(r.growth, r.base);
  return { text: `${r.growth > 0 ? "▲" : "▼"} ${n(Math.abs(r.growth))}${pct ? ` (${pct})` : ""}`, tone: r.growth > 0 ? "up" : "down" };
}

/** What a row has to add: why there's no count, how old it is, or that counting began part way through. */
export function accountNote(r: AccountFollowers, end: Date): string | null {
  if (r.value === null) return r.reason;
  const old = r.day && end.getTime() - r.day.getTime() > STALE_DAYS * DAY ? `Last counted ${readingDay(r.day)}` : null;
  const began = r.from && !r.whole ? `Growth is since ${readingDay(r.from)}, its first count in these days` : null;
  return [old, began].filter(Boolean).join(". ") || null;
}

const accounts = (k: number) => `${n(k)} account${k === 1 ? "" : "s"}`;
/** "5,210 followers across 6 accounts" */
export const totalWords = (t: FollowerTotal) => (t.value === null ? "" : `${n(t.value)} follower${t.value === 1 ? "" : "s"} across ${accounts(t.counted)}`);

/** "up 130 (2.6%)" / "down 4 (0.3%)" / "no change", for a sentence with no arrows in it. */
export function growthWords(r: { growth: number | null; base: number | null }): string | null {
  if (r.growth === null) return null;
  if (r.growth === 0) return "no change";
  const pct = growthPct(r.growth, r.base);
  return `${r.growth > 0 ? "up" : "down"} ${n(Math.abs(r.growth))}${pct ? ` (${pct})` : ""}`;
}
