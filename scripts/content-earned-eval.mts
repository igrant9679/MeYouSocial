// What the content earned (2026-12-17, Publisher roadmap step 1, the owner's "Approved, start step 1").
//
//   npx tsx scripts/content-earned-eval.mts        (npm run eval:content-earned)
//
// The pure rules behind step 1: GA4 key events (1a — a site that marks none is never a 0, GA4's rate read as a
// fraction unless it can only be a percentage), keywords week by week (1b — complete weeks only, movers, falling off
// page one, the monthly volume refresh), AI search (1c — which sources are assistants, Google's AI figures merged per
// page and null when not read) and every page's numbers for the content audit (1d). No database, no Google; the
// sync's own writes are checked against a throwaway Postgres (see the INVARIANTS section). Exit 1 on any failure.

const KE = await import("../src/lib/key-events");
const SV = await import("../src/lib/social-visits");
const AI = await import("../src/lib/ai-search");
const KW = await import("../src/lib/keyword-positions");
const CA = await import("../src/lib/content-audit");
const MS = await import("../src/lib/measure-summary");
const { urlKey } = await import("../src/lib/analytics/sync");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}
const DAY = 86_400_000;

// ── 1a. Key events ─────────────────────────────────────────────────────────────
check("GA4's rate is a fraction when every rate is 1 or less", KE.rateScale([0, 0.05, 1]) === 1);
check("a rate over 1 can only be a percentage", KE.rateScale([0, 5, 0.5]) === 0.01);
check("sessions with a key event: sessions × rate, rounded", KE.keySessionsOf(40, 0.05, 1) === 2 && KE.keySessionsOf(40, 5, 0.01) === 2);
check("the rate is bounded — never more sessions than there were", KE.keySessionsOf(3, 2, 1) === 3 && KE.keySessionsOf(3, -1, 1) === 0 && KE.keySessionsOf(3, NaN, 1) === 0);
check("a metric GA4 sent as text", KE.metricNum("12") === 12 && KE.metricNum(undefined) === 0 && KE.metricNum("x") === 0);
check("share of visits", KE.shareText(2, 40) === "5.0%" && KE.shareText(1, 5000) === "<0.1%" && KE.shareText(0, 40) === "0.0%");
check("no visits began there: no share", KE.shareText(2, 0) === null && KE.shareText(null, 40) === null);
const none = { at: "2026-12-17T00:00:00Z", names: [] as string[], error: null };
const some = { at: "2026-12-17T00:00:00Z", names: ["generate_lead", "purchase"], error: null };
const unknown = { at: "2026-12-17T00:00:00Z", names: null, error: "403 PERMISSION_DENIED" };
check("marks none only when GA4 said so", KE.marksNone(none) && !KE.marksNone(some) && !KE.marksNone(unknown) && !KE.marksNone(null));
check("the reason for a dash, in order", KE.keyEventsReason({ ga4: false, setup: some, measured: true }) === "GA4 isn't connected"
  && KE.keyEventsReason({ ga4: true, setup: none, measured: true }) === "This site marks no key events in GA4"
  && KE.keyEventsReason({ ga4: true, setup: some, measured: false }) === "No GA4 readings in this period"
  && KE.keyEventsReason({ ga4: true, setup: some, measured: true }) === "");
check("Settings names the key events, says how to mark one, or why it couldn't ask",
  KE.keyEventSetupLine(some).includes("generate_lead, purchase") && KE.keyEventSetupLine(none).includes("marks no key events") && KE.keyEventSetupLine(none).includes("Admin → Events")
  && KE.keyEventSetupLine(unknown).includes("403") && KE.keyEventSetupLine(null).startsWith("Not read yet"));

