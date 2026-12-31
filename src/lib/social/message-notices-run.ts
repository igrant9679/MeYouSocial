import { db } from "@/lib/db";
import { REPLY_WINDOW_MS } from "@/lib/inbox-team-shared";
import { withLock } from "@/lib/lock";
import { SAID_AGAIN } from "@/lib/notice-settle";
import { notify } from "@/lib/notify";
import { lastCall, MESSAGE_KINDS, newMessage, NOTICE_KIND, NOTICE_TYPE, reminderDue, threadKey, threadLink, type Arrival } from "@/lib/social/message-notices";
import { getPostingTimeZone } from "@/lib/social/slots";

/** Tell the team about a direct message, and once more before the network stops taking a reply (lib/social/message-notices.ts). */

/** Whoever has the thread; else every editor and admin. */
async function whoAnswers(workspaceId: string, key: string): Promise<string[]> {
  const [team, given] = await Promise.all([
    db.membership.findMany({ where: { workspaceId, status: "active", role: { in: ["ADMIN", "EDITOR"] } }, select: { userId: true } }),
    db.engageAssignment.findUnique({ where: { workspaceId_kind_targetId: { workspaceId, kind: "conversation", targetId: key } }, select: { assigneeId: true } }),
  ]);
  const ids = team.map((m) => m.userId);
  return given && ids.includes(given.assigneeId) ? [given.assigneeId] : ids;
}

/** A message arrived. Someone whose notice of this thread is still unread gets the newest words in it, not a second one. */
export async function tellAboutMessage(workspaceId: string, e: Arrival): Promise<void> {
  const key = threadKey(e), said = newMessage(e);
  // A first message comes as two notices from Zernio at the same moment: the second finds this held, or the first's row.
  await withLock(`message-notice:${workspaceId}:${key}`, async () => {
    const open = { workspaceId, kind: NOTICE_KIND, entityId: key, readAt: null };
    const [people, told] = await Promise.all([whoAnswers(workspaceId, key), db.notification.findMany({ where: open, select: { userId: true } })]);
    if (told.length && e.preview) await db.notification.updateMany({ where: open, data: said });
    const has = new Set(told.map((t) => t.userId));
    const userIds = people.filter((id) => !has.has(id));
    if (userIds.length) await notify({ workspaceId, kind: NOTICE_KIND, ...said, path: threadLink(e), entityType: NOTICE_TYPE, entityId: key, userIds });
  }, { ttlMs: 30_000 });
}

/** The reminders due now, in every workspace. Each arrival is reminded about once. Returns how many were sent. */
export async function remindAboutMessages(now = new Date()): Promise<number> {
  const rows = await db.socialInboxEvent.findMany({
    where: { readAt: null, kind: { in: MESSAGE_KINDS }, receivedAt: { gt: new Date(now.getTime() - REPLY_WINDOW_MS) }, workspace: { deletedAt: null } },
    orderBy: { receivedAt: "desc" },
  });
  // The time runs from their LAST message, so only the newest in a thread counts.
  const newest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) { const k = `${r.workspaceId}:${threadKey(r)}`; if (!newest.has(k)) newest.set(k, r); }
  const zones = new Map<string, string>();
  let sent = 0;
  for (const e of newest.values()) {
    try {
      if (!zones.has(e.workspaceId)) zones.set(e.workspaceId, await getPostingTimeZone(e.workspaceId));
      if (!reminderDue(e, zones.get(e.workspaceId)!, now)) continue;
      const first = await db.webhookReceipt.createMany({ data: [{ source: "reply-reminder", eventId: e.id }], skipDuplicates: true });
      if (!first.count) continue;
      const key = threadKey(e), userIds = await whoAnswers(e.workspaceId, key);
      if (!userIds.length) continue;
      await db.notification.updateMany({ where: { workspaceId: e.workspaceId, kind: NOTICE_KIND, entityId: key, readAt: null }, data: { readAt: now, settled: SAID_AGAIN } });
      await notify({ workspaceId: e.workspaceId, kind: NOTICE_KIND, ...lastCall(e, now), path: threadLink(e), entityType: NOTICE_TYPE, entityId: key, userIds });
      sent++;
    } catch (x) {
      console.warn(`[messages] ${e.workspaceId}: ${x instanceof Error ? x.message : String(x)}`);
    }
  }
  return sent;
}

/** Threads with a direct message nobody has answered or marked. */
export async function unseenThreads(workspaceId: string): Promise<Set<string>> {
  const rows = await db.socialInboxEvent.findMany({ where: { workspaceId, readAt: null, kind: { in: MESSAGE_KINDS } }, select: { threadId: true, accountId: true } });
  return new Set(rows.map(threadKey));
}

/** A reply went out here: what had arrived in that thread is no longer waiting. */
export async function markAnswered(workspaceId: string, threadId: string): Promise<void> {
  await db.socialInboxEvent.updateMany({ where: { workspaceId, threadId, readAt: null }, data: { readAt: new Date() } });
}
