// Measure's Summary rules (2026-12-06, the owner's "Build Measure").
//
//   npx tsx scripts/measure-summary-eval.mts        (npm run eval:measure-summary)
//
// Pure functions from src/lib/measure-summary.ts — the figures and their change chips, the range
// line, the chart's buckets and bars (a dash is never a zero), the letters over a bar, the table's
// rows, chips and the reason an idea carries, the goal lines, the channels, and the page's address
// and the way back from an action. No browser, no database; the page itself is checked in a real
// browser (see the INVARIANTS section). Exit 1 on any failure.

const M = await import("../src/lib/measure-summary");
const {
  changeChip, ratioChip, median, figuresFor, rangeLine, periodSpan, chartPlan, seriesEnd, bucketSpans, sumIntoSpans, lettersFor, barsFor,
  unmeasuredBars, chartAlt, chartNote, buildRows, filterRows, chipCounts, emptyRowsLine, moreLikeAngle, goalName, goalLine, goalPct,
  goalsTitle, periodEndWords, channelRows, productionLine, parseView, measureHref, parseMade, madeNotice, madeHref, measureReturn, postLine,
  TOP_PER_FORMAT, MIN_BARS, MAX_BARS, BAR_MAX_PX, openingMetric,
} = M;

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}
const DAY = 86_400_000;
const TZ = "Europe/London";
const NOW = new Date("2026-12-06T15:00:00Z"); // a Sunday afternoon in London

// ── Change chips ───────────────────────────────────────────────────────────────
check("up", JSON.stringify(changeChip(114, 100)) === JSON.stringify({ text: "▲ 14%", tone: "up" }), changeChip(114, 100));
check("down", JSON.stringify(changeChip(94, 100)) === JSON.stringify({ text: "▼ 6%", tone: "down" }), changeChip(94, 100));
check("rounds to no change", changeChip(1002, 1000).text === "No change" && changeChip(1002, 1000).tone === "flat");
check("a small change is said but grey", JSON.stringify(changeChip(104, 100)) === JSON.stringify({ text: "▲ 4%", tone: "flat" }) && JSON.stringify(changeChip(96, 100)) === JSON.stringify({ text: "▼ 4%", tone: "flat" }) && changeChip(105, 100).tone === "up" && changeChip(95, 100).tone === "down");
check("unmeasured now is Not measured, never a percentage", changeChip(null, 100).text === "Not measured");
check("unmeasured before is No earlier figure", changeChip(50, null).text === "No earlier figure");
check("a measured zero before: up from 0, or no change", changeChip(5, 0).text === "▲ from 0" && changeChip(0, 0).text === "No change");
check("a measured zero now against a figure is a real drop", changeChip(0, 40).text === "▼ 100%");
check("ten times or more is a multiple, not a huge percentage", changeChip(631, 3).text === "▲ 210×" && changeChip(631, 3).tone === "up" && changeChip(1000, 100).text === "▲ 10×", changeChip(631, 3));
check("just under ten times is still a percentage", changeChip(999, 100).text === "▲ 899%", changeChip(999, 100));
check("big numbers are grouped", changeChip(5_000_000, 1_000_000).text === "▲ 400%" && changeChip(25_000, 2).text === "▲ 12,500×");
check("ratio against the median", ratioChip(42, 20).text === "2.1× median" && ratioChip(42, 20).tone === "up");
check("ratio low is down, middling is flat", ratioChip(5, 20).tone === "down" && ratioChip(20, 20).tone === "flat");
check("ratio edges: 1.5× and 0.5× colour, 1.2× and 0.6× stay grey", ratioChip(30, 20).tone === "up" && ratioChip(24, 20).tone === "flat" && ratioChip(10, 20).tone === "down" && ratioChip(12, 20).tone === "flat");
check("no median is a dash, unmeasured is Not measured", ratioChip(5, null).text === "—" && ratioChip(null, 4).text === "Not measured");
check("a median of 0 says so, never a bare dash", ratioChip(5, 0, "post").text === "Median post: 0" && ratioChip(0, 0, "video").text === "Median video: 0" && ratioChip(2, 0).tone === "flat");
check("median skips unmeasured", median([3, null, 1, 2]) === 2 && median([1, 2, 3, 4]) === 2.5 && median([null]) === null);

