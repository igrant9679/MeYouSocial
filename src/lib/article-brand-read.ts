import { db } from "@/lib/db";
import { articleKey, isRead, partsOfArticle, type CheckableArticle } from "@/lib/article-brand";
import { overrideHolds, type GateSubject } from "@/lib/blog-gates";
import { rulesFrom } from "@/lib/social/brand-check";
import { brandRulesFor, readAgainst } from "@/lib/social/brand-hold";

/**
 * Reading articles against the brand rules (2026-12-30; the decisions are `article-brand.ts`). An article is read once for its
 * words and the rules as they are: within a few minutes while it is in review or at final approval (`checkWaitingArticles`),
 * else right before it publishes (`readArticleNow`).
 *
 * ⚠ No answer is not an answer: the article stays unread and is never held for a provider's outage.
 * ⚠ Keeping an answer never moves `updatedAt`: the editor and the review order go by it.
 */

const SELECT = {
  id: true, workspaceId: true, title: true, body: true, metaTitle: true, metaDescription: true, ogTitle: true, ogDescription: true, brandCheck: true,
  updatedAt: true, gateOverrideAt: true, gateOverrideHash: true,
} as const;
type Row = CheckableArticle & GateSubject & { id: string; workspaceId: string; updatedAt: Date };

const RETRY_MS = 10 * 60_000;
const waitUntil = new Map<string, number>();

/** True when this article has now been read as it is. */
async function readOne(row: Row, rules: string[], timeoutMs?: number): Promise<boolean> {
  if (isRead(row, rules)) return true;
  const now = Date.now();
  if ((waitUntil.get(row.id) ?? 0) > now) return false;
  const check = await readAgainst(row.workspaceId, rules, partsOfArticle(row), { timeoutMs, article: true });
  if (!check) {
    waitUntil.set(row.id, now + RETRY_MS);
    return false;
  }
  waitUntil.delete(row.id);
  await db.blogPost.updateMany({ where: { id: row.id, updatedAt: row.updatedAt }, data: { brandCheck: JSON.stringify(check), updatedAt: row.updatedAt } });
  return true;
}

/**
 * Before it publishes: read it if it hasn't been read as it is now. Call it before asking `publishHold`, so what stops the
 * article is said. "unread" when no AI answered; "none" when there is nothing to check, or an admin's override covers it.
 */
export async function readArticleNow(workspaceId: string, postId: string): Promise<"read" | "unread" | "none"> {
  const rules = await brandRulesFor(workspaceId);
  if (!rules.length) return "none";
  const row = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: SELECT });
  if (!row?.body?.trim() || overrideHolds(row)) return "none";
  return (await readOne(row, rules, 45_000)) ? "read" : "unread";
}

/** Leave an article that is still being typed alone for this long after its last change. */
export const QUIET_MS = 2 * 60_000;
const PER_WORKSPACE = 2;
/** Articles seen read as they are, by their last change and the rules: their text isn't loaded again every minute. */
const settled = new Map<string, string>();

/** The minute pass: articles in review or at final approval that haven't been read as they are now, the soonest first. */
export async function checkWaitingArticles(now = Date.now()): Promise<{ read: number }> {
  let read = 0;
  const kits = await db.brandKit.findMany({ where: { toneGuardrails: { not: null } }, select: { workspaceId: true, toneGuardrails: true } });
  const written = kits.filter((k) => rulesFrom(k.toneGuardrails).length > 0);
  if (!written.length) return { read };
  const { pausedWorkspaceIds } = await import("@/lib/governance");
  const { workspacesMissingOwnKey } = await import("@/lib/own-key");
  const paused = new Set([...(await pausedWorkspaceIds()), ...(await workspacesMissingOwnKey())]);
  for (const { workspaceId } of written) {
    if (paused.has(workspaceId)) continue;
    const rules = await brandRulesFor(workspaceId);
    if (!rules.length) continue;
    const ruleKey = articleKey({ title: "" }, rules);
    const waiting = await db.blogPost.findMany({
      where: { workspaceId, status: { in: ["draft_review", "final_approval"] }, body: { not: null }, updatedAt: { lte: new Date(now - QUIET_MS) } },
      select: { id: true, updatedAt: true },
      orderBy: [{ scheduledAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
      take: 200,
    });
    let asked = 0;
    for (const w of waiting) {
      if (asked >= PER_WORKSPACE) break;
      const mark = `${w.updatedAt.getTime()}|${ruleKey}`;
      if (settled.get(w.id) === mark || (waitUntil.get(w.id) ?? 0) > now) continue;
      const row = await db.blogPost.findUnique({ where: { id: w.id }, select: SELECT });
      if (!row) continue;
      if (!row.body?.trim() || overrideHolds(row) || isRead(row, rules)) { settled.set(w.id, mark); continue; }
      asked++;
      if (await readOne(row, rules)) { read++; settled.set(w.id, mark); }
    }
  }
  if (settled.size > 5000) settled.clear();
  return { read };
}
