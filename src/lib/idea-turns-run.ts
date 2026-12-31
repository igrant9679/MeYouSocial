import { db } from "@/lib/db";
import { DRAFT_ORDER, ideaChange } from "@/lib/idea-drafting";
import { draftingBlockers, isHeld, weeklyPace, type Blocker, type DraftingBlockers } from "@/lib/idea-blockers";
import { notResting, stoppedIdeas } from "@/lib/idea-tries-run";
import { SOCIAL_LINE, SOCIAL_ORDER } from "@/lib/social/idea-order";
import { stuckOf, turnTimes, type Line, type Stuck } from "@/lib/idea-turns";

/** The reads behind lib/idea-turns.ts: the same ideas, in the same order, that the engine takes from. */

const WRITTEN = { article: "blog.draft_generated", social: "social.post_generated" } as const;

function line(ids: string[], blocker: Blocker | null, perWeek: number | null, written: Date[], now: Date): Line {
  const running = !blocker || !!blocker.pace;
  const times = running && perWeek ? turnTimes(ids.length, written, perWeek, blocker?.pace?.from ?? now) : [];
  return {
    running,
    moving: written.length > 0,
    perWeek,
    turns: new Map(ids.map((id, i) => [id, { place: i + 1, at: times[i] ?? null }])),
    last: times[times.length - 1] ?? null,
  };
}

/** Both lines. An idea that rests after a failed try, or that only a person can carry out, has no place in them. */
export async function ideaLines(workspaceId: string, blockers: DraftingBlockers, now = new Date()): Promise<{ article: Line; social: Line; /** Approved, but a change on the live site: a person's. */ siteChanges: string[] }> {
  const [pace, rows, articles, posts] = await Promise.all([
    weeklyPace(workspaceId),
    db.auditLog.findMany({ where: { workspaceId, action: { in: Object.values(WRITTEN) }, createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }, select: { action: true, createdAt: true } }),
    db.blogIdea.findMany({ where: { workspaceId, status: "approved" }, orderBy: DRAFT_ORDER, select: { id: true, title: true, angle: true, source: true, refreshPostId: true } }),
    db.socialIdea.findMany({ where: { workspaceId, ...SOCIAL_LINE }, orderBy: SOCIAL_ORDER, select: { id: true, hook: true, angle: true } }),
  ]);
  const site = articles.filter((i) => ideaChange(i) === "site_change");
  const [a, s] = await Promise.all([
    notResting(workspaceId, articles.filter((i) => ideaChange(i) !== "site_change"), (i) => ({ id: i.id, title: i.title, why: i.angle }), now),
    notResting(workspaceId, posts, (i) => ({ id: i.id, title: i.hook, why: i.angle }), now),
  ]);
  const times = (f: keyof typeof WRITTEN) => rows.filter((r) => r.action === WRITTEN[f]).map((r) => r.createdAt);
  return {
    article: line(a.map((i) => i.id), blockers.article, pace.article, times("article"), now),
    social: line(s.map((i) => i.id), blockers.social, pace.social, times("social"), now),
    siteChanges: site.map((i) => i.id),
  };
}

const WEEK_AGO = (now: Date) => new Date(now.getTime() - 7 * 86_400_000);

/** Approved a week ago and nothing is making them. One that only waits for its turn is not among them. */
export async function stuckIdeas(workspaceId: string, now = new Date()): Promise<Stuck> {
  const before = WEEK_AGO(now);
  const [oldArticles, oldPosts, stopped] = await Promise.all([
    // An article idea keeps no approval time; its last change is the nearest.
    db.blogIdea.findMany({ where: { workspaceId, status: "approved", updatedAt: { lt: before } }, select: { id: true } }),
    db.socialIdea.findMany({ where: { workspaceId, ...SOCIAL_LINE, OR: [{ approvedAt: { lt: before } }, { approvedAt: null, createdAt: { lt: before } }] }, select: { id: true } }),
    stoppedIdeas(workspaceId),
  ]);
  if (!oldArticles.length && !oldPosts.length) return stuckOf({ stopped });
  const blockers = await draftingBlockers(workspaceId);
  const lines = await ideaLines(workspaceId, blockers, now);
  const count = (old: { id: string }[], l: Line) => old.filter((i) => l.turns.has(i.id)).length;
  const why = (b: Blocker | null) => (isHeld(b) ? b!.text : null);
  return stuckOf({
    stopped,
    article: { n: count(oldArticles, lines.article), line: lines.article, why: why(blockers.article) },
    social: { n: count(oldPosts, lines.social), line: lines.social, why: why(blockers.social) },
    siteChanges: oldArticles.filter((i) => lines.siteChanges.includes(i.id)).length,
  });
}