// ── Figures ────────────────────────────────────────────────────────────────────
const figs = figuresFor({
  impressions: { value: 48200, previous: 42300, note: null },
  clicks: { value: 1930, previous: 1770, note: null },
  keyEvents: { value: null, previous: null, note: "This site marks no key events in GA4" },
  engagement: { value: 0, previous: 12, note: null },
  followers: { value: 5210, previous: null, note: null, chip: { text: "▲ 130 (2.6%)", tone: "up" } },
  views: { value: null, previous: null, note: "No YouTube channel connected." },
}, "engagement");
check("six figures: search, what it led to, social, followers, video", figs.map((f) => f.key).join() === "impressions,clicks,keyEvents,engagement,followers,views");
check("followers carry their own change, against the period's start", figs[4].chip.text === "▲ 130 (2.6%)" && figs[4].source === "the networks, since the period began");
check("exactly one is pressed — the one shown", figs.filter((f) => f.on).map((f) => f.key).join() === "engagement");
check("a measured figure names its source", figs[0].source === "Search Console" && figs[3].source === "the networks");
check("a measured zero is 0, not a dash", figs[3].value === "0");
check("an unmeasured figure is a dash whose source is its reason", figs[5].value === "—" && figs[5].source === "No YouTube channel connected." && figs[5].chip.text === "Not measured");
check("a site that marks no key events: a dash with that reason, never 0", figs[2].value === "—" && figs[2].source === "This site marks no key events in GA4");
check("figures are grouped", figs[0].value === "48,200");
const noReason = figuresFor({ impressions: { value: null, previous: null, note: null }, clicks: { value: 1, previous: 1, note: null }, keyEvents: { value: 4, previous: 2, note: null }, engagement: { value: 1, previous: 1, note: null }, followers: { value: null, previous: null, note: null, chip: { text: "x", tone: "up" } }, views: { value: 1, previous: 1, note: null } }, "clicks");
check("a dash with no note still says why", noReason[0].source === "Nothing from Search Console in this period");
check("measured key events name GA4 and compare", noReason[2].value === "4" && noReason[2].source.startsWith("GA4") && noReason[2].chip.tone === "up");

// ── Range line ─────────────────────────────────────────────────────────────────
const r28 = { days: 28, preset: 28, since: new Date(NOW.getTime() - 28 * DAY) };
check("preset range line", rangeLine(r28, TZ, NOW) === "28 days to Sun 6 Dec, against the 28 days before. A dash means not measured, never zero.", rangeLine(r28, TZ, NOW));
check("12 months is said as months", rangeLine({ days: 365, preset: 365, since: new Date(NOW.getTime() - 365 * DAY) }, TZ, NOW).startsWith("12 months to Sun 6 Dec, against the 12 months before."));
const custom = { days: 30, preset: null, since: new Date("2026-11-01T00:00:00Z"), until: new Date("2026-12-01T00:00:00Z") };
check("a custom range names both ends and its length", rangeLine(custom, TZ, NOW) === "1 Nov to Mon 30 Nov (30 days), against the 30 days before. A dash means not measured, never zero.", rangeLine(custom, TZ, NOW));
check("one day is singular", periodSpan({ days: 1, preset: null, since: new Date("2026-11-30T00:00:00Z"), until: new Date("2026-12-01T00:00:00Z") }, TZ, NOW).endsWith("(1 day)"));

