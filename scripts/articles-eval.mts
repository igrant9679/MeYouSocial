// Articles as three screens (2026-12-09, the owner's "Build Articles" after the "Articles" mock-ups).
//
//   npx tsx scripts/articles-eval.mts        (npm run eval:articles)
//
// Pure functions from src/lib/articles-view.ts: the overview's four steps, what needs doing and its order, the next
// publish day in the posting zone, the empty final-approval line; All articles' address (board or list, filters, the
// New article box), its chips and lines, a board card's chips against the old card's, the columns; one article's
// open group (old tab addresses included), the only `back` an override takes, the held notice, the header's
// buttons against the old header's conditions — a redesign moves functions; it adds and removes none — and each
// group's summary. Exit 1 on any failure. Made-up articles; no customer data.

// ARTICLES_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/articles-view") = await import(process.env.ARTICLES_VIEW_MODULE ?? "../src/lib/articles-view");
const {
  STEPS, shortDay, publishDayName, nextPublishDay, wordsIn, groupForCheck, failReason, failingRequired, stepTiles, orderDoing,
  doingLine, headSentence, nextLine, finalEmptyLine, parseArticleQuery, readListState, allHref, articlesHref, allReturn, chips,
  filterCount, filtered, shownLine, pagerLine, cardChips, boardColumns, weekSummary, openFromAddress, articleHref, articleReturn,
  heldNotice, editorButtons, trail, passLine, searchGroup, shareGroup, picturesGroup, writingGroup, voiceGroup, goingGroup,
  reviewGroup, resultsGroup, stateHue, failingIn, BOARD_PUBLISHED, cantOverrideLine, heldLine, gateLine, overrideCovers,
} = V;
type CardInput = import("../src/lib/articles-view").CardInput;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const spOf = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);

const TZ = "America/New_York";
// Wednesday 9 Dec 2026, 14:00 in New York (19:00 UTC).
const WED = new Date("2026-12-09T19:00:00Z");
// Late on Tuesday 8 Dec in New York is already Wednesday in UTC.
const TUE_LATE = new Date("2026-12-09T03:30:00Z");

// ── Dates ─────────────────────────────────────────────────────────────────────────────────────────────────────
check("a short day is day and month", shortDay(new Date("2026-11-25T15:00:00Z"), TZ) === "25 Nov", shortDay(new Date("2026-11-25T15:00:00Z"), TZ));
check("September is Sept, as everywhere in the app", shortDay(new Date("2026-09-16T15:00:00Z"), TZ) === "16 Sept");
check("the short day is the posting zone's, not UTC's", shortDay(TUE_LATE, TZ) === "8 Dec", shortDay(TUE_LATE, TZ));
check("publish day 3 is Wednesday; 0 Sunday; 6 Saturday", publishDayName("3") === "Wednesday" && publishDayName("0") === "Sunday" && publishDayName("6") === "Saturday");
check("no publish day, or a number outside 0–6, is none", publishDayName("") === null && publishDayName("7") === null && publishDayName(null) === null && publishDayName("x") === null);
check("on the publish day itself it is today", same(nextPublishDay(WED, "3", TZ), { today: true, label: "today, Wednesday 9 Dec", weekday: "Wednesday" }), nextPublishDay(WED, "3", TZ));
check("the next Thursday is tomorrow's date", nextPublishDay(WED, "4", TZ)?.label === "Thursday 10 Dec" && nextPublishDay(WED, "4", TZ)?.today === false, nextPublishDay(WED, "4", TZ));
check("the day before the publish day comes round six days later", nextPublishDay(WED, "2", TZ)?.label === "Tuesday 15 Dec");
check("late Tuesday in New York: Wednesday is tomorrow, not today", nextPublishDay(TUE_LATE, "3", TZ)?.today === false && nextPublishDay(TUE_LATE, "3", TZ)?.label === "Wednesday 9 Dec", nextPublishDay(TUE_LATE, "3", TZ));
check("the next publish day crosses a month", nextPublishDay(new Date("2026-12-30T15:00:00Z"), "1", TZ)?.label === "Monday 4 Jan", nextPublishDay(new Date("2026-12-30T15:00:00Z"), "1", TZ));
check("no publish day: no next day", nextPublishDay(WED, "", TZ) === null && nextPublishDay(WED, "9", TZ) === null);
check("words in HTML count the words, not the tags", wordsIn("<h2>Two words</h2><p>and three more</p>") === 5 && wordsIn("") === 0 && wordsIn(null) === 0 && wordsIn("<p> </p>") === 0);

