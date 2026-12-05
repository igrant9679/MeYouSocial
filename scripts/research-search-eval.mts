// Research's search screen: the arithmetic of a view (2026-12-05, the "Research search" mock-up).
//
//   npx tsx scripts/research-search-eval.mts        (npm run eval:research-search)
//
// Pure functions from src/lib/research-search.ts — which places are on, what the address carries,
// how the list is ordered and counted, which result is selected, and which `back` the idea action
// accepts. No browser, no database; the screen itself is checked in a real browser (see the
// INVARIANTS section). Exit 1 on any failure.

const {
  RESEARCH_PATH, SCOPES, NO_SCOPES, PAGE, MAX_SHOWN,
  parseScopes, scopesParam, toggleScope, isSort, isVideoFormat, isResultKey, parseShown, researchHref, researchReturn,
  inScopes, scopeCounts, matchesFormat, matchesTopic, sortResults, pickCurrent, parseSubs, queryWords,
} = await import("../src/lib/research-search");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}
const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

// ── The places to look in ────────────────────────────────────────────────────
check("nothing in the address → every place is on", same(parseScopes(undefined), SCOPES) && same(parseScopes(""), SCOPES) && same(parseScopes(null), SCOPES));
check("named places, in the fixed order whatever the order typed", same(parseScopes("marked,tracked"), ["tracked", "marked"]));
check("junk is dropped", same(parseScopes("tracked,<script>,web"), ["tracked"]));
check("only junk → every place (a broken link still shows results)", same(parseScopes("web,youtube"), SCOPES));
check("none → no place", parseScopes(NO_SCOPES).length === 0);
const two = ["indexed", "marked"] as const;
check("a workspace without channels is offered two places", same(parseScopes(undefined, two), two) && same(parseScopes("tracked,saved", two), two) && same(parseScopes("marked,saved", two), ["marked"]));
check("all on → left out of the address", scopesParam([...SCOPES]) === null && scopesParam(["marked", "indexed"], two) === null);
check("some on → a comma list in the fixed order", scopesParam(["marked", "tracked"]) === "tracked,marked");
check("none on → none", scopesParam([]) === NO_SCOPES && scopesParam(["tracked"], two) === NO_SCOPES);
check("toggle turns one off and on again", same(toggleScope(["tracked", "indexed"], "indexed"), ["tracked"]) && scopesParam(toggleScope(["tracked", "indexed", "saved"], "marked")) === null);
check("the round trip holds", same(parseScopes(scopesParam(["saved"])), ["saved"]) && same(parseScopes(scopesParam([])), []) && same(parseScopes(scopesParam([...SCOPES])), SCOPES));

// ── Small parsers ────────────────────────────────────────────────────────────
check("sorts", isSort("outlier") && isSort("views") && isSort("newest") && !isSort("oldest") && !isSort("") && !isSort(undefined));
check("video formats", isVideoFormat("long") && isVideoFormat("short") && !isVideoFormat("both") && !isVideoFormat(null));
check("result keys", isResultKey("v:cabc123") && isResultKey("s:demo-source_1") && !isResultKey("x:cabc") && !isResultKey("v:") && !isResultKey("v:a b") && !isResultKey("v:a,s:b") && !isResultKey(undefined) && !isResultKey(`v:${"a".repeat(65)}`));
check("shown: the default, a step, the ceiling, junk", parseShown(undefined) === PAGE && parseShown("80") === 80 && parseShown("999999") === MAX_SHOWN && parseShown("-5") === PAGE && parseShown("abc") === PAGE && parseShown("40.5") === PAGE);
check("subscribers: plain, k, m, commas", parseSubs("1000") === 1000 && parseSubs("10k") === 10_000 && parseSubs("1.5M") === 1_500_000 && parseSubs("12,500") === 12_500);
check("subscribers: blank and junk are no filter", parseSubs("") === null && parseSubs(undefined) === null && parseSubs("lots") === null && parseSubs("-5") === null && parseSubs("1e9") === null);
check("query words: stopwords and one-letter words dropped, ten at most", same(queryWords("AI for the nonprofit, a b grants"), ["AI", "nonprofit", "grants"]) && queryWords(Array.from({ length: 14 }, (_, i) => `word${i}`).join(" ")).length === 10 && queryWords("  ").length === 0 && queryWords(undefined).length === 0);

// ── The address ──────────────────────────────────────────────────────────────
check("an empty view is the bare path", researchHref({}) === RESEARCH_PATH && researchHref({ q: "", in: null, at: undefined }) === RESEARCH_PATH);
check("a view keeps its parts in one order", researchHref({ at: "v:c1", q: "alt text", sort: "views" }) === "/research?q=alt+text&sort=views&at=v%3Ac1");
check("a change replaces one part and keeps the rest", researchHref({ q: "alt text", in: "tracked", at: "v:c1" }, { at: "s:c2" }) === "/research?q=alt+text&in=tracked&at=s%3Ac2");
check("null removes a part", researchHref({ q: "alt text", in: "tracked", n: "80" }, { in: null, n: null }) === "/research?q=alt+text");
check("a message is never part of a view", !researchHref({ q: "x", ...( { ok: "Added" } as object) }).includes("ok="));