// ── Chart plan, spans, series ──────────────────────────────────────────────────
const p7 = chartPlan(7), p28 = chartPlan(28), p90 = chartPlan(90), p365 = chartPlan(365), p730 = chartPlan(730), p200 = chartPlan(200);
check("a very long period is capped at 26 bars", chartPlan(1100).count === 26 && chartPlan(1100).inPeriod === 26);
check("7 days: 12 weeks, the last one the period", p7.bucketDays === 7 && p7.count === 12 && p7.inPeriod === 1, p7);
check("28 days: 12 weeks, the last four the period", p28.bucketDays === 7 && p28.count === 12 && p28.inPeriod === 4, p28);
check("90 days: 13 weeks, all of them the period", p90.bucketDays === 7 && p90.count === 13 && p90.inPeriod === 13, p90);
check("12 months: 13 four-week bars, never calendar months", p365.bucketDays === 28 && p365.count === 13 && p365.inPeriod === 13, p365);
check("a long custom range is capped", p730.count === MAX_BARS && p730.inPeriod === MAX_BARS, p730);
check("a 200-day range: four-week bars, padded to 12", p200.bucketDays === 28 && p200.count === MIN_BARS && p200.inPeriod === 7, p200);
check("the unit is said", p28.unit === "week" && p365.unit === "four weeks");
const latest = new Date("2026-12-04T00:00:00Z");
check("bars end the day after the latest reading (Search Console lags)", seriesEnd(latest, NOW, p28).getTime() === latest.getTime() + DAY);
check("a reading older than the chart's span: end at now", seriesEnd(new Date(NOW.getTime() - 200 * DAY), NOW, p28).getTime() === NOW.getTime());
check("no reading at all: end at now", seriesEnd(null, NOW, p28).getTime() === NOW.getTime());
check("never past now", seriesEnd(new Date(NOW.getTime() - 1000), NOW, p28).getTime() === NOW.getTime());
const end = new Date("2026-12-05T00:00:00Z");
const spans = bucketSpans(end, p28);
check("12 spans, oldest first, the last ending at the end", spans.length === 12 && spans[11].to.getTime() === end.getTime() && spans[0].from < spans[1].from);
check("spans touch and are a week long", spans.every((s, i) => s.to.getTime() - s.from.getTime() === 7 * DAY && (i === 0 || spans[i - 1].to.getTime() === s.from.getTime())));
const rows = [
  { at: new Date(spans[11].from.getTime() + DAY), value: 10 },
  { at: new Date(spans[11].from.getTime() + 2 * DAY), value: 5 },
  { at: new Date(spans[10].from.getTime() + DAY), value: null },
  { at: new Date(spans[9].from.getTime() + DAY), value: 0 },
  { at: spans[11].to, value: 999 }, // at the end: outside every span
];
const sums = sumIntoSpans(spans, rows);
check("values sum into their span", sums[11] === 15, sums);
check("a span with only blank readings is unmeasured, not 0", sums[10] === null);
check("a recorded zero is 0", sums[9] === 0);
check("a span with no rows is unmeasured", sums[0] === null);
check("a reading at a span's end belongs to the next span, not this one", sums[11] === 15);

// ── Bars and letters ───────────────────────────────────────────────────────────
const marks = [
  { index: 11, kinds: ["note", "publish"], lines: [], events: [] },
  { index: 3, kinds: ["social", "autonomy"], lines: [], events: [] },
  { index: 40, kinds: ["publish"], lines: [], events: [] },
] as unknown as Parameters<typeof lettersFor>[0];
const letters = lettersFor(marks, 12);
check("letters in a fixed order, P S A N", letters[11] === "PN" && letters[3] === "SA", letters);
check("a mark outside the bars is dropped", letters.length === 12 && letters.filter(Boolean).length === 2);
const bars = barsFor(spans, sums, p28, TZ, letters);
check("an unmeasured bar has no height and a dash", bars[0].h === 0 && bars[0].text === "—" && bars[0].value === null);
check("a measured zero is a hairline and a 0", bars[9].h === 2 && bars[9].text === "0");
check("the tallest bar is full height", bars[11].h === BAR_MAX_PX);
check("the period's bars are marked, the last is the latest", bars.filter((b) => b.inPeriod).length === 4 && bars[11].latest && !bars[10].latest && bars[8].inPeriod && !bars[7].inPeriod);
check("bars are labelled with the day they start", bars[11].label === "28 Nov", bars[11].label);
check("letters ride their bar", bars[11].letters === "PN");
check("unmeasured bars are counted", unmeasuredBars(bars) === 10);
const small = barsFor(spans.slice(0, 2), [1, 1000], { ...p28, count: 2, inPeriod: 1 }, TZ);
check("a tiny measured bar is still visible", small[0].h === 4);
check("chart alt says lowest, highest and the gaps", chartAlt("clicks", bars, p28) === "Search clicks for 12 weeks, lowest 0, highest 15; 10 not measured.", chartAlt("clicks", bars, p28));
check("chart alt with nothing measured", chartAlt("views", barsFor(spans, spans.map(() => null), p28, TZ), p28) === "Video views for 12 weeks: nothing measured.");
check("the search note names the latest reading's day", chartNote("clicks", p28, end, TZ) === "Each bar is a week, from Search Console, to its latest reading on Fri 4 Dec.", chartNote("clicks", p28, end, TZ));
check("the engagement note says recent bars are still growing", chartNote("engagement", p365, end, TZ).includes("earned so far") && chartNote("engagement", p365, end, TZ).startsWith("Each bar is four weeks"));