// Social visits carry key events — and a site that marks none stores null, never 0.
const visitRows = [
  { dimensions: ["/blog/post-a/", "linkedin", "social", "spring"], metrics: ["40", "30", "3", "0.05"] },
  { dimensions: ["/blog/post-a", "lnkd.in", "referral", "spring"], metrics: ["10", "5", "1", "0.1"] },
  { dimensions: ["/blog/post-a", "google", "organic", "(organic)"], metrics: ["500", "300", "20", "0.03"] },
  { dimensions: ["/blog/post-b", "chatgpt.com", "referral", "(referral)"], metrics: ["12", "9", "2", "0.25"] },
  { dimensions: ["/blog/post-b", "perplexity.ai", "referral", "(referral)"], metrics: ["3", "2", "0", "0"] },
];
const vk = SV.pickVisitRows(visitRows, urlKey, new Set(["spring"]), { scale: 1, none: false });
check("LinkedIn's two spellings are one row, key events added", vk.length === 1 && vk[0].network === "linkedin" && vk[0].sessions === 50 && vk[0].keyEvents === 4 && vk[0].keySessions === 3, vk);
const vn = SV.pickVisitRows(visitRows, urlKey, new Set(["spring"]), { scale: 1, none: true });
check("a site that marks no key events: social visits' key events are null", vn[0].keyEvents === null && vn[0].keySessions === null && vn[0].sessions === 50);
const vOld = SV.pickVisitRows(visitRows.map((r) => ({ ...r, metrics: r.metrics.slice(0, 2) })), urlKey, new Set(["spring"]));
check("read without key events (GA4 refused them): null, the visits as before", vOld[0].keyEvents === null && vOld[0].sessions === 50 && vOld[0].engaged === 35);
check("the visit window ends yesterday and is 28 days", (() => { const d = SV.visitDates(Date.parse("2026-12-17T10:00:00Z")); return d.endDate === "2026-12-16" && d.startDate === "2026-11-19"; })());

// ── 1c. AI assistants and Google's AI figures ────────────────────────────────────
check("assistants by their sources", AI.assistantOfSource("chatgpt.com") === "chatgpt" && AI.assistantOfSource("chat.openai.com") === "chatgpt"
  && AI.assistantOfSource("www.perplexity.ai") === "perplexity" && AI.assistantOfSource("gemini.google.com") === "gemini"
  && AI.assistantOfSource("copilot.microsoft.com") === "copilot" && AI.assistantOfSource("edgeservices.bing.com") === "copilot"
  && AI.assistantOfSource("claude.ai") === "claude");
check("search engines and networks are not assistants", AI.assistantOfSource("google") === null && AI.assistantOfSource("bing") === null
  && AI.assistantOfSource("linkedin") === null && AI.assistantOfSource("chatgpt.com.evil.example") === null && AI.assistantOfSource("") === null);
const ai = AI.pickAiVisitRows(visitRows, urlKey, { scale: 1, none: false });
check("AI rows from the same report, social and search left out", ai.length === 2 && ai.every((r) => r.page === "/blog/post-b") && ai.find((r) => r.assistant === "chatgpt")?.keySessions === 3, ai);
check("an assistant row with no key events is 0, not null, when the site marks some", ai.find((r) => r.assistant === "perplexity")?.keyEvents === 0);
check("…and null when it marks none", AI.pickAiVisitRows(visitRows, urlKey, { scale: 1, none: true }).every((r) => r.keyEvents === null));

const web = [
  { keys: ["http://site.example/blog/post-a/"], clicks: 10, impressions: 100, ctr: 0.1, position: 4 },
  { keys: ["https://site.example/blog/post-a"], clicks: 30, impressions: 300, ctr: 0.1, position: 8 },
  { keys: ["https://site.example/services"], clicks: 5, impressions: 50, ctr: 0.1, position: 12 },
];
const aiRows = [{ keys: ["https://site.example/blog/post-a"], clicks: 2, impressions: 40, ctr: 0.05, position: 0 }];
const pages = AI.pickSearchPages(web, aiRows, urlKey);
const a = pages.find((p) => p.page === "/blog/post-a")!;
check("a page's Search Console variants are one row", pages.length === 2 && a.clicks === 40 && a.impressions === 400, pages);
check("its position is impression-weighted", a.position === 7);
check("the https address names it", a.url === "https://site.example/blog/post-a");
check("Google's AI figures join the page", a.aiClicks === 2 && a.aiImpressions === 40);
check("a page with no AI row is 0 when the AI figures were read", pages.find((p) => p.page === "/services")!.aiClicks === 0);
check("…and null when they weren't (not read is not zero)", AI.pickSearchPages(web, null, urlKey).every((p) => p.aiClicks === null && p.aiImpressions === null));
check("the busiest page first", pages[0].page === "/blog/post-a");
check("Search Console's window ends two days ago", AI.searchPageDates(Date.parse("2026-12-17T10:00:00Z")).endDate === "2026-12-15");

