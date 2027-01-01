import { DUE_ON_SITE } from "@/lib/web-handoff";
import { ARRIVAL, arrivalOf } from "@/lib/social/message-notices";

/**
 * When a notice is done with (2026-12-31). A notice stayed unread until somebody pressed it, so "needs approval" went on
 * counting for weeks after the post was approved and sent: one person had 134 unread, nearly all about finished matters,
 * and a bell that always says 9+ is a bell nobody looks at. A notice that asks for something now closes itself once what
 * it asked for is settled, and says why.
 *
 * ⚠ When the state isn't known, or the matter is open, the answer is null: the notice stays unread. News ("was published",
 * a comment, a mention, a security change) is the person's to read and never closes on its own, except when what it is
 * about no longer exists. Pure decisions; the reads are `lib/notice-settle-run.ts`. `npm run eval:notice-settle`.
 */

export type Notice = {
  id: string; userId: string; kind: string; title: string; url: string | null;
  entityType: string | null; entityId: string | null; createdAt: Date;
};

type PostFact = { status: string; approval: string | null };
type ArticleFact = { status: string; publishedAt: Date | null; retiredAt: Date | null; reviewerId: string | null; scheduledAt?: Date | null };
type AccountFact = { /** The network's slug. */ network: string; label: string; broken: boolean; checkedAt: Date | null };

/** One workspace's state. A lookup holds every id asked for that exists, so an id that isn't in it is gone. */
export type Facts = {
  now: Date;
  posts: Map<string, PostFact>;
  articles: Map<string, ArticleFact>;
  ideas: Map<string, { status: string }>;
  citations: Map<string, { verified: boolean }>;
  images: Map<string, { status: string }>;
  accounts: AccountFact[];
  /** The last time a post went out on each network. */
  lastSent: Map<string, Date>;
  wordpress: Map<string, { status: string }>;
  /** Background jobs by name: how many stand failed, and when one last finished. */
  jobs: Map<string, { failed: number; lastDone: Date | null }>;
  /** Every open task, as "<user>|<its id>" and "<user>|<title>" (notices before 2027 carry no id). */
  openTasks: Set<string>;
  /** Posts whose comment reply still waits for a yes. */
  replyDrafts: Set<string>;
  /** "<kind>:<thread>" → who has it, and what was set aside. */
  threadOwner: Map<string, string>;
  setAside: Set<string>;
  /** What arrived in Engage that nobody has answered or marked, as "<message | comment | review>:<thread>". */
  unseen: Set<string>;
  /** Notices about several posts (`isBatch`), by their own id, of which at least one post still waits for a yes. */
  batchWaits: Set<string>;
  /** Customer stories nobody has decided on. */
  storiesWaiting: Set<string>;
};

const DAY = 86_400_000;