// ── Rows ───────────────────────────────────────────────────────────────────────
const articles = Array.from({ length: 11 }, (_, i) => ({ id: `a${i}`, title: `Article ${i}`, topic: i % 2 ? "Accessible marketing" : null, clicks: i * 10, prevClicks: i === 5 ? null : 50 }));
const social = [
  { id: "s1", text: "What we stopped\n automating this year", topic: "AI", engagement: 418 },
  { id: "s2", text: "Our week", topic: null, engagement: 100 },
  { id: "s3", text: "Unmeasured", topic: null, engagement: null },
  { id: "s4", text: "Small", topic: null, engagement: 50 },
];
const videos = [{ id: "v1", title: "Captions", url: "https://youtu.be/v1", views: 300 }, { id: "v2", title: "Lagging", url: "https://youtu.be/v2", views: null }, { id: "v3", title: "Zero", url: "https://youtu.be/v3", views: 0 }];
const slipping = [
  { postId: "a9", title: "Article 9", topic: "Accessible marketing", recentClicks: 97, priorClicks: 243, drop: 0.6, windowEnd: new Date("2026-12-04T00:00:00Z"), refreshable: true, protectedFromRewrite: false, refreshIdea: null },
  { postId: "x1", title: "Old one", topic: null, recentClicks: 20, priorClicks: 40, drop: 0.5, windowEnd: new Date("2026-12-04T00:00:00Z"), refreshable: false, protectedFromRewrite: true, refreshIdea: null },
  { postId: "x2", title: "Unlinked", topic: null, recentClicks: 20, priorClicks: 40, drop: 0.5, windowEnd: new Date("2026-12-04T00:00:00Z"), refreshable: false, protectedFromRewrite: false, refreshIdea: null },
  { postId: "x3", title: "Has idea", topic: null, recentClicks: 20, priorClicks: 40, drop: 0.5, windowEnd: new Date("2026-12-04T00:00:00Z"), refreshable: true, protectedFromRewrite: false, refreshIdea: { id: "i9", status: "discovered" } },
];
const editorRows = buildRows({ articles, social, videos, slipping }, { editor: true, tz: TZ, videoHref: "/youtube?days=28" });
const viewerRows = buildRows({ articles, social, videos, slipping }, { editor: false, tz: TZ });
const arts = editorRows.filter((r) => r.format === "article" && !r.slipping);
check(`at most ${TOP_PER_FORMAT} articles, best first`, arts.length === TOP_PER_FORMAT && arts[0].id === "a10" && arts.every((r, i) => i === 0 || (arts[i - 1].value ?? 0) >= (r.value ?? 0)), arts.map((r) => r.id));
check("a slipping article is shown once, as slipping", editorRows.filter((r) => r.id === "a9").length === 1 && editorRows.find((r) => r.id === "a9")!.slipping);
check("an article with no clicks is not a top performer", !arts.some((r) => r.id === "a0"));
check("rows are grouped by format, slipping last", editorRows.map((r) => (r.slipping ? "slip" : r.format)).join(",").replace(/(\w+)(,\1)+/g, "$1") === "article,social,video,slip", editorRows.map((r) => r.format));
check("article result and change against before", arts[0].result === "100 clicks" && arts[0].against.text === "▲ 100%");
check("an article with no earlier reading says so", editorRows.find((r) => r.id === "a5")!.against.text === "No earlier figure");
check("articles link to their page, topics carried", arts[0].href === "/blog/a10" && editorRows.find((r) => r.id === "a7")!.topic === "Accessible marketing");
const s1 = editorRows.find((r) => r.id === "s1")!;
check("a post's title is its first line, folded", s1.title === "What we stopped automating this year" && s1.href === "/social/s1");
check("a post is measured against the median post (418 vs median 100)", s1.against.text === "4.2× median" && s1.against.tone === "up", s1.against);
check("an unmeasured post is not a top performer", !editorRows.some((r) => r.id === "s3"));
check("1 engagement is singular", buildRows({ articles: [], social: [{ id: "q", text: "q", topic: null, engagement: 1 }], videos: [], slipping: [] }, { editor: true, tz: TZ })[0].result === "1 engagement");
const v1 = editorRows.find((r) => r.id === "v1")!;
check("videos link out to YouTube, with the audit as their next step", v1.external && v1.href === "https://youtu.be/v1" && v1.next.kind === "link");
check("a video inside YouTube's lag or with no views is not ranked", !editorRows.some((r) => r.id === "v2" || r.id === "v3"));
check("video median counts the measured zero", v1.against.text === "2.0× median", v1.against);
const a9 = editorRows.find((r) => r.id === "a9")!;
check("a slipping row carries the decay numbers and its window", a9.result === "97 clicks" && a9.against.text === "▼ 60%" && a9.against.tone === "down" && a9.resultNote === "28 days to 4 Dec, against 243 in the 28 before", a9);
check("an editor can make a refresh idea for a refreshable slipping article", a9.next.kind === "refresh");
check("protected and unlinked say why there's no button", JSON.stringify(editorRows.find((r) => r.id === "x1")!.next) === JSON.stringify({ kind: "note", text: "Protected from rewrites" }) && JSON.stringify(editorRows.find((r) => r.id === "x2")!.next) === JSON.stringify({ kind: "note", text: "No live link to refresh" }));
const x3 = editorRows.find((r) => r.id === "x3")!;
check("one with an idea links to it", x3.next.kind === "link" && (x3.next as { href: string }).href === "/ideas/article/i9" && (x3.next as { text: string }).text === "Refresh idea discovered");
check("editors get More like this on articles and posts", arts[0].next.kind === "more" && s1.next.kind === "more");
check("viewers get no buttons — but still the reasons and links", viewerRows.filter((r) => r.next.kind === "more" || r.next.kind === "refresh").length === 0 && viewerRows.find((r) => r.id === "x1")!.next.kind === "note" && viewerRows.find((r) => r.id === "x3")!.next.kind === "link");
const counts = chipCounts(editorRows);
check("chip counts", counts.all === editorRows.length && counts.article === 12 && counts.social === 3 && counts.video === 1 && counts.slipping === 4, counts);
check("filters", filterRows(editorRows, "slipping").length === 4 && filterRows(editorRows, "social").every((r) => r.format === "social") && filterRows(editorRows, "all").length === editorRows.length);
check("an empty chip says what it means", emptyRowsLine("slipping", "last 28 days").startsWith("Nothing is slipping") && emptyRowsLine("all", "last 28 days").includes("last 28 days"));
check("post lines are cut and never empty", postLine("x".repeat(200)).length === 90 && postLine("   ") === "(a post with no text)");
const zeroMedian = buildRows({ articles: [], social: [{ id: "z1", text: "One that worked", topic: null, engagement: 3 }, { id: "z2", text: "Quiet", topic: null, engagement: 0 }, { id: "z3", text: "Quieter", topic: null, engagement: 0 }], videos: [], slipping: [] }, { editor: true, tz: TZ });
check("posts whose median earned nothing say so in Against", zeroMedian.every((r) => r.against.text === "Median post: 0"), zeroMedian.map((r) => r.against.text));

