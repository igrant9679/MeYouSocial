import { ASK_KIND, addSuggested, parseQuestions, type Asked } from "@/lib/ask-expert";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { openShare, type OpenShare } from "@/lib/share-links";

/** The database half of "Ask someone who knows" (lib/ask-expert.ts). */

/** The questions a person can still answer on an article. */
export const openQuestionsOf = (workspaceId: string, postId: string) =>
  db.blogFinding.findMany({ where: { workspaceId, postId, kind: "knowledge", status: "open" }, orderBy: { createdAt: "asc" }, select: { id: true, questions: true, suggested: true } });

/** Who is being asked, by article: links still open. */
export async function askedFor(workspaceId: string, postIds: string[]): Promise<Map<string, Asked>> {
  if (!postIds.length) return new Map();
  const rows = await db.shareLink.findMany({
    where: { workspaceId, kind: ASK_KIND, targetKey: { in: postIds }, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "asc" }, select: { id: true, targetKey: true, label: true, expiresAt: true, views: true },
  });
  return new Map(rows.map((r) => [r.targetKey, { id: r.id, name: r.label ?? "Someone", until: r.expiresAt, views: r.views }]));
}

/** What a link opens: the article's title, its open questions and who asks. Null when the link doesn't open one. */
export async function askedPage(token: string) {
  const share = await openShare(token);
  if (!share || share.kind !== ASK_KIND) return null;
  const [post, link, findings] = await Promise.all([
    db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true, status: true } }),
    db.shareLink.findUnique({ where: { id: share.id }, select: { createdById: true } }),
    openQuestionsOf(share.workspaceId, share.targetKey),
  ]);
  if (!post) return null;
  const sender = link?.createdById ? await db.membership.findFirst({ where: { workspaceId: share.workspaceId, userId: link.createdById, status: "active" }, select: { userId: true, user: { select: { name: true } } } }) : null;
  return { share, post, findings: findings.map((f) => ({ ...f, asks: parseQuestions(f.questions).slice(0, 3) })).filter((f) => f.asks.length), senderId: sender?.userId ?? null, senderName: sender?.user.name ?? null };
}

export type AnswerResult = { ok: true; answered: number } | { ok: false; message: string };

/** Keep what they typed (`<findingId>:<n>` → text) beside each question, close the link and tell whoever asked. */
export async function takeAnswers(token: string, read: (findingId: string, n: number) => unknown): Promise<AnswerResult> {
  const page = await askedPage(token);
  if (!page) return { ok: false, message: "This link doesn't open any more, so nothing was sent. Copy your answers and ask whoever sent it for a new one." };
  const { share, post, findings } = page;
  const by = share.label ?? "Someone";
  const at = new Date();
  const updates = findings.flatMap((f) => {
    const answers = f.asks.map((_, n) => String(read(f.id, n) ?? ""));
    const next = addSuggested(f.suggested, answers, by, at.toISOString(), f.asks.length);
    return next ? [{ id: f.id, next, n: answers.filter((a) => a.trim()).length }] : [];
  });
  if (!findings.length) return { ok: false, message: "The team has answered these since you opened the page, so nothing was sent." };
  if (!updates.length) return { ok: false, message: "Every box is empty. Answer at least one question, then send." };
  const answered = updates.reduce((n, u) => n + u.n, 0);
  const total = findings.reduce((n, f) => n + f.asks.length, 0);
  // The link is spent and the answers kept together: two presses, or two tabs, give one answer.
  const taken = await db.$transaction(async (tx) => {
    const spent = await tx.shareLink.updateMany({ where: { id: share.id, revokedAt: null }, data: { revokedAt: at, answer: "answered", answeredAt: at, answeredTitle: post.title.slice(0, 200) } });
    if (spent.count !== 1) return false;
    for (const u of updates) await tx.blogFinding.updateMany({ where: { id: u.id, workspaceId: share.workspaceId, status: "open" }, data: { suggested: u.next } });
    return true;
  });
  if (!taken) return { ok: false, message: "These answers were already sent." };
  await told(share, post, page.senderId, by, answered, total);
  return { ok: true, answered };
}

async function told(share: OpenShare, post: { id: string; title: string; status: string }, senderId: string | null, by: string, answered: number, total: number) {
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "blog.questions_answered_by_link", entityType: "blog_post", entityId: post.id, meta: { by, answered, of: total, linkId: share.id, sentBy: senderId } });
  // The Inbox lists the questions of articles still on their way; a live one's wait on its own page.
  const inInbox = ["drafting", "draft_review", "final_approval"].includes(post.status);
  await notify({
    workspaceId: share.workspaceId, kind: "assigned", ...(senderId ? { userIds: [senderId] } : {}), entityType: "blog_post", entityId: post.id, path: inInbox ? `/inbox?at=article:${post.id}` : `/blog/${post.id}?open=improve#improve`,
    title: `${by} answered ${answered} of ${total} question${total === 1 ? "" : "s"} on “${post.title.slice(0, 120)}”`,
    body: "Nothing has gone into the article yet: read the answers in the question's boxes, change what you like, then save them.",
  });
}