/** The article a notice is about: its address says so (a claim's or an image's notice carries the claim's or image's id). */
export function articleOf(n: Pick<Notice, "url" | "entityType" | "entityId">): string | null {
  if (n.entityType !== "blog_post") return null;
  return n.url?.match(/^\/blog\/([a-z0-9]{20,})(?=[/?#]|$)/)?.[1] ?? n.entityId;
}

/** The id of a social post a notice is about; one with something added ("<id>:reconnect") is news about it. */
export const socialPostOf = (n: Pick<Notice, "entityType" | "entityId">): string | null =>
  n.entityType === "social_post" && n.entityId && !n.entityId.includes(":") ? n.entityId : null;

/** Posts held in one go (captions, a feed, a spreadsheet). A spreadsheet's notice pointed at /social until 31 December 2026. */
export const isBatch = (n: Pick<Notice, "kind" | "url" | "entityType">): boolean =>
  n.kind === "approval_needed" && n.entityType !== "social_post" && n.entityType !== "blog_post" && (n.url === "/social" || !!n.url?.startsWith("/social/approvals"));

/** Kinds where the same thing said again replaces what was said before. A second comment is a second comment. */
const REPLACED = new Set(["approval_needed", "publish_failed", "account_broken", "generation_failed", "job_failed"]);
export const SAID_AGAIN = "A newer notice says the same.";

/** Ids of the older notices that a newer one repeats: the same person, kind, matter and title. */
export function replaced(list: Notice[]): Set<string> {
  const seen = new Set<string>(), out = new Set<string>();
  for (const n of [...list].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    // Without a matter, only an account's state repeats: two batches of imported posts are two batches.
    if (!REPLACED.has(n.kind) || (!n.entityId && n.kind !== "account_broken")) continue;
    const key = [n.userId, n.kind, n.entityId ?? "", n.title].join("|");
    if (seen.has(key)) out.add(n.id);
    else seen.add(key);
  }
  return out;
}

/** How the notice that a finished article was found on the website ends. */
export const ON_YOUR_SITE = "is on your website";

const after = (d: Date | null | undefined, n: Notice) => !!d && d.getTime() > n.createdAt.getTime();

/** Why this notice is done with, in a sentence, or null while it isn't (or nobody can tell). */
export function settledBy(n: Notice, f: Facts): string | null {
  return aboutPost(n, f) ?? aboutArticle(n, f) ?? aboutTheRest(n, f);
}

function aboutPost(n: Notice, f: Facts): string | null {
  const id = socialPostOf(n);
  if (!id) return null;
  const p = f.posts.get(id);
  if (!p) return "The post was deleted.";
  if (n.kind === "approval_needed") {
    if (p.approval === "pending") return null;
    return p.approval === "approved" ? "The post was approved." : p.approval === "changes" ? "Changes were asked for." : "The post no longer needs approval.";
  }
  if (n.kind === "publish_failed") {
    return p.status === "posted" ? "The post has gone out." : p.status === "draft" ? "The post is back in Drafts." : p.status === "scheduled" ? "The post has a new time." : null;
  }
  if (n.kind === "scheduled") return p.status === "scheduled" ? null : p.status === "draft" ? "The post is back in Drafts." : "The time has passed.";
  return null;
}

function aboutArticle(n: Notice, f: Facts): string | null {
  const id = articleOf(n);
  if (!id) return null;
  const a = f.articles.get(id);
  if (!a) return "The article was deleted.";
  if (a.retiredAt && !["comment", "mentioned", "approval_decided", "published"].includes(n.kind)) return "The article was retired.";
  if (n.kind === "approval_needed") {
    const stage = n.title.endsWith("is waiting for final approval") ? "final_approval" : n.title.endsWith("is ready for draft review") ? "draft_review" : null;
    if (!stage || a.status === stage) return null;
    return a.status === "published" ? "The article was published." : "The article has moved on.";
  }
  if (n.kind === "publish_failed") return a.status === "final_approval" ? null : a.status === "published" ? "The article was published." : "The article went back to review.";
  // Found on the website by lib/seen-live-run.ts: an admin was asked to check the page and mark it.
  if (n.kind === "published" && n.title.endsWith(ON_YOUR_SITE)) return a.status === "published" ? "The article is marked as published." : a.status === "final_approval" ? null : "The article went back to review.";
  // Its day came and a person has to put it on the website (lib/web-handoff-data.ts).
  if (n.kind === "scheduled" && n.title.endsWith(DUE_ON_SITE)) {
    if (a.status !== "final_approval") return a.status === "published" ? "The article is marked as published." : "The article went back to review.";
    return !a.scheduledAt ? "Its day was taken off." : a.scheduledAt > f.now ? "It has a new day." : null;
  }
  if (!["generation_failed", "assigned", "scheduled"].includes(n.kind)) return null;
  // Published AFTER the notice: answers that came in for a live article, or its next picture, still wait for somebody.
  if (a.status === "published" && after(a.publishedAt, n)) return "The article was published.";
  if (n.kind === "generation_failed" && n.entityId && n.entityId !== id) {
    if (n.title.startsWith("No source found")) {
      const c = f.citations.get(n.entityId);
      return !c ? "The claim is no longer in the list." : c.verified ? "The claim has a source." : null;
    }
    if (n.title.endsWith("keeps failing review")) {
      const i = f.images.get(n.entityId);
      return !i ? "The picture was removed." : i.status === "approved" ? "The article has its picture." : null;
    }
  }
  if (n.kind === "assigned" && n.title.startsWith("You're the reviewer for") && a.reviewerId !== n.userId) return a.reviewerId ? "Somebody else reviews it now." : "It has no reviewer any more.";
  return null;
}

function aboutTheRest(n: Notice, f: Facts): string | null {
  const id = n.entityId;
  switch (n.kind) {
    case "approval_needed":
      if (n.entityType === "zernio_post" && id) return f.replyDrafts.has(id) ? null : "The reply has been decided.";
      // ⚠ Its own posts decide, never another one that waits: one old post kept every spreadsheet's notice open.
      if (isBatch(n)) return f.batchWaits.has(n.id) ? null : "The posts have been decided.";
      return null;
    case "generation_failed": {
      if (id?.startsWith("rollup:")) return f.now.getTime() - n.createdAt.getTime() > 7 * DAY ? "That was over a week ago; each one was tried again by itself." : null;
      if (n.entityType !== "blog_idea" || !id) return null;
      const s = f.ideas.get(id)?.status;
      return s === undefined ? "The idea was deleted." : s === "drafted" ? "The article was written." : s === "rejected" ? "The idea was rejected." : s === "merged" ? "The idea was merged into another." : null;
    }
    case "account_broken": {
      if (n.entityType === "wordpress" && id) {
        const w = f.wordpress.get(id);
        return !w ? "The website was disconnected." : w.status === "connected" ? "The connection works again." : null;
      }
      if (n.entityType === "zernioAccount") {
        const label = n.title.replace(/ can't publish$/, "");
        const mine = f.accounts.filter((a) => a.label === label);
        if (!mine.length) return "The account was disconnected.";
        return mine.every((a) => !a.broken && after(a.checkedAt, n)) ? "The account works again." : null;
      }
      if (n.entityType === "social_account" && id) {
        // A send proved it was lost, so only a send proves it is back.
        const nets = id.slice(id.indexOf(":") + 1).split(",").filter(Boolean);
        // ⚠ Another account on the same network may be the one that sent, so none there may read as broken.
        return nets.length && nets.every((net) => after(f.lastSent.get(net), n) && !f.accounts.some((a) => a.broken && a.network === net.toLowerCase())) ? "Posts have gone out there since." : null;
      }
      return null;
    }
    case "job_failed": {
      if (n.entityType !== "job_name" || !id) return null;
      const j = f.jobs.get(id);
      if (!j?.failed) return "Nothing of this kind stands failed any more.";
      return after(j.lastDone, n) && f.now.getTime() - n.createdAt.getTime() > 3 * DAY ? "The same kind of job has worked since." : null;
    }
    case "assigned":
      if (n.entityType === "customer_story" && id) return f.storiesWaiting.has(id) ? null : "The story has been read and decided on.";
      if (n.entityType === "task") return f.openTasks.has(`${n.userId}|${id ?? n.title}`) ? null : "The task is done, or no longer yours.";
      if (n.entityType?.startsWith("inbox_") && id) {
        const key = `${n.entityType.slice(6)}:${id}`;
        if (f.setAside.has(key)) return "It was set aside.";
        const owner = f.threadOwner.get(key);
        return owner === n.userId ? null : owner ? "Somebody else has it now." : "It is no longer given to you.";
      }
      return null;
    case "message":
    case "post_comment":
    case "customer_review": {
      const kind = arrivalOf(n.kind)!;
      if (!id || f.unseen.has(`${kind}:${id}`)) return null;
      return f.setAside.has(`${ARRIVAL[kind].state}:${id}`) ? "It was set aside." : "Somebody answered it or marked it as read.";
    }
    case "ai_budget":
      return n.createdAt.toISOString().slice(0, 7) < f.now.toISOString().slice(0, 7) ? "That month is over." : null;
    default:
      return null;
  }
}
