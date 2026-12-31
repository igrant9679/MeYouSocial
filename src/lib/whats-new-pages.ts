import type { WhatsNewEntry } from "@/lib/whats-new";

/**
 * Which page a change belongs to, for the "new" mark on the stage strip (2026-12-31).
 * ⚠ The list itself is a type import only: the strip is on every page, and the list is long.
 */

/** Page address → the ids of its changes, newest first. */
export type NewsByPage = Record<string, string[]>;

const path = (href: string) => href.split(/[?#]/)[0];

/** The pages an entry is about: where its link goes, and any it names itself (`on`). */
export const pagesOf = (e: Pick<WhatsNewEntry, "href" | "on">): string[] => [...new Set([...(e.href ? [path(e.href)] : []), ...(e.on ?? [])])];

export function newsByPage(entries: WhatsNewEntry[]): NewsByPage {
  const out: NewsByPage = {};
  for (const e of entries) for (const p of pagesOf(e)) (out[p] ??= []).push(e.id);
  return out;
}

/** The changes to mark on the page you are on: its own address, and the tab it sits under (an article's page is Articles → All articles). */
export const newsHere = (news: NewsByPage, pathname: string, tab: string | null): string[] =>
  [...new Set([...(news[pathname] ?? []), ...(tab ? news[path(tab)] ?? [] : [])])];

/** A link is worth showing only where it leads somewhere else than the page it is read on. */
export const leadsAway = (href: string | undefined, pathname: string): boolean => !!href && href !== pathname;