// ── The reason an idea carries ─────────────────────────────────────────────────
const words = { span: "28 days to Sun 6 Dec", before: "the 28 days before" };
const angleA = moreLikeAngle({ format: "article", title: "A content calendar", value: 412, previous: 314 }, words);
check("an article idea's reason is its measured numbers", angleA === "“A content calendar” earned 412 clicks from search in the 28 days to Sun 6 Dec, up 31% on the 28 days before. More on the same subject could do as well.", angleA);
check("no earlier figure: no comparison invented", !moreLikeAngle({ format: "article", title: "T", value: 5, previous: null }, words).includes("before"));
check("a ten-fold rise is said in times, not as a huge percentage", moreLikeAngle({ format: "article", title: "T", value: 631, previous: 3 }, words).includes("earned 631 clicks from search in the 28 days to Sun 6 Dec, 210 times as many as in the 28 days before."), moreLikeAngle({ format: "article", title: "T", value: 631, previous: 3 }, words));
const angleS = moreLikeAngle({ format: "social", title: "What we stopped automating", value: 418, median: 100 }, words);
check("a social idea's reason names the median", angleS.includes("418 engagements") && angleS.includes("4.2× the median post"), angleS);
check("a reason fits a social idea's 300 characters", moreLikeAngle({ format: "social", title: "w".repeat(400), value: 1, median: 1 }, { span: "s".repeat(200), before: "b" }).length <= 300);

