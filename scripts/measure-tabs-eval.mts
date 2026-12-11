// Measure's tabs, one screen each (2026-12-11, the owner's "2. Measures … all the way through without needing
// intervention from me").
//
//   npx tsx scripts/measure-tabs-eval.mts        (npm run eval:measure-tabs)
//
// Pure functions from src/lib/measure-tabs-view.ts: Reports (chips, the address, counts, the new-report form, the
// sentence), Insights (the section shown, the address, the opened recommendation and its buttons), Article analytics
// (chips and their order, counts, the address, where Save and Protect come back to), Social performance (chips, the
// address, the statuses asked for, the filled button), the YouTube audit (the section shown, the address), the Site
// audit (sections, the finding opened, the address) and By Topic (chips). A redesign moves functions; it adds and
// removes none. Exit 1 on any failure. Made-up data only.

// MEASURE_TABS_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/measure-tabs-view") = await import(process.env.MEASURE_TABS_MODULE ?? "../src/lib/measure-tabs-view");
const {
  readReportsState, reportsHref, reportCounts, reportShown, reportAddOpen, reportsSentence,
  INSIGHT_SECTIONS, readInsightsState, insightsShow, insightsHref, recControls, openRec,
  ANALYTICS_CHIPS, readAnalyticsState, analyticsHref, analyticsReturn, analyticsRows, analyticsCounts,
  readPerfState, perfHref, perfStatuses, perfPull,
  readYoutubeState, youtubeShow, youtubeHref,
  readSiteState, siteHref, siteOpen, siteSections,
  readTopicMeasureState, topicMeasureHref, topicMeasureShown,
} = V;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`);
  }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ID = "ckabcdefgh12345678";
const ID2 = "ckzyxwvuts98765432";

// ─── Reports ────────────────────────────────────────────────────────────────
check("reports: nothing asked → All, form shut", eq(readReportsState({}), { only: "all", add: false }));
check("reports: a chip and add are read", eq(readReportsState({ only: "custom", add: "1" }), { only: "custom", add: true }));
check("reports: an unknown chip → All", readReportsState({ only: "<x>" }).only === "all");
check("reports: add is only 1", readReportsState({ add: "yes" }).add === false);
check("reports: the bare page", reportsHref({}) === "/reports" && reportsHref({ only: "all" }) === "/reports");
check("reports: chip and add in the address", reportsHref({ only: "stock", add: true }) === "/reports?only=stock&add=1", reportsHref({ only: "stock", add: true }));
const reps = [{ isCustom: false }, { isCustom: false }, { isCustom: true }];
check("reports: counts", eq(reportCounts(reps), { all: 3, stock: 2, custom: 1 }), reportCounts(reps));
check("reports: All shows both", reportShown(true, "all") && reportShown(false, "all"));
check("reports: Stock hides your own", reportShown(false, "stock") && !reportShown(true, "stock"));
check("reports: Your own hides stock", reportShown(true, "custom") && !reportShown(false, "custom"));
check("reports: the form is an editor's", reportAddOpen(true, true) && !reportAddOpen(false, true) && !reportAddOpen(true, false));
check("reports: sentence with your own", reportsSentence(10, 2) === "10 stock reports and 2 reports of your own — each customizable block by block. A blank is not measured, never zero.", reportsSentence(10, 2));
check("reports: sentence without", reportsSentence(10, 0).startsWith("10 stock reports — "), reportsSentence(10, 0));
check("reports: one of each", reportsSentence(1, 1).startsWith("1 stock report and 1 report of your own"), reportsSentence(1, 1));

// ─── Insights ───────────────────────────────────────────────────────────────
check("insights: seven sections, recommendations first", INSIGHT_SECTIONS.length === 7 && INSIGHT_SECTIONS[0][0] === "recommendations");
check("insights: nothing asked", eq(readInsightsState({}), { show: null, open: null }));
check("insights: a section and a row", eq(readInsightsState({ show: "topics", open: ID }), { show: "topics", open: ID }));
check("insights: an unknown section is none", readInsightsState({ show: "admin" }).show === null);
check("insights: a bad id is none", readInsightsState({ open: "../x" }).open === null);
check("insights: asked wins", insightsShow("social", 4) === "social");
check("insights: open findings → Recommendations", insightsShow(null, 2) === "recommendations");
check("insights: none open → Pipeline", insightsShow(null, 0) === "pipeline");
check("insights: the bare page", insightsHref({}) === "/insights");
check("insights: section and row in the address", insightsHref({ show: "recommendations", open: ID }) === `/insights?show=recommendations&open=${ID}`);
check("rec: a viewer gets no buttons", eq(recControls({ editor: false, status: "open", actionKey: "x" }), []));
check("rec: open with an action — all four", eq(recControls({ editor: true, status: "open", actionKey: "x" }), ["apply", "accept", "snooze", "dismiss"]));
check("rec: no action → no Apply", eq(recControls({ editor: true, status: "open", actionKey: null }), ["accept", "snooze", "dismiss"]));
check("rec: accepted → no I'll handle it", eq(recControls({ editor: true, status: "accepted", actionKey: "x" }), ["apply", "snooze", "dismiss"]));
check("rec: applied → no Apply", eq(recControls({ editor: true, status: "applied", actionKey: "x" }), ["snooze", "dismiss"]));
check("rec: the asked one opens", openRec([{ id: ID }, { id: ID2 }], ID2)?.id === ID2);
check("rec: none asked → the first", openRec([{ id: ID }, { id: ID2 }], null)?.id === ID);
check("rec: gone → the first", openRec([{ id: ID }], ID2)?.id === ID);
check("rec: none open → none", openRec([], ID) === null);

// ─── Article analytics ──────────────────────────────────────────────────────
check("analytics: five chips, All first", ANALYTICS_CHIPS.length === 5 && ANALYTICS_CHIPS[0][0] === "all");
check("analytics: nothing asked", eq(readAnalyticsState({}), { only: "all", open: null }));
check("analytics: chip and row", eq(readAnalyticsState({ only: "slipping", open: ID }), { only: "slipping", open: ID }));
check("analytics: unknown chip → All", readAnalyticsState({ only: "x" }).only === "all");
check("analytics: the bare page", analyticsHref({}) === "/blog/analytics");
check("analytics: chip then row", analyticsHref({ only: "top", open: ID }) === `/blog/analytics?only=top&open=${ID}`);
check("analytics return: keeps chip and row", analyticsReturn(`/blog/analytics?only=protected&open=${ID}&flashErr=x#row`) === `/blog/analytics?only=protected&open=${ID}`, analyticsReturn(`/blog/analytics?only=protected&open=${ID}&flashErr=x#row`));
check("analytics return: an #anchor never joins", analyticsReturn(`/blog/analytics?open=${ID}#x`) === `/blog/analytics?open=${ID}`);
check("analytics return: another page → the bare page", analyticsReturn("/blog?x=1") === "/blog/analytics" && analyticsReturn("https://evil.test/blog/analytics") === "/blog/analytics");
check("analytics return: another page's chip is not carried over", analyticsReturn(`/blog?only=top&open=${ID}`) === "/blog/analytics");
check("analytics return: nothing → the bare page", analyticsReturn(null) === "/blog/analytics" && analyticsReturn("") === "/blog/analytics");
const ar = [
  { id: "a", position: 4, clicks: 30, isProtected: true, recorded: true },
  { id: "b", position: 14, clicks: 2, isProtected: false, recorded: true },
  { id: "c", position: 31, clicks: null, isProtected: false, recorded: true },
  { id: "d", position: null, clicks: null, isProtected: false, recorded: false },
  { id: "e", position: null, clicks: 9, isProtected: false, recorded: true },
];
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id).join("");
check("analytics: position exactly 10 is not below 10th", analyticsRows([{ id: "t", position: 10, clicks: 1, isProtected: false, recorded: true }], "slipping").length === 0);
check("analytics: an unmeasured clicks figure sorts after a measured 0", ids(analyticsRows([{ id: "n", position: 3, clicks: null, isProtected: false, recorded: true }, { id: "z", position: 3, clicks: 0, isProtected: false, recorded: true }], "top")) === "zn");
check("analytics: All keeps the given order", ids(analyticsRows(ar, "all")) === "abcde");
check("analytics: Below 10th, worst first", ids(analyticsRows(ar, "slipping")) === "cb", ids(analyticsRows(ar, "slipping")));
check("analytics: Most clicks — measured first, a missing figure last, unrecorded out", ids(analyticsRows(ar, "top")) === "aebc", ids(analyticsRows(ar, "top")));
check("analytics: Protected", ids(analyticsRows(ar, "protected")) === "a");
check("analytics: No numbers yet", ids(analyticsRows(ar, "unrecorded")) === "d");
check("analytics: an unrecorded row is never Below 10th", !analyticsRows([{ id: "x", position: 50, clicks: null, isProtected: false, recorded: false }], "slipping").length);
check("analytics: chips don't reorder the input", ids(ar) === "abcde");
check("analytics: counts", eq(analyticsCounts(ar), { all: 5, slipping: 2, top: 4, protected: 1, unrecorded: 1 }), analyticsCounts(ar));

