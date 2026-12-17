import { db } from "@/lib/db";
import { within, type MetricsRange } from "@/lib/metrics";
import { byNetwork, readingsForWorkspace } from "@/lib/social/performance";
import { engagementOf } from "@/lib/social/stats";
import { AUDIT_WINDOWS, cachedYoutubeAudit, type AuditWindow, type YoutubeAudit } from "@/lib/youtube/analytics";
import { platformFor } from "@/lib/zernio/platforms";
import {
  bucketSpans, seriesEnd, sumIntoSpans,
  type ArticleResult, type ChartPlan, type SocialResult, type VideoResult,
} from "@/lib/measure-summary";

/**
 * The reads behind Measure's Summary (`lib/measure-summary.ts` is the pure half). Every number is
 * one the Measure tabs already read the same way: search snapshots summed over a window, social
 * engagement as each sent post's latest pullback (never summed across snapshots), YouTube from the
 * stored audit only (a live read spends the channel's quota; that is the YouTube audit page's job).
 */

const DAY = 86_400_000;
type Ranged = MetricsRange & { previous: MetricsRange };

/** Each published article's clicks in the range and in the period before. Null = no click reading. */
export async function articleResults(workspaceId: string, range: Ranged): Promise<ArticleResult[]> {
  const sums = (r: MetricsRange) => db.blogSnapshot.groupBy({
    by: ["postId"],
    where: { post: { workspaceId, status: "published" }, capturedAt: within(r) },
    _sum: { clicks: true, conversions: true, keySessions: true, landings: true },
    _count: { clicks: true, conversions: true, landings: true },
  });
  const [now, before] = await Promise.all([sums(range), sums(range.previous)]);
  const measured = now.filter((g) => g._count.clicks > 0);
  if (!measured.length) return [];
  const prev = new Map(before.map((g) => [g.postId, g._count.clicks > 0 ? g._sum.clicks ?? 0 : null]));
  const posts = await db.blogPost.findMany({
    where: { workspaceId, id: { in: measured.map((g) => g.postId) } },
    select: { id: true, title: true, topic: { select: { name: true } } },
  });
  const byId = new Map(posts.map((p) => [p.id, p]));
  return measured.flatMap((g) => {
    const p = byId.get(g.postId);
    return p ? [{
      id: p.id, title: p.title, topic: p.topic?.name ?? null, clicks: g._sum.clicks ?? 0, prevClicks: prev.get(g.postId) ?? null,
      keyEvents: g._count.conversions > 0 ? g._sum.conversions ?? 0 : null,
      keySessions: g._count.conversions > 0 ? g._sum.keySessions ?? 0 : null,
      landings: g._count.landings > 0 ? g._sum.landings ?? 0 : null,
    }] : [];
  });
}

/** Each post sent in the range, with the engagement its legs have earned as last pulled back. */
export async function socialResults(workspaceId: string, range: MetricsRange): Promise<SocialResult[]> {
  const readings = await readingsForWorkspace(workspaceId, range.since, range.until);
  if (!readings.length) return [];
  const per = new Map<string, number | null>();
  for (const r of readings) {
    const cur = per.get(r.postId) ?? null;
    per.set(r.postId, r.engagement === null ? cur : (cur ?? 0) + r.engagement);
  }
  const posts = await db.socialPost.findMany({
    where: { workspaceId, id: { in: [...per.keys()] } },
    select: { id: true, text: true, topic: { select: { name: true } } },
  });
  return posts.map((p) => ({ id: p.id, text: p.text, topic: p.topic?.name ?? null, engagement: per.get(p.id) ?? null }));
}

/** The channel's videos with views in the stored audit's window. A video inside YouTube's lag has no figure yet. */
export function videoResults(audit: YoutubeAudit | null): VideoResult[] {
  if (!audit) return [];
  return audit.videos.map((v) => ({ id: v.id, title: v.title, url: v.url, views: v.reportPending ? null : v.views }));
}

/** Search impressions and clicks per bar, the bars ending at the latest reading. */
export async function searchSeries(workspaceId: string, plan: ChartPlan, now: Date) {
  const latest = await db.blogSnapshot.findFirst({ where: { post: { workspaceId } }, orderBy: { capturedAt: "desc" }, select: { capturedAt: true } });
  const end = seriesEnd(latest?.capturedAt ?? null, now, plan);
  const spans = bucketSpans(end, plan);
  const rows = await db.blogSnapshot.findMany({
    where: { post: { workspaceId }, capturedAt: { gte: spans[0].from, lt: end } },
    select: { capturedAt: true, impressions: true, clicks: true, conversions: true },
  });
  return {
    spans,
    end,
    impressions: sumIntoSpans(spans, rows.map((r) => ({ at: r.capturedAt, value: r.impressions }))),
    clicks: sumIntoSpans(spans, rows.map((r) => ({ at: r.capturedAt, value: r.clicks }))),
    keyEvents: sumIntoSpans(spans, rows.map((r) => ({ at: r.capturedAt, value: r.conversions }))),
  };
}