// ── Checks ───────────────────────────────────────────────────────────────────────────────────────────────────
check("search checks are fixed under Search", ["meta-title", "meta-desc", "slug", "kw-title", "kw-body", "keyword-overlap", "slug-duplicate"].every((id) => groupForCheck(id) === "search"));
check("picture checks under Pictures", ["img-featured", "img-og", "img-alt"].every((id) => groupForCheck(id) === "pictures"));
check("sources under Review", groupForCheck("needs-source") === "review" && groupForCheck("citations") === "review");
check("the writing itself, and anything unknown, is the text", groupForCheck("body") === "text" && groupForCheck("readability") === "text" && groupForCheck("something-new") === "text");
check("a failing focus keyword reads in words", failReason({ id: "kw-title", label: "Focus keyword in title or meta title" }) === "the focus keyword isn't in the title or the meta title");
check("an unknown check reads as its label, lower-cased first letter", failReason({ id: "new", label: "Link text is descriptive" }) === "link text is descriptive");
const CHECKS = [
  { id: "meta-title", label: "Meta title", pass: true, required: true },
  { id: "kw-title", label: "Focus keyword in title or meta title", pass: false, required: true },
  { id: "kw-body", label: "Focus keyword in body", pass: false, required: false },
  { id: "citations", label: "All citations verified", pass: false, required: true },
  { id: "img-og", label: "OG", pass: true, required: true },
];
check("failing required leaves out advisories and passes", same(failingRequired(CHECKS).map((c) => c.id), ["kw-title", "citations"]));
check("the pass line counts required checks only", passLine(CHECKS) === "2 of 4 required pass", passLine(CHECKS));
check("a group's failing count is its own required ones", failingIn(CHECKS, "search") === 1 && failingIn(CHECKS, "review") === 1 && failingIn(CHECKS, "pictures") === 0);

// ── The overview ─────────────────────────────────────────────────────────────────────────────────────────────
const when = nextPublishDay(WED, "3", TZ);
const counts = { drafting: 1, draft_review: 1, final_approval: 0, published: 12 };
const tiles = stepTiles({ counts, held: 1, heldAtFinal: 0, newestPublished: new Date("2026-11-25T15:00:00Z"), when, auto: true, tz: TZ });
check("four tiles in the steps' order", same(tiles.map((t) => t.step), [...STEPS]));
check("drafting: being written", tiles[0].line === "Being written" && tiles[0].n === 1 && !tiles[0].warn);
check("in review with one held: says so, amber", tiles[1].line === "1 held by a check" && tiles[1].warn, tiles[1]);
check("nothing at final approval on the publish day: nothing goes out, amber", tiles[2].line === "Nothing goes out on Wednesday" && tiles[2].warn, tiles[2]);
check("published: the newest's day", tiles[3].line === "The newest on 25 Nov" && tiles[3].n === 12);
check("each tile links the list filtered to its step", tiles.every((t) => spOf(t.href).status === t.step && spOf(t.href).view === "list"));
const quiet = stepTiles({ counts: { drafting: 0, draft_review: 2, final_approval: 1, published: 0 }, held: 0, heldAtFinal: 0, newestPublished: null, when, auto: true, tz: TZ });
check("nothing drafting", quiet[0].line === "Nothing being written");
check("in review, none held: every check passes", quiet[1].line === "Every check passes" && !quiet[1].warn);
check("one at final approval on the publish day: goes out today", quiet[2].line === "Goes out today" && !quiet[2].warn, quiet[2]);
check("nothing published: nothing live yet", quiet[3].line === "Nothing live yet");
const manual = stepTiles({ counts: { drafting: 0, draft_review: 0, final_approval: 0, published: 0 }, held: 0, heldAtFinal: 0, newestPublished: null, when, auto: false, tz: TZ });
check("publishing by a person: an empty final approval is not a warning", manual[2].line === "Nothing waiting to go out" && !manual[2].warn);
check("nothing in review", manual[1].line === "Nothing waiting on its checks");
const stale = stepTiles({ counts: { drafting: 0, draft_review: 0, final_approval: 2, published: 0 }, held: 0, heldAtFinal: 1, newestPublished: null, when: nextPublishDay(WED, "5", TZ), auto: true, tz: TZ });
check("one at final approval that stopped passing: says so, amber", stale[2].line === "1 held by a check" && stale[2].warn, stale[2]);
const later = stepTiles({ counts: { drafting: 0, draft_review: 0, final_approval: 1, published: 0 }, held: 0, heldAtFinal: 0, newestPublished: null, when: nextPublishDay(WED, "5", TZ), auto: true, tz: TZ });
check("ready, publish day ahead: goes out on that day", later[2].line === "Goes out on Friday", later[2]);