// ── Goals ──────────────────────────────────────────────────────────────────────
const monthStart = new Date("2026-12-01T00:00:00Z"), monthEnd = new Date("2027-01-01T00:00:00Z");
const gClicks = { metric: "search_clicks" as const, period: "month" as const, target: 2500, actual: 370, status: "behind" as const, projected: 1900, start: monthStart, end: monthEnd };
check("goal names", goalName(gClicks) === "2,500 search clicks" && goalName({ metric: "articles_published", target: 1 }) === "1 article published" && goalName({ metric: "social_engagement", target: 300 }) === "300 social engagements");
check("a flow's line says where the rate leads", goalLine(gClicks, TZ, NOW) === "370 so far this month. At this rate about 1,900 by the 31st.", goalLine(gClicks, TZ, NOW));
check("too early to project: days left, said as such", goalLine({ ...gClicks, projected: null, status: "on_pace" }, TZ, NOW) === "370 so far this month, with 26 days left; too early to tell the pace.", goalLine({ ...gClicks, projected: null, status: "on_pace" }, TZ, NOW));
const gArticles = { ...gClicks, metric: "articles_published" as const, target: 4, actual: 1, projected: 6 };
check("a count's line says the days left, never a rate of 0", goalLine(gArticles, TZ, NOW) === "1 of 4 so far this month, with 26 days left." && goalLine({ ...gArticles, actual: 0, projected: 0 }, TZ, NOW) === "0 of 4 so far this month, with 26 days left.", goalLine(gArticles, TZ, NOW));
check("one day left is singular", goalLine(gArticles, TZ, new Date("2026-12-31T10:00:00Z")).endsWith("with 1 day left."), goalLine(gArticles, TZ, new Date("2026-12-31T10:00:00Z")));
check("met", goalLine({ ...gClicks, actual: 2600, status: "met" }, TZ, NOW) === "Met: 2,600 of 2,500 this month.");
check("not measured is never zero", goalLine({ ...gClicks, actual: null, status: "not_measured" }, TZ, NOW) === "Nothing measured since 1 Dec yet.");
check("a week ends on Sunday", periodEndWords({ period: "week", end: new Date("2026-12-07T00:00:00Z") }, TZ) === "Sunday");
check("ordinals", periodEndWords({ period: "month", end: new Date("2026-12-02T00:00:00Z") }, TZ) === "the 1st" && periodEndWords({ period: "month", end: new Date("2026-12-03T00:00:00Z") }, TZ) === "the 2nd" && periodEndWords({ period: "month", end: new Date("2026-12-12T00:00:00Z") }, TZ) === "the 11th");
check("goal bar share, capped", goalPct(gClicks) === 15 && goalPct({ actual: 3000, target: 2500 }) === 100 && goalPct({ actual: null, target: 5 }) === 0);
check("goals title", goalsTitle([gClicks], TZ) === "Goals for December" && goalsTitle([{ ...gClicks, period: "week" }], TZ) === "Goals this week" && goalsTitle([gClicks, { ...gClicks, period: "week" }], TZ) === "Goals" && goalsTitle([], TZ) === "Goals");

