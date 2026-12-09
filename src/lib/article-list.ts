import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ARTICLES_PER_PAGE, STEPS, type ArticleQuery } from "@/lib/articles-view";

/**
 * The Articles list (E-ART-08): filters by status, Topic, reviewer and a
 * title-or-keyword search, in pages. Everything lives in the URL so a filtered
 * view can be shared or bookmarked; anything unknown reads as "no filter".
 *
 * Since 2026-12-09 (the "Articles" mock-ups) the address and its words are pure in
 * `lib/articles-view.ts`, and the board reads through the same filters (`boardArticles`).
 */

export { ARTICLES_PER_PAGE, parseArticleQuery, articlesHref, type ArticleQuery } from "@/lib/articles-view";
export const ARTICLE_STATUSES = STEPS;
export type ArticleStatus = (typeof STEPS)[number];

function whereFor(workspaceId: string, q: ArticleQuery, withStatus = true): Prisma.BlogPostWhereInput {
  return {
    workspaceId,
    ...(withStatus && q.status ? { status: q.status } : {}),
    ...(q.topic ? { topicId: q.topic } : {}),
    ...(q.reviewer === "none" ? { reviewerId: null } : q.reviewer ? { reviewerId: q.reviewer } : {}),
    ...(q.q ? { OR: [{ title: { contains: q.q, mode: "insensitive" as const } }, { focusKeyword: { contains: q.q, mode: "insensitive" as const } }] } : {}),
  };
}

/** Per status, within every filter but the status itself — what the chips count. */
async function statusCounts(workspaceId: string, q: ArticleQuery): Promise<Record<string, number>> {
  const byStatus = await db.blogPost.groupBy({ by: ["status"], where: whereFor(workspaceId, q, false), _count: { _all: true } });
  return Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Record<string, number>;
}

export async function listArticles(workspaceId: string, q: ArticleQuery) {
  const where = whereFor(workspaceId, q);
  const [items, total, counts] = await Promise.all([
    db.blogPost.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      skip: (q.page - 1) * ARTICLES_PER_PAGE,
      take: ARTICLES_PER_PAGE,
      select: {
        id: true, title: true, status: true, focusKeyword: true, updatedAt: true, scheduledAt: true, reviewerId: true,
        topic: { select: { name: true } },
        citations: { where: { verified: false }, select: { id: true } },
      },
    }),
    db.blogPost.count({ where }),
    statusCounts(workspaceId, q),
  ]);
  return { items, total, pages: Math.max(1, Math.ceil(total / ARTICLES_PER_PAGE)), counts };
}

/** The board: every article the toolbar lets through (the page is the list's only), with what its card shows. */
export async function boardArticles(workspaceId: string, q: ArticleQuery) {
  const [posts, counts] = await Promise.all([
    db.blogPost.findMany({
      where: whereFor(workspaceId, q),
      orderBy: { updatedAt: "desc" },
      include: {
        citations: { where: { verified: false }, select: { id: true } },
        images: { select: { role: true, status: true } },
        comments: { where: { resolved: false }, select: { id: true } },
        snapshots: { orderBy: { capturedAt: "desc" }, take: 1, select: { position: true, clicks: true } },
        topic: { select: { name: true } },
      },
    }),
    statusCounts(workspaceId, q),
  ]);
  return { posts, counts };
}

/** Ids from a bulk form: unique, a sane number of them. Scoping to the workspace is the action's job. */
export function bulkIds(formData: FormData): string[] {
  return [...new Set(formData.getAll("ids").map(String).filter((s) => /^[a-z0-9]{10,40}$/i.test(s)))].slice(0, ARTICLES_PER_PAGE);
}