const d = (iso: string) => new Date(iso);
const rows = [
  { id: "a", status: "drafting", updatedAt: d("2026-08-21T12:00:00Z") },
  { id: "b", status: "draft_review", updatedAt: d("2026-12-09T12:00:00Z") },
  { id: "c", status: "drafting", updatedAt: d("2026-12-01T12:00:00Z") },
  { id: "e", status: "draft_review", updatedAt: d("2026-12-02T12:00:00Z") },
];
check("in review first, then drafting; within each, who waited longest", same(orderDoing(rows).map((r) => r.id), ["e", "b", "a", "c"]), orderDoing(rows).map((r) => r.id));
check("ordering doesn't change the list it was given", rows[0].id === "a");
const held = doingLine({ id: "b", status: "draft_review", updatedAt: d("2026-12-09T12:00:00Z"), words: 1247, failing: [CHECKS[1]] }, WED, TZ);
check("a held article: its words, the check in words, amber", held.why === "1,247 words · 1 check fails: the focus keyword isn't in the title or the meta title" && held.warn, held);
check("a held article's next step fixes the check, where it is fixed", held.next === "Fix the check" && held.open === "search");
const held2 = doingLine({ id: "b", status: "draft_review", updatedAt: WED, words: 900, failing: [CHECKS[3], CHECKS[1]] }, WED, TZ);
check("two failing: counted, the first named, its group opened", held2.why.startsWith("900 words · 2 checks fail: a citation isn't verified") && held2.next === "Fix the checks" && held2.open === "review", held2);
const clear = doingLine({ id: "b", status: "draft_review", updatedAt: WED, words: 900, failing: [] }, WED, TZ);
check("in review, all passing: it can go on; Open", clear.why === "900 words · every check passes, so it can go to final approval" && clear.next === "Open" && !clear.warn && clear.open === null, clear);
const old = doingLine({ id: "a", status: "drafting", updatedAt: d("2026-08-21T12:00:00Z"), words: 99, failing: null }, WED, TZ);
check("a draft untouched for weeks says since when", old.why === "99 words · untouched since 21 Aug" && old.next === "Open", old);
const fresh = doingLine({ id: "a", status: "drafting", updatedAt: d("2026-12-05T12:00:00Z"), words: 0, failing: null }, WED, TZ);
check("a fresh empty draft: no text yet, updated", fresh.why === "No text yet · updated 5 Dec", fresh);
check("a version in another language says who it waits for", (() => { const l = doingLine({ id: "a", status: "drafting", updatedAt: WED, words: 900, failing: null, version: "Spanish" }, WED, TZ); return l.why === "900 words · in Spanish, waiting for someone to read it and send it to review" && l.next === "Read it" && l.warn; })());
check("one word is a word", doingLine({ id: "a", status: "drafting", updatedAt: WED, words: 1, failing: null }, WED, TZ).why.startsWith("1 word ·"));

check("no website: the by-hand sentence", headSentence({ site: null, mode: "auto", day: "Wednesday" }).startsWith("No website is connected"));
check("automatic with a day", headSentence({ site: "https://www.example.com", mode: "auto", day: "Wednesday" }) === "Publishing is automatic: an article that passes every check goes to https://www.example.com on Wednesdays.");
check("automatic, no day: the next cycle", headSentence({ site: "https://x.example", mode: "auto", day: null }).endsWith("on the next cycle."));
check("assisted or manual: a person", headSentence({ site: "https://x.example", mode: "assisted", day: "Wednesday" }) === "Publishing is assisted: a person sets the date or presses Publish.");
check("the next line on the publish day, nothing ready", nextLine({ auto: true, when, ready: 0 }) === "Publish day: today, Wednesday 9 Dec · nothing ready");
check("the next line with one ready, no day set", nextLine({ auto: true, when: null, ready: 1 }) === "Publish day: any day · 1 ready");
check("no next line unless publishing is automatic", nextLine({ auto: false, when, ready: 3 }) === null);
check("empty final approval on the publish day", finalEmptyLine({ auto: true, when, site: true }) === "Nothing is at final approval, so nothing goes out today, Wednesday 9 Dec. An article arrives here once every required check passes; it then has Publish now, Download HTML and Open.", finalEmptyLine({ auto: true, when, site: true }));
check("empty final approval before the publish day says on which", finalEmptyLine({ auto: true, when: nextPublishDay(WED, "4", TZ), site: true }).includes("nothing goes out on Thursday 10 Dec."));
check("no website: no Publish now in the line", finalEmptyLine({ auto: true, when, site: false }).endsWith("it then has Download HTML and Open."));
check("by a person: no day in the line", finalEmptyLine({ auto: false, when, site: true }).startsWith("Nothing is at final approval. "));

