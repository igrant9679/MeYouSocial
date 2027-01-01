// Get found (2026-12-19, the owner's "Approve A to D"): the pure decisions of its four checks.
//
//   npx tsx scripts/get-found-eval.mts        (npm run eval:get-found)
//
// A. the live page's <title> and meta description against what Publisher sent (src/lib/live-head.ts), when the weekly
//    read is due, and the Inbox item's key; B. URL Inspection's answers — indexed or not, what usually helps, the
//    two-week grace, "N of M in Google"; C. the searches nearly won and each row's one button, keywords unseen for eight
//    weeks and the closest search shown; D. whether the GA4 property measures the connected site, the events with
//    likely leads first, and the Search Console grant line. Exit 1 on any failure. Made-up data only.

const G = await import("../src/lib/get-found");
const L = await import("../src/lib/live-head");
const { readInspection } = G;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`);
  }
}
const DAY = 86_400_000;
const now = new Date("2026-12-19T12:00:00Z");

// ── A ────────────────────────────────────────────────────────────────────────
const T = "How community foundations use AI for grant reviews";
check("A title: exact", L.titleVerdict(T, T) === "same");
check("A title: site name after a bar", L.titleVerdict(`${T} | LSI Media`, T) === "same");
check("A title: site name after a spaced dash", L.titleVerdict(`${T} - LSI Media`, T) === "same");
check("A title: site name before", L.titleVerdict(`LSI Media | ${T}`, T) === "same");
check("A title: curly quotes and case don't matter", L.titleVerdict("Why it’s Time", "why it's time") === "same");
check("A title: a hyphenated word after is not a separator", L.titleVerdict(`${T}-and-more`, T) === "different", L.titleVerdict(`${T}-and-more`, T));
check("A title: cut mid-sentence", L.titleVerdict("How community foundations use AI…", T) === "cut");
check("A title: cut, site name still after", L.titleVerdict("How community foundations use | LSI Media", T) === "cut");
check("A title: too short a start is not 'cut'", L.titleVerdict("How", T) === "different");
check("A title: another title", L.titleVerdict("LSI Media — Home", T) === "different");
check("A title: none", L.titleVerdict("  ", T) === "missing" && L.titleVerdict(null, T) === "missing");
const D = "A practical guide for program officers on where AI helps a grant review and where people must decide.";
check("A description: exact", L.descriptionVerdict(D, D) === "same");
check("A description: cut with an ellipsis", L.descriptionVerdict("A practical guide for program officers on where AI…", D) === "cut");
check("A description: another one", L.descriptionVerdict("Welcome to our blog.", D) === "different");
check("A description: none", L.descriptionVerdict(undefined, D) === "missing");
{
  const head = { ...L.parseSocialHead(`<html><head><title>How community foundations use AI…</title><meta name="description" content="${D}"></head></html>`) };
  check("A parse: meta description read", head.metaDescription === D, head.metaDescription);
  const checks = L.judgeSeoHead(head, { title: T, description: D });
  check("A judge: two checks, title then description", checks.map((c) => c.tag).join(",") === "title,meta description");
  check("A judge: the cut title warns, quoting both", checks[0].state === "warn" && checks[0].note.includes("only the start") && checks[0].note.includes(T));
  check("A judge: the description is right", checks[1].state === "ok");
  check("A judge: no description sent → only the title is judged", L.judgeSeoHead(head, { title: T, description: null }).length === 1);
  check("A off: only the SEO tags that aren't ok", L.seoChecksOff({ checks: [...checks, { tag: "og:image", state: "missing", note: "" }] }).length === 1);
  check("A off: nothing stored", L.seoChecksOff(null).length === 0);
}
check("A due: never ran", G.liveRecheckDue(null, now));
check("A due: six days ago, not yet", !G.liveRecheckDue({ at: new Date(now.getTime() - 6 * DAY).toISOString(), checked: 3, off: 0, unread: 0 }, now));
check("A due: seven days ago", G.liveRecheckDue({ at: new Date(now.getTime() - 7 * DAY).toISOString(), checked: 3, off: 0, unread: 0 }, now));
check("A parse: junk is null", G.parseLiveRecheck("{oops") === null && G.parseLiveRecheck(JSON.stringify({ at: "never" })) === null);
check("A mark: order doesn't matter", G.setMark(["b", "a"]) === G.setMark(["a", "b"]));
check("A mark: a new page changes it", G.setMark(["a", "b"]) !== G.setMark(["a", "b", "c"]));
check("A Inbox title: one and many", G.liveSeoTitle(1).startsWith("1 live article shows") && G.liveSeoTitle(4).startsWith("4 live articles show"));

// ── B ────────────────────────────────────────────────────────────────────────
const at = now.toISOString();
const read = (over: Record<string, string | undefined>) => readInspection(at, { inspectionResult: { indexStatusResult: over } });
const indexed = read({ verdict: "PASS", coverageState: "Submitted and indexed", lastCrawlTime: "2026-12-10T08:00:00Z", robotsTxtState: "ALLOWED", indexingState: "INDEXING_ALLOWED", pageFetchState: "SUCCESSFUL" });
const crawled = read({ verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed", indexingState: "INDEXING_ALLOWED", pageFetchState: "SUCCESSFUL" });
const discovered = read({ verdict: "NEUTRAL", coverageState: "Discovered - currently not indexed", indexingState: "INDEXING_STATE_UNSPECIFIED", pageFetchState: "PAGE_FETCH_STATE_UNSPECIFIED" });
const noindex = read({ verdict: "NEUTRAL", coverageState: "Excluded by ‘noindex’ tag", indexingState: "BLOCKED_BY_META_TAG" });
const robots = read({ verdict: "NEUTRAL", coverageState: "Blocked by robots.txt", robotsTxtState: "DISALLOWED" });
const dupe = read({ verdict: "NEUTRAL", coverageState: "Duplicate, Google chose different canonical than user" });
const odd = read({ verdict: "SOMETHING_NEW" });
check("B read: Google's fields kept", indexed.coverage === "Submitted and indexed" && indexed.lastCrawl === "2026-12-10T08:00:00Z" && indexed.verdict === "PASS");
check("B read: an unknown verdict is unspecified", odd.verdict === "VERDICT_UNSPECIFIED");
check("B read: an empty answer is unspecified, nothing invented", readInspection(at, {}).coverage === null && readInspection(at, {}).verdict === "VERDICT_UNSPECIFIED");
check("B indexed: PASS yes, NEUTRAL no", G.isIndexed(indexed) === true && G.isIndexed(crawled) === false);
check("B indexed: unspecified and refused are not known", G.isIndexed(odd) === null && G.isIndexed({ ...indexed, verdict: "ERROR", error: "403" }) === null && G.isIndexed(undefined) === null);
check("B advice: crawled", G.indexAdvice(crawled).includes("chose not to index"));
check("B advice: discovered — unspecified enums don't read as a block or a failed fetch", G.indexAdvice(discovered).includes("hasn't read the page yet"), G.indexAdvice(discovered));
check("B advice: noindex", G.indexAdvice(noindex).includes("noindex"));
check("B advice: robots.txt", G.indexAdvice(robots).includes("robots.txt"));
check("B advice: duplicate", G.indexAdvice(dupe).includes("copy of another page"));
{
  const rows = [
    { id: "old-not", publishedAt: new Date(now.getTime() - 20 * DAY), read: crawled },
    { id: "new-not", publishedAt: new Date(now.getTime() - 5 * DAY), read: crawled },
    { id: "old-in", publishedAt: new Date(now.getTime() - 40 * DAY), read: indexed },
    { id: "old-refused", publishedAt: new Date(now.getTime() - 40 * DAY), read: { ...crawled, verdict: "ERROR" as const, error: "403" } },
    { id: "no-date", publishedAt: null, read: crawled },
  ];
  const stale = G.staleNotIndexed(rows, now).map((r) => r.id);
  check("B stale: only not indexed two weeks after going out", stale.join() === "old-not", stale);
  const n = G.indexedCount(rows.map((r) => r.read));
  check("B count: over the answered ones, refusals apart", n?.indexed === 1 && n.of === 4 && n.unknown === 1, n);
  check("B count: nothing asked → null", G.indexedCount([undefined, null]) === null);
}
check("B due: never, then weekly", G.indexStatusDue(null, now) && !G.indexStatusDue({ at: new Date(now.getTime() - 3 * DAY).toISOString(), pages: {} }, now));
check("B parse: junk is null", G.parseIndexStatus("[]") === null && G.parseIndexStatus("{bad") === null && G.parseIndexStatus(null) === null);

// ── C ────────────────────────────────────────────────────────────────────────
{
  const row = (query: string, over: Partial<import("../src/lib/get-found").SearchRow> = {}) =>
    ({ query, page: "https://example.org/a", postId: "p1", postTitle: "Article one", clicks: 0, impressions: 30, position: 12, ...over });
  const rows = [
    row("grant review ai"), // nearly, not tracked
    row("grant review ai", { page: "https://example.org/b", postId: "p2", impressions: 10 }), // same search, fewer → dropped
    row("ai for nonprofits", { position: 4.2, impressions: 120, clicks: 0 }), // unclicked
    row("tracked phrase", { position: 9, impressions: 25, clicks: 1 }), // nearly, tracked, an article → refresh
    row("tracked unclicked", { position: 3, impressions: 60, clicks: 0 }), // unclicked, tracked → title
    row("tracked no article", { postId: null, postTitle: null }), // tracked, not an article → track (nothing else to do)
    row("page three", { position: 24, impressions: 300 }), // too far
    row("too few", { position: 11, impressions: 19 }), // too few
    row("clicked", { position: 3, impressions: 500, clicks: 4 }), // fine
  ];
  const tracked = new Set(["tracked phrase", "tracked unclicked", "tracked no article"]);
  const got = G.nearlyWinning(rows, tracked);
  check("C rows: the right searches, most shown first", got.map((r) => r.query).join("|") === "ai for nonprofits|tracked unclicked|grant review ai|tracked no article|tracked phrase", got.map((r) => r.query));
  check("C rows: one per search, the page shown most", got.filter((r) => r.query === "grant review ai").length === 1 && got.find((r) => r.query === "grant review ai")?.postId === "p1");
  check("C rows: kinds", got.find((r) => r.query === "ai for nonprofits")?.kind === "unclicked" && got.find((r) => r.query === "grant review ai")?.kind === "nearly");
  const act = (q: string) => G.nearlyAction(got.find((r) => r.query === q)!);
  check("C button: untracked → Track it", act("grant review ai") === "track" && act("ai for nonprofits") === "track");
  check("C button: tracked, nearly → refresh", act("tracked phrase") === "refresh");
  check("C button: tracked, never clicked → new title", act("tracked unclicked") === "title");
  check("C button: tracked but not an article → track", act("tracked no article") === "track");
  check("C button words", G.NEARLY_BUTTON.title.label === "Suggest a new title" && G.NEARLY_BUTTON.refresh.label === "Make a refresh idea" && G.NEARLY_BUTTON.track.label === "Track it");
  const angle = G.nearlyAngle(got.find((r) => r.query === "tracked unclicked")!, "title");
  check("C angle: the measured numbers and the job", angle.includes("60 times") && angle.includes("position 3.0") && angle.includes("0 clicks") && angle.includes("SEO title"), angle);
  check("C limit", G.nearlyWinning(rows, tracked, 2).length === 2);
}
{
  const mon = (w: number) => new Date(Date.UTC(2026, 11, 14) - w * 7 * DAY);
  const latest = mon(0);
  const unseen = Array.from({ length: 8 }, (_, i) => ({ weekStart: mon(i), position: null }));
  check("C unseen: eight weeks read, none shown", G.unseenForWeeks(unseen, latest));
  check("C unseen: one week shown breaks it", !G.unseenForWeeks(unseen.map((w, i) => (i === 3 ? { ...w, position: 41 } : w)), latest));
  check("C unseen: seven weeks kept is not enough", !G.unseenForWeeks(unseen.slice(0, 7), latest));
  check("C unseen: no weeks synced", !G.unseenForWeeks(unseen, null));
  const shown = [
    { query: "grant management software", impressions: 80, position: 14 },
    { query: "grant review software for foundations", impressions: 20, position: 9 },
    { query: "volunteer scheduling", impressions: 500, position: 6 },
  ];
  check("C closest: most shared words wins over most shown", G.closestShown("AI grant review for foundations", shown)?.query === "grant review software for foundations");
  check("C closest: nothing shared → null", G.closestShown("credit union marketing", shown) === null);
  check("C closest: never the phrase itself", G.closestShown("volunteer scheduling", shown) === null);
}

// ── D ────────────────────────────────────────────────────────────────────────
{
  const base = { at, streamsError: null, sessions28: 900, searchClicks28: 60 };
  const v = (over: Partial<import("../src/lib/get-found").Ga4SiteCheck>, site: string | null = "example.org") => G.ga4SiteVerdict({ ...base, streams: [{ name: "Web", uri: "https://www.example.org" }], ...over }, site);
  check("D host: www, scheme and sc-domain", G.siteHost("https://www.Example.org/blog") === "example.org" && G.siteHost("sc-domain:example.org") === "example.org" && G.siteHost("") === null);
  check("D same site: a subdomain either way", G.sameSite("blog.example.org", "example.org") && G.sameSite("example.org", "blog.example.org"));
  check("D same site: a look-alike host isn't", !G.sameSite("example.org.evil.net", "example.org"));
  check("D same site: a different domain isn't", !G.sameSite("notexample.org", "example.org"));
  check("D ok", v({}).kind === "ok");
  check("D wrong site", (() => { const r = v({ streams: [{ name: "Web", uri: "https://other.com" }] }); return r.kind === "wrong-site" && r.measures.join() === "other.com"; })());
  check("D one of several streams is ours → ok", v({ streams: [{ name: "A", uri: "https://other.com" }, { name: "B", uri: "https://example.org" }] }).kind === "ok");
  check("D no web stream", v({ streams: [] }).kind === "no-web-stream" && v({ streams: [{ name: "App", uri: null }] }).kind === "no-web-stream");
  check("D thin: under 40 visits and fewer than search sent", v({ sessions28: 3, searchClicks28: 25 }).kind === "thin");
  check("D thin: a quiet small site isn't flagged", v({ sessions28: 12, searchClicks28: 4 }).kind === "ok");
  check("D thin: no search clicks known → never thin, but hardly any visits isn't called fine", v({ sessions28: 0, searchClicks28: null }).kind === "quiet" && v({ sessions28: 4, searchClicks28: null }).kind === "ok");
  const tagged = { streams: [{ name: "W", uri: "https://example.org", tag: "G-AAAAAAAAA1" }] };
  check("⚠ D the website sends elsewhere, however many visits", v({ ...tagged, siteTags: ["G-BBBBBBBBB2"] }).kind === "other-tag");
  check("D it sends here too → ok", v({ ...tagged, siteTags: ["G-BBBBBBBBB2", "G-AAAAAAAAA1"] }).kind === "ok");
  check("⚠ D nothing is said from half an answer", v({ ...tagged, siteTags: null }).kind === "ok" && v({ ...tagged, siteTags: [] }).kind === "ok" && v({ siteTags: ["G-BBBBBBBBB2"] }).kind === "ok");
  check("D another website comes first", v({ streams: [{ name: "W", uri: "https://other.com", tag: "G-AAAAAAAAA1" }], siteTags: ["G-BBBBBBBBB2"] }).kind === "wrong-site");
  const w = (x: ReturnType<typeof v>) => G.wrongVisits(x);
  check("⚠ D figures are doubted only where it is proven", !!w(v({ ...tagged, siteTags: ["G-BBBBBBBBB2"] })) && !!w(v({ streams: [{ name: "W", uri: "https://other.com" }] })) && !!w(v({ streams: [] })) && w(v({})) === null && w(v({ sessions28: 0, searchClicks28: null })) === null && w(v({ sessions28: 3, searchClicks28: 25 })) === null && w(v({}, null)) === null);
  check("D the lines say which", G.ga4VerdictLine(v({ ...tagged, siteTags: ["G-BBBBBBBBB2"] })).includes("G-BBBBBBBBB2") && /no Google Analytics tag/.test(G.ga4VerdictLine(v({ ...tagged, siteTags: [], sessions28: 1, searchClicks28: null }))) && /does carry/.test(G.ga4VerdictLine(v({ ...tagged, siteTags: ["G-AAAAAAAAA1"], sessions28: 1, searchClicks28: null }))));
  check("D streams unreadable, visits fine → unknown with the reason", (() => { const r = v({ streams: null, streamsError: "API disabled." }); return r.kind === "unknown" && G.ga4VerdictLine(r) === "Not known yet: API disabled."; })());
  check("D streams unreadable but thin → thin still said", v({ streams: null, sessions28: 1, searchClicks28: 30 }).kind === "thin");
  check("D nothing read / no site → unknown", G.ga4SiteVerdict(null, "example.org").kind === "unknown" && v({}, null).kind === "unknown");
  check("D lines name the site", G.ga4VerdictLine(v({ streams: [{ name: "W", uri: "https://other.com" }] })).includes("not example.org"));
}
{
  const ordered = G.orderEvents(
    [{ name: "page_view", count: 900 }, { name: "generate_lead", count: 3 }, { name: "form_submit", count: 7 }, { name: "scroll", count: 300 }, { name: "video_watch", count: 20 }, { name: "form_start", count: 40 }],
    new Set(["generate_lead"]),
  );
  check("D events: leads first (most first), then the site's own, GA4's automatic last", ordered.map((e) => e.name).join() === "form_submit,generate_lead,video_watch,page_view,scroll,form_start", ordered.map((e) => e.name));
  check("D events: key events marked", ordered.find((e) => e.name === "generate_lead")?.key === true && ordered.find((e) => e.name === "form_submit")?.key === false);
  check("D lead words", G.looksLikeLead("contact_us_sent") && G.looksLikeLead("book_demo") && !G.looksLikeLead("form_start") && !G.looksLikeLead("page_view"));
  const sa = G.gscGrantLine("publisher@project.iam.gserviceaccount.com", "sc-domain:example.org", "own_sa");
  check("D grant: names the email, property and Restricted", sa.includes("publisher@project.iam.gserviceaccount.com") && sa.includes("sc-domain:example.org") && sa.includes("Restricted"));
  check("D grant: a signed-in account is told to check that account", G.gscGrantLine("me@example.org", "https://example.org/", "oauth").includes("me@example.org"));
}

const hand: { seo?: unknown } = { liveHead: {} } as object;
check("⚠ an article placed by hand has a live check and no report of what was sent", G.sentReport(hand) === null && G.sentReport(null) === null && G.sentReport({ seo: [] }) !== null);

console.log(`get-found: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
