// Research's and Ideas' remaining tabs (2026-12-11, the owner's "start with 1. Research and Ideas remaining tabs …
// all the way through without needing intervention from me").
//
//   npx tsx scripts/research-tabs-eval.mts        (npm run eval:research-tabs)
//
// Pure functions from src/lib/research-tabs-view.ts: Intel (the address, the filters folding, which list a search
// shows, what an empty search offers, the sentence), Bookmarks (chips, the address, counts, the opened bookmark's
// controls), Topics (chips, the address, where a Topic form comes back to — which brand-hub's topicBack honours —,
// the add form, the opened Topic's controls, the sentence), Keywords (the address, where an action comes back to,
// the search and chips, the ONE filled button, More's entries, the sentence) and Experts (chips, the address, the add
// form, the answers' colour, the sentence). A redesign moves functions; it adds and removes none. Exit 1 on any
// failure. Made-up data only.

// RESEARCH_TABS_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/research-tabs-view") = await import(process.env.RESEARCH_TABS_MODULE ?? "../src/lib/research-tabs-view");
const {
  pickOpen, openOrFirst, withMessage,
  readIntelState, intelHref, intelFiltersOpen, intelShow, intelOffer, intelSentence,
  BOOKMARK_CHIPS, readBookmarksState, bookmarksHref, bookmarkCounts, bookmarkShown, bookmarkParts,
  TOPIC_CHIPS, readTopicsState, topicsHref, topicsReturn, topicChips, topicAddOpen, topicParts, topicsSentence,
  readKeywordsState, keywordsHref, keywordsReturn, keywordRowDone, keywordMessageRow, keywordMatches, keywordsPrimary, keywordsMenu, keywordAddOpen, keywordsSentence,
  readExpertsState, expertsHref, expertAddOpen, answeredHue, expertsSentence,
} = V;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got !== undefined ? ` — got ${JSON.stringify(got)}` : ""}`);
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const ID = "cabcdefghijklmnopqrstuv1";
const ID2 = "czyxwvutsrqponmlkjihgfe2";

// ─── shared ────────────────────────────────────────────────────────────────
check("pickOpen finds the asked row", pickOpen([{ id: ID }, { id: ID2 }], ID2)?.id === ID2);
check("pickOpen: a row not on the list opens nothing", pickOpen([{ id: ID }], ID2) === null);
check("pickOpen: nothing asked, nothing open", pickOpen([{ id: ID }], null) === null);
check("openOrFirst opens the asked row", openOrFirst([{ id: ID }, { id: ID2 }], ID2)?.id === ID2);
check("openOrFirst: nothing asked → the first", openOrFirst([{ id: ID }, { id: ID2 }], null)?.id === ID);
check("openOrFirst: an id gone → the first", openOrFirst([{ id: ID }], ID2)?.id === ID);
check("openOrFirst: an empty list opens nothing", openOrFirst([], ID) === null);
check("withMessage starts a query", withMessage("/ideas/topics", "ok", "Saved.") === "/ideas/topics?ok=Saved.");
check("withMessage joins a query", withMessage("/ideas/topics?open=x", "err", "No & no") === "/ideas/topics?open=x&err=No%20%26%20no");

// ─── Intel ─────────────────────────────────────────────────────────────────
const blank = readIntelState({});
check("Intel: a bare address is a blank search", same(blank, { q: "", subsMin: undefined, subsMax: undefined, format: "", language: "", show: null }), blank);
const full = readIntelState({ q: "  ai tools  ", subsMin: "1000", subsMax: "50000.7", format: "short", language: " en ", show: "channels" });
check("Intel reads the query trimmed", full.q === "ai tools");
check("Intel reads whole subscriber bounds", full.subsMin === 1000 && full.subsMax === 50000, full);
check("Intel reads the format and language", full.format === "short" && full.language === "en");
check("Intel reads the list asked for", full.show === "channels");
check("Intel: a negative or junk bound is no bound", readIntelState({ subsMin: "-5", subsMax: "lots" }).subsMin === undefined && readIntelState({ subsMax: "lots" }).subsMax === undefined);
check("Intel: an unknown format is both", readIntelState({ format: "vertical" }).format === "");
check("Intel: an unknown list is none", readIntelState({ show: "playlists" }).show === null);
check("Intel: zero subscribers is a bound", readIntelState({ subsMin: "0" }).subsMin === 0);
check("Intel's bare address", intelHref({}) === "/intel");
check("Intel's address keeps every filter", intelHref(full) === "/intel?q=ai+tools&subsMin=1000&subsMax=50000&format=short&language=en&show=channels", intelHref(full));
check("Intel's address round-trips", same(readIntelState(Object.fromEntries(new URLSearchParams(intelHref(full).split("?")[1]))), full));
check("filters fold when none is set", intelFiltersOpen(blank) === false);
check("filters open for a subscriber bound", intelFiltersOpen({ ...blank, subsMin: 0 }) === true);
check("filters open for a maximum", intelFiltersOpen({ ...blank, subsMax: 10 }) === true);
check("filters open for a format", intelFiltersOpen({ ...blank, format: "long" }) === true);
check("filters open for a language", intelFiltersOpen({ ...blank, language: "de" }) === true);
check("a query alone keeps filters folded", intelFiltersOpen({ ...blank, q: "x" }) === false);
check("a search shows the list asked for", intelShow("channels", 9, 2) === "channels");
check("a search shows videos first", intelShow(null, 3, 5) === "videos");
check("no videos → channels", intelShow(null, 0, 5) === "channels");
check("nothing → videos", intelShow(null, 0, 0) === "videos");
check("a query naming channels leads with them", intelShow(null, 9, 0, true) === "channels");
check("…but a list asked for wins", intelShow("videos", 9, 0, true) === "videos");
check("a hit offers nothing", intelOffer("ai", 1) === null);
check("an empty box offers nothing", intelOffer("  ", 0) === null);
check("a missed @handle offers to index it", intelOffer(" @someone", 0) === "handle");
check("a missed phrase offers a YouTube search", intelOffer("cooking", 0) === "search");
check("Intel's sentence counts", intelSentence(1, 1) === "1 channel and 1 video indexed in this workspace. Outliers, upload cadence, filters.", intelSentence(1, 1));
check("Intel's sentence plural", intelSentence(9, 120).startsWith("9 channels and 120 videos"));
check("an empty index says how to fill it", intelSentence(0, 0).startsWith("Nothing indexed yet"));

// ─── Bookmarks ─────────────────────────────────────────────────────────────
check("Bookmarks has three chips", same(BOOKMARK_CHIPS.map(([k]) => k), ["all", "videos", "channels"]));
check("Bookmarks: a bare address is all, none open", same(readBookmarksState({}), { only: "all", open: null }));
check("Bookmarks reads a chip and an id", same(readBookmarksState({ only: "videos", open: ID }), { only: "videos", open: ID }));
check("Bookmarks: junk chip and id are dropped", same(readBookmarksState({ only: "x", open: "../etc" }), { only: "all", open: null }));
check("Bookmarks' bare address", bookmarksHref({}) === "/intel/bookmarks" && bookmarksHref({ only: "all" }) === "/intel/bookmarks");
check("Bookmarks' address", bookmarksHref({ only: "channels", open: ID }) === `/intel/bookmarks?only=channels&open=${ID}`);
check("bookmark counts", same(bookmarkCounts(["video", "channel", "video"]), { all: 3, videos: 2, channels: 1 }));
check("no bookmarks, no counts", same(bookmarkCounts([]), { all: 0, videos: 0, channels: 0 }));
check("All shows both", bookmarkShown("video", "all") && bookmarkShown("channel", "all"));
check("Videos shows videos only", bookmarkShown("video", "videos") && !bookmarkShown("channel", "videos"));
check("Channels shows channels only", bookmarkShown("channel", "channels") && !bookmarkShown("video", "channels"));
check("an editor's video: open, idea, remove", same(bookmarkParts("video", true), ["open", "idea", "remove"]));
check("a viewer's video: open, remove", same(bookmarkParts("video", false), ["open", "remove"]));
check("a channel: open, notes, remove — for anyone", same(bookmarkParts("channel", false), ["open", "notes", "remove"]) && same(bookmarkParts("channel", true), ["open", "notes", "remove"]));

// ─── Topics ────────────────────────────────────────────────────────────────
check("Topics has three chips", same(TOPIC_CHIPS.map(([k]) => k), ["active", "suggested", "archived"]));
check("Topics: a bare address is Active", same(readTopicsState({}), { only: "active", open: null, add: false }));
check("Topics reads everything", same(readTopicsState({ only: "archived", open: ID, add: "1" }), { only: "archived", open: ID, add: true }));
check("Topics: junk is dropped", same(readTopicsState({ only: "all", open: "x", add: "yes" }), { only: "active", open: null, add: false }));
check("Topics' bare address", topicsHref({}) === "/ideas/topics" && topicsHref({ only: "active" }) === "/ideas/topics");
check("Topics' address", topicsHref({ only: "suggested", open: ID, add: true }) === `/ideas/topics?only=suggested&open=${ID}&add=1`);
check("a Topic form comes back to its chip and Topic", topicsReturn(`/ideas/topics?only=archived&open=${ID}`) === `/ideas/topics?only=archived&open=${ID}`);
check("…without the add form or messages", topicsReturn(`/ideas/topics?add=1&ok=Saved&open=${ID}`) === `/ideas/topics?open=${ID}`);
check("…the bare tab", topicsReturn("/ideas/topics") === "/ideas/topics");
check("…junk dropped", topicsReturn("/ideas/topics?open=../../x&only=evil") === "/ideas/topics");
check("another page is not this tab's", topicsReturn("/ideas") === null && topicsReturn("/ideas/topics/abc") === null && topicsReturn("https://x.test/ideas/topics") === null);
check("an editor sees Suggested", same(topicChips(true), ["active", "suggested", "archived"]));
check("a viewer does not", same(topicChips(false), ["active", "archived"]));
check("the add form opens when asked", topicAddOpen(true, true, 5) === true);
check("…by itself with no Topic", topicAddOpen(true, false, 0) === true);
check("…not otherwise", topicAddOpen(true, false, 3) === false);
check("…never for a viewer", topicAddOpen(false, true, 0) === false);
check("an admin's active Topic: everything", same(topicParts({ editor: true, admin: true, archived: false, others: 2 }), ["page", "discover", "edit", "archive", "merge", "delete"]));
check("an archived Topic is not discovered for", same(topicParts({ editor: true, admin: true, archived: true, others: 2 }), ["page", "edit", "archive", "merge", "delete"]));
check("the only Topic can't merge", same(topicParts({ editor: true, admin: true, archived: false, others: 0 }), ["page", "discover", "edit", "archive", "delete"]));
check("an editor can't merge or delete", same(topicParts({ editor: true, admin: false, archived: false, others: 3 }), ["page", "discover", "edit", "archive"]));
check("a viewer opens the page only", same(topicParts({ editor: false, admin: false, archived: false, others: 3 }), ["page"]));
check("Topics' sentence with none", topicsSentence(0, 0).startsWith("The themes this company publishes about."));
check("Topics' sentence with quiet ones", topicsSentence(3, 1) === "3 active Topics; 1 has no ideas yet — Discover fills it.", topicsSentence(3, 1));
check("…plural", topicsSentence(1, 2) === "1 active Topic; 2 have no ideas yet — Discover fills them.", topicsSentence(1, 2));
check("Topics' sentence when all have ideas", topicsSentence(4, 0) === "4 active Topics, each with ideas in the pipeline.");

// ─── Keywords ──────────────────────────────────────────────────────────────
check("Keywords: a bare address", same(readKeywordsState({}), { q: "", only: "all", edit: null, all: null, add: false }));
check("Keywords reads everything", same(readKeywordsState({ q: " donor ", only: "paused", edit: ID, all: "fundraising", add: "1" }), { q: "donor", only: "paused", edit: ID, all: "fundraising", add: true }));
check("Keywords: junk dropped", same(readKeywordsState({ only: "hot", edit: "x", add: "y" }), { q: "", only: "all", edit: null, all: null, add: false }));
check("Keywords' bare address", keywordsHref({}) === "/blog/keywords");
check("Keywords' address and hash", keywordsHref({ q: "a b", only: "unclassified", all: "c", edit: ID }, `kw-${ID}`) === `/blog/keywords?q=a+b&only=unclassified&all=c&edit=${ID}#kw-${ID}`);
check("an action comes back to the same search", keywordsReturn(`/blog/keywords?q=gift&only=paused&all=Giving&edit=${ID}&add=1&ok=x#kw-1`) === "/blog/keywords?q=gift&only=paused&all=Giving", keywordsReturn(`/blog/keywords?q=gift&only=paused&all=Giving&edit=${ID}&add=1&ok=x#kw-1`));
check("…a row's #anchor never joins the search", keywordsReturn("/blog/keywords?q=gift#kw-1") === "/blog/keywords?q=gift");
check("…another page comes back to the bare page", keywordsReturn("/ideas?q=1") === "/blog/keywords" && keywordsReturn("https://evil.test/blog/keywords") === "/blog/keywords");
const rowDone = keywordRowDone("/blog/keywords?q=gift&at=old&asked=1&ok=x#kw-old", "err", "No & no", "k1", true);
check("a press on a keyword comes back to its row, the message with it", rowDone === "/blog/keywords?q=gift&err=No%20%26%20no&at=k1&asked=1#kw-k1", rowDone);
check("…the questions unfold only when they were the press", keywordRowDone(null, "ok", "Saved.", "k1") === "/blog/keywords?ok=Saved.&at=k1#kw-k1");
check("…another page's address is not followed", keywordRowDone("https://evil.test/x", "ok", "a", "k1").startsWith("/blog/keywords?ok=a&at=k1"));
check("the message goes on the row that is drawn, else to the head", keywordMessageRow("k1", ["k0", "k1"]) === "k1" && keywordMessageRow("k9", ["k0"]) === null && keywordMessageRow(undefined, ["k0"]) === null);
check("…nothing given, the bare page", keywordsReturn(null) === "/blog/keywords" && keywordsReturn("") === "/blog/keywords");
const kw = (p: Partial<{ phrase: string; intent: string | null; cluster: string | null; status: string }>) => ({ phrase: "donor retention", intent: "commercial", cluster: "Giving", status: "active", ...p });
check("the search finds a part of the phrase, any case", keywordMatches(kw({}), { q: "RETEN", only: "all" }));
check("the search misses", !keywordMatches(kw({}), { q: "grant", only: "all" }));
check("Not classified: no intent", keywordMatches(kw({ intent: null }), { q: "", only: "unclassified" }));
check("Not classified: no cluster", keywordMatches(kw({ cluster: null }), { q: "", only: "unclassified" }));
check("Not classified: a classified one is not", !keywordMatches(kw({}), { q: "", only: "unclassified" }));
check("Paused shows paused", keywordMatches(kw({ status: "paused" }), { q: "", only: "paused" }) && !keywordMatches(kw({}), { q: "", only: "paused" }));
check("search and chip together", !keywordMatches(kw({ status: "paused" }), { q: "grant", only: "paused" }));
check("an empty list: Discover is the filled button", keywordsPrimary({ editor: true, total: 0, unclassified: 0 }) === "discover");
check("none classified: Classify", keywordsPrimary({ editor: true, total: 4, unclassified: 4 }) === "classify");
check("some classified: Add", keywordsPrimary({ editor: true, total: 4, unclassified: 1 }) === "add");
check("a viewer has no filled button", keywordsPrimary({ editor: false, total: 0, unclassified: 0 }) === null);
check("More with a provider and some unclassified", same(keywordsMenu({ editor: true, provider: true, total: 5, unclassified: 2 }), ["discover", "classify", "refresh", "export", "import"]));
check("More when Classify is the filled button", same(keywordsMenu({ editor: true, provider: false, total: 5, unclassified: 5 }), ["discover", "export", "import"]));
check("More on an empty list never repeats Discover or offers a refresh", same(keywordsMenu({ editor: true, provider: true, total: 0, unclassified: 0 }), ["export", "import"]));
check("More when all are classified", same(keywordsMenu({ editor: true, provider: true, total: 5, unclassified: 0 }), ["discover", "refresh", "export", "import"]));
check("a viewer's More downloads only", same(keywordsMenu({ editor: false, provider: true, total: 5, unclassified: 2 }), ["export"]));
check("the add row opens when asked", keywordAddOpen(true, true) === true && keywordAddOpen(true, false) === false && keywordAddOpen(false, true) === false);
check("Keywords' sentence", keywordsSentence(12, 3, 2) === "12 keywords in 3 clusters; 2 not classified yet.", keywordsSentence(12, 3, 2));
check("…one keyword, no cluster", keywordsSentence(1, 0, 0) === "1 keyword.", keywordsSentence(1, 0, 0));
check("…none", keywordsSentence(0, 0, 0) === "Keywords decide which ideas get written first.");