// ── All articles ─────────────────────────────────────────────────────────────────────────────────────────────
const plain = readListState({});
check("nothing in the address: the board, no filters, the box folded", same(plain, { view: "board", q: { status: null, topic: null, reviewer: null, q: "", page: 1 }, creating: false }));
check("view=list is the list; anything else the board", readListState({ view: "list" }).view === "list" && readListState({ view: "grid" }).view === "board");
check("new=1 unfolds New article", readListState({ new: "1" }).creating && !readListState({ new: "yes" }).creating);
check("a status that isn't a step is no filter", parseArticleQuery({ status: "deleted" }).status === null && parseArticleQuery({ status: "final_approval" }).status === "final_approval");
check("a topic that isn't an id is no filter", parseArticleQuery({ topic: "x'; drop" }).topic === null && parseArticleQuery({ topic: "cmtopic0001" }).topic === "cmtopic0001");
check("reviewer none or an id; else no filter", parseArticleQuery({ reviewer: "none" }).reviewer === "none" && parseArticleQuery({ reviewer: "cmuser00001" }).reviewer === "cmuser00001" && parseArticleQuery({ reviewer: "a b" }).reviewer === null);
check("the search is trimmed and capped", parseArticleQuery({ q: `  ${"y".repeat(200)}  ` }).q.length === 120);
check("page 0, -3 or text is page 1", parseArticleQuery({ page: "0" }).page === 1 && parseArticleQuery({ page: "-3" }).page === 1 && parseArticleQuery({ page: "x" }).page === 1 && parseArticleQuery({ page: "3" }).page === 3);
check("the plain board is the bare path", allHref(plain) === "/blog");
check("the list keeps view=list", allHref(plain, { view: "list" }) === "/blog?view=list");
const busy = readListState({ view: "list", status: "draft_review", topic: "cmtopic0001", reviewer: "none", q: "ai tools", page: "2" });
check("every filter round-trips through the address", same(readListState(spOf(allHref(busy))), busy), allHref(busy));
check("the board drops the page", !("page" in spOf(allHref(busy, { view: "board" }))));
check("New article's box rides the address and closes", spOf(allHref(plain, { creating: true })).new === "1" && !("new" in spOf(allHref({ ...plain, creating: true }, { creating: false }))));
check("the bulk actions' back is always the list", spOf(articlesHref(plain.q)).view === "list");
check("back: All articles with its filters is accepted", allReturn("/blog?view=list&status=draft_review&q=ai%20tools") !== null && allReturn("/blog") === "/blog");
check("back: anywhere else is refused", allReturn("https://evil.example/blog") === null && allReturn("//evil.example") === null && allReturn("/blog/../admin") === null && allReturn("/blogx") === null && allReturn(null) === null);
const cs = chips(plain, { drafting: 1, draft_review: 1, published: 12 });
check("All counts every step", cs[0].label === "All" && cs[0].n === 14 && cs[0].on);
check("a step with none is 0, not missing", cs.find((c) => c.key === "final_approval")?.n === 0);
check("a chip keeps the other filters and goes to page 1", same(spOf(chips(busy, {})[1].href), { view: "list", status: "drafting", topic: "cmtopic0001", reviewer: "none", q: "ai tools" }), chips(busy, {})[1].href);
check("the chip lit is the status in the address", chips(busy, {}).filter((c) => c.on).map((c) => c.key).join() === "draft_review");
check("filters folded: count only topic and reviewer", filterCount(plain.q) === "" && filterCount(busy.q) === " · 2" && filterCount({ ...plain.q, topic: "cmtopic0001" }) === " · 1");
check("filtered means any filter or a search", !filtered(plain.q) && filtered({ ...plain.q, q: "x" }) && filtered(busy.q));
check("shown line", shownLine(14, 14) === "14 of 14 articles" && shownLine(0, 1) === "0 of 1 article", shownLine(0, 1));
check("pager line", pagerLine(1, 1, 14) === "Page 1 of 1 · 14 articles, newest edit first");
check("a thousand articles read with a comma", pagerLine(2, 21, 1004) === "Page 2 of 21 · 1,004 articles, newest edit first");

const card = (p: Partial<CardInput>): CardInput => ({ status: "draft_review", topic: null, motif: null, unverified: 0, missingImages: false, openComments: 0, failing: 0, position: null, clicks: null, scheduled: null, ...p });
check("a card with nothing to say has no chips", cardChips(card({})).length === 0);
check("the old card's chips, in its order", same(cardChips(card({ topic: "Content-led SEO", motif: "Informative 70%", unverified: 2, missingImages: true, openComments: 1 })).map((c) => c.label), ["Content-led SEO", "Informative 70%", "2 citations", "images", "1 note"]));
check("in review held by one check: says so, after the topic and motif", same(cardChips(card({ topic: "T", failing: 1 })).map((c) => c.label), ["T", "1 check fails"]));
check("at final approval held by two", cardChips(card({ status: "final_approval", failing: 2 }))[0]?.label === "2 checks fail");
check("a draft or a published card never says checks fail", cardChips(card({ status: "drafting", failing: 3 })).length === 0 && cardChips(card({ status: "published", failing: 3 })).length === 0);
check("images only between drafting and published, as before", cardChips(card({ status: "drafting", missingImages: true })).length === 0 && cardChips(card({ status: "published", missingImages: true })).length === 0 && cardChips(card({ status: "final_approval", missingImages: true }))[0].label === "images");
check("published: position and clicks", cardChips(card({ status: "published", position: 7.26, clicks: 41 }))[0].label === "pos 7.3 · 41c" && cardChips(card({ status: "published", position: 3, clicks: null }))[0].label === "pos 3.0");
check("a scheduled date only at final approval", cardChips(card({ status: "final_approval", scheduled: "16 Dec" }))[0].label === "16 Dec" && cardChips(card({ status: "published", scheduled: "16 Dec" })).length === 0);
check("one citation and one note are singular", same(cardChips(card({ unverified: 1, openComments: 1 })).map((c) => c.label), ["1 citation", "1 note"]));
const posts = [...Array(9)].map((_, i) => ({ id: `p${i}`, status: "published" })).concat([{ id: "r", status: "draft_review" }, { id: "x", status: "something_else" }]);
const cols = boardColumns(posts);
check("four columns in step order", same(cols.map((c) => c.step), [...STEPS]));
check("published stops at six, the rest counted", cols[3].shown.length === BOARD_PUBLISHED && cols[3].more === 3 && cols[3].items.length === 9);
check("other columns show everything", cols[1].shown.length === 1 && cols[1].more === 0 && cols[0].items.length === 0);
const went = (id: string, d: string | null, status = "published") => ({ id, status, publishedAt: d ? new Date(d) : null });
const dated = boardColumns([went("old", "2026-11-04"), went("undated", null), went("new", "2026-11-25"), went("mid", "2026-11-13"), went("d2", null, "drafting"), went("d1", null, "drafting")]);
check("published reads newest first by when it went live, an undated one last", same(dated[3].items.map((p) => p.id), ["new", "mid", "old", "undated"]), dated[3].items.map((p) => p.id).join());
check("the other columns keep the order they were given", same(dated[0].items.map((p) => p.id), ["d2", "d1"]));
check("the week line: nothing, four ideas", weekSummary(0, 0, 4) === "Nothing is set to publish in the next 7 days · the four top ideas");
check("the week line: one publish, two renders, one idea", weekSummary(1, 2, 1) === "1 article set to publish in the next 7 days · 2 renders running · the top idea", weekSummary(1, 2, 1));
check("the week line: no ideas", weekSummary(0, 1, 0) === "1 render running · no open ideas");

