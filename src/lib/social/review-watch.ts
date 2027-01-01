import { db } from "@/lib/db";
import { OWN } from "@/lib/social/account-shares";
import { answeredReviews, threadLink, untoldReviews } from "@/lib/social/message-notices";
import { listInboxReviews } from "@/lib/zernio/inbox";
import { reviewPreview } from "@/lib/zernio/notices";
import { recordInbox } from "@/lib/zernio/notices-apply";

/**
 * Reviews are read once an hour as well as announced (2026-12-31). Zernio tells us about one only where the webhook asks
 * for reviews, and the older ones were made for comments and messages, so a bad review could stand unseen for weeks. What
 * is new goes in as an arrival, like a webhook's; one answered on Google or Facebook itself stops counting as new.
 * It only reads there. `npm run eval:message-notices-db`.
 */

type Listed = Awaited<ReturnType<typeof listInboxReviews>>[number];

/**
 * A review we were told about under another name than the list gives it (a notice may name it another way) takes the
 * list's: Engage opens, answers and sets aside by that one, so its notice led nowhere and never closed.
 */
async function takeListName(workspaceId: string, r: Listed, listed: string[]): Promise<boolean> {
  const preview = reviewPreview(r.rating, r.text).trim().slice(0, 300) || null;
  if (!r.reviewerName || !preview) return false;
  const e = await db.socialInboxEvent.findFirst({
    where: { workspaceId, kind: "review", accountId: r.accountId, authorName: r.reviewerName.slice(0, 120), preview, OR: [{ threadId: null }, { threadId: { notIn: listed } }] },
    orderBy: { receivedAt: "desc" }, select: { id: true, threadId: true, accountId: true },
  });
  if (!e) return false;
  await db.socialInboxEvent.update({ where: { id: e.id }, data: { threadId: r.id } });
  if (e.threadId) await db.notification.updateMany({ where: { workspaceId, kind: "customer_review", entityId: e.threadId }, data: { entityId: r.id, url: threadLink({ kind: "review", threadId: r.id, accountId: r.accountId }) } });
  return true;
}

/** Networks whose accounts can be reviewed. */
const REVIEWED = ["facebook", "googlebusiness"];

export async function watchReviews(now = new Date(), read: typeof listInboxReviews = listInboxReviews): Promise<number> {
  const accounts = await db.zernioAccount.findMany({
    where: { ...OWN, status: "connected", platform: { in: REVIEWED, mode: "insensitive" }, workspace: { deletedAt: null, zernioProfileId: { not: null } } },
    select: { workspaceId: true, accountId: true, workspace: { select: { zernioProfileId: true } } },
  });
  const byWorkspace = new Map<string, { profileId: string; ids: Set<string> }>();
  for (const a of accounts) {
    const w = byWorkspace.get(a.workspaceId) ?? { profileId: a.workspace.zernioProfileId!, ids: new Set<string>() };
    w.ids.add(a.accountId);
    byWorkspace.set(a.workspaceId, w);
  }
  let told = 0;
  for (const [workspaceId, w] of byWorkspace) {
    try {
      // ⚠ Only this workspace's own accounts: one Zernio key can see several companies'.
      const reviews = (await read({ workspaceId, profileId: w.profileId, limit: 50 })).filter((r) => w.ids.has(r.accountId));
      if (!reviews.length) continue;
      const listed = reviews.map((r) => r.id);
      const known = new Set((await db.socialInboxEvent.findMany({ where: { workspaceId, kind: "review", threadId: { in: listed } }, select: { threadId: true } })).map((r) => r.threadId!));
      for (const r of reviews) if (r.id && !known.has(r.id) && await takeListName(workspaceId, r, listed)) known.add(r.id);
      // Somebody already dealt with it in Engage, before this look.
      const dealtWith = await db.socialInboxItemState.findMany({ where: { workspaceId, kind: "review", targetId: { in: listed } }, select: { targetId: true } });
      const skip = new Set([...known, ...dealtWith.map((s) => s.targetId)]);
      for (const r of untoldReviews(reviews, skip, now)) {
        const got = await recordInbox(workspaceId, `review:${r.id}`, {
          kind: "review", platform: r.platform, accountId: r.accountId, threadId: r.id, authorName: r.reviewerName, preview: reviewPreview(r.rating, r.text),
        }, false);
        if (got.body.recorded) told++;
      }
      const done = answeredReviews(reviews, known);
      if (done.length) await db.socialInboxEvent.updateMany({ where: { workspaceId, kind: "review", threadId: { in: done }, readAt: null }, data: { readAt: now } });
    } catch (e) {
      console.warn(`[reviews] ${workspaceId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return told;
}
