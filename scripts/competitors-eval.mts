// The Competitors table: what each figure is measured over (2026-12-05, the "Competitors" mock-up).
//
//   npx tsx scripts/competitors-eval.mts        (npm run eval:competitors)
//
// Pure functions from src/lib/competitors-list.ts — which uploads the average and the outlier count
// rest on, the order (an unmeasured row last), the filter, the Topic tally, what the address carries,
// and which `back` the competitor actions accept. No browser, no database; the screen itself is
// checked in a real browser (see the INVARIANTS section). Exit 1 on any failure.

const {
  OUTLIER_DAYS, OUTLIER_MIN_SCORE, SORTS,
  competitorsPath, competitorsHref, competitorsReturn, filterRows, filterWords, isChannelRef, isOutlier, isSort, measure, sortRows, topTopics,
} = await import("../src/lib/competitors-list");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5, 12);
const MIN = 1000;
const v = (views: number | null, outlierScore: number | null, daysAgo: number | null, readDaysAgo: number | null) => ({
  views, outlierScore, publishedAt: daysAgo == null ? null : NOW - daysAgo * DAY, measuredAt: readDaysAgo == null ? null : NOW - readDaysAgo * DAY,
});

// ── What a figure is measured over ───────────────────────────────────────────
const empty = measure([], NOW, MIN);
check("nothing read → every figure is absent, never a zero", empty.base === 0 && empty.avgViews === null && empty.outliers === null && empty.lastUpload === null && empty.readAt === null && empty.recent === 0, empty);

// A read yesterday re-measured three uploads; two older uploads were last read 20 days ago.
const mixed = [v(3000, 3, 2, 1), v(1000, 1, 6, 1), v(2000, null, 9, 1), v(90_000, 9, 25, 20), v(500, 2.5, 40, 20)];
const m = measure(mixed, NOW, MIN);
check("the average is over the LAST read only", m.base === 3 && m.avgViews === 2000, m);
check("an upload last read weeks ago never enters the average", m.avgViews !== Math.round((3000 + 1000 + 2000 + 90_000 + 500) / 5));
check("outliers count every read upload of the last 30 days", m.outliers === 2 && m.recent === 4, m);
check("an upload older than the window is not counted, whatever its score", measure([v(50_000, 8, OUTLIER_DAYS + 1, 1)], NOW, MIN).outliers === 0);
check("the window's edge is inside it", measure([v(50_000, 8, OUTLIER_DAYS, 1)], NOW, MIN).outliers === 1);
check("the newest upload's date, and when the last read was", m.lastUpload === NOW - 2 * DAY && m.readAt === NOW - DAY, m);
check("a true zero stays a zero: uploads read, none an outlier", measure([v(1000, 1, 3, 1), v(1200, 1.2, 5, 1)], NOW, MIN).outliers === 0);
check("uploads read, none in the window → none of 0", (() => { const x = measure([v(5000, 4, 90, 1)], NOW, MIN); return x.outliers === 0 && x.recent === 0; })());

check("a score under the line is not an outlier", !isOutlier({ views: 9000, outlierScore: OUTLIER_MIN_SCORE - 0.1 }, MIN) && isOutlier({ views: 9000, outlierScore: OUTLIER_MIN_SCORE }, MIN));
check("too few views is not an outlier, whatever the ratio", !isOutlier({ views: MIN - 1, outlierScore: 12 }, MIN));
check("no score, or no view count, is not an outlier", !isOutlier({ views: 9000, outlierScore: null }, MIN) && !isOutlier({ views: null, outlierScore: 5 }, MIN));

const unknown = measure([v(null, null, 3, 1), v(4000, null, 5, 1)], NOW, MIN);
check("an upload with no view count is left out of the average, not counted as zero", unknown.base === 1 && unknown.avgViews === 4000, unknown);
check("no upload with a view count → no average", measure([v(null, null, 3, 1)], NOW, MIN).avgViews === null && measure([v(null, null, 3, 1)], NOW, MIN).base === 0);
const unstamped = measure([v(100, null, 3, null), v(300, null, 5, null)], NOW, MIN);
check("rows from before reads were stamped are one read, with no date claimed for it", unstamped.base === 2 && unstamped.avgViews === 200 && unstamped.readAt === null, unstamped);
check("an undated upload gives no last-upload date", measure([v(100, null, null, 1)], NOW, MIN).lastUpload === null);
check("an upload dated in the future is not one of the last 30 days", measure([v(9000, 5, -2, 1)], NOW, MIN).outliers === 0);

// ── The order ────────────────────────────────────────────────────────────────
const rows = [
  { id: "a", name: "Acme Grants", handle: "@acme", subs: 5000, outliers: 1 },
  { id: "b", name: "beta fundraising", handle: "@betaFund", subs: 90_000, outliers: 1 },
  { id: "c", name: "Civic Tech Weekly", handle: null, subs: 200, outliers: 4 },
  { id: "d", name: "Delta", handle: "@delta", subs: null, outliers: null },
  { id: "e", name: "Echo", handle: "@echo", subs: 700_000, outliers: 0 },
];
const order = (sort: (typeof SORTS)[number]) => sortRows(rows, sort).map((r) => r.id).join("");
check("most outliers, then most subscribers; a channel never read comes last", order("outliers") === "cbaed", order("outliers"));
check("most subscribers; no figure comes last", order("subs") === "ebacd", order("subs"));
check("by name, whatever the case", order("name") === "abcde", order("name"));
check("a zero is a figure: it sorts ahead of unmeasured", sortRows([{ id: "x", name: "X", handle: null, subs: null, outliers: null }, { id: "y", name: "Y", handle: null, subs: 0, outliers: 0 }], "outliers")[0].id === "y");
check("sorting leaves the list it was given alone", rows.map((r) => r.id).join("") === "abcde");
check("only the three orders are orders", isSort("outliers") && isSort("subs") && isSort("name") && !isSort("views") && !isSort("") && !isSort(undefined) && SORTS[0] === "outliers");

