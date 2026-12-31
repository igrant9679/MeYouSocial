/**
 * An approved idea whose text couldn't be used (a made-up claim, the wrong day, nearly a recent post) used to be tried
 * again every half hour, for ever: it spent AI each time, three of them kept every idea behind them waiting, and nobody
 * was told. Now the try is kept with its reason. The engine leaves the idea alone for a day, then for three, then stops,
 * and says so. New words, a fresh yes or "It's fine" start it again; a person's Draft now always works.
 *
 * Pure: the reads and the record are in lib/idea-tries-run.ts.
 */

/** Days the engine waits after the first and the second try that failed; after the third it stops. */
export const RESTS_DAYS = [1, 3];
const DAY_MS = 86_400_000;

export type Try = { at: Date; words: string; reason: string };
/** `next` null: the engine has stopped trying. */
export type Tried = { times: number; reason: string; last: Date; next: Date | null };

/** The idea's words as they were tried, so a change of wording is seen whichever door it came through. */
export const wordsOf = (title: string, why: string | null | undefined): string => `${title}\n${why ?? ""}`.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 600);

/** The failed tries that still count: of these words, and since a person last said yes. */
export function triedOf(tries: Try[], words: string, since: Date | null = null): Tried | null {
  const mine = tries.filter((t) => t.words === words && (!since || t.at > since)).sort((a, b) => a.at.getTime() - b.at.getTime());
  const last = mine[mine.length - 1];
  if (!last) return null;
  const rest = RESTS_DAYS[mine.length - 1];
  return { times: mine.length, reason: last.reason, last: last.at, next: rest === undefined ? null : new Date(last.at.getTime() + rest * DAY_MS) };
}

/** The engine leaves it alone now. */
export const isResting = (t: Tried | null | undefined, now: Date): boolean => !!t && (!t.next || t.next > now);

/** What happens next, in words. `day` writes a date the way the page does. `engine` false: nobody approved it, or the engine isn't writing this format now, so no try is promised. */
export function nextTryLine(t: Tried, now: Date, engine: boolean, day: (d: Date) => string): string {
  if (!engine) return "Change its words, or press Draft now to try again.";
  if (!t.next) return `It failed ${t.times} times, so the engine has stopped trying. Change its words, or press Draft now.`;
  return t.next > now ? `The engine tries again after ${day(t.next)}. Draft now tries at once.` : "The engine tries again when its turn comes. Draft now tries at once.";
}