// ── One article ──────────────────────────────────────────────────────────────────────────────────────────────
check("open names a group", openFromAddress({ open: "pictures" }) === "pictures" && openFromAddress({ open: "results" }) === "results");
check("open names the text or its folds", openFromAddress({ open: "text" }) === "text" && openFromAddress({ open: "improve" }) === "improve" && openFromAddress({ open: "preview" }) === "preview");
check("an unknown open opens nothing", openFromAddress({ open: "admin" }) === null && openFromAddress({}) === null);
check("the old tabs open what they became", openFromAddress({ tab: "assets" }) === "pictures" && openFromAddress({ tab: "distribute" }) === "going" && openFromAddress({ tab: "review" }) === "review" && openFromAddress({ tab: "performance" }) === "results" && openFromAddress({ tab: "optimize" }) === "improve");
check("the old Write tab opens nothing; an unknown tab nothing", openFromAddress({ tab: "write" }) === null && openFromAddress({ tab: "toString" }) === null && openFromAddress({ tab: "x" }) === null);
check("the preview's Desktop / Phone open the preview", openFromAddress({ tab: "review", pv: "phone" }) === "preview" && openFromAddress({ pv: "desktop" }) === "preview");
check("open wins over an old tab", openFromAddress({ open: "search", tab: "assets" }) === "search");
check("a group's address lands on the group", articleHref("cmpost0001", "search") === "/blog/cmpost0001?open=search#group-search");
check("the text's address lands on the text", articleHref("cmpost0001", "text") === "/blog/cmpost0001?open=text#text");
check("no group: the bare article", articleHref("cmpost0001") === "/blog/cmpost0001");
check("back: this article, with or without a group", articleReturn("/blog/cmpost0001", "cmpost0001") !== null && articleReturn("/blog/cmpost0001?open=review", "cmpost0001") !== null);
check("back: another article, an unknown group, anything else is refused", articleReturn("/blog/cmpost0002", "cmpost0001") === null && articleReturn("/blog/cmpost0001?open=admin", "cmpost0001") === null && articleReturn("/blog/cmpost0001?open=review&x=1", "cmpost0001") === null && articleReturn("https://evil.example/blog/cmpost0001", "cmpost0001") === null && articleReturn(null, "cmpost0001") === null);

const one = [CHECKS[1]];
const nReview = heldNotice({ status: "draft_review", checks: one, cant: [], overridden: false, admin: true });
check("held in review: the line, the reason, the group, the override", same(nReview, { line: "1 check fails, so it can't go to final approval yet:", reason: "the focus keyword isn't in the title or the meta title", open: "search", override: "move", overrideSays: "It goes to final approval although the check fails." }), nReview);
check("an editor gets no override", heldNotice({ status: "draft_review", checks: one, cant: [], overridden: false, admin: false })?.override === null);
check("held at final approval: can't be published; the override is the checks'", heldNotice({ status: "final_approval", checks: CHECKS, cant: [], overridden: false, admin: true })?.line === "2 checks fail, so it can't be published yet:" && heldNotice({ status: "final_approval", checks: CHECKS, cant: [], overridden: false, admin: true })?.override === "checks");
check("never while drafting or published", heldNotice({ status: "drafting", checks: one, cant: [], overridden: false, admin: true }) === null && heldNotice({ status: "published", checks: one, cant: [], overridden: false, admin: true }) === null);
check("never once an override covers the text", heldNotice({ status: "draft_review", checks: one, cant: [], overridden: true, admin: true }) === null);
check("never when every required check passes", heldNotice({ status: "draft_review", checks: [CHECKS[0], CHECKS[2]], cant: [], overridden: false, admin: true }) === null);

