import { specialDays } from "@/lib/caption-studio/holidays";

/**
 * The date, as a writer is told it (2026-12-14, the owner's "Yes, fix both").
 *
 * A model has no calendar. Nothing in the prompts said what day it was, so on
 * 13 December the engine wrote "It's Giving Tuesday" for LSI Media — twelve
 * days late — and left it for approval. Every prompt that writes or proposes
 * something for readers now starts from one of the rules here, and a post is
 * read back once for the mistake that reached a person (`wrongDay`): a prompt
 * is a request, not a guarantee.
 *
 * ⚠ A post is written long before it goes out: the next free slot can be a
 * month away. So a post's rule gives both dates, and the check is made against
 * the day it goes out, not the day it is written.
 *
 * Pure: no database, no clock of its own (`npm run eval:prompt-date`).
 */

/** "Sunday 13 December 2026", on the calendar of `timeZone`. */
export function longDay(at: Date, timeZone: string): string {
  return at.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone }).replace(/,/g, "");
}

/** "2026-12-13" on the calendar of `timeZone`. */
function dayKey(at: Date, timeZone: string): string {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}`;
}

/** For an article: the year it is, and what is past. */
export function todayRule(now: Date, timeZone: string): string {
  return (
    `Today is ${longDay(now, timeZone)}. Go by this date wherever the text mentions a year, a season or what is new: ` +
    "never call an earlier year the current one, and never write about a day or an event that has passed as if it were still to come."
  );
}

/** For Elsie, in each turn: she writes posts and turns "tomorrow at 9" into a time. */
export function nowLine(now: Date, timeZone: string): string {
  const time = now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
  return `It is ${longDay(now, timeZone)}, ${time} in ${timeZone}, the workspace's posting time zone. Work out "today", "tomorrow" and "next week" from this, and never write that a day or an event that has passed is still to come.`;
}

/** For ideas: they wait for approval and a place, so one tied to a day needs that day to be well ahead. */
export function ideaDateRule(now: Date, timeZone: string): string {
  return (
    `Today is ${longDay(now, timeZone)}. An idea is usually written and published some weeks after it is proposed, ` +
    "so tie one to a day, a holiday or a season only when that is at least three weeks away; never to one that has passed. " +
    "Never call an earlier year the current one."
  );
}

export type PostDates = { now: Date; /** When it goes out, as far as is known; null = no time yet. */ goesOut: Date | null; timeZone: string };

/** For a post: today, when it goes out, and what that rules out. */
export function postDateRule(d: PostDates): string {
  const today = longDay(d.now, d.timeZone);
  const out = d.goesOut ? longDay(d.goesOut, d.timeZone) : null;
  const when = !out
    ? "The post has no date yet: it may go out days or weeks from now."
    : out === today ? "The post goes out today." : `The post is likely to go out on about ${out}.`;
  return (
    `Today is ${today}. ${when} ` +
    "Write it to be right on the day it goes out: never say or suggest that it is a holiday, an awareness day or a season that is not on at that time, " +
    "and never say something is happening today, tomorrow or this week unless the context says so. " +
    "If the idea is tied to a day that has passed by then, keep its point and leave the day out."
  );
}

// ── Reading a post back ──────────────────────────────────────────────────────────────────────────────────────────

export type SaidDay = { name: string; /** The nearest time that day really falls, "2026-12-01". */ date: string };

const DAY_MS = 86_400_000;
const utc = (key: string) => Date.parse(`${key}T00:00:00Z`);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "It's" after one of these is a supposition, not a claim: "whether it's Giving Tuesday or a spring gala". */
const SUPPOSED = "(?<!\\b(?:whether|if|when|whenever|until|unless|before|once|like|that|because|think|thinks|say|says)\\s)";

/**
 * The special day a post says it is, when it isn't — or null. Two kinds of words: "It's Giving Tuesday", "Today is…",
 * "Giving Tuesday is here" claim the day itself; "Happy…" and "This Giving Tuesday" may also come before it. Every
 * country's dates count (Thanksgiving is in October in Canada), so only a day that is on nowhere is named. Looking
 * back ("After Giving Tuesday…") or ahead ("Giving Tuesday is 50 weeks away") is fine.
 */
export function wrongDay(text: string, d: PostDates): SaidDay | null {
  const said = text.replace(/[’‘]/g, "'");
  const at = utc(dayKey(d.goesOut ?? d.now, d.timeZone));
  const year = Number(dayKey(d.goesOut ?? d.now, d.timeZone).slice(0, 4));
  const days = new Map<string, string[]>();
  for (const y of [year - 1, year, year + 1]) {
    for (const s of specialDays(y)) days.set(s.name, [...(days.get(s.name) ?? []), s.date]);
  }
  // With no date set, a person may well keep it for the day.
  const ahead = d.goesOut ? 1 : 45;
  for (const [name, dates] of days) {
    const n = escape(name).replace(/ /g, "\\s*");
    const claims = new RegExp(`${SUPPOSED}\\b(?:it's|it is|today is|today's)\\s+(?:finally\\s+|officially\\s+|also\\s+)?#?${n}\\b(?!\\s+(?:week|season|month|eve)\\b)|\\b${n}\\s+(?:is\\s+(?:finally\\s+)?(?:here|today)|has arrived)\\b`, "i");
    const greets = new RegExp(`\\b(?:happy|merry|this)\\s+#?${n}\\b`, "i");
    const near = (from: number, to: number) => dates.some((x) => { const gap = Math.round((utc(x) - at) / DAY_MS); return gap >= from && gap <= to; });
    if ((claims.test(said) && !near(-1, ahead)) || (greets.test(said) && !near(-2, 45))) {
      return { name, date: [...dates].sort((a, b) => Math.abs(utc(a) - at) - Math.abs(utc(b) - at))[0] };
    }
  }
  return null;
}

/** "Giving Tuesday, which is on Tuesday 1 December 2026" — the mistake, for a person or a writer. */
export function saidDayLine(day: SaidDay, d: PostDates): string {
  const past = utc(day.date) < utc(dayKey(d.now, d.timeZone));
  return `${day.name}, which ${past ? "was" : "is"} on ${longDay(new Date(`${day.date}T12:00:00Z`), "UTC")}`;
}

/** What the writer is told when its post named the wrong day. */
export function otherDayRequest(day: SaidDay, d: PostDates): string {
  return (
    `That post says it is ${saidDayLine(day, d)}. ${postDateRule(d)} ` +
    "Rewrite it without that day: the same point, the same length, the same closing line of hashtags without the day's own tag. Return ONLY the post text."
  );
}

/**
 * A post that doesn't say it is a day it isn't: the writer's own, else one rewrite, else null — and then the caller
 * stores nothing. A post nobody would want sent must not wait in an approval list looking ready.
 */
export async function settleDay(raw: string, d: PostDates, rewrite: (post: string, ask: string) => Promise<string | null>): Promise<string | null> {
  const day = wrongDay(raw, d);
  if (!day) return raw;
  const again = await rewrite(raw, otherDayRequest(day, d)).catch(() => null);
  return again?.trim() && !wrongDay(again, d) ? again : null;
}
