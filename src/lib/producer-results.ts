import { dayStart, latestPerTarget } from "@/lib/social/performance";
import type { SocialStats } from "@/lib/social/stats";

/**
 * How Producer Studio's videos did (2026-12-14, Producer's roadmap step 19: "Learn from results", built with the owner's
 * standing yes to that roadmap). `GET /api/v1/social-posts/results?ids=producer:<exportId>,…` with any token of the
 * workspace: each post's state and, per account it went to, the latest reading and the one taken a week after it went
 * out, so Producer can compare videos at the same age (readings are running totals — lib/social/performance.ts).
 * Only what came from Producer, only this workspace's, and a figure nobody reported is null, never 0. Pure: the route asks.
 */

/** Posts asked about at once. */
export const MAX_RESULT_IDS = 100;
/** A post is compared with others once it has been out this long… */
export const COMPARE_AFTER_DAYS = 7;
/** …by the first reading from then on, if one was taken within this many days: a later one is of an older post. */
export const COMPARE_WITHIN_DAYS = 4;
const DAY = 86_400_000;

/** The ids asked about, or what is wrong with them. Producer's own posts only: nothing else here is Producer's to read. */
export function parseResultIds(raw: string | null): { ids: string[] } | { error: string } {
  const ids = [...new Set((raw ?? "").split(",").map((s) => s.trim()).filter(Boolean))];
  if (!ids.length) return { error: "ids is required: the externalIds sent, with commas between them." };
  if (ids.length > MAX_RESULT_IDS) return { error: `Ask about at most ${MAX_RESULT_IDS} posts at a time.` };
  if (ids.some((id) => !/^producer:[A-Za-z0-9._-]{1,190}$/.test(id))) return { error: "ids are Producer Studio's: producer:<export id>." };
  return { ids };
}

export type PostState = "waiting" | "changes" | "draft" | "scheduled" | "publishing" | "posted" | "partial" | "failed";

/** Where a post stands, for someone looking from Producer: what holds it comes before what it is. */
export function postState(p: { status: string; approval: string | null }): PostState {
  if (p.status === "posted" || p.status === "partial" || p.status === "failed" || p.status === "publishing") return p.status;
  if (p.approval === "pending") return "waiting";
  if (p.approval === "changes") return "changes";
  return p.status === "scheduled" ? "scheduled" : "draft";
}

type Snapshot = SocialStats & { targetId: string; capturedAt: Date };

export type Reading = SocialStats & { at: string };

const reading = (s: Snapshot): Reading => ({
  at: s.capturedAt.toISOString(), views: s.views, impressions: s.impressions, reach: s.reach, likes: s.likes,
  comments: s.comments, shares: s.shares, saves: s.saves, clicks: s.clicks,
});

/** The newest reading of one account's post (the one rule for that, `latestPerTarget`), or null. */
export function latestReading(snaps: Snapshot[], leg: { provider: string; postId: string }): Reading | null {
  const [best] = latestPerTarget(snaps.map((s) => ({ ...s, target: leg })));
  return best ? reading({ ...best.stats, targetId: best.targetId, capturedAt: best.capturedAt }) : null;
}

/** The first reading taken a week after it went out; null while it is younger, or when none was taken around then. */
export function weekReading(snaps: Snapshot[], postedAt: Date | null): Reading | null {
  if (!postedAt) return null;
  const from = dayStart(postedAt).getTime() + COMPARE_AFTER_DAYS * DAY;
  const until = from + COMPARE_WITHIN_DAYS * DAY;
  const [first] = snaps.filter((s) => s.capturedAt.getTime() >= from && s.capturedAt.getTime() < until).sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime());
  return first ? reading(first) : null;
}

const httpsOnly = (u: string | null) => (u && /^https:\/\//i.test(u) ? u : null);

export type ResultPost = {
  id: string; externalId: string | null; status: string; approval: string | null; scheduledAt: Date | null;
  targets: Array<{ id: string; provider: string; accountId: string; accountName: string | null; status: string; postedAt: Date | null; platformPostUrl: string | null; snapshots: Snapshot[] }>;
};

/** One post as Producer gets it. */
export function resultOf(p: ResultPost, url: string) {
  const state = postState(p);
  return {
    externalId: p.externalId,
    id: p.id,
    url,
    state,
    scheduledAt: state === "scheduled" ? p.scheduledAt?.toISOString() ?? null : null,
    accounts: p.targets.map((t) => ({
      network: t.provider.toLowerCase(),
      account: t.accountId,
      name: t.accountName,
      status: t.status,
      postedAt: t.postedAt?.toISOString() ?? null,
      link: t.status === "posted" ? httpsOnly(t.platformPostUrl) : null,
      latest: latestReading(t.snapshots, { provider: t.provider, postId: p.id }),
      week: weekReading(t.snapshots, t.postedAt),
    })),
  };
}