// ── What an override can't cover (2026-12-14, the owner's "Yes, fix both") ────────────────────────────────────
// An article overridden with a [NEEDS SOURCE] marker still in its text read "Goes out on Wednesday" and "publishes
// anyway", while publishing skipped it every cycle. `cant` is what publishStops (lib/blog-checks) leaves.
const MARK = { id: "needs-source", label: "No unresolved [NEEDS SOURCE] markers", pass: false, required: true };
const CITE = { id: "citations", label: "All citations verified", pass: false, required: true };
const marked = heldNotice({ status: "final_approval", checks: [CHECKS[0], MARK, CITE], cant: [MARK], overridden: true, admin: true });
check("overridden, a marker left, final approval: held, named, fixed under Review, no override to press", marked !== null && marked.line === "It can't be published yet, and an override doesn't cover this:" && marked.reason === "a [NEEDS SOURCE] marker is still in the text" && marked.open === "review" && marked.override === null, marked);
check("overridden and nothing left over: no notice", heldNotice({ status: "final_approval", checks: [CITE], cant: [], overridden: true, admin: true }) === null);
check("overridden in review: no notice, the override moves it on", heldNotice({ status: "draft_review", checks: [MARK], cant: [MARK], overridden: true, admin: true }) === null);
const onlyMark = heldNotice({ status: "final_approval", checks: [MARK], cant: [MARK], overridden: false, admin: true });
check("final approval, held by the marker alone: an override would change nothing, so none is offered", onlyMark !== null && onlyMark.override === null && onlyMark.line === "1 check fails, so it can't be published yet:", onlyMark);
const both = heldNotice({ status: "final_approval", checks: [CITE, MARK], cant: [MARK], overridden: false, admin: true });
check("final approval, the marker and another: offered, and says what it won't do", both?.override === "checks" && both.overrideSays === "The other checks stop holding it, but it still can't be published: a [NEEDS SOURCE] marker is still in the text.", both);
const move = heldNotice({ status: "draft_review", checks: [MARK], cant: [MARK], overridden: false, admin: true });
check("review with a marker: it still moves on, and says it can't be published from there", move?.override === "move" && move.overrideSays === "It goes to final approval although the check fails, but it can't be published from there yet: a [NEEDS SOURCE] marker is still in the text.", move);
check("several failing checks are counted, never called the check", heldNotice({ status: "draft_review", checks: [CITE, MARK], cant: [MARK], overridden: false, admin: true })?.overrideSays?.startsWith("It goes to final approval although 2 checks fail, but") === true && heldNotice({ status: "final_approval", checks: [CITE, CITE], cant: [], overridden: false, admin: true })?.overrideSays === "It can be published although 2 checks fail.");
check("final approval without a marker: the override publishes it, as before", heldNotice({ status: "final_approval", checks: [CITE], cant: [], overridden: false, admin: true })?.overrideSays === "It can be published although the check fails.");
check("gate line: overridden with a marker never says it publishes", (() => { const g = gateLine({ failing: 2, overridden: true, cant: [MARK] }); return g.warn && g.text === "2 failing — overridden by an admin for this text, but it won't publish yet: a [NEEDS SOURCE] marker is still in the text."; })(), gateLine({ failing: 2, overridden: true, cant: [MARK] }));
check("gate line: overridden with nothing left over publishes anyway", gateLine({ failing: 2, overridden: true, cant: [] }).text === "2 failing — overridden by an admin for this text, so it moves on and publishes anyway.");
check("gate line: failing, one and several; passing is green", gateLine({ failing: 1, overridden: false, cant: [] }).text === "1 required check holds it: moving on to approval or publishing waits for it." && gateLine({ failing: 3, overridden: false, cant: [MARK] }).text === "3 required checks hold it: moving on to approval or publishing waits for them." && same(gateLine({ failing: 0, overridden: false, cant: [] }), { text: "Every required check passes — it can move on.", warn: false }));
check("can't cover: says why and what to do", cantOverrideLine([MARK]) === "A [NEEDS SOURCE] marker is still in the text. An override doesn't cover that: readers would see the marker. Give its claim a source, or drop the claim." && cantOverrideLine([]) === "", cantOverrideLine([MARK]));
check("can't cover: no text at all", cantOverrideLine([{ id: "body", label: "Draft body exists" }]) === "There is no text yet. An override doesn't cover that.", cantOverrideLine([{ id: "body", label: "Draft body exists" }]));
check("held line: overridden or not", heldLine([MARK], true) === "Held: a [NEEDS SOURCE] marker is still in the text, and an override doesn't cover that" && heldLine([MARK, CITE], false) === "Held: it no longer passes No unresolved [NEEDS SOURCE] markers; All citations verified");
check("the record: what the override still covers, and what it doesn't", overrideCovers({ holds: true, failing: 2, cant: [MARK] }) === `It covers this text, so 1 failing check won't hold it. ${cantOverrideLine([MARK])}` && overrideCovers({ holds: true, failing: 1, cant: [MARK] }) === cantOverrideLine([MARK]));
check("the record: as before without a marker, passing, or a changed text", overrideCovers({ holds: true, failing: 2, cant: [] }) === "It covers this text, so 2 failing checks won't hold it." && overrideCovers({ holds: true, failing: 0, cant: [] }) === "Every check passes now anyway." && overrideCovers({ holds: false, failing: 2, cant: [MARK] }).startsWith("It no longer applies"));

