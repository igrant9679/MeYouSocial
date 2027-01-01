/**
 * Get found (2026-12-19, the owner's "Approve A to D"): the pure decisions of the step before roadmap steps 4 and 5.
 * LSI Media's articles appeared in Google 710 times in 90 days and were clicked once; for weeks every live page
 * showed Google a cut-off title and nothing noticed; CommunityForce's Search Console refused Publisher 415 times and
 * its GA4 property recorded one visit in ten days. Four checks, each telling a person plainly when something is wrong:
 *
 *   A. the live page says what we wrote      — `lib/live-seo.ts` (reads), this file (when, and the Inbox's words)
 *   B. is Google indexing it?                — `lib/analytics/url-inspection.ts` (reads), this file (verdicts)
 *   C. searches you're nearly winning        — this file (`nearlyWinning`), the Keywords page
 *   D. is analytics measuring the right site — `lib/analytics/ga4.ts` `ga4WebStreams`, this file (`ga4SiteVerdict`)
 *
 * Nothing here reads a database or the network. `npm run eval:get-found` checks it.
 */

import { matchTags, type PropertyOffer, type TagMatch } from "@/lib/ga4-tag";
const DAY = 86_400_000;

// ── A. The live page says what we wrote ───────────────────────────────────────

/** The last weekly read of every live article. */
export type LiveRecheckRun = { at: string; checked: number; off: number; unread: number };
export const LIVE_RECHECK_DAYS = 7;

export function parseLiveRecheck(raw: string | null | undefined): LiveRecheckRun | null {
  try {
    const v = JSON.parse(raw ?? "null") as Partial<LiveRecheckRun> | null;
    return v && typeof v.at === "string" && !Number.isNaN(Date.parse(v.at))
      ? { at: v.at, checked: Number(v.checked) || 0, off: Number(v.off) || 0, unread: Number(v.unread) || 0 }
      : null;
  } catch {
    return null;
  }
}

/** Due when it never ran, or a week has passed since it did. */
export function liveRecheckDue(last: LiveRecheckRun | null, now: Date): boolean {
  return !last || now.getTime() - Date.parse(last.at) >= LIVE_RECHECK_DAYS * DAY;
}

