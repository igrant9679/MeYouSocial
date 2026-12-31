import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { writeAudit } from "@/lib/governance";
import { isResting, triedOf, wordsOf, type Tried, type Try } from "@/lib/idea-tries";

/** The reads and the record behind lib/idea-tries.ts. The tries are audit rows: an idea needs no new column for them. */

export const UNUSABLE = { social: "social.idea_unusable", article: "ideas.draft_failed" } as const;
const ENTITY = { social: "social_idea", article: "blog_idea" } as const;
/** A person's yes after a try: the tries before it no longer count. */
const FRESH_START = ["ideas.approved", "social.idea_approved", "ideas.claim_fine"];

export type TriedIdea = { id: string; title: string; why: string | null };

export async function recordTry(workspaceId: string, format: keyof typeof UNUSABLE, idea: TriedIdea, reason: string, actorId: string | null): Promise<void> {
  await writeAudit({ workspaceId, actorId, action: UNUSABLE[format], entityType: ENTITY[format], entityId: idea.id, meta: { reason: reason.slice(0, 300), words: wordsOf(idea.title, idea.why) } });
}

/** The failed tries that still count, by idea id. An idea not in the map has none. */
export async function triedIdeas(workspaceId: string, ideas: TriedIdea[]): Promise<Map<string, Tried>> {
  const out = new Map<string, Tried>();
  if (!ideas.length) return out;
  const rows = await db.auditLog.findMany({
    where: { workspaceId, entityId: { in: ideas.map((i) => i.id) }, action: { in: [...Object.values(UNUSABLE), ...FRESH_START] } },
    select: { entityId: true, action: true, createdAt: true, meta: true },
  });
  const tries = new Map<string, Try[]>(), since = new Map<string, Date>();
  for (const r of rows) {
    const id = r.entityId!;
    if (FRESH_START.includes(r.action)) { if (r.createdAt > (since.get(id) ?? new Date(0))) since.set(id, r.createdAt); continue; }
    const m = readJson<{ reason?: unknown; words?: unknown }>(r.meta, {});
    tries.set(id, [...(tries.get(id) ?? []), { at: r.createdAt, words: String(m.words ?? ""), reason: String(m.reason ?? "") }]);
  }
  for (const i of ideas) {
    const t = triedOf(tries.get(i.id) ?? [], wordsOf(i.title, i.why), since.get(i.id) ?? null);
    if (t) out.set(i.id, t);
  }
  return out;
}

/** Approved ideas the engine has stopped trying. */
export async function stoppedIdeas(workspaceId: string): Promise<number> {
  const [articles, posts] = await Promise.all([
    db.blogIdea.findMany({ where: { workspaceId, status: "approved" }, select: { id: true, title: true, angle: true } }),
    db.socialIdea.findMany({ where: { workspaceId, status: "approved" }, select: { id: true, hook: true, angle: true } }),
  ]);
  const tried = await triedIdeas(workspaceId, [...articles.map((i) => ({ id: i.id, title: i.title, why: i.angle })), ...posts.map((i) => ({ id: i.id, title: i.hook, why: i.angle }))]);
  return [...tried.values()].filter((t) => !t.next).length;
}

/** The ideas the engine may take now, in the order given. */
export async function notResting<T>(workspaceId: string, ideas: T[], as: (i: T) => TriedIdea, now = new Date()): Promise<T[]> {
  const tried = await triedIdeas(workspaceId, ideas.map(as));
  return ideas.filter((i) => !isResting(tried.get(as(i).id), now));
}

/**
 * Discovery that kept nothing (every idea stated something nobody has a source for) is not asked again for a day: it came
 * back every half hour and used up the day's AI runs, so nothing else was written. Keys: `article:<topic>`, `social:<topic>`.
 */
export async function dryCells(workspaceId: string, now = new Date()): Promise<Set<string>> {
  const rows = await db.auditLog.findMany({
    where: { workspaceId, actorId: null, action: { in: ["ideas.ai_discovery", "social.ideation"] }, entityType: { in: ["blog_idea", "social_idea"] }, createdAt: { gte: new Date(now.getTime() - 86_400_000) } },
    orderBy: { createdAt: "asc" },
    select: { action: true, meta: true },
  });
  const out = new Set<string>();
  for (const r of rows) {
    const m = readJson<{ created?: unknown; topicId?: unknown }>(r.meta, {});
    const key = `${r.action === "social.ideation" ? "social" : "article"}:${typeof m.topicId === "string" ? m.topicId : "none"}`;
    if (m.created === 0) out.add(key); else out.delete(key);
  }
  return out;
}

/** Published articles without post ideas that the engine may ask about now: one that gave none waits like an idea does. */
export async function articlesToAsk<T extends { id: string }>(workspaceId: string, articles: T[], now = new Date()): Promise<T[]> {
  if (!articles.length) return articles;
  const rows = await db.auditLog.findMany({
    where: { workspaceId, action: "social.ideation", entityType: "blog_post", entityId: { in: articles.map((a) => a.id) } },
    select: { entityId: true, createdAt: true, meta: true },
  });
  return articles.filter((a) => {
    const tries = rows.filter((r) => r.entityId === a.id && readJson<{ created?: unknown }>(r.meta, {}).created === 0).map((r) => ({ at: r.createdAt, words: "", reason: "" }));
    return !isResting(triedOf(tries, ""), now);
  });
}