// The old header, condition by condition (page.tsx before 2026-12-09), against editorButtons.
type Who = { editor: boolean; admin: boolean };
const WHO: Who[] = [{ editor: false, admin: false }, { editor: true, admin: false }, { editor: true, admin: true }];
let mismatches = 0;
for (const status of [...STEPS, "publishing"]) for (const w of WHO) for (const site of [false, true]) for (const handRefresh of [false, true]) {
  const FLOW = ["drafting", "draft_review", "final_approval", "published"];
  const idx = FLOW.indexOf(status);
  const nextIsPublish = FLOW[idx + 1] === "published";
  const old = {
    back: w.editor && idx > 0 && status !== "published",
    byHand: w.admin && nextIsPublish && (!site || handRefresh),
    forward: w.editor && idx < FLOW.length - 1 && (!nextIsPublish || (w.admin && site && !handRefresh)),
    needsAdmin: w.editor && nextIsPublish && !w.admin,
  };
  const b = editorButtons({ status, ...w, site, handRefresh });
  // The old header compared idx < 3 with idx -1 for an unknown status ("publishing"), which offered Advance; the
  // advance action refuses a status outside the flow, so the button did nothing. The new one doesn't offer it.
  const oldForward = old.forward && idx >= 0;
  const got = { back: b.back !== null, byHand: b.byHand, forward: b.forward !== null, needsAdmin: b.needsAdmin };
  if (!same(got, { ...old, forward: oldForward })) { mismatches++; if (mismatches < 4) console.log("  header differs:", status, JSON.stringify(w), site, handRefresh, JSON.stringify(got), JSON.stringify(old)); }
}
check("the header's buttons appear under the old header's conditions exactly", mismatches === 0, mismatches);
check("from review the forward is Send to final approval, back to drafting", editorButtons({ status: "draft_review", editor: true, admin: false, site: true, handRefresh: false }).forward?.label === "Send to final approval" && editorButtons({ status: "draft_review", editor: true, admin: false, site: true, handRefresh: false }).back === "Back to drafting");
check("from drafting: Send to review, no back", editorButtons({ status: "drafting", editor: true, admin: true, site: true, handRefresh: false }).forward?.label === "Send to review" && editorButtons({ status: "drafting", editor: true, admin: true, site: true, handRefresh: false }).back === null);
check("at final approval an admin with a site: Approve & publish, a publish; back to review", (() => { const b = editorButtons({ status: "final_approval", editor: true, admin: true, site: true, handRefresh: false }); return b.forward?.label === "Approve & publish" && b.forward.publish && b.back === "Back to review"; })());
check("published: nothing to move", (() => { const b = editorButtons({ status: "published", editor: true, admin: true, site: true, handRefresh: false }); return b.back === null && b.forward === null && !b.byHand; })());
check("the trail lights the article's step only", same(trail("draft_review").map((t) => t.on), [false, true, false, false]) && trail("draft_review")[1].label === "In review");