/** A short, stable mark for a set of ids — the Inbox item's key changes when the set does, so "Not now" holds only for this set. */
export function setMark(ids: string[]): string {
  let h = 2166136261;
  for (const ch of [...ids].sort().join(",")) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/** The Inbox's one item for part A: its title. */
export function liveSeoTitle(n: number): string {
  return n === 1
    ? "1 live article shows Google a different title or description from the one Publisher wrote"
    : `${n} live articles show Google a different title or description from the ones Publisher wrote`;
}

// ── B. Is Google indexing it? ─────────────────────────────────────────────────

/** What Search Console's URL Inspection said about one live article, kept per article. */
export type IndexRead = {
  at: string;
  /** Google's own verdict: PASS (indexed), NEUTRAL (excluded), FAIL (an error), or a refusal of ours. */
  verdict: "PASS" | "NEUTRAL" | "FAIL" | "PARTIAL" | "VERDICT_UNSPECIFIED" | "ERROR";
  /** Google's words for the state, e.g. "Submitted and indexed", "Crawled - currently not indexed". */
  coverage: string | null;
  lastCrawl: string | null;
  robots: string | null;
  indexing: string | null;
  fetch: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
  /** Ours, when Google refused the question (a 403, a quota). */
  error?: string;
};
export type IndexStatus = { at: string; pages: Record<string, IndexRead> };
export const INDEX_STATUS_DAYS = 7;
/** An article not indexed this long after it went out reaches the Inbox. */
export const NOT_INDEXED_GRACE_DAYS = 14;

export function parseIndexStatus(raw: string | null | undefined): IndexStatus | null {
  try {
    const v = JSON.parse(raw ?? "null") as IndexStatus | null;
    return v && typeof v.at === "string" && v.pages && typeof v.pages === "object" ? v : null;
  } catch {
    return null;
  }
}

/** Search Console's `urlInspection/index:inspect` answer, the part kept. */
export type InspectResponse = {
  inspectionResult?: {
    indexStatusResult?: {
      verdict?: string;
      coverageState?: string;
      robotsTxtState?: string;
      indexingState?: string;
      lastCrawlTime?: string;
      pageFetchState?: string;
      googleCanonical?: string;
      userCanonical?: string;
    };
  };
};

const VERDICTS = new Set(["PASS", "NEUTRAL", "FAIL", "PARTIAL", "VERDICT_UNSPECIFIED"]);

/** Google's answer as we keep it: its own fields, nothing inferred; a verdict we don't know is unspecified. */
export function readInspection(at: string, data: InspectResponse): IndexRead {
  const r = data.inspectionResult?.indexStatusResult ?? {};
  return {
    at,
    verdict: VERDICTS.has(r.verdict ?? "") ? (r.verdict as IndexRead["verdict"]) : "VERDICT_UNSPECIFIED",
    coverage: r.coverageState ?? null,
    lastCrawl: r.lastCrawlTime ?? null,
    robots: r.robotsTxtState ?? null,
    indexing: r.indexingState ?? null,
    fetch: r.pageFetchState ?? null,
    googleCanonical: r.googleCanonical ?? null,
    userCanonical: r.userCanonical ?? null,
  };
}

/** Due when never read, or a week since. */
export function indexStatusDue(last: IndexStatus | null, now: Date): boolean {
  return !last || now.getTime() - Date.parse(last.at) >= INDEX_STATUS_DAYS * DAY;
}

/** Indexed, not indexed, or not known (never asked, or Google refused the question). */
export function isIndexed(r: IndexRead | null | undefined): boolean | null {
  if (!r || r.error) return null;
  if (r.verdict === "PASS" || r.verdict === "PARTIAL") return true;
  if (r.verdict === "NEUTRAL" || r.verdict === "FAIL") return false;
  return null;
}

/** What usually helps, for Google's common reasons — said plainly, never a promise. */
export function indexAdvice(r: IndexRead): string {
  const c = (r.coverage ?? "").toLowerCase();
  // Google's enums carry an *_UNSPECIFIED value for "not reported"; only a named blocking state counts.
  if (r.robots === "DISALLOWED" || r.indexing === "BLOCKED_BY_ROBOTS_TXT" || /robots\.txt/.test(c)) return "The site's robots.txt tells Google not to read this page. Change it in the SEO plugin or robots.txt.";
  if (r.indexing === "BLOCKED_BY_META_TAG" || r.indexing === "BLOCKED_BY_HTTP_HEADER" || /noindex/.test(c)) return "The page tells Google not to index it (a noindex tag). Turn that off for the post in the SEO plugin.";
  if (/duplicate|alternate|canonical/.test(c)) return "Google treats it as a copy of another page and shows that one instead. Make sure the article's canonical address is its own, and that it says something the other page doesn't.";
  if (/discovered/.test(c)) return "Google knows the address but hasn't read the page yet. Links to it from other pages of the site, and its place in the sitemap, usually help.";
  if (/crawled/.test(c)) return "Google read the page and chose not to index it yet. A page that answers its search better than what already ranks, and links to it from the site's busier pages, usually help.";
  if (/not found|404|soft 404/.test(c)) return "Google got no page at this address. Check that the article is live at it.";
  if (/unknown to google|url is unknown/.test(c)) return "Google hasn't come across this address yet. Its place in the sitemap and links to it from the site usually help.";
  if (r.fetch && r.fetch !== "SUCCESSFUL" && r.fetch !== "PAGE_FETCH_STATE_UNSPECIFIED") return "Google couldn't fetch the page when it tried. Check that the site answers and isn't blocking Google.";
  return "Links to it from the site's other pages, and its place in the sitemap, usually help Google index a page.";
}

/** Live articles not indexed NOT_INDEXED_GRACE_DAYS after they went out. */
export function staleNotIndexed<T extends { publishedAt: Date | null; read: IndexRead | null | undefined }>(rows: T[], now: Date): T[] {
  return rows.filter((r) => isIndexed(r.read) === false && r.publishedAt && now.getTime() - r.publishedAt.getTime() >= NOT_INDEXED_GRACE_DAYS * DAY);
}

/** "12 of 15 articles in Google" — over the articles Google answered for. Null when none was asked yet. */
export function indexedCount(reads: Array<IndexRead | null | undefined>): { indexed: number; of: number; unknown: number } | null {
  const known = reads.map(isIndexed);
  const of = known.filter((k) => k !== null).length;
  if (!of) return null;
  return { indexed: known.filter((k) => k === true).length, of, unknown: known.filter((k) => k === null).length };
}

// ── C. Searches you're nearly winning ────────────────────────────────────────

/** The owner's thresholds (the plan's decision 4, taken as suggested): easy to change here. */
export const NEARLY = { minPos: 8, maxPos: 20, minImpressions: 20 } as const;
/** Shown but not clicked counts on page one only: further down, nobody clicking says nothing about the title. */
export const UNCLICKED = { minImpressions: 50, maxPos: 10 } as const;

export type SearchRow = { query: string; page: string; postId: string | null; postTitle: string | null; clicks: number; impressions: number; position: number };
export type NearlyRow = SearchRow & { kind: "nearly" | "unclicked"; tracked: boolean };

/**
 * The 28-day page × search rows a site is close to winning: on page two-ish (positions 8–20) with enough
 * appearances to mean it, or shown often and never clicked (usually a title or description that doesn't earn the
 * click). One row per search: the page that showed most. A search that is both counts as "nearly". Most
 * appearances first.
 */
export function nearlyWinning(rows: SearchRow[], tracked: ReadonlySet<string>, limit = 40): NearlyRow[] {
  const best = new Map<string, SearchRow>();
  for (const r of rows) {
    const cur = best.get(r.query);
    if (!cur || r.impressions > cur.impressions) best.set(r.query, r);
  }
  const out: NearlyRow[] = [];
  for (const r of best.values()) {
    const nearly = r.position >= NEARLY.minPos && r.position <= NEARLY.maxPos && r.impressions >= NEARLY.minImpressions;
    const unclicked = !nearly && r.clicks === 0 && r.impressions >= UNCLICKED.minImpressions && r.position <= UNCLICKED.maxPos;
    if (nearly || unclicked) out.push({ ...r, kind: nearly ? "nearly" : "unclicked", tracked: tracked.has(r.query) });
  }
  return out.sort((a, b) => b.impressions - a.impressions || a.position - b.position).slice(0, limit);
}

/** What a nearly-winning row's one button is, by what can be done with it. */
export function nearlyAction(r: NearlyRow): "track" | "refresh" | "title" {
  if (!r.tracked) return "track";
  if (!r.postId) return "track";
  return r.kind === "unclicked" ? "title" : "refresh";
}

/** The words a row's button carries, and what it does, in the page's terms. */
export const NEARLY_BUTTON: Record<ReturnType<typeof nearlyAction>, { label: string; title: string }> = {
  track: { label: "Track it", title: "Add this search to Keywords, so its position is kept week by week" },
  refresh: { label: "Make a refresh idea", title: "An idea on the Ideas board to rework the article for this search — a person approves it before anything is written" },
  title: { label: "Suggest a new title", title: "An idea on the Ideas board to rewrite the article's title and description so the search earns the click — a person approves it first" },
};

/** The refresh idea's angle: the numbers that made it, and what to do. Pure; the action measures the row again first. */
export function nearlyAngle(r: SearchRow, kind: "refresh" | "title"): string {
  const pos = r.position.toFixed(1);
  const seen = `Google showed it ${r.impressions.toLocaleString("en-US")} times for “${r.query}” in 28 days, at position ${pos}, for ${r.clicks.toLocaleString("en-US")} click${r.clicks === 1 ? "" : "s"}.`;
  return kind === "title"
    ? `${seen} Rewrite the SEO title and meta description so that search sees why to click; keep the article's substance.`
    : `${seen} Rework it to answer “${r.query}” fully — a section that answers it in the first lines, the phrase in a heading, links from related articles — to reach page one.`;
}

/** Keywords Google hasn't shown the site for in this many weeks are marked. */
export const UNSEEN_WEEKS = 8;

/** True when every one of the last UNSEEN_WEEKS weeks was read and none showed the keyword (needs all eight). */
export function unseenForWeeks(weeks: Array<{ weekStart: Date; position: number | null }>, latest: Date | null): boolean {
  if (!latest) return false;
  const since = latest.getTime() - (UNSEEN_WEEKS - 1) * 7 * DAY;
  const recent = weeks.filter((w) => w.weekStart.getTime() >= since && w.weekStart.getTime() <= latest.getTime());
  return recent.length >= UNSEEN_WEEKS && recent.every((w) => w.position === null);
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)));
const STOP = new Set(["the", "and", "for", "with", "how", "what", "your", "you", "are", "can", "from", "that", "this", "why", "who", "when", "does", "into", "about"]);

