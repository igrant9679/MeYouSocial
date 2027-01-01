import { db } from "@/lib/db";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { explainGoogleError } from "@/lib/google/service-account";
import { matchTags, tagScript, tagsIn } from "@/lib/ga4-tag";
import { ga4PropertyOf, ga4RunReport, ga4WebStreams, getGa4Config } from "@/lib/analytics/ga4";
import { ga4SiteVerdict, siteHost, wrongVisits, type Ga4SiteCheck } from "@/lib/get-found";

/**
 * Get found, part D (2026-12-19): is analytics measuring the right site?
 *
 * CommunityForce's GA4 property recorded one visit in ten days while it worked without an error — very likely not the
 * property its website sends to — and nothing said so: a refused sync reaches the Inbox, a property that answers
 * and measures another site (or almost nothing) did not. The web streams were compared with the site once, at
 * Save (`ga4StreamWarning`, E-MEA-11), in a banner that is gone on the next page. Each sync now reads which websites the property's web
 * streams measure and how many visits it recorded over 28 days, beside the site's Search Console clicks over the same
 * days (our own `SearchPage` rows). `ga4SiteVerdict` (`lib/get-found.ts`) judges it; the Inbox and Settings →
 * Analytics say it. Only GA4 is read: nothing is changed in GA4 or on any website.
 */

export const GA4_SITE_KEY = "ga4:site_check";

export async function readGa4SiteCheck(workspaceId: string): Promise<Ga4SiteCheck | null> {
  try {
    const v = JSON.parse((await getSetting(GA4_SITE_KEY, workspaceId)) || "null") as Ga4SiteCheck | null;
    return v && typeof v.at === "string" ? v : null;
  } catch {
    return null;
  }
}

/**
 * The website Publisher publishes to, as a host: the connect-time check's best evidence (WordPress, then where the
 * articles live, then the site pages — `workspaceSiteHost`, E-MEA-11), else the Search Console property's.
 */
export async function connectedSiteHost(workspaceId: string): Promise<string | null> {
  const { workspaceSiteHost } = await import("@/lib/analytics/site-check");
  const own = await workspaceSiteHost(workspaceId);
  if (own) return own.host;
  return siteHost(await getSetting("gsc:site_url", workspaceId).catch(() => ""));
}

/** The tags are read again after this long; the sync runs every few hours. */
const TAGS_FOR_MS = 20 * 3_600_000;
const TAGS_STAND_MS = 7 * 86_400_000;

/**
 * The measurement ids a website's home page sends to, those its Google tags load included. Null when a page that may name one
 * couldn't be read: nothing may be concluded from half an answer.
 */
export async function readSiteTags(host: string, deps?: import("@/lib/site-audit/crawl").CrawlDeps): Promise<string[] | null> {
  const { fetchFollow, liveDeps } = await import("@/lib/site-audit/crawl");
  const read = async (url: string) => {
    const r = await fetchFollow(deps ?? liveDeps(), url, { body: "text", maxBytes: 5_000_000, timeoutMs: 15_000 }).catch(() => null);
    return r?.status === 200 && r.body ? tagsIn(r.body) : null;
  };
  const home = await read(`https://${host}/`);
  if (!home) return null;
  const ids = new Set(home.ids);
  for (const c of [...home.containers, ...home.ids].slice(0, 6)) {
    const t = await read(tagScript(c));
    if (!t) return null;
    t.ids.forEach((i) => ids.add(i));
  }
  return [...ids];
}

