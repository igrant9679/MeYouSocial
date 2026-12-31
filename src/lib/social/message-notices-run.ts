import { db } from "@/lib/db";
import { REPLY_WINDOW_MS } from "@/lib/inbox-team-shared";
import { withLock } from "@/lib/lock";
import { SAID_AGAIN } from "@/lib/notice-settle";
import { notify } from "@/lib/notify";
import { answeredThere, lastCall, newMessage, NOTICE_KIND, NOTICE_TYPE, reminderDue, threadKey, threadLink, type Arrival } from "@/lib/social/message-notices";
import { getPostingTimeZone } from "@/lib/social/slots";
import { listInboxMessages } from "@/lib/zernio/inbox";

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
  const tell = async () => {
    const open = { workspaceId, kind: NOTICE_KIND, entityId: key, readAt: null };
    const [people, told] = await Promise.all([whoAnswers(workspaceId, key), db.notification.findMany({ where: open, select: { userId: true } })]);
    if (told.length && e.preview) await db.notification.updateMany({ where: open, data: said });
    const has = new Set(told.map((t) => t.userId));
    const userIds = people.filter((id) => !has.has(id));
    if (userIds.length) await notify({ workspaceId, kind: NOTICE_KIND, ...said, path: threadLink(e), entityType: NOTICE_TYPE, entityId: key, userIds });
  };
  // People write two lines in a row: the second waits for the first's notice and puts its words there.
  for (let tries = 0; tries < 15; tries++) {
    const got = await withLock(`message-notice:${workspaceId}:${key}`, tell, { ttlMs: 30_000 });
    if (got.ran) return;
    if (got.reason === "unavailable") break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  // ⚠ A lock that can't be had is no reason to say nothing: twice is better than never.
  await tell();
}

/** The reminders due now, in every workspace. Each arrival is reminded about once. Returns how many were sent. */
export async function remindAboutMessages(now = new Date(), readThread: typeof listInboxMessages = listInboxMessages): Promise<number> {
  const rows = await db.socialInboxEvent.findMany({
    where: { readAt: null, kind: "message", receivedAt: { gt: new Date(now.getTime() - REPLY_WINDOW_MS) }, workspace: { deletedAt: null } },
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
      // Answered in Facebook's own app? The thread says. One that can't be read is still waiting, as far as anyone knows.
      const thread = e.threadId ? await readThread({ workspaceId: e.workspaceId, conversationId: e.threadId, accountId: e.accountId, limit: 40 }).catch(() => []) : [];
      if (e.threadId && answeredThere(e.receivedAt, thread)) { await markAnswered(e.workspaceId, e.threadId); continue; }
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
  const rows = await db.socialInboxEvent.findMany({ where: { workspaceId, readAt: null, kind: "message" }, select: { threadId: true, accountId: true } });
  return new Set(rows.map(threadKey));
}

/** A reply went out: what had arrived in that thread is no longer waiting. Under a post, only what the person answered wrote. */
export async function markAnswered(workspaceId: string, threadId: string, commentBy?: string): Promise<void> {
  await db.socialInboxEvent.updateMany({ where: { workspaceId, threadId, readAt: null, ...(commentBy ? { kind: "comment", authorName: commentBy } : {}) }, data: { readAt: new Date() } });
}
