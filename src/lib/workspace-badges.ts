import { getInboxLists } from "@/lib/inbox";
import { inboxNumber } from "@/lib/inbox-queue";
import { canAdmin, canEdit } from "@/lib/acl";
import { unreadCount } from "@/lib/notify";
import { shutDoor, type DoorUser } from "@/lib/workspace-doors";
import type { Role } from "@prisma/client";

/**
 * The workspace switcher's badges and landing page (E-SHL-05).
 *
 * Badges: for each other workspace, the number its Inbox would show this person
 * ("4 things need you") and their unread notifications. ⚠ It is the Inbox's own
 * count (`inboxNumber` over `getInboxLists`), not the stage strip's badges added
 * up: those include the content audit's findings and unread replies, which the
 * Inbox lists apart, so the menu said 31 where the Inbox said 4 (2026-12-14).
 *
 * The Inbox's lists read each held article's checks, and the shell is drawn on
 * every page, so a count is kept for 30 s per person and workspace. Switching
 * forgets that person's counts (`forgetBadges`): the workspace they just worked
 * in is counted again, not remembered from before. One that is shut to this
 * person (on hold, or asking for two-factor they lack) counts 0: nothing there
 * can be decided, and the Inbox's list of all workspaces says why. Only the first few
 * workspaces are counted, so an operator in dozens isn't charged for all of
 * them on every page.
 */

const MAX_COUNTED = 8;
const TTL_MS = 30_000;
const MAX_KEPT = 500;
export type WorkspaceBadge = { needsYou: number; unread: number };
/** One of this person's memberships. */
export type BadgeFor = { workspaceId: string; role: Role };

type Kept = Map<string, { at: number; value: Promise<number> }>;
// On globalThis: a page and the action that switches workspace are separate bundles, and both must see the one map.
const shared = globalThis as unknown as { __workspaceBadges?: Kept };
const kept: Kept = (shared.__workspaceBadges ??= new Map());

/** What waits on this person in one workspace, as its Inbox counts it. */
function needsYouIn(user: DoorUser, m: BadgeFor): Promise<number> {
  const id = m.workspaceId, userId = user.id;
  const key = `${userId}:${id}:${m.role}`;
  const now = Date.now();
  const hit = kept.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  if (kept.size >= MAX_KEPT) for (const [k, v] of kept) if (now - v.at >= TTL_MS) kept.delete(k);
  const who = { admin: canAdmin(m.role), editor: canEdit(m.role) };
  const value = shutDoor(user, m).then((shut) => (shut ? 0 : getInboxLists(id, { ...who, userId }).then((lists) => inboxNumber(lists, who))));
  kept.set(key, { at: now, value });
  // A count that failed is not kept: the next page asks again.
  value.catch(() => { if (kept.get(key)?.value === value) kept.delete(key); });
  return value;
}

/** This person switched workspace: count every one of theirs afresh. */
export function forgetBadges(userId: string): void {
  for (const key of kept.keys()) if (key.startsWith(`${userId}:`)) kept.delete(key);
}

export async function workspaceBadges(user: DoorUser, workspaces: ReadonlyArray<BadgeFor>): Promise<Map<string, WorkspaceBadge>> {
  const rows = await Promise.all(workspaces.slice(0, MAX_COUNTED).map(async (w) => {
    // A count that can't be read says nothing, and doesn't take the others with it.
    const [needsYou, unread] = await Promise.all([needsYouIn(user, w).catch(() => 0), unreadCount(w.workspaceId, user.id)]);
    return [w.workspaceId, { needsYou, unread }] as const;
  }));
  return new Map(rows);
}

/**
 * Where switching lands: the same section of the app, minus anything that
 * names one record (an id belongs to the workspace being left — opening it in
 * the other would be "not found"), and never a query string. Anything that
 * isn't a plain in-app path goes to the Inbox.
 */
export function switchLanding(raw: string | null | undefined): string {
  const p = (raw ?? "").trim();
  if (!p.startsWith("/") || p.startsWith("//") || p.includes("\\") || /[\s?#]/.test(p.split(/[?#]/)[0] ?? "")) return "/inbox";
  const path = p.split(/[?#]/)[0];
  if (/^\/(api|auth|signin|signout|onboarding|invitations|reset|verify|uploads|forbidden)(\/|$)/.test(path)) return "/inbox";
  const kept: string[] = [];
  for (const seg of path.split("/").filter(Boolean)) {
    if (/^[a-z0-9]{20,}$/i.test(seg) || /^\d+$/.test(seg)) break; // a record's id — stop at its section
    if (!/^[a-z0-9-]+$/i.test(seg)) return "/inbox";
    kept.push(seg);
  }
  return kept.length ? `/${kept.join("/")}` : "/inbox";
}
