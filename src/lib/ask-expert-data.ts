import { ASK_KIND, addSuggested, cleanAnswer, parseQuestions, wasAsked, type Asked } from "@/lib/ask-expert";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { groupsOf } from "@/lib/link-group-data";
import { notify } from "@/lib/notify";
import { openShare, verifyShareToken, type OpenShare } from "@/lib/share-links";

/** The database half of "Ask someone who knows" (lib/ask-expert.ts). */

/** An article's questions for a person, answered or not. */
const questionsOf = (workspaceId: string, postId: string) =>
  db.blogFinding.findMany({ where: { workspaceId, postId, kind: "knowledge" }, orderBy: { createdAt: "asc" }, select: { id: true, status: true, questions: true, suggested: true, createdAt: true } });

/** …those a person can still answer. */
export const openQuestionsOf = async (workspaceId: string, postId: string) => (await questionsOf(workspaceId, postId)).filter((f) => f.status === "open");

/** Who is being asked, by article: links still open. */
export async function askedFor(workspaceId: string, postIds: string[]): Promise<Map<string, Asked>> {
  if (!postIds.length) return new Map();
  const rows = await db.shareLink.findMany({
    where: { workspaceId, kind: ASK_KIND, targetKey: { in: postIds }, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "asc" }, select: { id: true, targetKey: true, label: true, createdAt: true, expiresAt: true, views: true, groupId: true },
  });
  const groups = await groupsOf(workspaceId, rows.map((r) => r.groupId));
  return new Map(rows.map((r) => [r.targetKey, { id: r.id, name: r.label ?? "Someone", since: r.createdAt, until: r.expiresAt, views: r.views, group: groups.get(r.groupId ?? "") ?? null }]));
}

/** What a link opens: the article's title, the questions it asked that are still open, and who asks. Null when the link doesn't open one. */
export async function askedPage(token: string) {
  const share = await openShare(token);
  if (!share || share.kind !== ASK_KIND) return null;
  const [post, link, findings] = await Promise.all([
    db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true } }),
    db.shareLink.findUnique({ where: { id: share.id }, select: { createdById: true, createdAt: true } }),
    questionsOf(share.workspaceId, share.targetKey),
  ]);
  if (!post || !link) return null;
  const sender = link.createdById ? await db.membership.findFirst({ where: { workspaceId: share.workspaceId, userId: link.createdById, status: "active" }, select: { userId: true, user: { select: { name: true } } } }) : null;
  const asked = findings.filter((f) => wasAsked(link.createdAt, f)).map((f) => ({ ...f, asks: parseQuestions(f.questions).slice(0, 3) })).filter((f) => f.asks.length);
  return { share, post, findings: asked.filter((f) => f.status === "open"), closed: asked.filter((f) => f.status !== "open"), senderId: sender?.userId ?? null, senderName: sender?.user.name ?? null };
}

/** The article a link was for, once its answers were sent; null for any other link. What a sent link shows. */
export async function sentPage(token: string): Promise<{ postId: string } | null> {
  const id = verifyShareToken(token);
  const link = id ? await db.shareLink.findFirst({ where: { id, kind: ASK_KIND, answeredAt: { not: null }, workspace: { deletedAt: null } }, select: { targetKey: true } }) : null;
  return link ? { postId: link.targetKey } : null;
}

export type AnswerResult = { ok: true; answered: number } | { ok: false; message: string };

/** Keep what they typed (`<findingId>:<n>` → text) beside each question, close the link and tell whoever asked. */
export async function takeAnswers(token: string, read: (findingId: string, n: number) => unknown): Promise<AnswerResult> {
  const page = await askedPage(token);
  if (!page) return { ok: false, message: "This link doesn't open any more, so nothing was sent. Copy your answers and ask whoever sent it for a new one." };
  const { share, post, findings, closed } = page;
  const by = share.label ?? "Someone";
  const at = new Date();
  // ⚠ A question the team closed while they were writing keeps its answer too: its card shows it (`notSaved`).
  const updates = [...findings, ...closed].flatMap((f) => {
    const answers = f.asks.map((_, n) => String(read(f.id, n) ?? ""));
    const next = addSuggested(f.suggested, answers, by, at.toISOString(), f.asks.length);
    return next ? [{ id: f.id, open: f.status === "open", asks: f.asks.length, next, n: answers.filter((a) => cleanAnswer(a)).length }] : [];
  });
  if (!updates.length) return { ok: false, message: findings.length ? "Every box is empty. Answer at least one question, then send." : "The team has closed these questions since you opened the page, so there is nothing left to send." };
  const sum = (rows: typeof updates, k: "n" | "asks") => rows.reduce((n, u) => n + u[k], 0);
  const late = updates.filter((u) => !u.open);
  const answered = sum(updates, "n");
  const total = findings.reduce((n, f) => n + f.asks.length, 0) + sum(late, "asks");
  // The link is spent and the answers kept together: two presses, or two tabs, give one answer.
  const taken = await db.$transaction(async (tx) => {
    const spent = await tx.shareLink.updateMany({ where: { id: share.id, revokedAt: null }, data: { revokedAt: at, answer: "answered", answeredAt: at, answeredTitle: post.title.slice(0, 200) } });
    if (spent.count !== 1) return false;
    for (const u of updates) await tx.blogFinding.updateMany({ where: { id: u.id, workspaceId: share.workspaceId }, data: { suggested: u.next } });
    return true;
  });
  if (!taken) return { ok: false, message: "These answers were already sent." };
  await told(share, post, page.senderId, by, answered, total, sum(late, "n"));
  return { ok: true, answered };
}

async function told(share: OpenShare, post: { id: string; title: string }, senderId: string | null, by: string, answered: number, total: number, late: number) {
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "blog.questions_answered_by_link", entityType: "blog_post", entityId: post.id, meta: { by, answered, of: total, linkId: share.id, sentBy: senderId } });
  // Whoever asked may have set the article aside until they heard back: they have.
  if (senderId) await db.inboxSnooze.deleteMany({ where: { workspaceId: share.workspaceId, userId: senderId, itemKey: `article:${post.id}` } });
  await notify({
    workspaceId: share.workspaceId, kind: "assigned", ...(senderId ? { userIds: [senderId] } : {}), entityType: "blog_post", entityId: post.id,
    // The article's own page: the Inbox may not be listing it (set aside, live, or behind its first articles).
    path: `/blog/${post.id}?open=improve#improve`,
    title: `${by} answered ${answered} of ${total} question${total === 1 ? "" : "s"} on “${post.title.slice(0, 120)}”`,
    body: [
      late < answered ? "Nothing has gone into the article yet: read the answers in the question's boxes, change what you like, then save them." : null,
      late ? `${late === answered ? "The questions were" : `${late} of them ${late === 1 ? "is" : "are"} for a question that was`} closed before the answer came: read it on the question's card.` : null,
    ].filter(Boolean).join(" "),
  });
}