/**
 * The search the site DOES show up for that is closest to a keyword it doesn't — the most shared words, then the
 * most appearances. Null when nothing shares a word.
 */
export function closestShown(phrase: string, shown: Array<{ query: string; impressions: number; position: number }>): { query: string; impressions: number; position: number } | null {
  const want = words(phrase);
  if (!want.size) return null;
  let best: { query: string; impressions: number; position: number; shared: number } | null = null;
  for (const s of shown) {
    if (s.query === phrase.toLowerCase().trim()) continue;
    const got = words(s.query);
    let shared = 0;
    for (const w of want) if (got.has(w)) shared++;
    if (!shared) continue;
    if (!best || shared > best.shared || (shared === best.shared && s.impressions > best.impressions)) best = { ...s, shared };
  }
  return best ? { query: best.query, impressions: best.impressions, position: best.position } : null;
}

// ── D. Is analytics measuring the right site? ────────────────────────────────

/** `tag`: the measurement id its pages send to. */
export type WebStream = { name: string; uri: string | null; tag?: string | null };

/** The host a site address or Search Console identifier names: no scheme, no www, lower case. */
export function siteHost(s: string | null | undefined): string | null {
  const raw = (s ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (raw.startsWith("sc-domain:")) return raw.slice("sc-domain:".length).replace(/^www\./, "") || null;
  try {
    return new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Same site: one host is the other, or under it (blog.example.com is example.com's). */
export function sameSite(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/** The visits a week under which a property with search clicks is "close to empty". */
export const THIN_SESSIONS_PER_WEEK = 10;

/** Fewer visits than this in 28 days is said in the verdict, never called "fine": not one a week. */
export const QUIET_SESSIONS = 4;

export type Ga4SiteCheck = {
  at: string;
  /** The sites the property's web streams measure; null when the streams couldn't be read. */
  streams: WebStream[] | null;
  streamsError: string | null;
  /** Sessions over the last 28 days, and the site's Search Console clicks over the same days (null = not known). */
  sessions28: number | null;
  searchClicks28: number | null;
  /** The tags the website's home page sends to: null = it couldn't be read, [] = it names none. Read once a day (`tagsAt`). */
  siteTags?: string[] | null;
  tagsAt?: string;
  tagsOf?: string;
  /** The property the website does send to, when the connected account can see it; null = looked at all of them, not there;
   * absent = the look wasn't complete, so nothing may be said about it. */
  offer?: PropertyOffer | null;
  propertyId?: string;
};

export type Ga4Verdict =
  | { kind: "ok" }
  | { kind: "unknown"; why: string }
  | { kind: "wrong-site"; measures: string[]; site: string }
  | { kind: "no-web-stream"; site: string }
  | { kind: "other-tag"; site: string; sends: string[]; measures: string[] }
  | { kind: "quiet"; site: string; sessions28: number; tag: TagMatch }
  | { kind: "thin"; sessions28: number; searchClicks28: number };

/**
 * Does the GA4 property measure the connected site? `site` is the website Publisher publishes to (WordPress, else
 * the Search Console property). Wrong when none of its web streams is that site; thin when it records under
 * THIN_SESSIONS_PER_WEEK visits a week while Search Console reports clicks for the site over the same days.
 */
export function ga4SiteVerdict(check: Ga4SiteCheck | null, site: string | null): Ga4Verdict {
  if (!check) return { kind: "unknown", why: "not checked yet" };
  if (!site) return { kind: "unknown", why: "no website is connected to compare with" };
  if (check.streams) {
    const hosts = check.streams.map((s) => siteHost(s.uri)).filter((h): h is string => !!h);
    if (!check.streams.length || !hosts.length) return { kind: "no-web-stream", site };
    if (!hosts.some((h) => sameSite(h, site))) return { kind: "wrong-site", measures: [...new Set(hosts)], site };
  }
  const tag = matchTags(check.siteTags, check.streams?.map((s) => s.tag) ?? null);
  // The website itself says where it sends its visits, which outranks every count.
  if (tag === "other") return { kind: "other-tag", site, sends: check.siteTags!, measures: check.streams!.flatMap((s) => (s.tag ? [s.tag] : [])) };
  // Thin: under 10 visits a week AND fewer than Google search alone sent — a small site whose search clicks are a few
  // is not flagged for a quiet month.
  if (check.sessions28 !== null && check.searchClicks28 !== null && check.sessions28 < THIN_SESSIONS_PER_WEEK * 4 && check.sessions28 < check.searchClicks28) {
    return { kind: "thin", sessions28: check.sessions28, searchClicks28: check.searchClicks28 };
  }
  if (check.streams && check.sessions28 !== null && check.sessions28 < QUIET_SESSIONS) return { kind: "quiet", site, sessions28: check.sessions28, tag };
  if (!check.streams) return { kind: "unknown", why: check.streamsError ?? "the property's websites couldn't be read" };
  return { kind: "ok" };
}

/**
 * Why the visits GA4 gives aren't the website's, for the pages that show them; null = nothing known against them.
 * ⚠ Only where it is proven: few visits (`thin`, `quiet`) may still all be the website's own.
 */
export function wrongVisits(v: Ga4Verdict): string | null {
  switch (v.kind) {
    case "other-tag": return `${v.site} sends its visits to another GA4 property than the one Publisher reads.`;
    case "wrong-site": return `The connected GA4 property measures ${v.measures.join(", ")}, not ${v.site}.`;
    case "no-web-stream": return `The connected GA4 property measures no website, so nothing from ${v.site} reaches it.`;
    default: return null;
  }
}

/** The verdict in one sentence, for Settings → Analytics. */
export function ga4VerdictLine(v: Ga4Verdict): string {
  switch (v.kind) {
    case "ok": return "GA4 measures the connected website, and records visits.";
    case "unknown": return `Not known yet: ${v.why.replace(/[.\s]+$/, "")}.`;
    case "wrong-site": return `This GA4 property measures ${v.measures.join(", ")}, not ${v.site}. Put the ID of the property ${v.site} sends to in the Property ID above (GA4 → Admin → Property details).`;
    case "no-web-stream": return `This GA4 property measures no website (it has no web data stream), so nothing from ${v.site} reaches it.`;
    case "other-tag": return `${v.site} sends its visits to ${v.sends.join(" and ")}, but this GA4 property only takes ${v.measures.join(" and ")}. So almost nothing from the website reaches it, and the visits Measure shows aren't the website's.`;
    case "quiet": return `GA4 recorded only ${v.sessions28} visit${v.sessions28 === 1 ? "" : "s"} in 28 days. ${v.tag === "same" ? `${v.site} does carry this property's tag, so ask whoever looks after the website whether its cookie banner holds the visits back.` : v.tag === "none" ? `Publisher found no Google Analytics tag on the home page of ${v.site}, so the website may not be sending visits at all.` : `Publisher couldn't compare the website's tag with this property's.`}`;
    case "thin": return `GA4 recorded ${v.sessions28} visit${v.sessions28 === 1 ? "" : "s"} in 28 days while Google search alone sent ${v.searchClicks28} click${v.searchClicks28 === 1 ? "" : "s"} — very likely not the property the website sends to, or its tag is missing from pages.`;
  }
}

/** GA4's own automatic events (enhanced measurement included), which are never leads; listed last. */
const AUTOMATIC = new Set(["page_view", "session_start", "first_visit", "user_engagement", "scroll", "click", "view_search_results", "video_start", "video_progress", "video_complete", "file_download", "form_start"]);

/**
 * GA4 event names that look like leads — a form sent, a sign-up, a contact, a booking — first in Settings →
 * Analytics' list. GA4's automatic events are not (starting a form, downloading a file); its `form_submit` is kept as
 * one, since on a small site it is often the only sign of a contact form sent.
 */
export function looksLikeLead(name: string): boolean {
  if (AUTOMATIC.has(name)) return false;
  return /form|submit|lead|sign_?up|register|contact|enquir|inquir|quote|book|demo|subscribe|request|call|purchase|checkout|donat/i.test(name);
}

export type EventRow = { name: string; count: number; key: boolean };

/** The events the site records, the ones that look like leads first (most first), GA4's automatic ones last. */
export function orderEvents(rows: Array<{ name: string; count: number }>, keyNames: ReadonlySet<string>): EventRow[] {
  const rank = (n: string) => (looksLikeLead(n) ? 0 : AUTOMATIC.has(n) ? 2 : 1);
  return rows
    .map((r) => ({ ...r, key: keyNames.has(r.name) }))
    .sort((a, b) => rank(a.name) - rank(b.name) || b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * The failing Search Console warning's exact fix (part D): who to add, to which property, with what permission.
 * `identity` is the service account's email or the connected Google account.
 */
export function gscGrantLine(identity: string, siteUrl: string, kind: "oauth" | "own_sa" | "platform_sa"): string {
  if (kind === "oauth") return `Open Search Console as ${identity} and make sure that account can see “${siteUrl}”, or connect a Google account that can (Settings → Analytics).`;
  return `In Search Console, open the property “${siteUrl}” → Settings → Users and permissions → Add user: ${identity}, permission Restricted (enough to read).`;
}

/**
 * A publish report that says what was sent, or null. An article somebody put on the site by hand was never sent, yet the
 * weekly look at its live page keeps its answer in the same place (`liveHead`): reading `seo` there broke the article's page.
 */
export const sentReport = <T extends { seo?: unknown }>(report: T | null): T | null => (Array.isArray(report?.seo) ? report : null);
