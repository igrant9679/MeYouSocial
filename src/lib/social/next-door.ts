/**
 * Two workspaces that post to one shared account keep clear of each other (2026-12-31). An account can be lent to another
 * workspace of the same company (`account-shares.ts`), and neither side saw when the other's posts were due: both could
 * land on one page in the same minute. The calendar shows the other side's posts, the queue keeps an hour away from them,
 * and Compose says when a time somebody picked is closer than that. Pure, and read by the browser too; the posts
 * themselves come from `next-door-data.ts`. `npm run eval:next-door`.
 *
 * ⚠ Nothing is refused: a person's time always stands, and a queued post takes a close slot rather than wait over a week.
 */

/** Closer than this on one account reads as two posts at once. */
export const CLOSE_MINUTES = 60;
/** How much later a queued post may go out to keep clear. */
export const WAIT_DAYS = 7;

/** A post of another workspace that goes to an account this one uses too. */
export type NextDoor = {
  id: string;
  /** ISO. */
  at: string;
  /** The shared accounts it goes to, by the same ids as the accounts asked about. */
  accountIds: string[];
  /** "LinkedIn (Example Company)". */
  where: string;
  providers: string[];
  /** The other workspace, as this one may name it. */
  who: string;
  /** Its opening words, only for somebody who is in that workspace too. */
  text: string | null;
};

const minutesApart = (at: Date, p: Pick<NextDoor, "at">) => (new Date(p.at).getTime() - at.getTime()) / 60_000;

/** The nearest of them less than an hour from `at` on one of these accounts, or null. */
export function closeTo<T extends Pick<NextDoor, "at" | "accountIds">>(at: Date, accountIds: string[], posts: T[]): T | null {
  if (Number.isNaN(at.getTime())) return null;
  const mine = new Set(accountIds);
  return posts
    .filter((p) => Math.abs(minutesApart(at, p)) < CLOSE_MINUTES && p.accountIds.some((a) => mine.has(a)))
    .sort((a, b) => Math.abs(minutesApart(at, a)) - Math.abs(minutesApart(at, b)))[0] ?? null;
}

export type Near = (at: Date) => boolean;
/** Whether a time is too close for a post to these accounts; undefined when nothing could be. */
export const nearFor = (posts: NextDoor[], accountIds: string[]): Near | undefined => {
  const mine = posts.filter((p) => p.accountIds.some((a) => accountIds.includes(a)));
  return mine.length ? (at) => closeTo(at, accountIds, mine) !== null : undefined;
};

/** The slot `pick` would take, or the next one of the same kind that keeps clear, if that is within a week of it. */
export function clearSlot<S extends { at: Date; category: string | null }>(free: S[], pick: (free: S[]) => S | null, near?: Near): S | null {
  const first = pick(free);
  if (!first || !near || !near(first.at)) return first;
  const clear = pick(free.filter((s) => s.category === first.category && s.at > first.at && !near(s.at)));
  return clear && clear.at.getTime() - first.at.getTime() <= WAIT_DAYS * 86_400_000 ? clear : first;
}

/** "Example Products has a post to LinkedIn (Example Company) 15 minutes after this one." */
export function closeLine(at: Date, p: Pick<NextDoor, "at" | "where" | "who">): string {
  const m = Math.round(minutesApart(at, p));
  const gap = m === 0 ? "at the same time as this one" : `${Math.abs(m)} minute${Math.abs(m) === 1 ? "" : "s"} ${m > 0 ? "after" : "before"} this one`;
  return `${p.who} has a post to ${p.where} ${gap}.`;
}