// ── The way back from making an idea ─────────────────────────────────────────
check("the screen's own address, with the message", researchReturn("/research?q=alt+text&at=v%3Ac1", "ok", "Added.") === "/research?q=alt+text&at=v%3Ac1&ok=Added.");
check("bare path", researchReturn("/research", "err", "No title.") === "/research?err=No+title.");
check("an old message is replaced, not kept", researchReturn("/research?ok=before&err=old&q=x", "ok", "new") === "/research?q=x&ok=new");
check("Intel and the video page are not this screen", researchReturn("/intel", "ok", "x") === null && researchReturn("/intel/videos/c1", "ok", "x") === null && researchReturn("/intel/bookmarks", "ok", "x") === null);
check("nothing sent → null (the action keeps its own destination)", researchReturn(null, "ok", "x") === null && researchReturn("", "ok", "x") === null && researchReturn(undefined, "ok", "x") === null);
check("another site refused", researchReturn("https://evil.test/research", "ok", "x") === null && researchReturn("//evil.test/research", "ok", "x") === null && researchReturn("/research@evil.test", "ok", "x") === null);
check("path tricks refused", researchReturn("/research/../admin", "ok", "x") === null && researchReturn("/researcher", "ok", "x") === null && researchReturn("/research/x", "ok", "x") === null && researchReturn("/research?x=1/../../admin", "ok", "x") === "/research?x=1%2F..%2F..%2Fadmin&ok=x");
check("a file is not a string", researchReturn({ name: "f" }, "ok", "x") === null);
check("a long message is cut", (new URL(researchReturn("/research", "err", "x".repeat(900))!, "http://x").searchParams.get("err") ?? "").length === 300);

// ── The list ─────────────────────────────────────────────────────────────────
type R = { key: string; scopes: ("tracked" | "indexed" | "saved" | "marked")[]; outlier: number | null; views: number | null; at: number; format: "long" | "short" | null; topicId: string | null };
const rows: R[] = [
  { key: "v:a", scopes: ["tracked"], outlier: 4.2, views: 126_000, at: 500, format: "long", topicId: "t1" },
  { key: "v:b", scopes: ["indexed"], outlier: 3.4, views: 94_000, at: 300, format: "long", topicId: null },
  { key: "v:c", scopes: ["tracked", "marked"], outlier: 2.8, views: 410_000, at: 400, format: "short", topicId: "t1" },
  { key: "v:d", scopes: ["indexed", "marked"], outlier: null, views: 800, at: 600, format: "long", topicId: "t2" },
  { key: "v:e", scopes: ["indexed"], outlier: null, views: null, at: 0, format: null, topicId: null },
  { key: "s:f", scopes: ["saved"], outlier: null, views: null, at: 700, format: null, topicId: "t2" },
  { key: "s:g", scopes: ["saved"], outlier: null, views: null, at: 100, format: null, topicId: null },
];
const order = (sort: "outlier" | "views" | "newest", list = rows) => sortResults(list, sort).map((r) => r.key).join(" ");

check("biggest outlier first; the unscored after, newest first", order("outlier") === "v:a v:b v:c s:f v:d s:g v:e", order("outlier"));
check("most views first; the unread after, newest first", order("views") === "v:c v:a v:b v:d s:f s:g v:e", order("views"));
check("newest first; no date last", order("newest") === "s:f v:d v:a v:c v:b s:g v:e", order("newest"));
check("an unmeasured figure never sorts as a zero", order("outlier", [{ ...rows[3], outlier: null }, { ...rows[0], outlier: 0.2, key: "v:low" }]).startsWith("v:low"));
check("a tie keeps one order whatever order it came in", order("outlier", [rows[6], rows[5], rows[4], rows[3]]) === order("outlier", [rows[3], rows[4], rows[5], rows[6]]));
check("sorting leaves the list it was given alone", rows[0].key === "v:a" && rows[6].key === "s:g");

const counts = scopeCounts(rows);
check("each place counts its own; a bookmarked video counts in two", counts.tracked === 2 && counts.indexed === 3 && counts.saved === 2 && counts.marked === 2, counts);
check("a result shows when any of its places is on", inScopes(rows[2], ["marked"]) && inScopes(rows[2], ["tracked"]) && !inScopes(rows[2], ["indexed", "saved"]) && !inScopes(rows[0], []));
check("bookmarks alone lists just the bookmarked", rows.filter((r) => inScopes(r, ["marked"])).map((r) => r.key).join(" ") === "v:c v:d");
check("the format narrows videos and leaves a saved source", rows.filter((r) => matchesFormat(r, "short")).map((r) => r.key).join(" ") === "v:c v:e s:f s:g" && rows.filter((r) => matchesFormat(r, null)).length === rows.length);
check("a Topic, no Topic, every Topic", rows.filter((r) => matchesTopic(r, "t1")).length === 2 && rows.filter((r) => matchesTopic(r, "none")).map((r) => r.key).join(" ") === "v:b v:e s:g" && rows.filter((r) => matchesTopic(r, null)).length === rows.length && rows.filter((r) => matchesTopic(r, "")).length === rows.length);

// ── The selected result ──────────────────────────────────────────────────────
const keys = rows.map((r) => r.key);
check("the one the address names, while it is listed", pickCurrent(keys, "s:f") === "s:f");
check("else the first", pickCurrent(keys, "v:gone") === "v:a" && pickCurrent(keys, undefined) === "v:a" && pickCurrent(keys, "junk") === "v:a");
check("nothing listed → nothing selected", pickCurrent([], "v:a") === null);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
