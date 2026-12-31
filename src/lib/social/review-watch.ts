import { db } from "@/lib/db";
import { answeredReviews, untoldReviews } from "@/lib/social/message-notices";
import { listInboxReviews } from "@/lib/zernio/inbox";
import { reviewPreview } from "@/lib/zernio/notices";
import { recordInbox } from "@/lib/zernio/notices-apply";

/**
 * Reviews are read once an hour as well as announced (2026-12-31). Zernio tells us about one only where the webhook asks
 * for reviews, and the older ones were made for comments and messages, so a bad review could stand unseen for weeks. What
 * is new goes in as an arrival, like a webhook's; one answered on Google or Facebook itself stops counting as new.
 * It only reads there. `npm run eval:message-notices-db`.
 */

/** Networks whose accounts can be reviewed. */
const REVIEWED = ["facebook", "googlebusiness"];

export async function watchReviews(now = new Date(), read: typeof listInboxReviews = listInboxReviews): Promise<number> {
  const accounts = await db.zernioAccount.findMany({
    where: { status: "connected", platform: { in: REVIEWED, mode: "insensitive" }, workspace: { deletedAt: null, zernioProfileId: { not: null } } },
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
      const reviews = (await read({ workspaceId, profileId: w.profileId, limit: 25 })).filter((r) => w.ids.has(r.accountId));
      if (!reviews.length) continue;
      const known = new Set((await db.socialInboxEvent.findMany({ where: { workspaceId, kind: "review", threadId: { in: reviews.map((r) => r.id) } }, select: { threadId: true } })).map((r) => r.threadId!));
      for (const r of untoldReviews(reviews, known, now)) {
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
