import type { QueueItem } from "@/lib/inbox-queue";

/**
 * Everything that waits on one person, in every workspace they belong to
 * (2026-12-31): the Inbox's third tab, "All workspaces". Pure — the page
 * (components/InboxEverywhere.tsx), the reader (lib/inbox-everywhere-data.ts)
 * and scripts/inbox-everywhere-eval.mts read it.
 *
 * It owns no data and counts nothing of its own: a workspace's rows are the
 * "Waiting on you" stretch of that workspace's own queue (`buildQueue`), and its
 * number is the one its Inbox shows (`waitingOnYou`).
 */

/** Rows a workspace shows before the rest are behind "see all". */
export const SPACE_ROWS = 5;

/**
 * Why a workspace's list can't be shown here:
 *  · held       — on hold (a trial that ended, a lapsed membership): closed to its members;
 *  · two-factor — it asks two-factor of its admins, and this one hasn't set it up. Its own pages
 *                 would turn them away, so its titles must not show here either;
 *  · unread     — the reading failed. Never an empty list: that would say nothing waits.
 */
export type Shut = "held" | "two-factor" | "unread";

export type Space = {
  id: string; name: string;
  /** Waiting on this person there, oldest first. */
  items: QueueItem[];
  /** The number that workspace's Inbox shows them. */
  waiting: number;
  shut: Shut | null;
};

export type Everywhere<S extends Space = Space> = { total: number; busy: S[]; quiet: S[]; shut: S[] };

/** The workspaces with something to decide first, whoever waited longest at the top; then those with nothing; then those that can't be shown. */
export function arrange<S extends Space>(spaces: readonly S[]): Everywhere<S> {
  const open = spaces.filter((s) => !s.shut);
  const oldest = (s: Space) => s.items[0]?.since ?? Infinity;
  const busy = open.filter((s) => s.waiting > 0).sort((a, b) => oldest(a) - oldest(b) || a.name.localeCompare(b.name));
  return { total: busy.reduce((n, s) => n + s.waiting, 0), busy, quiet: open.filter((s) => s.waiting === 0), shut: spaces.filter((s) => s.shut) };
}

/** The sentence under the heading. */
export function everywhereLine(e: Everywhere): string {
  const shut = e.shut.length ? ` ${e.shut.length === 1 ? "One workspace" : `${e.shut.length} workspaces`} couldn't be included; see below.` : "";
  if (!e.total) return `Nothing needs you in ${e.shut.length ? "the workspaces shown here" : "any of your workspaces"}.${shut}`;
  return `${e.total} thing${e.total === 1 ? " needs" : "s need"} you in ${e.busy.length === 1 ? e.busy[0].name : `${e.busy.length} of your workspaces`}.${shut}`;
}

/** How many of a workspace's things are not among its rows. */
export const behindRows = (s: Space): number => Math.max(0, s.waiting - Math.min(s.items.length, SPACE_ROWS));

const DAY = 86_400_000;
/**
 * How long something has waited, in whole days. ⚠ An article's date is its last change (`buildQueue`), so an article
 * edited today after months of waiting must not read "since today": for those the words say what is known.
 */
export function waited(item: Pick<QueueItem, "kind" | "since">, now: number): string {
  const days = Math.floor(Math.max(0, now - item.since) / DAY);
  const n = days === 1 ? "1 day" : `${days} days`;
  if (item.kind === "article" || item.kind === "website") return days === 0 ? "changed today" : `changed ${n} ago`;
  return days === 0 ? "since today" : n;
}

export const SHUT_SAYS: Record<Shut, string> = {
  held: "is on hold. Open it to see why.",
  "two-factor": "asks its admins to sign in with two-factor. Open it to set that up.",
  unread: "couldn't be read just now. Load the page again, or open it.",
};