// ─── Social performance ─────────────────────────────────────────────────────
check("perf: nothing asked", eq(readPerfState({}), { only: "all", open: null, page: 1 }));
check("perf: chip, row, page", eq(readPerfState({ only: "failed", open: ID, page: "3" }), { only: "failed", open: ID, page: 3 }));
check("perf: a bad page is 1", readPerfState({ page: "-4" }).page === 1 && readPerfState({ page: "x" }).page === 1);
check("perf: unknown chip → All", readPerfState({ only: "draft" }).only === "all");
check("perf: the bare page", perfHref({}) === "/social/performance" && perfHref({ only: "all", page: 1 }) === "/social/performance");
check("perf: chip, page, row", perfHref({ only: "partial", page: 2, open: ID }) === `/social/performance?only=partial&page=2&open=${ID}`, perfHref({ only: "partial", page: 2, open: ID }));
check("perf: All asks for the old four statuses", eq(perfStatuses("all"), ["posted", "partial", "failed", "publishing"]));
check("perf: a chip asks for its own", eq(perfStatuses("failed"), ["failed"]) && eq(perfStatuses("publishing"), ["publishing"]));
check("perf: Pull is an editor's, once something went out", perfPull(true, 3) && !perfPull(false, 3) && !perfPull(true, 0));

