import { ASK_KIND, parseQuestions, readSuggested, wasAsked } from "@/lib/ask-expert";
import { db } from "@/lib/db";
import { MORE_MAX, type LinkGroup, type Part } from "@/lib/link-group";
import { shareToken, verifyShareToken } from "@/lib/share-links";
import { HANDOFF_KIND, byHand } from "@/lib/web-handoff";

/** The database half of "one link for several articles" (lib/link-group.ts). */

type Kind = typeof ASK_KIND | typeof HANDOFF_KIND;

/** The articles an open question can be asked about. */
const ASKABLE = ["draft_review", "final_approval", "drafting"];

const openLink = () => ({ revokedAt: null, expiresAt: { gt: new Date() } });

/** For the admin: the links made together that these belong to, with the articles still open in each. A group with one left is no group. */
export async function groupsOf(workspaceId: string, groupIds: (string | null)[]): Promise<Map<string, LinkGroup>> {
  const ids = [...new Set(groupIds.filter((g): g is string => !!g))];
  if (!ids.length) return new Map();
  const links = await db.shareLink.findMany({ where: { workspaceId, groupId: { in: ids }, ...openLink() }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { kind: true, groupId: true, targetKey: true, createdAt: true } });
  const posts = new Map((await db.blogPost.findMany({ where: { workspaceId, id: { in: links.map((l) => l.targetKey) } }, select: { id: true, title: true, status: true, refreshStartedAt: true, publishedUrl: true, scheduledAt: true, findings: { where: openQuestions.where, select: { createdAt: true } } } })).map((p) => [p.id, p]));
  // The message names what the person will find: not an article whose questions were closed, nor one that is live already.
  const waits = (l: (typeof links)[number], p: { status: string; findings: { createdAt: Date }[] }) => (l.kind === ASK_KIND ? p.findings.some((f) => wasAsked(l.createdAt, f)) : p.status !== "published");
  return new Map(ids.map((id) => [id, {
    first: id,
    articles: links.filter((l) => l.groupId === id).flatMap((l) => {
      const p = posts.get(l.targetKey);
      return p && waits(l, p) ? [{ postId: p.id, title: p.title, replaces: p.refreshStartedAt ? p.publishedUrl : null, scheduledAt: p.scheduledAt }] : [];
    }),
  }]));
}

/**
 * For the person with the link: every article made with it. ⚠ One an admin turned off, or that ran out, isn't there; the
 * others still are, whichever of the links was opened. Empty for a link made on its own.
 */