// ── 1b. Keywords week by week ───────────────────────────────────────────────────
const mon = (s: string) => new Date(`${s}T00:00:00Z`);
check("a week starts on Monday (UTC)", KW.weekStartOf(new Date("2026-12-17T10:00:00Z")).toISOString().slice(0, 10) === "2026-12-14"
  && KW.weekStartOf(new Date("2026-12-14T00:00:00Z")).toISOString().slice(0, 10) === "2026-12-14"
  && KW.weekStartOf(new Date("2026-12-13T23:59:00Z")).toISOString().slice(0, 10) === "2026-12-07");
// Thursday 17 Dec: Sunday 13 Dec is 4 days old — the week of 7 Dec is complete; the week of 14 Dec is not.
const wk = KW.completeWeeks(new Date("2026-12-17T10:00:00Z"));
check("complete weeks only, newest first", wk.length === KW.WEEKS_KEPT && wk[0].toISOString().slice(0, 10) === "2026-12-07" && wk[1].toISOString().slice(0, 10) === "2026-11-30");
// Tuesday 15 Dec: Sunday 13 Dec is 2 days old — not settled, so the newest complete week is 30 Nov.
check("a week whose Sunday hasn't settled waits", KW.completeWeeks(new Date("2026-12-15T10:00:00Z"))[0].toISOString().slice(0, 10) === "2026-11-30");
check("…and Wednesday it's in", KW.completeWeeks(new Date("2026-12-16T00:00:00Z"))[0].toISOString().slice(0, 10) === "2026-12-07");
check("a week's Search Console dates", JSON.stringify(KW.weekDates(mon("2026-12-07"))) === JSON.stringify({ startDate: "2026-12-07", endDate: "2026-12-13" }));

const kws = [{ id: "k1", phrase: "Content Engine" }, { id: "k2", phrase: "ai writer" }, { id: "k3", phrase: "never searched" }];
const week = KW.pickKeywordWeek([
  { keys: ["content engine"], clicks: 4, impressions: 100, ctr: 0, position: 6 },
  { keys: ["Content  Engine"], clicks: 1, impressions: 100, ctr: 0, position: 10 },
  { keys: ["ai writer"], clicks: 0, impressions: 10, ctr: 0, position: 22.24 },
  { keys: ["something else"], clicks: 9, impressions: 900, ctr: 0, position: 1 },
], kws);
check("case and spacing variants are one search, impression-weighted", week.get("k1")!.position === 8 && week.get("k1")!.clicks === 5 && week.get("k1")!.impressions === 200);
check("a position is kept to one place", week.get("k2")!.position === 22.2);
check("a keyword with no row: not seen (null), 0, 0", week.get("k3")!.position === null && week.get("k3")!.impressions === 0);

const latest = mon("2026-12-07"), prev = mon("2026-11-30");
const pt = (weekStart: Date, position: number | null, impressions = 100) => ({ weekStart, position, clicks: 0, impressions });
const hist = [
  { keywordId: "up", phrase: "rising phrase", weeks: [pt(latest, 4), pt(prev, 9)] },
  { keywordId: "fell", phrase: "fell off", weeks: [pt(latest, 14), pt(prev, 7)] },
  { keywordId: "gone", phrase: "vanished", weeks: [pt(latest, null, 0), pt(prev, 3, 50)] },
  { keywordId: "thin", phrase: "thin phrase", weeks: [pt(latest, 30, 2), pt(prev, 5, 3)] },
  { keywordId: "down", phrase: "slipping", weeks: [pt(latest, 25), pt(prev, 21)] },
  { keywordId: "still", phrase: "steady", weeks: [pt(latest, 5.2), pt(prev, 5.5)] },
  { keywordId: "new", phrase: "just added", weeks: [pt(latest, 6)] },
];
const mv = KW.movers(hist, latest);
check("who rose most", mv.up.map((m) => m.keywordId).join() === "up" && mv.up[0].change === 5, mv.up);
check("fell off page one: on it before, below it or not seen now", mv.fellOff.map((m) => m.keywordId).sort().join() === "fell,gone", mv.fellOff);
check("a thin keyword's fall is noise, not news", !mv.fellOff.some((m) => m.keywordId === "thin"));
check("one that fell off page one isn't listed again under Down", mv.down.every((m) => m.keywordId !== "fell") && mv.down.some((m) => m.keywordId === "down"), mv.down);
check("under a whole place isn't a move", ![...mv.up, ...mv.down].some((m) => m.keywordId === "still"));
check("a keyword without last week has nothing to compare", ![...mv.up, ...mv.down, ...mv.fellOff].some((m) => m.keywordId === "new"));
check("positions as a person reads them", KW.posText(null) === "not seen" && KW.posText(7) === "7.0");
const wl = KW.weekLine(hist[0].weeks, latest)!;
check("the Week cell: now, the change, every week on hover", wl.now === "#4.0" && wl.change === "▲ 5.0" && wl.title.includes("7 Dec 4.0") && wl.title.includes("30 Nov 9.0"), wl);
check("a fall reads ▼", KW.weekLine(hist[1].weeks, latest)!.change === "▼ 7.0");
check("not seen this week", KW.weekLine(hist[2].weeks, latest)!.now === "not seen" && KW.weekLine(hist[2].weeks, latest)!.change === null);
check("no row for the latest week: no cell", KW.weekLine([pt(prev, 3)], latest) === null && KW.weekLine(hist[0].weeks, null) === null);