// ─── YouTube audit ──────────────────────────────────────────────────────────
check("yt: a section is read", readYoutubeState({ show: "videos" }) === "videos");
check("yt: unknown → none", readYoutubeState({ show: "x" }) === null && readYoutubeState({}) === null);
check("yt: asked wins", youtubeShow("videos", { fix: 3, keep: 1 }) === "videos");
check("yt: needs work first", youtubeShow(null, { fix: 3, keep: 1 }) === "fix");
check("yt: then what to keep doing", youtubeShow(null, { fix: 0, keep: 2 }) === "keep");
check("yt: else Videos", youtubeShow(null, { fix: 0, keep: 0 }) === "videos");
check("yt: the bare page", youtubeHref({}) === "/youtube");
check("yt: days kept with the section", youtubeHref({ days: 90, show: "keep" }) === "/youtube?days=90&show=keep");

// ─── Site audit ─────────────────────────────────────────────────────────────
check("site: nothing asked", eq(readSiteState({}), { show: "found", open: null, audit: null }));
check("site: all three read", eq(readSiteState({ show: "pages", open: "missing_title", audit: ID }), { show: "pages", open: "missing_title", audit: ID }));
check("site: a bad code is none", readSiteState({ open: "<script>" }).open === null);
check("site: a bad audit is none", readSiteState({ audit: "x/../y" }).audit === null);
check("site: unknown section → found", readSiteState({ show: "x" }).show === "found");
check("site: the bare page", siteHref({}) === "/measure/site-audit" && siteHref({ show: "found" }) === "/measure/site-audit");
check("site: audit, section, code", siteHref({ audit: ID, show: "pages", open: "x_y" }) === `/measure/site-audit?audit=${ID}&show=pages&open=x_y`);
check("site: the asked finding when found", siteOpen(["a_b", "c_d"], "c_d") === "c_d");
check("site: else the first", siteOpen(["a_b", "c_d"], "zz") === "a_b" && siteOpen(["a_b"], null) === "a_b");
check("site: no finding → none", siteOpen([], "a_b") === null);
check("site: Earlier audits only with two or more", !siteSections(1).includes("history") && siteSections(2).includes("history"));
check("site: the other four always", eq(siteSections(0), ["found", "pages", "site", "speed"]));

// ─── By Topic ───────────────────────────────────────────────────────────────
check("by topic: nothing asked → All", readTopicMeasureState({}) === "all" && readTopicMeasureState({ only: "x" }) === "all");
check("by topic: a chip is read", readTopicMeasureState({ only: "archived" }) === "archived");
check("by topic: the address", topicMeasureHref("all") === "/measure/topics" && topicMeasureHref("active") === "/measure/topics?only=active");
check("by topic: All shows everything", topicMeasureShown("active", "all") && topicMeasureShown("archived", "all"));
check("by topic: Active", topicMeasureShown("active", "active") && !topicMeasureShown("archived", "active"));
check("by topic: Archived", topicMeasureShown("archived", "archived") && !topicMeasureShown("active", "archived"));

console.log(`\nmeasure tabs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
