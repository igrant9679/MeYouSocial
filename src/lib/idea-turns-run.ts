import { db } from "@/lib/db";
import { DRAFT_ORDER, ideaStops, linkRefreshTargets, type IdeaStop } from "@/lib/idea-drafting";
import { draftingBlockers, isHeld, weeklyPace, type Blocker, type DraftingBlockers } from "@/lib/idea-blockers";
import { notResting, stoppedIdeas } from "@/lib/idea-tries-run";
import { aboutUs, inTurn } from "@/lib/social/about-us";
import { shareFor } from "@/lib/social/about-us-data";
import { SOCIAL_LINE, SOCIAL_ORDER } from "@/lib/social/idea-order";
import { stuckOf, turnText, turnTimes, type Line, type Stuck } from "@/lib/idea-turns";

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

/** Both lines. An idea that rests after a failed try, or that can't be written as it stands (`stops`), has no place in them. */
export async function ideaLines(workspaceId: string, blockers: DraftingBlockers, now = new Date()): Promise<{ article: Line; social: Line; stops: Map<string, IdeaStop> }> {
  const [pace, rows, approved, posts] = await Promise.all([
    weeklyPace(workspaceId),
    db.auditLog.findMany({ where: { workspaceId, action: { in: Object.values(WRITTEN) }, createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }, select: { action: true, createdAt: true } }),
    db.blogIdea.findMany({ where: { workspaceId, status: "approved" }, orderBy: DRAFT_ORDER, select: { id: true, title: true, angle: true, source: true, refreshPostId: true } }),
    db.socialIdea.findMany({ where: { workspaceId, ...SOCIAL_LINE }, orderBy: SOCIAL_ORDER, select: { id: true, hook: true, angle: true } }),
  ]);
  // The engine's own reading: a refresh a person typed finds its article by its title.
  const articles = await linkRefreshTargets(workspaceId, approved, { write: false });
  const stops = await ideaStops(workspaceId, articles);
  const [a, rested, share] = await Promise.all([
    notResting(workspaceId, articles.filter((i) => !stops.has(i.id)), (i) => ({ id: i.id, title: i.title, why: i.angle }), now),
    notResting(workspaceId, posts, (i) => ({ id: i.id, title: i.hook, why: i.angle }), now),
    posts.length > 1 ? shareFor(workspaceId) : null,
  ]);
  // The writer's own order: an idea for the reader may go ahead of one about us.
  const s = share ? inTurn(rested, (i) => aboutUs(`${i.hook}\n${i.angle ?? ""}`, share.own), share.recent, share.every) : rested;
  const times = (f: keyof typeof WRITTEN) => rows.filter((r) => r.action === WRITTEN[f]).map((r) => r.createdAt);
  return {
    article: line(a.map((i) => i.id), blockers.article, pace.article, times("article"), now),
    social: line(s.map((i) => i.id), blockers.social, pace.social, times("social"), now),
    stops,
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
    person: oldArticles.filter((i) => lines.stops.get(i.id)?.waits === false).length,
  });
}

/** For a list in words (the assistant): " · #3 in line · written about 12 Jan 2027", or what holds the idea. */
export async function turnWords(workspaceId: string, format: "article" | "social", now = new Date()): Promise<(id: string) => string> {
  const [{ getPostingTimeZone }, { formatDay }] = await Promise.all([import("@/lib/social/slots"), import("@/lib/zoned-dates")]);
  const blockers = await draftingBlockers(workspaceId);
  const [lines, zone] = await Promise.all([ideaLines(workspaceId, blockers, now), getPostingTimeZone(workspaceId)]);
  const line = lines[format], held = isHeld(blockers[format]) ? blockers[format]!.text : null;
  return (id) => {
    const turn = line.turns.get(id), stop = format === "article" ? lines.stops.get(id)?.line : undefined;
    const says = stop ?? held ?? (turn ? turnText(turn, now, (d) => formatDay(d, zone)) : null);
    return says ? ` · ${says}` : "";
  };
}
