import { db } from "@/lib/db";
import { REPLY_WINDOW_MS } from "@/lib/inbox-team-shared";
import { withLock } from "@/lib/lock";
import { SAID_AGAIN } from "@/lib/notice-settle";
import { notify } from "@/lib/notify";
import { answeredThere, ARRIVAL, arrivalKind, lastCall, newComment, newMessage, newReview, reminderDue, threadKey, threadLink, type Arrival, type ArrivalKind } from "@/lib/social/message-notices";
import { getPostingTimeZone } from "@/lib/social/slots";
import { listInboxMessages } from "@/lib/zernio/inbox";

/** Tell the team about a direct message, a comment or a review; about a message once more before the network stops taking a reply (lib/social/message-notices.ts). */

/** Whoever has the thread; else every editor and admin. */
async function whoAnswers(workspaceId: string, kind: ArrivalKind, key: string): Promise<string[]> {
  const [team, given] = await Promise.all([
    db.membership.findMany({ where: { workspaceId, status: "active", role: { in: ["ADMIN", "EDITOR"] } }, select: { userId: true } }),
    db.engageAssignment.findUnique({ where: { workspaceId_kind_targetId: { workspaceId, kind: ARRIVAL[kind].state, targetId: key } }, select: { assigneeId: true } }),
  ]);
  const ids = team.map((m) => m.userId);
  return given && ids.includes(given.assigneeId) ? [given.assigneeId] : ids;
}

/** Comments of this thread nobody has marked or answered, newest first. */
const waitingComments = (workspaceId: string, e: Arrival) =>
  db.socialInboxEvent.findMany({ where: { workspaceId, kind: "comment", threadId: e.threadId, accountId: e.accountId, readAt: null }, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: 200 });

/** Words written within the hour go into the notice already there. Later ones are news again: a new notice, on top of the list, with its alert. */
const SAME_NOTICE_MS = 60 * 60_000;

/** Something arrived. Someone whose notice of this thread is new and unread gets the newest words in it, not a second one. */
export async function tellAboutArrival(workspaceId: string, e: Arrival): Promise<void> {
  // Deleted and kept for 30 days: it is recorded, for a restore, and nobody's phone rings about it.
  if (!(await db.workspace.count({ where: { id: workspaceId, deletedAt: null } }))) return;
  const kind = arrivalKind(e.kind), about = ARRIVAL[kind], key = threadKey(e);
  const tell = async () => {
    // ⚠ Of two at once, whichever had its turn last put its words there: the newest one's are asked for instead.
    const newest = kind === "message" && e.threadId ? await db.socialInboxEvent.findFirst({ where: { workspaceId, kind: "message", threadId: e.threadId, accountId: e.accountId, readAt: null }, orderBy: [{ receivedAt: "desc" }, { id: "desc" }] }) : null;
    let said = kind === "review" ? newReview(e) : newMessage(newest ?? e);
    if (kind === "comment") {
      const waiting = await waitingComments(workspaceId, e);
      // Answered or marked while this waited its turn.
      if (!waiting.length) return;
      said = newComment(waiting[0], waiting.length);
    }
    const open = { workspaceId, kind: about.notice, entityId: key, readAt: null };
    // ⚠ Only quietly rewritten, a notice from Monday said nothing of Friday's message to someone who hadn't opened it.
    await db.notification.updateMany({ where: { ...open, createdAt: { lt: new Date(Date.now() - SAME_NOTICE_MS) } }, data: { readAt: new Date(), settled: SAID_AGAIN } });
    const [people, told] = await Promise.all([whoAnswers(workspaceId, kind, key), db.notification.findMany({ where: open, select: { userId: true } })]);
    if (told.length && (e.preview || kind === "comment")) await db.notification.updateMany({ where: open, data: said });
    const has = new Set(told.map((t) => t.userId));
    const userIds = people.filter((id) => !has.has(id));
    if (userIds.length) await notify({ workspaceId, kind: about.notice, ...said, path: threadLink(e), entityType: about.type, entityId: key, userIds });
  };
  // People write two lines in a row: the second waits for the first's notice and puts its words there.
  for (let tries = 0; tries < 15; tries++) {
    const got = await withLock(`${about.notice}-notice:${workspaceId}:${key}`, tell, { ttlMs: 30_000 });
    if (got.ran) return;
    if (got.reason === "unavailable") break;
    // A busy post: a later comment is on its way and says it for this one too.
    if (kind === "comment" && tries > 0) {
      const newest = (await waitingComments(workspaceId, e))[0];
      if (newest && (newest.authorName !== e.authorName || newest.preview !== e.preview)) return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  // ⚠ A lock that can't be had is no reason to say nothing: twice is better than never.
  await tell();
}

/** The reminders due now, in every workspace. Each arrival is reminded about once. Returns how many were sent. */
export async function remindAboutMessages(now = new Date(), readThread: typeof listInboxMessages = listInboxMessages): Promise<number> {
  const rows = await db.socialInboxEvent.findMany({
    where: { readAt: null, kind: "message", receivedAt: { gt: new Date(now.getTime() - REPLY_WINDOW_MS) }, workspace: { deletedAt: null } },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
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
      const key = threadKey(e), about = ARRIVAL.message, userIds = await whoAnswers(e.workspaceId, "message", key);
      if (!userIds.length) continue;
      await db.notification.updateMany({ where: { workspaceId: e.workspaceId, kind: about.notice, entityId: key, readAt: null }, data: { readAt: now, settled: SAID_AGAIN } });
      await notify({ workspaceId: e.workspaceId, kind: about.notice, ...lastCall(e, now), path: threadLink(e), entityType: about.type, entityId: key, userIds });
      sent++;
    } catch (x) {
      console.warn(`[messages] ${e.workspaceId}: ${x instanceof Error ? x.message : String(x)}`);
    }
  }
  return sent;
}

/** What nobody has answered or marked, as "<message | comment | review>:<thread>". */
export async function unseenThreads(workspaceId: string): Promise<Set<string>> {
  const rows = await db.socialInboxEvent.findMany({ where: { workspaceId, readAt: null }, select: { kind: true, threadId: true, accountId: true } });
  return new Set(rows.map((r) => `${arrivalKind(r.kind)}:${threadKey(r)}`));
}

/** A reply went out, or somebody marked it (`upTo`: what they could see): what had arrived in that thread is no longer waiting. Under a post, only what the person answered wrote. */
export async function markAnswered(workspaceId: string, threadId: string, commentBy?: string, upTo?: Date): Promise<void> {
  await db.socialInboxEvent.updateMany({ where: { workspaceId, threadId, readAt: null, ...(commentBy ? { kind: "comment", authorName: commentBy.slice(0, 120) } : {}), ...(upTo ? { receivedAt: { lte: upTo } } : {}) }, data: { readAt: new Date() } });
}