// ── Channels ───────────────────────────────────────────────────────────────────
const ch = channelRows({
  search: { value: 1930, previous: 1770 },
  networks: [
    { slug: "facebook", name: "Facebook", engagement: 880, previous: 1110, connected: true, measured: true },
    { slug: "linkedin", name: "LinkedIn", engagement: 2140, previous: 2060, connected: true, measured: true },
    { slug: "instagram", name: "Instagram", engagement: null, previous: null, connected: true, measured: false },
    { slug: "x", name: "X", engagement: null, previous: null, connected: false, measured: true },
    { slug: "tiktok", name: "TikTok", engagement: null, previous: null, connected: false, measured: false },
  ],
  youtube: { value: null, previous: null, reason: "No channel connected" },
});
check("website first, YouTube last, networks by engagement between", ch.map((c) => c.name).join() === "Website,LinkedIn,Facebook,Instagram,TikTok,X,YouTube channel", ch.map((c) => c.name));
check("website clicks and change", ch[0].value === "1,930 clicks" && ch[0].chip.text === "▲ 9%");
check("a network's change", ch[2].chip.text === "▼ 21%" && ch[2].chip.tone === "down");
check("each dash has its reason", ch.find((c) => c.name === "Instagram")!.chip.text === "Nothing measured this period" && ch.find((c) => c.name === "X")!.chip.text === "Not reported by the network" && ch.find((c) => c.name === "TikTok")!.chip.text === "Not connected" && ch[ch.length - 1].chip.text === "No channel connected");
check("no search readings is said", channelRows({ search: { value: null, previous: 5 }, networks: [], youtube: { value: 4, previous: 2, reason: null } })[0].chip.text === "No Search Console readings");
check("the YouTube account posts go through is named apart from the channel", channelRows({ search: { value: null, previous: null }, networks: [{ slug: "youtube", name: "YouTube", engagement: 3, previous: null, connected: true, measured: true }], youtube: { value: null, previous: null, reason: "Not read yet" } }).map((c) => c.name).join() === "Website,YouTube posts,YouTube channel");
check("production line", productionLine({ articles: 1, social: 12, videos: 0 }) === "Made in this period: 1 article published, 12 social posts made and 0 video boards finished.");

