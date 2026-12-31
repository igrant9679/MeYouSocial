import { db } from "@/lib/db";
import { articleOf, isBatch, replaced, SAID_AGAIN, settledBy, socialPostOf, type Facts, type Notice } from "@/lib/notice-settle";
import { asideStill } from "@/lib/social/item-state";
import { NOTICE_KIND } from "@/lib/social/message-notices";
import { unseenThreads } from "@/lib/social/message-notices-run";
import { networkFor } from "@/lib/social/networks";
import { troubleWith } from "@/lib/social/overview";

/**
 * Closes the unread notices whose matter is settled (`lib/notice-settle.ts` says which): marked read, with why. Runs every
 * few minutes for everybody, and for one person as they open Notifications. It reads and marks; it never deletes a notice,
 * sends anything or calls out. `npm run eval:notice-settle-db`.
 */

/** Unread notices looked at in one workspace at a time, newest first. */
const MOST = 1000;

async function factsFor(workspaceId: string, list: Notice[], now: Date): Promise<Facts> {
  const ids = (pick: (n: Notice) => string | null | undefined) => [...new Set(list.map(pick).filter((x): x is string => !!x))];
  const own = (type: string) => ids((n) => (n.entityType === type ? n.entityId : null));
  const has = (test: (n: Notice) => boolean) => list.some(test);
  const [posts, articles, inArticles, ideas, tasks, threads] = [ids(socialPostOf), ids(articleOf), own("blog_post"), own("blog_idea"), has((n) => n.entityType === "task"), has((n) => !!n.entityType?.startsWith("inbox_"))];
  const jobNames = own("job_name");
  const nets = [...new Set(own("social_account").flatMap((id) => id.slice(id.indexOf(":") + 1).split(",")))].filter(Boolean);
  const [p, a, i, c, img, acc, sent, wp, jobs, open, drafts, owners, aside, pending, unseen] = await Promise.all([
    posts.length ? db.socialPost.findMany({ where: { workspaceId, id: { in: posts } }, select: { id: true, status: true, approval: true } }) : [],
    articles.length ? db.blogPost.findMany({ where: { workspaceId, id: { in: articles } }, select: { id: true, status: true, publishedAt: true, retiredAt: true, reviewerId: true } }) : [],
    ideas.length ? db.blogIdea.findMany({ where: { workspaceId, id: { in: ideas } }, select: { id: true, status: true } }) : [],
    inArticles.length ? db.blogCitation.findMany({ where: { id: { in: inArticles }, post: { workspaceId } }, select: { id: true, verified: true } }) : [],
    inArticles.length ? db.blogImage.findMany({ where: { id: { in: inArticles }, post: { workspaceId } }, select: { id: true, status: true } }) : [],
    has((n) => n.entityType === "zernioAccount" || n.entityType === "social_account") ? db.zernioAccount.findMany({ where: { workspaceId } }) : [],
    Promise.all(nets.map(async (net) => [net, (await db.socialPost.findFirst({
      where: { workspaceId, publishedAt: { not: null }, targets: { some: { provider: { equals: net, mode: "insensitive" }, status: "posted" } } },
      orderBy: { publishedAt: "desc" }, select: { publishedAt: true },
    }))?.publishedAt ?? null] as const)),
    own("wordpress").length ? db.wordPressConnection.findMany({ where: { workspaceId }, select: { id: true, status: true } }) : [],
    Promise.all(jobNames.map(async (name) => {
      const [failed, done] = await Promise.all([
        db.job.count({ where: { workspaceId, name, state: "failed" } }),
        db.job.findFirst({ where: { workspaceId, name, state: "done", finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
      ]);
      return [name, { failed, lastDone: done?.finishedAt ?? null }] as const;
    })),
    tasks ? db.task.findMany({ where: { workspaceId, status: { not: "done" }, assigneeId: { not: null } }, select: { id: true, assigneeId: true, title: true } }) : [],
    own("zernio_post").length ? db.inboxReplyDraft.findMany({ where: { workspaceId, kind: "comment" }, select: { targetId: true } }) : [],
    threads ? db.engageAssignment.findMany({ where: { workspaceId }, select: { kind: true, targetId: true, assigneeId: true } }) : [],
    threads ? asideStill(workspaceId) : [],
    has(isBatch) ? db.socialPost.findFirst({ where: { workspaceId, approval: "pending" }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }) : null,
    has((n) => n.kind === NOTICE_KIND) ? unseenThreads(workspaceId) : new Set<string>(),
  ]);
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
  return {
    now, posts: byId(p), articles: byId(a), ideas: byId(i), citations: byId(c), images: byId(img), wordpress: byId(wp),
    accounts: acc.map((x) => ({ network: networkFor(x.platform)?.provider ?? x.platform.toLowerCase(), label: networkFor(x.platform)?.label ?? x.platform, broken: troubleWith(x)?.severity === "warn", checkedAt: x.healthCheckedAt })),
    lastSent: new Map(sent.filter((s): s is readonly [string, Date] => !!s[1])),
    jobs: new Map(jobs),
    openTasks: new Set(open.flatMap((t) => [`${t.assigneeId}|${t.id}`, `${t.assigneeId}|${t.title}`])),
    replyDrafts: new Set(drafts.map((d) => d.targetId)),
    threadOwner: new Map(owners.map((o) => [`${o.kind}:${o.targetId}`, o.assigneeId])),
    setAside: new Set(aside.map((s) => `${s.kind}:${s.targetId}`)),
    unseen,
    oldestPending: pending?.createdAt ?? null,
  };
}

/** One workspace's unread notices (or one person's there). Returns how many it closed. */
export async function settleNotices(workspaceId: string, userId?: string, now = new Date()): Promise<number> {
  const list: Notice[] = await db.notification.findMany({
    where: { workspaceId, readAt: null, ...(userId ? { userId } : {}) },
    orderBy: { createdAt: "desc" }, take: MOST,
    select: { id: true, userId: true, kind: true, title: true, url: true, entityType: true, entityId: true, createdAt: true },
  });
  if (!list.length) return 0;
  const facts = await factsFor(workspaceId, list, now);
  const again = replaced(list);
  const why = new Map<string, string[]>();
  for (const n of list) {
    const reason = settledBy(n, facts) ?? (again.has(n.id) ? SAID_AGAIN : null);
    if (reason) why.set(reason, [...(why.get(reason) ?? []), n.id]);
  }
  let closed = 0;
  for (const [settled, ids] of why) closed += (await db.notification.updateMany({ where: { id: { in: ids }, readAt: null }, data: { readAt: now, settled } })).count;
  return closed;
}

/** Every workspace with something unread. One that can't be read keeps its notices and doesn't stop the others. */
export async function settleAllNotices(): Promise<number> {
  const rows = await db.notification.groupBy({ by: ["workspaceId"], where: { readAt: null, workspace: { deletedAt: null } } });
  let closed = 0;
  for (const { workspaceId } of rows) {
    try {
      closed += await settleNotices(workspaceId);
    } catch (e) {
      console.warn(`[notices] ${workspaceId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return closed;
}
