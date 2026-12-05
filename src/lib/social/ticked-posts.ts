import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * The posts a person has ticked on a Social posts list, remembered while they
 * move around (2026-12-04, the owner's "I lose my selected posts when I switch
 * between the tabs").
 *
 * Ticks used to be plain browser state: opening another tab, a post's editor,
 * or the list's next page threw them away. Each list now keeps its own ticks
 * in sessionStorage — this browser tab only, gone when it closes, so nothing
 * from last week comes back ticked:
 *
 *  - ONE SET PER LIST (`queue`, `drafts`, `approvals`, `calendar`), never one
 *    shared set. A post that leaves a list (queued, moved to drafts, approved,
 *    deleted, sent) drops out of that list's ticks and arrives unticked in the
 *    next one, so a bulk action there can't take along a post nobody ticked
 *    on that page.
 *  - A tick lasts until it's unticked, Clear is pressed, or the post leaves the
 *    list. An action that leaves posts where they were (Shift days, Hold, a drag
 *    on the calendar) keeps them ticked, so it can be done again.
 *  - Ticks on another page of the list, or hidden by its filters, still count:
 *    the bulk toolbar sends them along and SAYS how many aren't on the page.
 *
 * The functions without a hook are pure, so `scripts/ticked-posts-eval.mts`
 * checks them without a browser.
 */

export type TickList = "queue" | "drafts" | "approvals" | "calendar";

/** The most ids one list remembers — the bulk action takes 200 at a time anyway. */
export const MAX_TICKS = 500;

export function tickKey(workspaceId: string, list: TickList): string {
  return `mys:ticks:${workspaceId}:${list}`;
}

/** Stored text → ids. Anything that isn't a list of strings reads as nothing ticked. */
export function parseTicks(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const v: unknown = JSON.parse(raw);
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64).slice(-MAX_TICKS) : []);
  } catch {
    return new Set();
  }
}

/** Ids → stored text, newest kept when over the cap; "" when nothing is ticked. */
export function serializeTicks(ids: Iterable<string>): string {
  const list = [...new Set(ids)].slice(-MAX_TICKS);
  return list.length ? JSON.stringify(list) : "";
}

/** Only the ticks that are still in the list. Returns the same set when nothing was dropped. */
export function pruneTicks(ticked: Set<string>, inList: Iterable<string>): Set<string> {
  const valid = inList instanceof Set ? inList : new Set(inList);
  let dropped = false;
  for (const id of ticked) if (!valid.has(id)) { dropped = true; break; }
  return dropped ? new Set([...ticked].filter((id) => valid.has(id))) : ticked;
}

/** Tick or untick one post. A re-tick moves it to the end, so the cap drops the oldest first. */
export function withTick(ticked: Set<string>, id: string, on: boolean): Set<string> {
  const next = new Set(ticked);
  next.delete(id);
  if (on) next.add(id);
  return next;
}

/**
 * What the toolbar says and sends: how many of the list's posts are ticked,
 * and which ticked ones aren't on this page (another page, or a filter hides
 * them) — those ride along as hidden inputs.
 */
export function tickSummary(ticked: Set<string>, inList: Iterable<string>, onPage: Iterable<string>) {
  const valid = new Set(inList);
  const here = new Set(onPage);
  const counted = [...ticked].filter((id) => valid.has(id));
  const offPage = counted.filter((id) => !here.has(id));
  return { count: counted.length, offPage };
}

// ── The store: sessionStorage, read through useSyncExternalStore ──────────

const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function readRaw(key: string): string {
  try {
    return window.sessionStorage.getItem(key) ?? "";
  } catch {
    return ""; // storage switched off: ticks simply aren't remembered
  }
}

/** A list's ticks as stored right now — for event handlers, which mustn't read a stale render. */
export function loadTicks(key: string): Set<string> {
  return parseTicks(readRaw(key));
}

/** Write a list's ticks and tell every component reading them. */
export function saveTicks(key: string, ids: Iterable<string>) {
  const text = serializeTicks(ids);
  try {
    if (text) window.sessionStorage.setItem(key, text);
    else window.sessionStorage.removeItem(key);
  } catch {
    /* storage full or off — the ticks on the page still work, they just aren't kept */
  }
  for (const l of listeners) l();
}

/**
 * A list's remembered ticks. The snapshot is the stored TEXT, so React sees a
 * change only when the ticks change; the server render reads nothing ticked.
 */
export function useTicks(workspaceId: string, list: TickList): [Set<string>, (next: Set<string>) => void] {
  const key = tickKey(workspaceId, list);
  const raw = useSyncExternalStore(subscribe, () => readRaw(key), () => "");
  const ticked = useMemo(() => parseTicks(raw), [raw]);
  const save = useCallback((next: Set<string>) => saveTicks(key, next), [key]);
  return [ticked, save];
}
