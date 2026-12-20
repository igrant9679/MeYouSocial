import { db } from "@/lib/db";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { explainGoogleError, googleApi } from "@/lib/google/service-account";
import { analyticsCredentialToken } from "@/lib/google/analytics-oauth";
import { getGscConfig } from "@/lib/analytics/gsc";
import { INDEX_STATUS_DAYS, indexStatusDue, parseIndexStatus, readInspection, type IndexRead, type IndexStatus, type InspectResponse } from "@/lib/get-found";

/**
 * Get found, part B (2026-12-19): is Google indexing it?
 *
 * Search Console's numbers can't tell "not indexed" from "indexed but nobody searches for it" — LSI Media's older
 * articles show 1 to 3 appearances a month, which could be either. URL Inspection can: for one address of the
 * property it gives Google's verdict, when Google last crawled it, and its own words for why a page isn't indexed.
 * It works with the read-only access Publisher already has (`webmasters.readonly`), within 2,000 inspections a day
 * per site — far more than a weekly read of every live article needs.
 *
 * Kept as ONE workspace setting (`search:index_status`, article id → the last read), replaced as each run reads.
 * Only Google is asked; nothing on the site changes.
 */

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const INDEX_STATUS_KEY = "search:index_status";
/** A run asks about at most this many articles (Google allows 2,000 a day per site; 600 a minute). */
const MAX_PER_RUN = 300;
/** Stop a run after this many refusals in a row: the access is wrong, and asking 300 times won't change that. */
const STOP_AFTER_REFUSALS = 3;

export async function readIndexStatus(workspaceId: string): Promise<IndexStatus | null> {
  return parseIndexStatus(await getSetting(INDEX_STATUS_KEY, workspaceId).catch(() => null));
}


/** Ask Google about one address. Never throws: a refusal comes back as an ERROR read with Google's reason, explained. */
export async function inspectUrl(workspaceId: string, url: string): Promise<IndexRead> {
  const at = new Date().toISOString();
  const cfg = await getGscConfig(workspaceId);
  const refused = (error: string): IndexRead => ({ at, verdict: "ERROR", coverage: null, lastCrawl: null, robots: null, indexing: null, fetch: null, googleCanonical: null, userCanonical: null, error });
  if (!cfg) return refused("Search Console isn't connected for this workspace.");
  try {
    const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
    const data = await googleApi<InspectResponse>("https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", token, {
      method: "POST",
      body: { inspectionUrl: url, siteUrl: cfg.siteUrl, languageCode: "en-US" },
    });
    return readInspection(at, data);
  } catch (e) {
    return refused(explainGoogleError(e instanceof Error ? e.message : String(e), {
      grantHint: cfg.cred.kind === "oauth"
        ? `The connected Google account (${cfg.identity}) needs access to this property in Search Console.`
        : `Add ${cfg.identity} as a user on this property in Search Console → Settings → Users and permissions.`,
    }).slice(0, 300));
  }
}

/** Ask about one article now and keep the answer (the article's "Ask Google again"). Null when it isn't live. */
export async function inspectArticle(workspaceId: string, postId: string): Promise<IndexRead | null> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId, publishedUrl: { not: null } }, select: { id: true, publishedUrl: true } });
  if (!post?.publishedUrl) return null;
  const read = await inspectUrl(workspaceId, post.publishedUrl);
  const prev = (await readIndexStatus(workspaceId)) ?? { at: "", pages: {} };
  // The run's own `at` stays: one article asked again doesn't make the weekly read of the rest recent.
  await setWorkspaceSetting(workspaceId, INDEX_STATUS_KEY, JSON.stringify({ at: prev.at || read.at, pages: { ...prev.pages, [post.id]: read } }));
  return read;
}

/**
 * The weekly read (the analytics sweep calls it every few hours; it runs when a week has passed): every live
 * article, the ones asked longest ago first. A run that is refused STOP_AFTER_REFUSALS times in a row stops and
 * keeps the refusals, so Settings and the article say why.
 */
export async function inspectAllWeekly(workspaceId: string, now = new Date()): Promise<"not-due" | "not-connected" | { asked: number; indexed: number; refused: number }> {
  const cfg = await getGscConfig(workspaceId);
  if (!cfg) return "not-connected";
  const prev = await readIndexStatus(workspaceId);
  if (!indexStatusDue(prev, now)) return "not-due";
  const posts = await db.blogPost.findMany({
    where: { workspaceId, status: "published", publishedUrl: { not: null }, retiredAt: null },
    select: { id: true, publishedUrl: true },
  });
  const pages: Record<string, IndexRead> = {};
  // Only the articles still live are kept.
  for (const p of posts) if (prev?.pages[p.id]) pages[p.id] = prev.pages[p.id];
  const order = [...posts].sort((a, b) => (pages[a.id]?.at ?? "").localeCompare(pages[b.id]?.at ?? "")).slice(0, MAX_PER_RUN);
  let asked = 0;
  let indexed = 0;
  let refused = 0;
  let inARow = 0;
  for (const p of order) {
    const read = await inspectUrl(workspaceId, p.publishedUrl!);
    pages[p.id] = read;
    asked++;
    if (read.error) {
      refused++;
      if (++inARow >= STOP_AFTER_REFUSALS) break;
    } else {
      inARow = 0;
      if (read.verdict === "PASS" || read.verdict === "PARTIAL") indexed++;
    }
    // Well under 600 a minute.
    await new Promise((r) => setTimeout(r, 150));
  }
  // A run Google refused every time is tried again in a day, not a week: the access may be fixed by then.
  const at = asked > 0 && refused === asked ? new Date(now.getTime() - (INDEX_STATUS_DAYS - 1) * 86_400_000) : now;
  await setWorkspaceSetting(workspaceId, INDEX_STATUS_KEY, JSON.stringify({ at: at.toISOString(), pages } satisfies IndexStatus));
  return { asked, indexed, refused };
}
