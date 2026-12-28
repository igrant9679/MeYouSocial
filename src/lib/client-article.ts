import { db } from "@/lib/db";

/**
 * A client approves an article through a link (roadmap step 2a, 2026-12-17) — the article twin of the post links
 * (E-SOC-03, lib/share-links.ts, kind `article-approval`, targetKey = the article's id).
 *
 * - An ADMIN makes the link on an article at final approval; one open link per article (a new one turns the old off).
 * - While the link is open the engine never publishes the article (`waitingForClient`, read by publishCandidates);
 *   a person can still publish it. Expired or turned off, the hold lifts and the article goes on as before.
 * - Approve: the answer is recorded and the team told. Only where the workspace ticked `articles:client_final`
 *   (off by default) does it count as final approval — the article gets its day, as a person's scheduling would.
 * - Send back: the article returns to review with the client's note as a comment that names them; the required
 *   check "client-changes" holds it there until someone resolves that comment.
 */

export const CLIENT_FINAL_KEY = "articles:client_final";
/** The hour a client's approval gives an article, in the posting time zone — Articles' calendar default. */
export const CLIENT_DEFAULT_MINUTE = 9 * 60;
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

type Parts = { year: number; month: number; day: number; weekday: number; minute: number };
type ZonedParts = (instant: Date, tz: string) => Parts;
type ZonedToUtc = (y: number, mo: number, d: number, h: number, mi: number, tz: string) => Date;

/**
 * When a client's approval schedules an article: 09:00 in the posting time zone on the next publish day (or the
 * next day at all when the workspace has none) that is still ahead — at least a minute from now. Pure apart from
 * the two zone helpers, which the caller passes (lib/social/slots).
 */
export function clientApprovalAt(now: Date, tz: string, publishDay: number | null, zp: ZonedParts, toUtc: ZonedToUtc): Date {
  const today = zp(now, tz);
  for (let i = 0; i < 15; i++) {
    // Walk wall-clock days from today's date; noon UTC keeps the day arithmetic away from any edge.
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + i, 12));
    const weekday = d.getUTCDay();
    if (publishDay !== null && weekday !== publishDay) continue;
    const at = toUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), Math.floor(CLIENT_DEFAULT_MINUTE / 60), CLIENT_DEFAULT_MINUTE % 60, tz);
    if (at.getTime() > now.getTime() + 60_000) return at;
  }
  return new Date(now.getTime() + 86_400_000);
}

export function parsePublishDay(raw: string | null | undefined): number | null {
  const n = parseInt(raw ?? "", 10);
  return Number.isInteger(n) && n >= 0 && n <= 6 ? n : null;
}

/** What a client's Approve does here, in words for the article's panel. */
export function approveEffectLine(i: { counts: boolean; mode: string; publishDay: number | null; scheduled: boolean }): string {
  if (!i.counts) return "Their Approve tells the team; the article still waits for your own final approval.";
  const when = i.scheduled ? "keeps the day it already has" : `gives it a day — ${i.publishDay !== null ? `the next ${DAY_NAMES[i.publishDay]}` : "the next day"} at 09:00`;
  if (i.mode === "manual") return `Their Approve counts as final approval and ${when}, but publishing is Manual here, so a person still presses Publish.`;
  return `Their Approve counts as final approval: it ${when}, and the engine publishes it then (the checks run again first).`;
}

/** Article ids with an open client link — the engine leaves these alone until the client answers or the link ends. */
export async function waitingForClient(workspaceId: string, now = new Date()): Promise<string[]> {
  const rows = await db.shareLink.findMany({ where: { workspaceId, kind: "article-approval", revokedAt: null, expiresAt: { gt: now } }, select: { targetKey: true } });
  return [...new Set(rows.map((r) => r.targetKey))];
}

/** The open link on one article, if any. */
export async function openArticleLink(workspaceId: string, postId: string, now = new Date()) {
  return db.shareLink.findFirst({
    where: { workspaceId, kind: "article-approval", targetKey: postId, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, expiresAt: true, views: true, lastViewedAt: true, createdAt: true, client: { select: { id: true, linkNo: true } } },
  });
}