// ── The address ────────────────────────────────────────────────────────────────
const v0 = parseView({});
check("defaults: clicks, all", v0.show === "clicks" && v0.only === "all" && !v0.more && !v0.goals && !v0.made && measureHref(v0) === "/measure");
const v = parseView({ show: "views", only: "slipping", range: "90", compare: "1", more: "article:abc123", goals: "change", made: "social:xyz", junk: "1" });
check("the view is read from the address", v.show === "views" && v.only === "slipping" && v.more === "article:abc123" && v.goals && v.made === "social:xyz" && v.range.range === "90" && v.range.compare === "1");
check("bad values fall back", parseView({ show: "revenue", only: "best", more: "video:1", made: "x:1", goals: "yes" }).show === "clicks" && parseView({ only: "best" }).only === "all" && parseView({ more: "video:1" }).more === null && parseView({ made: "x:1" }).made === null && !parseView({ goals: "yes" }).goals);
check("a row key can't carry anything odd", parseView({ more: "article:a b<script>" }).more === null && parseView({ more: `article:${"a".repeat(65)}` }).more === null);
check("links keep the range and drop defaults", measureHref(v, { show: "clicks", only: "all", more: null, goals: false, made: null }) === "/measure?range=90&compare=1&show=clicks");
const none = { value: null }, some = { value: 0 };
check("nobody picked: opens on search clicks when measured, a 0 too", openingMetric({ impressions: some, clicks: some, keyEvents: none, engagement: some, followers: some, views: some }) === "clicks");
check("else on the first figure with something to draw", openingMetric({ impressions: none, clicks: none, keyEvents: none, engagement: some, followers: some, views: none }) === "engagement" && openingMetric({ impressions: none, clicks: none, keyEvents: none, engagement: none, followers: none, views: some }) === "views");
check("nothing measured: search clicks, whose empty chart says why", openingMetric({ impressions: none, clicks: none, keyEvents: none, engagement: none, followers: none, views: none }) === "clicks");
check("a picked figure stays picked, one that opened by itself isn't put in the address", parseView({ show: "clicks" }).chosen && !parseView({}).chosen && measureHref({ ...v0, show: "engagement" }, { only: "social" }) === "/measure?only=social");
check("links change one part", measureHref(v0, { show: "engagement" }) === "/measure?show=engagement" && measureHref(v0, { only: "social" }, "#what-worked") === "/measure?only=social#what-worked");
check("a link leaves the made notice behind", measureHref({ ...v0, made: "article:abc123" }, { show: "engagement" }) === "/measure?show=engagement" && measureHref(v0, { made: "refresh:abc123" }) === "/measure?made=refresh%3Aabc123");
check("an array param takes its first", parseView({ show: ["impressions", "views"] }).show === "impressions");
check("an over-long range value is dropped", !("range" in parseView({ range: "9".repeat(30) }).range));
check("made parses", JSON.stringify(parseMade("refresh:i9")) === JSON.stringify({ kind: "refresh", id: "i9" }) && parseMade("nope") === null && parseMade(null) === null);
check("made notice, refresh and like", madeNotice("refresh", "Refresh: Alt text that lies") === "A refresh idea for “Alt text that lies” is in Ideas, under Discovered. It carries these numbers as its reason." && madeNotice("article", "A calendar").startsWith("An idea like “A calendar”"));
check("Open Ideas goes to the idea's page", madeHref({ kind: "social", id: "s" }) === "/ideas/social/s" && madeHref({ kind: "refresh", id: "r" }) === "/ideas/article/r" && madeHref({ kind: "article", id: "a" }) === "/ideas/article/a");

// ── The way back ───────────────────────────────────────────────────────────────
check("back to this page with a message", measureReturn("/measure?show=views&only=social", { ok: "Done." }) === "/measure?show=views&only=social&ok=Done.");
check("the open title box, the goals form and old messages are dropped", measureReturn("/measure?more=article:a&goals=change&ok=old&err=old&made=article:b", { made: "article:c" }) === "/measure?made=article%3Ac");
check("the range survives", measureReturn("/measure?range=custom&from=2026-11-01&to=2026-11-30", { err: "No." }) === "/measure?range=custom&from=2026-11-01&to=2026-11-30&err=No.");
check("a hash is added only when it is a plain anchor", measureReturn("/measure", {}, "#what-worked") === "/measure#what-worked" && measureReturn("/measure", {}, "#x\"><b") === "/measure");
check("anything else is refused", [null, 5, "", "/inbox", "/measured", "/measure/topics", "https://evil.example/measure", "//evil.example/measure", "/measure/../admin", "/measure#x", "javascript:alert(1)"].every((x) => measureReturn(x) === null));
check("a made key that isn't one is dropped", measureReturn("/measure", { made: "video:1" }) === "/measure");
check("a refused title keeps its box open; an odd row key does not", measureReturn("/measure?only=social", { err: "Write a title.", more: "social:s1" }) === "/measure?only=social&err=Write+a+title.&more=social%3As1" && measureReturn("/measure", { more: "video:1" }) === "/measure");
check("messages are bounded", (measureReturn("/measure", { ok: "m".repeat(900) }) ?? "").length < 320);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
