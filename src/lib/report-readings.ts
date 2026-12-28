import { db } from "@/lib/db";
import { postPerformance } from "@/lib/dashboard-data";
import { MOTIF_SEED_BY_KEY, parseMotifs } from "@/lib/motifs";
import { daysAgo } from "@/lib/request-time";
import { followerSummary, type FollowerSummary } from "@/lib/social/followers";

/**
 * What a report's blocks count (2026-12-27). The app draws these (`components/ReportBlocks.tsx`) and the client's page, the
 * PDF and the scheduled email write them out (`lib/report-pdf.ts`, the words in `lib/report-words.ts`): one reading each,
 * so the two can't disagree.
 *
 * ⚠ Everything here is read from our own rows. A client's link is opened by anyone who has it, so nothing on this path may
 * call an outside service.
 */

export type Count = { label: string; value: number };

/** Published articles by where they stand in search, over the report's weeks. */
export async function positionBuckets(workspaceId: string, weeks: number): Promise<{ measured: number; rows: Count[] }> {
  const at = (await postPerformance(workspaceId, 60, { status: "published", days: weeks * 7 })).map((p) => p.position).filter((p): p is number => p != null);
  const between = (from: number, to: number) => at.filter((x) => x > from && x <= to).length;
  return {
    measured: at.length,
    rows: [
      { label: "Top 3", value: between(-Infinity, 3) },
      { label: "4 – 10", value: between(3, 10) },
      { label: "11 – 20", value: between(10, 20) },
      { label: "21 +", value: between(20, Infinity) },
    ],
  };
}

/** Articles by step, right now. */
export async function pipelineCounts(workspaceId: string): Promise<Count[]> {
  const [byStatus, ideas] = await Promise.all([
    db.blogPost.groupBy({ by: ["status"], where: { workspaceId }, _count: { _all: true } }),
    db.blogIdea.count({ where: { workspaceId, status: { in: ["discovered", "approved"] } } }),
  ]);
  const c = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  return [
    { label: "Ideas open", value: ideas },
    { label: "Drafting", value: c("drafting") },
    { label: "In review", value: c("draft_review") },
    { label: "Approval", value: c("final_approval") },
    { label: "Published", value: c("published") },
  ];
}

export type Velocity = { medianDays: number | null; n: number; perWeek: number };

/**
 * MEA-15: ideas whose article published IN this window (it averaged 100 arbitrary ideas of any age), refresh ideas left
 * out, as a median with n.
 */
export async function pipelineVelocity(workspaceId: string, weeks: number): Promise<Velocity> {
  const since = daysAgo(weeks * 7);
  const posts = await db.blogPost.findMany({ where: { workspaceId, publishedAt: { gte: since } }, select: { id: true, status: true, publishedAt: true } });
  const done = await db.blogIdea.findMany({ where: { workspaceId, postId: { in: posts.map((p) => p.id) }, source: { not: "refresh" } }, select: { createdAt: true, postId: true } });
  const byId = new Map(posts.map((p) => [p.id, p.publishedAt!]));
  const took = done
    .map((d) => (byId.get(d.postId!)!.getTime() - d.createdAt.getTime()) / 86_400_000)
    .filter((days) => days >= 0)
    .sort((a, b) => a - b);
  const mid = Math.floor(took.length / 2);
  return {
    medianDays: !took.length ? null : took.length % 2 ? took[mid] : (took[mid - 1] + took[mid]) / 2,
    n: took.length,
    perWeek: posts.filter((p) => p.status === "published").length / Math.max(1, weeks),
  };
}

export type AutopilotBudget = { today: number; limit: number; renderFailures: number };

/** The autopilot's own count and limit (MEA-15), over the posting time zone's day (MEA-20). */
export async function autopilotBudget(workspaceId: string): Promise<AutopilotBudget> {
  const { generationsToday, DAILY_AI_BUDGET } = await import("@/lib/blog-autopilot");
  const [today, renderFailures] = await Promise.all([
    generationsToday(workspaceId),
    db.auditLog.count({ where: { workspaceId, action: { in: ["video.render_failed"] }, createdAt: { gte: daysAgo(7) } } }),
  ]);
  return { today, limit: DAILY_AI_BUDGET, renderFailures };
}

/** Articles in review or at final approval without an approved featured and share picture. */
export async function reviewAwaitingImages(workspaceId: string): Promise<number> {
  const posts = await db.blogPost.findMany({
    where: { workspaceId, status: { in: ["draft_review", "final_approval"] } },
    select: { images: { select: { role: true, status: true } } },
  });
  return posts.filter((p) => ["featured", "og"].some((role) => !p.images.some((i) => i.role === role && i.status === "approved"))).length;
}

/** The main motif of each article published in the window; `unset` carried no blend. */
export async function motifMix(workspaceId: string, weeks: number): Promise<{ rows: Count[]; unset: number }> {
  const posts = await db.blogPost.findMany({ where: { workspaceId, status: "published", publishedAt: { gte: daysAgo(weeks * 7) } }, select: { motifs: true } });
  const counts = new Map<string, number>();
  let unset = 0;
  for (const p of posts) {
    const main = parseMotifs(p.motifs)[0]?.key;
    if (main) counts.set(main, (counts.get(main) ?? 0) + 1);
    else unset++;
  }
  return { rows: [...counts].sort((a, b) => b[1] - a[1]).map(([k, value]) => ({ label: MOTIF_SEED_BY_KEY.get(k as never)?.label ?? k, value })), unset };
}

export type NetworkCount = { provider: string; waiting: number; posted: number; failed: number };

/** MEA-08: social goes out as SocialPost legs since 21 Sep; the retired SocialVariant table only ever grew stale. */
export async function socialByNetwork(workspaceId: string, weeks: number): Promise<NetworkCount[]> {
  const legs = await db.socialPostTarget.findMany({ where: { post: { workspaceId, createdAt: { gte: daysAgo(weeks * 7) } } }, select: { provider: true, status: true } });
  return [...new Set(legs.map((l) => l.provider))].sort().map((provider) => {
    const of = (s: string) => legs.filter((l) => l.provider === provider && l.status === s).length;
    return { provider, waiting: of("pending"), posted: of("posted"), failed: of("failed") };
  });
}

/** Each connected account's followers now, and what they gained over the weeks. */
export async function followersFor(workspaceId: string, weeks: number): Promise<FollowerSummary> {
  return followerSummary(workspaceId, { since: daysAgo(weeks * 7) });
}

export type AuditSummary = { audited: number; rows: Count[]; worst: { title: string; score: number } | null };

/** The content audit's findings still open. */
export async function auditSummary(workspaceId: string): Promise<AuditSummary> {
  const items = await db.contentAuditItem.findMany({ where: { workspaceId }, orderBy: { slopScore: { sort: "desc", nulls: "last" } }, select: { title: true, slopScore: true, status: true, recommendation: true } });
  const open = items.filter((i) => i.status === "open");
  const of = (r: string) => open.filter((i) => i.recommendation === r).length;
  return {
    audited: items.length,
    rows: [
      { label: "Rewrite", value: of("rewrite") },
      { label: "Merge", value: of("merge") },
      { label: "Retire", value: of("retire") },
      { label: "Keep", value: of("keep") },
    ],
    worst: open[0]?.slopScore != null ? { title: open[0].title, score: open[0].slopScore } : null,
  };
}
