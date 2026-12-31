import { db } from "@/lib/db";
import { AI_WINDOW_DAYS, type WindowRead } from "@/lib/ai-search";
import { keySessionsOf, metricNum } from "@/lib/key-events";
import { setWorkspaceSetting } from "@/lib/settings";
import type { Ga4VisitRow, KeyEventRead } from "@/lib/social-visits";
import { formatDay } from "@/lib/zoned-dates";

/**
 * The visits emails brought (2026-12-30): the third picker over the one GA4 report the social and AI visits read
 * (landing page × source × medium × campaign, the last 28 days), so it asks GA4 for nothing more. A snapshot like theirs:
 * REPLACED whole by a normal sync, never summed across syncs. `npm run eval:email-visits`.
 *
 * ⚠ Every email counts, not only the ones written here: a company's email tool often puts its own source over ours. So
 *   the pages say "from email", never "from this email".
 */

export const EMAIL_VISITS_KEY = "analytics:email_visits";
/** The source Publisher's own link carries (`newsletterLink`). */
export const OUR_SOURCE = "newsletter";

export type EmailVisitRow = { page: string; source: string; sessions: number; engaged: number; keyEvents: number | null; keySessions: number | null };

/** GA4's own rule for its Email channel: the source or the medium says email. */
export function isEmail(source: string, medium: string): boolean {
  const word = (s: string) => /^e[-_ ]?mail$/.test(s.trim().toLowerCase());
  return word(source) || word(medium);
}

/** The email rows, page and source spellings merged. Pure, for the sync and its check. */
export function pickEmailVisitRows(rows: Ga4VisitRow[], pageKey: (raw: string) => string, ke?: KeyEventRead): EmailVisitRow[] {
  const merged = new Map<string, EmailVisitRow>();
  for (const r of rows) {
    const [rawPage, rawSource = "", rawMedium = ""] = r.dimensions;
    if (!rawPage || rawPage === "(not set)" || !isEmail(rawSource, rawMedium)) continue;
    const page = pageKey(rawPage);
    const name = rawSource.trim().toLowerCase();
    const source = (!name || name === "(not set)" ? "email" : name).slice(0, 120);
    const k = `${page}\u0000${source}`;
    const cur = merged.get(k) ?? { page, source, sessions: 0, engaged: 0, keyEvents: null, keySessions: null };
    const sessions = metricNum(r.metrics[0]);
    cur.sessions += sessions;
    cur.engaged += metricNum(r.metrics[1]);
    if (ke && !ke.none && r.metrics.length >= 4) {
      cur.keyEvents = (cur.keyEvents ?? 0) + metricNum(r.metrics[2]);
      cur.keySessions = (cur.keySessions ?? 0) + keySessionsOf(sessions, metricNum(r.metrics[3]), ke.scale);
    }
    merged.set(k, cur);
  }
  return [...merged.values()].filter((r) => r.sessions > 0);
}

/** A source as the page shows it. */
export const sourceLabel = (source: string) => (source === OUR_SOURCE ? "newsletter (the link Publisher makes)" : source === "email" ? "email, source not named" : source);

/** Replace the workspace's email visits with this window's. */
export async function syncEmailVisits(
  workspaceId: string,
  index: Map<string, string>,
  pageKey: (raw: string) => string,
  rows: Ga4VisitRow[],
  window: { windowStart: Date; windowEnd: Date },
  ke?: KeyEventRead,
): Promise<number> {
  const picked = pickEmailVisitRows(rows, pageKey, ke);
  await db.$transaction([
    db.emailVisit.deleteMany({ where: { workspaceId } }),
    db.emailVisit.createMany({ data: picked.map((r) => ({ workspaceId, ...r, postId: index.get(r.page) ?? null, windowStart: window.windowStart, windowEnd: window.windowEnd })) }),
  ]);
  // Kept apart from the rows, so a site no email sent anyone to reads "none", not "not read yet".
  const read: WindowRead = { at: new Date().toISOString(), start: window.windowStart.toISOString(), end: window.windowEnd.toISOString() };
  await setWorkspaceSetting(workspaceId, EMAIL_VISITS_KEY, JSON.stringify(read));
  return picked.length;
}

/** One article's visits from email by source, most first, and the window they were read for (null = never read). */
export async function emailVisitsForPost(postId: string, workspaceId: string) {
  const [rows, kept] = await Promise.all([
    db.emailVisit.findMany({ where: { postId, workspaceId }, select: { source: true, sessions: true, engaged: true, keyEvents: true, keySessions: true } }),
    db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: EMAIL_VISITS_KEY } } }),
  ]);
  let read: WindowRead | null = null;
  try { read = JSON.parse(kept?.value ?? "") as WindowRead; } catch { read = null; }
  return { visits: bySource(rows), read };
}

/** For the card that wrote the email: what email brought to the article, or that nothing has come yet. Null = not read. */
export function emailSentence(e: { visits: Visit[]; read: WindowRead | null }): string | null {
  if (!e.read) return null;
  const n = e.visits.reduce((a, v) => a + v.sessions, 0);
  const days = `in the ${AI_WINDOW_DAYS} days to ${formatDay(new Date(e.read.end), "UTC")}`;
  return n ? `Email brought ${n.toLocaleString("en-GB")} visit${n === 1 ? "" : "s"} to this article ${days}, from Google Analytics.` : `No visit from an email ${days}, as far as Google Analytics can tell.`;
}

type Visit = Omit<EmailVisitRow, "page">;
/** An article can be more than one page row (its old and its new address): one line a source. Null stays null. */
export function bySource(rows: Visit[]): Visit[] {
  const out = new Map<string, Visit>();
  const add = (a: number | null, b: number | null) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));
  for (const r of rows) {
    const cur = out.get(r.source);
    out.set(r.source, cur ? { ...cur, sessions: cur.sessions + r.sessions, engaged: cur.engaged + r.engaged, keyEvents: add(cur.keyEvents, r.keyEvents), keySessions: add(cur.keySessions, r.keySessions) } : { ...r });
  }
  return [...out.values()].sort((a, b) => b.sessions - a.sessions);
}
