/** A follower count as either version of Zernio's API gives it: a day and a whole number (2026-12-28). */
export type FollowerCount = { day: Date; followers: number };

/** "2026-12-01", or an instant on that day, as its UTC midnight; null when it is neither. */
export function countDay(v: unknown): Date | null {
  const m = typeof v === "string" ? /^\d{4}-\d{2}-\d{2}/.exec(v) : null;
  const d = m ? new Date(`${m[0]}T00:00:00.000Z`) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** The row as a count, or null when the network gave none that day. */
export function countOf(date: unknown, followers: unknown): FollowerCount | null {
  const day = countDay(date);
  return day && typeof followers === "number" && Number.isInteger(followers) && followers >= 0 && followers <= 2_147_483_647 ? { day, followers } : null;
}
