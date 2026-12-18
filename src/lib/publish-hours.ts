/**
 * Publishing hours (roadmap step 3a, 2026-12-18, the owner's "Start step 3"): articles the engine publishes by
 * itself go out only inside these hours, in the workspace's posting time zone.
 *
 * - Stored as `autopilot:publish_hours`: "8-17" (whole hours, the start inside, the end not) or "any".
 * - Unset: 08:00 to 17:00 for a workspace with a publish day (the owner's decision 4), any time for one without.
 * - Outside them an approved article waits; an article a person gave a time to keeps that time (publishCandidates).
 * - Only the presets below can be saved, and every one holds 09:00 — the hour a client's Approve gives an article
 *   (lib/client-article.ts) — so the two never disagree.
 *
 * Pure apart from the two zone helpers, which callers pass (lib/social/slots), so `npm run eval:safe-alone` checks
 * it without a database.
 */

export const PUBLISH_HOURS_KEY = "autopilot:publish_hours";
export type Hours = { start: number; end: number };
export const SUGGESTED_HOURS: Hours = { start: 8, end: 17 };
export const ANY_TIME = "any";

/** What can be saved, in the order a picker lists them. */
export const HOUR_PRESETS: ReadonlyArray<{ value: string; label: string; means: string }> = [
  { value: "8-17", label: "08:00 to 17:00", means: "The working day (suggested)" },
  { value: "9-17", label: "09:00 to 17:00", means: "Office hours" },
  { value: "7-19", label: "07:00 to 19:00", means: "A long day" },
  { value: "9-12", label: "09:00 to 12:00", means: "Mornings only" },
  { value: ANY_TIME, label: "Any time of day", means: "As soon as it passes" },
];

export const isHoursPreset = (v: string): boolean => HOUR_PRESETS.some((p) => p.value === v);

/** A stored value read: hours, "any", or null when it is unset or not a value this app wrote. */
export function parseHoursValue(raw: string | null | undefined): Hours | typeof ANY_TIME | null {
  const v = String(raw ?? "").trim();
  if (v === ANY_TIME) return ANY_TIME;
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(v);
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]);
  return start >= 0 && end <= 24 && start < end ? { start, end } : null;
}

/** The hours that apply: what was saved, else the suggested hours when there is a publish day, else none. */
export function publishHours(raw: string | null | undefined, hasDay: boolean): Hours | null {
  const v = parseHoursValue(raw);
  if (v === ANY_TIME) return null;
  if (v) return v;
  return hasDay ? SUGGESTED_HOURS : null;
}

/** The value a picker shows as chosen — the unset default spelled out, so the page never shows a blank. */
export function hoursChoice(raw: string | null | undefined, hasDay: boolean): string {
  const h = publishHours(raw, hasDay);
  return h ? `${h.start}-${h.end}` : ANY_TIME;
}

const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;

/** "08:00 to 17:00", or "any time of day". */
export function hoursLabel(h: Hours | null): string {
  return h ? `${hh(h.start)} to ${hh(h.end)}` : "any time of day";
}

/** Is a wall-clock minute of the day (0–1439) inside the hours? No hours = always. */
export function insideHours(minuteOfDay: number, h: Hours | null): boolean {
  if (!h) return true;
  return minuteOfDay >= h.start * 60 && minuteOfDay < h.end * 60;
}

type Parts = { year: number; month: number; day: number; weekday: number; minute: number };
type ZonedParts = (instant: Date, tz: string) => Parts;
type ZonedToUtc = (y: number, mo: number, d: number, h: number, mi: number, tz: string) => Date;

export type Window =
  /** Publishing by itself may run now, until `closes` (null = the day has no end, e.g. any time on any day). */
  | { open: true; closes: Date | null }
  /** It may next run at `opens`. */
  | { open: false; opens: Date };

/**
 * When publishing by itself may run: now (and until when), or the next opening — the publish day (any day when
 * there is none) at the hours' start, in the posting time zone. Looks two weeks ahead, which always finds one.
 */
export function publishWindow(now: Date, tz: string, publishDay: number | null, h: Hours | null, zp: ZonedParts, toUtc: ZonedToUtc): Window {
  const today = zp(now, tz);
  const dayMatches = (weekday: number) => publishDay === null || weekday === publishDay;
  if (dayMatches(today.weekday) && insideHours(today.minute, h)) {
    if (!h) return { open: true, closes: null };
    return { open: true, closes: toUtc(today.year, today.month, today.day, h.end === 24 ? 23 : h.end, h.end === 24 ? 59 : 0, tz) };
  }
  for (let i = 0; i < 15; i++) {
    // Walk wall-clock days from today's date; noon UTC keeps the day arithmetic away from any edge.
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + i, 12));
    if (!dayMatches(d.getUTCDay())) continue;
    const at = toUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), h ? h.start : 0, 0, tz);
    if (at.getTime() > now.getTime()) return { open: false, opens: at };
  }
  return { open: false, opens: new Date(now.getTime() + 86_400_000) };
}