/**
 * The workspace's key events from visits that began on its articles (roadmap step 1a), in the range and the period
 * before — null when no reading in that period has a key-event figure (not measured, never 0).
 */
export async function keyEventTotals(workspaceId: string, range: Ranged): Promise<{ value: number | null; previous: number | null }> {
  const total = async (r: MetricsRange) => {
    const g = await db.blogSnapshot.aggregate({
      where: { post: { workspaceId }, capturedAt: within(r), conversions: { not: null } },
      _sum: { conversions: true },
      _count: { conversions: true },
    });
    return g._count.conversions > 0 ? g._sum.conversions ?? 0 : null;
  };
  const [value, previous] = await Promise.all([total(range), total(range.previous)]);
  return { value, previous };
}

/**
 * Social engagement per bar: the posts SENT in each bar, with what they have earned so far (each
 * leg's latest reading — lifetime counters, never summed across snapshots). Recent bars are still
 * growing, and the chart says so.
 */
export async function engagementSeries(workspaceId: string, plan: ChartPlan, now: Date) {
  const spans = bucketSpans(now, plan);
  const rows = await db.socialSnapshot.findMany({
    where: { target: { status: "posted", postedAt: { gte: spans[0].from, lt: now }, post: { workspaceId } } },
    select: {
      targetId: true, capturedAt: true, impressions: true, reach: true, likes: true, comments: true, shares: true, saves: true, clicks: true, views: true,
      target: { select: { postedAt: true } },
    },
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) {
    const cur = latest.get(r.targetId);
    if (!cur || r.capturedAt > cur.capturedAt) latest.set(r.targetId, r);
  }
  const points = [...latest.values()].flatMap((r) => (r.target.postedAt ? [{
    at: r.target.postedAt,
    value: engagementOf({ impressions: r.impressions, reach: r.reach, likes: r.likes, comments: r.comments, shares: r.shares, saves: r.saves, clicks: r.clicks, views: r.views }),
  }] : []));
  return { spans, end: now, values: sumIntoSpans(spans, points) };
}

/**
 * The stored audit to chart from: the shortest window that covers the chart's span, else the longest
 * one stored. Never a live read.
 */
export async function auditForChart(workspaceId: string, spanDays: number): Promise<YoutubeAudit | null> {
  const order = [...AUDIT_WINDOWS].sort((a, b) => a - b);
  const covering = order.filter((w) => w >= spanDays);
  const tryOrder: AuditWindow[] = [...covering, ...order.filter((w) => w < spanDays).reverse()];
  for (const w of tryOrder) {
    const r = await cachedYoutubeAudit(workspaceId, w).catch(() => ({ state: "none" as const }));
    if (r.state === "ok") return r.audit;
    if (r.state === "not_connected") return null;
  }
  return null;
}

/** Video views per bar from an audit's daily rows — only bars the audit covers whole; the rest are unmeasured. */
export function viewsSeries(audit: YoutubeAudit | null, spans: Array<{ from: Date; to: Date }>): Array<number | null> {
  if (!audit || !audit.daily.length) return spans.map(() => null);
  const days = audit.daily.map((d) => ({ at: new Date(`${d.date}T00:00:00Z`), value: d.views }));
  const first = days.reduce((m, d) => (d.at < m ? d.at : m), days[0].at).getTime();
  const last = days.reduce((m, d) => (d.at > m ? d.at : m), days[0].at).getTime() + DAY;
  const sums = sumIntoSpans(spans, days);
  return spans.map((s, i) => (s.from.getTime() >= first && s.to.getTime() <= last ? sums[i] ?? 0 : null));
}

/** Engagement per network in the range and the period before, plus the networks with an account connected. */
export async function networkEngagement(workspaceId: string, range: Ranged) {
  const [now, before, accounts] = await Promise.all([
    readingsForWorkspace(workspaceId, range.since, range.until),
    readingsForWorkspace(workspaceId, range.previous.since, range.previous.until),
    db.zernioAccount.findMany({ where: { workspaceId, status: "connected" }, select: { platform: true } }),
  ]);
  const cur = byNetwork(now);
  const prev = new Map(byNetwork(before).map((n) => [n.provider, n.engagement]));
  const connected = new Set(accounts.map((a) => a.platform.toLowerCase()));
  const slugs = new Set([...cur.map((n) => n.provider), ...connected]);
  return [...slugs].map((slug) => {
    const c = cur.find((n) => n.provider === slug);
    return {
      slug,
      name: platformFor(slug)?.label ?? slug.charAt(0).toUpperCase() + slug.slice(1),
      engagement: c?.engagement ?? null,
      previous: prev.get(slug) ?? null,
      connected: connected.has(slug),
      measured: !!c,
    };
  });
}