// ── The filter ───────────────────────────────────────────────────────────────
const found = (f: string | null) => filterRows(rows, f).map((r) => r.id).join("");
check("no filter → everything", found("") === "abcde" && found(null) === "abcde" && found("   ") === "abcde");
check("a word in the name, whatever the case", found("GRANTS") === "a" && found("tech") === "c");
check("a handle, with or without the @", found("@betafund") === "b" && found("betafund") === "b");
check("every word must match", found("civic weekly") === "c" && found("civic grants") === "");
check("a channel with no handle is still found by name", found("civic") === "c");
check("the words are trimmed, lower-cased and capped", filterWords("  @Acme   GRANTS ").join(" ") === "acme grants" && filterWords("a b c d e f g h i j").length === 8);

// ── Topics matched ───────────────────────────────────────────────────────────
const tally = topTopics(["t2", null, "t1", "t2", undefined, "t3", "t1", "t2"]);
check("most uploads first; a tie keeps first-seen order", tally.map((t) => `${t.id}:${t.count}`).join(" ") === "t2:3 t1:2 t3:1", tally);
check("no match at all → no Topic", topTopics([null, undefined]).length === 0 && topTopics([]).length === 0);

// ── The address ──────────────────────────────────────────────────────────────
const P = competitorsPath("ch_1");
check("the page's path", P === "/channels/ch_1/competitors");
check("a bare view is the bare path, and the default order is left out", competitorsHref("ch_1", {}) === P && competitorsHref("ch_1", { sort: "outliers" }) === P);
check("the view is the address", competitorsHref("ch_1", { q: "grant writing", f: "acme", sort: "name" }) === `${P}?q=grant+writing&f=acme&sort=name`);
check("an override replaces one field, and null removes it", competitorsHref("ch_1", { q: "x", f: "acme" }, { f: null }) === `${P}?q=x` && competitorsHref("ch_1", { f: "acme" }, { sort: "subs" }) === `${P}?f=acme&sort=subs`);
check("a channel reference is an id-shaped word and nothing else", isChannelRef("UCabcdefghijklmnopqrstuv") && isChannelRef("UC1x2y3z") && !isChannelRef("") && !isChannelRef("a b") && !isChannelRef("<script>") && !isChannelRef("x".repeat(65)) && !isChannelRef(undefined));

// ── Where a form may come back to ────────────────────────────────────────────
check("the page itself", competitorsReturn(P, "ch_1", "flash", "Done.") === `${P}?flash=Done.`);
check("the page with its view, kept", competitorsReturn(`${P}?q=grants&sort=name`, "ch_1", "flash", "Now tracking Acme.") === `${P}?q=grants&sort=name&flash=Now+tracking+Acme.`);
check("an old message is replaced, never stacked", competitorsReturn(`${P}?flashErr=old&flash=older&f=a`, "ch_1", "flashErr", "New.") === `${P}?f=a&flashErr=New.`);
check("a removal carries the channel to offer back", competitorsReturn(`${P}?f=a`, "ch_1", "flash", "Stopped.", { again: "UCxyz12345" }) === `${P}?f=a&again=UCxyz12345&flash=Stopped.`);
check("a stale `again` is dropped when none is given", competitorsReturn(`${P}?again=UCold12345`, "ch_1", "flash", "Tracked.") === `${P}?flash=Tracked.`);
check("no id to offer back → no `again`", competitorsReturn(P, "ch_1", "flash", "Stopped.", { again: null }) === `${P}?flash=Stopped.`);
check("another channel's page is refused", competitorsReturn("/channels/ch_2/competitors", "ch_1", "flash", "x") === null);
check("another page is refused", competitorsReturn("/research", "ch_1", "flash", "x") === null && competitorsReturn(`${P}/../settings`, "ch_1", "flash", "x") === null && competitorsReturn(`${P}extra`, "ch_1", "flash", "x") === null);
check("another site is refused", competitorsReturn("https://evil.example/channels/ch_1/competitors", "ch_1", "flash", "x") === null && competitorsReturn(`//evil.example${P}`, "ch_1", "flash", "x") === null);
check("a path that climbs out is refused", competitorsReturn(`${P}?x=1/../../admin`, "ch_1", "flash", "x") === `${P}?x=1%2F..%2F..%2Fadmin&flash=x` && competitorsReturn(`${P}/%2e%2e/admin`, "ch_1", "flash", "x") === null);
check("not a string, or nothing → refused", competitorsReturn(null, "ch_1", "flash", "x") === null && competitorsReturn(undefined, "ch_1", "flash", "x") === null && competitorsReturn(42, "ch_1", "flash", "x") === null);
check("a channel id that is not an id is refused", competitorsReturn("/channels/../x/competitors", "../x", "flash", "x") === null && competitorsReturn("/channels//competitors", "", "flash", "x") === null);
check("a long message is cut", (competitorsReturn(P, "ch_1", "flash", "y".repeat(900)) ?? "").length < P.length + 320);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