// ─── Experts ───────────────────────────────────────────────────────────────
check("Experts: a bare address", same(readExpertsState({}), { only: "experts", add: false }));
check("Experts reads personas and add", same(readExpertsState({ only: "personas", add: "1" }), { only: "personas", add: true }));
check("Experts: junk dropped", same(readExpertsState({ only: "x", add: "2" }), { only: "experts", add: false }));
check("Experts' addresses", expertsHref({}) === "/blog/experts" && expertsHref({ only: "personas", add: true }) === "/blog/experts?only=personas&add=1");
check("the expert form opens when asked", expertAddOpen(true, true, 4) === true);
check("…by itself with nobody", expertAddOpen(true, false, 0) === true);
check("…not otherwise", expertAddOpen(true, false, 2) === false);
check("…never for a viewer", expertAddOpen(false, true, 0) === false);
check("all answered is green", answeredHue(7, 7) === "green");
check("some answered is amber", answeredHue(3, 7) === "amber");
check("none answered is rose", answeredHue(0, 7) === "rose");
check("Experts' sentence with nobody", expertsSentence(0, 0).startsWith("Real people whose knowledge"));
check("Experts' sentence", expertsSentence(2, 1) === "2 experts a draft can speak as, and 1 audience persona (they describe readers and never speak).", expertsSentence(2, 1));
check("Experts' sentence: none says no", expertsSentence(11, 0) === "11 experts a draft can speak as, and no audience personas (they describe readers and never speak).", expertsSentence(11, 0));

console.log(`\nresearch tabs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