const sg = searchGroup({ slug: "ai-marketing-trends-2026", metaTitle: "AI Marketing Trends 2026: Drive Real ROI", failing: 1 });
check("Search: slug and meta title length, one to fix, amber", sg.summary === "ai-marketing-trends-2026 · meta title 40 of 60" && sg.state === "1 to fix" && sg.warn && stateHue(sg) === "amber", sg);
check("Search says when the description breaks off", (() => { const g = searchGroup({ slug: "a", metaTitle: "A", failing: 0, brokenOff: true }); return g.warn && g.state === "Look at it" && g.summary.endsWith("the description breaks off"); })());
check("Search in place, green; no slug said", (() => { const g = searchGroup({ slug: null, metaTitle: null, failing: 0 }); return g.summary === "no slug yet · meta title 0 of 60" && g.state === "In place" && stateHue(g) === "green"; })());
check("Share cards: the meta ones when blank", shareGroup({ ogTitle: "", ogDescription: null }).summary === "OG title and description: the meta ones");
check("Share cards: their own when both set; one of each said", shareGroup({ ogTitle: "t", ogDescription: "d" }).summary === "Their own OG title and description" && shareGroup({ ogTitle: "t", ogDescription: " " }).summary === "Its own OG title; the meta description" && shareGroup({ ogTitle: null, ogDescription: "d" }).summary === "The meta title; its own OG description");
const pg = picturesGroup({ featured: "approved", og: "approved", featuredSize: "1920×1080", ogSize: "1200×630", failing: 0 });
check("Pictures in place: both sizes", pg.summary === "Featured 1920×1080 · share card 1200×630" && pg.state === "In place" && !pg.warn, pg);
check("Pictures waiting for approval", (() => { const g = picturesGroup({ featured: "pending", og: "missing", featuredSize: "a", ogSize: "b", failing: 0 }); return g.summary === "Featured waiting for approval · share card missing" && g.state === "Waiting" && g.warn; })());
check("Pictures with a failing check: to fix", picturesGroup({ featured: "missing", og: "missing", featuredSize: "a", ogSize: "b", failing: 2 }).state === "2 to fix");
check("Pictures missing with the gate off: optional, not amber", (() => { const g = picturesGroup({ featured: "missing", og: "missing", featuredSize: "a", ogSize: "b", failing: 0 }); return g.state === "Optional" && !g.warn; })());
check("Writing: defaults said", same(writingGroup({ topic: null, template: null, model: null }), { summary: "No Topic · no template · the workspace model", state: "Defaults", warn: false }));
check("Writing: set when anything is", writingGroup({ topic: "Content-led SEO", template: null, model: null }).state === "Set");
check("Voice: its own blend", same(voiceGroup({ own: "Informative 70% + Sincere 30%", inherited: null }), { summary: "Informative 70% + Sincere 30%", state: "Its own", warn: false }));
check("Voice: the default, or none set", voiceGroup({ own: null, inherited: null }).summary === "The workspace default: none set" && voiceGroup({ own: null, inherited: "Succinct" }).summary === "The workspace default: Succinct");
const base = { status: "draft_review", mode: "auto", day: "Wednesday", site: true, scheduled: null, sharing: true, liveUrl: null };
check("Going out: automatic on the day, shared", same(goingGroup(base), { summary: "Wednesdays, once every check passes · shared on social", state: "Automatic", warn: false }));
check("Going out: scheduled", goingGroup({ ...base, scheduled: "16 Dec, 09:00" }).summary === "Set for 16 Dec, 09:00 · shared on social" && goingGroup({ ...base, scheduled: "x" }).state === "Scheduled");
check("Going out: a held article's date is not a promise", same(goingGroup({ ...base, status: "final_approval", scheduled: "16 Dec, 09:00", held: true }), { summary: "Set for 16 Dec, 09:00, but a check holds it · shared on social", state: "Held", warn: true }) && goingGroup({ ...base, status: "final_approval", scheduled: "x", held: false }).state === "Scheduled");
check("Going out: no website, by hand; not shared", goingGroup({ ...base, site: false, sharing: false }).summary === "No website connected: Download HTML and add it by hand · not shared on social");
check("⚠ Going out: a day a person keeps is no schedule of ours", same(goingGroup({ ...base, site: false, hand: true, scheduled: "16 Dec, 09:00" }), { summary: "A person puts it on the website on 16 Dec, 09:00 · shared on social", state: "By hand", warn: false }) && goingGroup({ ...base, site: false, hand: true, held: true, scheduled: "x" }).state === "Held");
check("Going out: a new version of a page put up by hand isn't automatic", goingGroup({ ...base, hand: true }).state === "By hand");
check("Going out: a day an edit took off is offered once it is approved", goingGroup({ ...base, status: "final_approval", lost: "16 Dec, 09:00" }).state === "Set its day" && goingGroup({ ...base, status: "final_approval", lost: "x" }).warn && !goingGroup({ ...base, status: "draft_review", lost: "x" }).warn && goingGroup({ ...base, lost: "x", scheduled: "y" }).state === "Scheduled");
check("Going out: by a person", goingGroup({ ...base, mode: "manual" }).state === "By a person");
check("Going out: live at its address", goingGroup({ ...base, status: "published", liveUrl: "https://www.example.com/blog/a-post/" }).summary === "Live at www.example.com/blog/a-post/");
check("Going out: published without a link, amber", (() => { const g = goingGroup({ ...base, status: "published" }); return g.state === "Link missing" && g.warn; })());
check("Review: reviewer, comments, citations; to fix", same(reviewGroup({ reviewer: "Sam", openComments: 2, citations: 3, unverified: 1, failing: 1 }), { summary: "Sam · 2 open comments · 2 of 3 citations verified", state: "1 to fix", warn: true }));
check("Review: nobody, nothing", same(reviewGroup({ reviewer: null, openComments: 0, citations: 0, unverified: 0, failing: 0 }), { summary: "No reviewer · no comments", state: "Optional", warn: false }));
check("Results: later, then live since", resultsGroup({ status: "draft_review", url: null, publishedAt: null, tz: TZ }).state === "Later" && resultsGroup({ status: "published", url: null, publishedAt: new Date("2026-11-25T15:00:00Z"), tz: TZ }).summary === "Live since 25 Nov");
check("a neutral state is neutral", stateHue({ summary: "", state: "Defaults", warn: false }) === "zebra");
check("a live article being revised still has its results", resultsGroup({ status: "draft_review", url: "https://a.example/x", publishedAt: new Date("2026-11-25T15:00:00Z"), tz: TZ }).state === "Live");
check("a live article's chip is green, like one in place", stateHue(resultsGroup({ status: "published", url: null, publishedAt: new Date("2026-11-25T15:00:00Z"), tz: "UTC" })) === "green" && stateHue(goingGroup({ status: "published", mode: "auto", day: null, site: true, scheduled: null, sharing: false, liveUrl: "https://example.com/a/" })) === "green");

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
