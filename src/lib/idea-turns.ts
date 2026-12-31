/**
 * When an approved idea's turn comes (2026-12-31). The engine writes so many a week, highest priority first, so most
 * approved ideas simply wait for their turn. The board called every one of them "Stalled", the Inbox warned about them,
 * and nobody could see when one would be written. Now each has its place in line and, where a weekly number is set, a day.
 *
 * Pure: the reads are in lib/idea-turns-run.ts. `npm run eval:idea-turns`.
 */

const WEEK_MS = 7 * 86_400_000;
/** A line that reaches further than this is worth a person's look: a topical idea may be old by then. */
export const LONG_LINE_DAYS = 28;

/**
 * When the next `n` are written, with at most `perWeek` in any rolling 7 days: `written` are the times of the last week's,
 * `from` the first moment the engine may write again. The same rule the engine counts by, played forward.
 */
export function turnTimes(n: number, written: Date[], perWeek: number, from: Date): Date[] {
  const all = written.map((d) => d.getTime()).filter((t) => t > from.getTime() - WEEK_MS).sort((a, b) => a - b);
  const out: Date[] = [];
  for (let i = 0; i < n; i++) {
    const free = all.length < perWeek ? from.getTime() : all[all.length - perWeek] + WEEK_MS;
    const at = Math.max(from.getTime(), free, all[all.length - 1] ?? 0);
    all.push(at);
    out.push(new Date(at));
  }
  return out;
}

/** `at` null: the engine keeps no weekly number for this format, or isn't writing it now, so no day is promised. */
export type Turn = { place: number; at: Date | null };

export type Line = {
  /** The engine takes from this line: nothing but its own pace holds it. */
  running: boolean;
  /** It wrote one in the last week, so a long wait is the pace and not a fault. */
  moving: boolean;
  perWeek: number | null;
  turns: Map<string, Turn>;
  last: Date | null;
};

/** Whose turn comes first: by day, then by place; what has no turn stays after, in the order it had. */
export function byTurn<T>(items: T[], turnOf: (i: T) => Turn | undefined): T[] {
  const key = (i: T) => { const t = turnOf(i); return t ? [t.at?.getTime() ?? 8.64e15, t.place] : [Infinity, 0]; };
  return items.map((i) => ({ i, k: key(i) })).sort((a, b) => (a.k[0] === b.k[0] ? a.k[1] - b.k[1] : a.k[0] < b.k[0] ? -1 : 1)).map((x) => x.i);
}

/** "next in line · about 4 Jan 2027". A day is when it's written, never when it goes out. */
export function turnText(t: Turn, now: Date, day: (d: Date) => string): string {
  const place = t.place === 1 ? "next in line" : `#${t.place} in line`;
  if (!t.at) return place;
  return `${place} · written ${t.at.getTime() - now.getTime() < 3_600_000 ? "at the engine's next check" : `about ${day(t.at)}`}`;
}

const NOUN = { article: ["article idea", "article ideas"], social: ["social idea", "social ideas"] } as const;

/** "12 social ideas are in line. The engine writes 2 a week, so the last is written about 8 Feb 2027." Null: nothing to say. */
export function lineText(format: keyof typeof NOUN, l: Line, day: (d: Date) => string): string | null {
  const n = l.turns.size;
  if (!l.running || !n) return null;
  const head = `${n} ${NOUN[format][n === 1 ? 0 : 1]} ${n === 1 ? "is" : "are"} in line`;
  if (!l.perWeek || !l.last) return `${head}; the engine writes them highest priority first.`;
  return `${head}. The engine writes ${l.perWeek} a week, so ${n === 1 ? "it" : "the last"} is written about ${day(l.last)}.`;
}

export const isLong = (l: Line, now: Date): boolean => l.running && l.moving && !!l.last && l.last.getTime() - now.getTime() > LONG_LINE_DAYS * 86_400_000;

/** What the Inbox says: null when every approved idea is only waiting for its turn. */
export type Stuck = { n: number; why: string; /** Among them, those the board's Stalled chip shows. */ flagged: number } | null;

/**
 * What is really stuck: a format nothing is making (`why` says what holds it), one the engine should be writing and hasn't
 * for a week, what waits for a person (`ideaStops`), and ideas the engine gave up on.
 */
export function stuckOf(s: {
  stopped: number; person?: number;
  article?: { n: number; line: Pick<Line, "moving">; why: string | null }; social?: { n: number; line: Pick<Line, "moving">; why: string | null };
}): Stuck {
  const says: string[] = [];
  let n = 0, silent = 0;
  const add = (k: number, text: string) => { if (k > 0) { n += k; if (!says.includes(text)) says.push(text); } };
  for (const f of ["article", "social"] as const) {
    const it = s[f];
    if (!it || (!it.why && it.line.moving)) continue;
    if (!it.why) silent += it.n;
    add(it.n, it.why ?? `The engine has written no ${f === "article" ? "article" : "post"} for a week, though nothing is switched off. Draft now shows what is wrong.`);
  }
  const person = s.person ?? 0;
  add(person, `${person} ${person === 1 ? "waits" : "wait"} for a person, as a change on your live website or a refresh of an article the app may not or can't rewrite: the card says which.`);
  add(s.stopped, `${s.stopped} couldn't be written after several tries, so the engine has stopped trying: the card says why.`);
  return n ? { n, why: says.join(" "), flagged: n - silent } : null;
}