export async function partsOf(token: string, kind: Kind): Promise<Part[]> {
  const id = verifyShareToken(token);
  const link = id ? await db.shareLink.findFirst({ where: { id, kind, groupId: { not: null }, workspace: { deletedAt: null } }, select: { workspaceId: true, groupId: true } }) : null;
  if (!link) return [];
  const { workspaceId, groupId } = link;
  const rows = await db.shareLink.findMany({ where: { workspaceId, kind, groupId, expiresAt: { gt: new Date() }, OR: [{ revokedAt: null }, { answeredAt: { not: null } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, targetKey: true, answeredAt: true, createdAt: true } });
  const keys = rows.map((r) => r.targetKey);
  const [posts, findings, site] = await Promise.all([
    db.blogPost.findMany({ where: { workspaceId, id: { in: keys } }, select: { id: true, title: true, status: true, body: true, refreshStartedAt: true, wpPostId: true } }),
    kind === ASK_KIND ? db.blogFinding.findMany({ where: { workspaceId, postId: { in: keys }, kind: "knowledge", status: "open" }, select: { postId: true, createdAt: true, questions: true } }) : [],
    kind === HANDOFF_KIND ? db.wordPressConnection.findUnique({ where: { workspaceId }, select: { id: true } }) : null,
  ]);
  // ⚠ What an article's own page would say: one that a check or a client's approval holds isn't "to do".
  const held = new Set<string>();
  if (kind === HANDOFF_KIND) {
    const { cantHandOff } = await import("@/lib/web-handoff-data");
    await Promise.all(posts.filter((p) => rows.some((r) => r.targetKey === p.id && !r.answeredAt)).map(async (p) => { if (await cantHandOff(workspaceId, p)) held.add(p.id); }));
  }
  const parts = rows.flatMap((r): Part[] => {
    const post = posts.find((p) => p.id === r.targetKey);
    if (!post) return [];
    const part = (state: Part["state"]): Part[] => [{ token: shareToken(r.id), title: post.title, state, here: r.id === id }];
    if (r.answeredAt) return part("done");
    if (kind === ASK_KIND) return findings.some((f) => f.postId === post.id && wasAsked(r.createdAt, f) && parseQuestions(f.questions).length) ? part("todo") : [];
    if (post.status === "published") return part("done");
    if (!byHand({ site: site !== null, refreshStartedAt: post.refreshStartedAt, wpPostId: post.wpPostId })) return [];
    return part(held.has(post.id) ? "later" : "todo");
  });
  return parts.some((p) => !p.here) ? parts : [];
}

/** An article that can go along in a new link, and how many of its questions nobody has answered. */
export type Other = { id: string; title: string; questions: number; /** Statements in a finished article that nobody has a source for. */ bare?: number };

/** Not those a colleague's answer is waiting on: that needs reading, not another person. */
const questionsIn = (rows: { questions: string; suggested: string | null }[]) => rows.reduce((n, f) => {
  const asks = parseQuestions(f.questions).slice(0, 3).length;
  return n + readSuggested(f.suggested, asks).filter((s) => !s || s.found).length;
}, 0);
const openQuestions = { where: { kind: "knowledge", status: "open" }, select: { questions: true, suggested: true } };

/** This workspace's other articles with open questions nobody was asked yet. */
export async function othersToAsk(workspaceId: string, postId: string): Promise<Other[]> {
  const asked = await db.shareLink.findMany({ where: { workspaceId, kind: ASK_KIND, ...openLink() }, select: { targetKey: true } });
  const posts = await db.blogPost.findMany({
    where: { workspaceId, id: { notIn: [postId, ...asked.map((a) => a.targetKey)] }, status: { in: ASKABLE }, findings: { some: openQuestions.where } },
    orderBy: { createdAt: "asc" }, take: MORE_MAX * 3, select: { id: true, title: true, findings: openQuestions },
  });
  return posts.map((p) => ({ id: p.id, title: p.title, questions: questionsIn(p.findings) })).filter((p) => p.questions).slice(0, MORE_MAX);
}

/** This workspace's other finished articles a person has to put on the site, that nobody has a link for. */
export async function othersToHandOff(workspaceId: string, postId: string): Promise<Other[]> {
  const { cantHandOff, handoffsFor } = await import("@/lib/web-handoff-data");
  const posts = await db.blogPost.findMany({
    where: { workspaceId, id: { not: postId }, status: "final_approval", body: { not: null } }, orderBy: { updatedAt: "asc" }, take: MORE_MAX * 2,
    select: { id: true, title: true, status: true, body: true, refreshStartedAt: true, wpPostId: true, findings: openQuestions },
  });
  const sent = await handoffsFor(workspaceId, posts.map((p) => p.id));
  const free = posts.filter((p) => !sent.has(p.id));
  const cant = await Promise.all(free.map((p) => cantHandOff(workspaceId, p)));
  const can = free.filter((_, i) => !cant[i]).slice(0, MORE_MAX);
  const bare = can.length ? await (await import("@/lib/unsourced")).unsourcedArticles(workspaceId, can.map((p) => p.id)) : [];
  return can.map((p) => ({ id: p.id, title: p.title, questions: questionsIn(p.findings), bare: bare.find((b) => b.id === p.id)?.claims.length ?? 0 }));
}

/** Turn off one article's link, or every link made with it. `off`: the articles whose link was still open. `left`: how many the address still opens. */
export async function turnOff(workspaceId: string, link: { id: string; groupId: string | null }, all: boolean): Promise<{ off: string[]; left: number }> {
  const rows = await db.shareLink.findMany({ where: { workspaceId, revokedAt: null, ...(all && link.groupId ? { groupId: link.groupId } : { id: link.id }) }, select: { id: true, targetKey: true } });
  await db.shareLink.updateMany({ where: { id: { in: rows.map((r) => r.id) }, revokedAt: null }, data: { revokedAt: new Date() } });
  // What the address still has for its reader: not a link whose questions were closed, nor one that is live already.
  const left = (await groupsOf(workspaceId, [link.groupId])).get(link.groupId ?? "")?.articles.length ?? 0;
  return { off: rows.map((r) => r.targetKey), left };
}

/** Those a link made on this article could also cover. The page drawing it has checked the article is this workspace's. */
export async function othersFor(kind: Kind, postId: string): Promise<Other[]> {
  const post = await db.blogPost.findUnique({ where: { id: postId }, select: { workspaceId: true } });
  return !post ? [] : kind === ASK_KIND ? othersToAsk(post.workspaceId, postId) : othersToHandOff(post.workspaceId, postId);
}
