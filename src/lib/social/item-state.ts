import { db } from "@/lib/db";

/**
 * "Read" and "Set aside" are said about what was there at the time (2026-12-31). ⚠ They used to stand for good: the next
 * message of a person whose thread was set aside stayed folded at the foot of Engage while Facebook's 24 hours ran out.
 * A row's `createdAt` is when its state was last set (`setItemState` moves it).
 */

type Convo = { updatedTime: string | null; unreadCount: number };

/** Does it still hold? Not once something newer arrived: a notice of it, or a conversation Zernio counts unread that moved since. */
export function stillStands(setAt: Date, lastArrival: Date | null | undefined, convo?: Convo): boolean {
  if (lastArrival && lastArrival > setAt) return false;
  const moved = convo && convo.unreadCount > 0 && convo.updatedTime ? new Date(convo.updatedTime).getTime() : NaN;
  return !(moved > setAt.getTime());
}

/** When something last arrived in each of these threads. */
export async function lastArrivals(workspaceId: string, threadIds: string[]): Promise<Map<string, Date>> {
  if (!threadIds.length) return new Map();
  const rows = await db.socialInboxEvent.groupBy({ by: ["threadId"], where: { workspaceId, threadId: { in: threadIds } }, _max: { receivedAt: true } });
  return new Map(rows.flatMap((r) => (r.threadId && r._max.receivedAt ? [[r.threadId, r._max.receivedAt] as const] : [])));
}

/** What is set aside and has stayed quiet since. */
export async function asideStill(workspaceId: string): Promise<{ kind: string; targetId: string }[]> {
  const rows = await db.socialInboxItemState.findMany({ where: { workspaceId, state: "aside" }, select: { kind: true, targetId: true, createdAt: true } });
  const arrived = await lastArrivals(workspaceId, rows.map((r) => r.targetId));
  return rows.filter((r) => stillStands(r.createdAt, arrived.get(r.targetId)));
}