/** Read the property's websites and its 28 days of visits, and keep them. Null when GA4 isn't connected here. */
export async function refreshGa4SiteCheck(workspaceId: string, now = false): Promise<Ga4SiteCheck | null> {
  const cfg = await getGa4Config(workspaceId);
  if (!cfg) {
    await setWorkspaceSetting(workspaceId, GA4_SITE_KEY, "");
    return null;
  }
  let streams: Ga4SiteCheck["streams"] = null;
  let streamsError: string | null = null;
  try {
    streams = await ga4WebStreams(workspaceId);
  } catch (e) {
    streamsError = explainGoogleError(e instanceof Error ? e.message : String(e), {
      grantHint: cfg.cred.kind === "oauth"
        ? `The connected Google account (${cfg.identity}) needs at least Viewer access to this GA4 property.`
        : `Grant ${cfg.identity} the Viewer role on this property (GA4 → Admin → Property access management).`,
    }).slice(0, 300);
  }
  let sessions28: number | null = null;
  try {
    const rows = await ga4RunReport(workspaceId, { startDate: "28daysAgo", endDate: "yesterday", dimensions: [], metrics: ["sessions"], limit: 1 });
    sessions28 = rows.length ? Number(rows[0].metrics[0] ?? 0) || 0 : 0;
  } catch {
    sessions28 = null;
  }
  // The site's Search Console clicks over the stored 28-day window (every page, not only articles). No rows = not known.
  const pages = await db.searchPage.aggregate({ where: { workspaceId }, _sum: { clicks: true }, _count: { _all: true } });
  const searchClicks28 = pages._count._all ? pages._sum.clicks ?? 0 : null;
  const check: Ga4SiteCheck = { at: new Date().toISOString(), streams, streamsError, sessions28, searchClicks28, propertyId: cfg.propertyId };
  const [was, host] = await Promise.all([readGa4SiteCheck(workspaceId), connectedSiteHost(workspaceId).catch(() => null)]);
  const keep = !now && !!was?.siteTags && was.tagsOf === host && Date.now() - (Date.parse(was.tagsAt ?? "") || 0) < TAGS_FOR_MS;
  if (host) {
    const old = { siteTags: was?.siteTags, tagsAt: was?.tagsAt, tagsOf: host };
    const read = keep ? null : await readSiteTags(host).catch(() => null);
    // ⚠ A website that is down for a moment hasn't changed its tag: what was found stands for a week, and is asked again.
    const stands = !!was?.siteTags && was.tagsOf === host && Date.now() - (Date.parse(was.tagsAt ?? "") || 0) < TAGS_STAND_MS;
    Object.assign(check, keep || (!read && stands) ? old : { siteTags: read, tagsAt: check.at, tagsOf: host });
  }
  if (matchTags(check.siteTags, streams?.map((s) => s.tag) ?? null) === "other") {
    // "Not there" is asked again at every sync: the address may have been added since, and the message promises six hours.
    check.offer = keep && was!.propertyId === cfg.propertyId && was!.offer ? was!.offer : await ga4PropertyOf(workspaceId, check.siteTags!).catch(() => undefined);
  }
  await setWorkspaceSetting(workspaceId, GA4_SITE_KEY, JSON.stringify(check));
  return check;
}

/**
 * Why this workspace's GA4 figures aren't its website's, from the last check; null = nothing known against them. ⚠ The figures
 * are labelled with it, never hidden: what was read before the website changed its tag can be right.
 */
export async function wrongVisitsHere(workspaceId: string): Promise<string | null> {
  const [cfg, check, site] = await Promise.all([getGa4Config(workspaceId).catch(() => null), readGa4SiteCheck(workspaceId), connectedSiteHost(workspaceId).catch(() => null)]);
  // A check of the property that was connected before says nothing about this one.
  if (!cfg || !check || (check.propertyId && check.propertyId !== cfg.propertyId)) return null;
  return wrongVisits(ga4SiteVerdict(check, site));
}

/** The events the site recorded over 28 days, with their counts — for Settings → Analytics. Throws when GA4 refuses. */
export async function ga4EventCounts(workspaceId: string): Promise<Array<{ name: string; count: number }>> {
  const rows = await ga4RunReport(workspaceId, { startDate: "28daysAgo", endDate: "yesterday", dimensions: ["eventName"], metrics: ["eventCount"], limit: 200 });
  return rows.map((r) => ({ name: r.dimensions[0] ?? "", count: Number(r.metrics[0] ?? 0) || 0 })).filter((r) => r.name);
}