const NOW = new Date("2026-12-17T10:00:00Z");
check("volumes: due when never fetched", KW.volumesDue({ lastAuto: null, oldestVolumeAt: null, anyUnfetched: true }, NOW));
check("volumes: not due within the month", !KW.volumesDue({ lastAuto: null, oldestVolumeAt: new Date(NOW.getTime() - 10 * DAY), anyUnfetched: false }, NOW));
check("volumes: due after a month", KW.volumesDue({ lastAuto: { at: new Date(NOW.getTime() - 31 * DAY), ok: true }, oldestVolumeAt: new Date(NOW.getTime() - 31 * DAY), anyUnfetched: false }, NOW));
check("volumes: a refresh that worked waits a month even if some stayed old", !KW.volumesDue({ lastAuto: { at: new Date(NOW.getTime() - 5 * DAY), ok: true }, oldestVolumeAt: new Date(NOW.getTime() - 40 * DAY), anyUnfetched: false }, NOW));
check("volumes: a failed refresh tries again days later, not every sync", !KW.volumesDue({ lastAuto: { at: new Date(NOW.getTime() - 1 * DAY), ok: false }, oldestVolumeAt: null, anyUnfetched: true }, NOW)
  && KW.volumesDue({ lastAuto: { at: new Date(NOW.getTime() - 4 * DAY), ok: false }, oldestVolumeAt: null, anyUnfetched: true }, NOW));

// ── 1d. The content audit reads every page's numbers ─────────────────────────────
const end = new Date("2026-12-15T00:00:00Z");
check("a page Search Console showed: its numbers and window", CA.rankingLine({ position: 7, search: { clicks: 40, impressions: 1200, position: 7 } }, { end })
  === "In the 28 days to 15 Dec 2026: position 7.0, 40 clicks from 1,200 impressions (Search Console).");
check("a page it didn't: said, not guessed", CA.rankingLine({ position: null, search: null }, { end }) === "Search Console showed this page in no searches in the 28 days to 15 Dec 2026.");
check("a site not read: connect Search Console", CA.rankingLine({ position: null, search: null }, null).includes("connect Search Console"));
const verdict = CA.recommend({ url: "https://x.example/a", title: "A", content: "<p>words</p>", source: "wordpress", position: 3, search: { clicks: 1, impressions: 9, position: 3 } }, { score: 0, words: 900 }, null, { end });
check("a recommendation ends with the page's real numbers", verdict.recommendation === "keep" && verdict.reason.endsWith("1 click from 9 impressions (Search Console)."), verdict);

// ── Measure: what an article led to, under its clicks ────────────────────────────
check("an article's key events under its clicks", MS.keyEventNote({ keyEvents: 3, keySessions: 2, landings: 80 }) === "3 key events · 2.5% of the visits that began there");
check("not measured: no line", MS.keyEventNote({ keyEvents: null, keySessions: null, landings: 80 }) === null && MS.keyEventNote({}) === null);
check("measured zero is a line", MS.keyEventNote({ keyEvents: 0, keySessions: 0, landings: 10 }) === "0 key events · 0.0% of the visits that began there");
const rows = MS.buildRows({ articles: [{ id: "a1", title: "T", topic: null, clicks: 12, prevClicks: 10, keyEvents: 1, keySessions: 1, landings: 20 }], social: [], videos: [], slipping: [] }, { editor: true, tz: "UTC" });
check("Measure's article row carries it", rows[0].resultNote === "1 key event · 5.0% of the visits that began there", rows[0]);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
