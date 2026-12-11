// npm run eval:production-tabs — Production's eight pages other than the board, one screen each (2026-12-11).
// Brand's Tone & motifs too (lib/tone-view.ts). PRODUCTION_TABS_MODULE / TONE_VIEW_MODULE point it at a mutated copy
// for mutation testing.
const mod = process.env.PRODUCTION_TABS_MODULE ?? "../src/lib/production-tabs-view.ts";
const {
  readQueueState, queueHref, queueOpen, dueSoon, shootDay, shotsToFilm,
  readMonth, monthHref,
  readTasksState, tasksHref, taskAddOpen,
  readAssetsState, assetsHref,
  readSwipesState, swipesHref, swipeCounts,
  readWikiState, wikiHref,
} = await import(mod);
const { readToneState, toneHref, toneDone } = await import(process.env.TONE_VIEW_MODULE ?? "../src/lib/tone-view.ts");

let pass = 0, fail = 0;
function check(name: string, ok: boolean) {
  if (ok) pass++; else { fail++; console.log(`  ✗ ${name}`); }
}

const ID = "ckabc123xyz";
// Writer's Room / Film Queue
check("queue: bare page", JSON.stringify(readQueueState({})) === JSON.stringify({ mine: false, open: null }));
check("queue: mine=1", readQueueState({ mine: "1" }).mine === true);
check("queue: mine=yes is not mine", readQueueState({ mine: "yes" }).mine === false);
check("queue: a cuid opens", readQueueState({ open: ID }).open === ID);
check("queue: a forged open opens nothing", readQueueState({ open: "../x" }).open === null);
check("queue: capitals are not a cuid", readQueueState({ open: "CKABC123" }).open === null);
check("queue href: bare", queueHref("/production/writers-room", {}) === "/production/writers-room");
check("queue href: mine + open", queueHref("/production/film-queue", { mine: true, open: ID }) === `/production/film-queue?mine=1&open=${ID}`);
check("queue href: open only", queueHref("/production/film-queue", { open: ID }) === `/production/film-queue?open=${ID}`);
const rows = [{ id: "a1b2c3d4" }, { id: "e5f6g7h8" }];
check("queue open: the asked one", queueOpen(rows, "e5f6g7h8")?.id === "e5f6g7h8");
check("queue open: moved on → the first", queueOpen(rows, "zzzzzzzz")?.id === "a1b2c3d4");
check("queue open: none asked → the first", queueOpen(rows, null)?.id === "a1b2c3d4");
check("queue open: empty → nothing", queueOpen([], ID) === null);
const now = Date.UTC(2026, 11, 11);
check("due soon: 4 days", dueSoon(new Date(now + 4 * 86400000), now) === true);
check("due soon: 6 days is not", dueSoon(new Date(now + 6 * 86400000), now) === false);
check("due soon: exactly 5 days is not", dueSoon(new Date(now + 5 * 86400000), now) === false);
check("due soon: overdue is", dueSoon(new Date(now - 86400000), now) === true);
check("due soon: no date never", dueSoon(null, now) === false);
check("shoot day: ISO day", shootDay(new Date("2026-12-14T15:00:00Z")) === "2026-12-14");
check("shoot day: none", shootDay(null) === "Unscheduled");
check("shots: none filmed", shotsToFilm([{ url: null, uploadKey: null }, { url: null, uploadKey: null }]) === 2);
check("shots: a url films it", shotsToFilm([{ url: "https://x", uploadKey: null }, { url: null, uploadKey: null }]) === 1);
check("shots: an upload films it", shotsToFilm([{ url: null, uploadKey: "k" }]) === 0);
check("shots: empty string is not filmed", shotsToFilm([{ url: "", uploadKey: "" }]) === 1);

// Calendar
const today = new Date(2026, 11, 11);
check("month: bare = this month", JSON.stringify(readMonth({}, today)) === JSON.stringify({ y: 2026, m: 11 }));
check("month: asked", JSON.stringify(readMonth({ y: "2027", m: "0" }, today)) === JSON.stringify({ y: 2027, m: 0 }));
check("month: m=12 is not a month", JSON.stringify(readMonth({ y: "2027", m: "12" }, today)) === JSON.stringify({ y: 2026, m: 11 }));
check("month: garbage no longer throws", JSON.stringify(readMonth({ y: "abc", m: "x" }, today)) === JSON.stringify({ y: 2026, m: 11 }));
check("month: a fraction is not a month", JSON.stringify(readMonth({ y: "2026", m: "1.5" }, today)) === JSON.stringify({ y: 2026, m: 11 }));
check("month: year out of range", JSON.stringify(readMonth({ y: "1800", m: "3" }, today)) === JSON.stringify({ y: 2026, m: 11 }));
check("month: m alone → this year", JSON.stringify(readMonth({ m: "3" }, today)) === JSON.stringify({ y: 2026, m: 3 }));
check("month: m=0 alone is January", JSON.stringify(readMonth({ m: "0" }, today)) === JSON.stringify({ y: 2026, m: 0 }));
check("month href: next across the year", monthHref(2026, 11, 1) === "/production/calendar?y=2027&m=0");
check("month href: previous across the year", monthHref(2027, 0, -1) === "/production/calendar?y=2026&m=11");
check("month href: plain next", monthHref(2026, 4, 1) === "/production/calendar?y=2026&m=5");

// Tasks
check("tasks: add only on 1", readTasksState({ add: "0" }).add === false && readTasksState({ add: "yes" }).add === false);
check("tasks: bare", JSON.stringify(readTasksState({})) === JSON.stringify({ mine: false, add: false }));
check("tasks: add + mine", JSON.stringify(readTasksState({ add: "1", mine: "1" })) === JSON.stringify({ mine: true, add: true }));
check("tasks href: bare", tasksHref({}) === "/production/tasks");
check("tasks href: mine", tasksHref({ mine: true }) === "/production/tasks?mine=1");
check("tasks href: add keeps mine", tasksHref({ mine: true, add: true }) === "/production/tasks?mine=1&add=1");
check("task add: asked", taskAddOpen(true, true, 5) === true);
check("task add: an empty board", taskAddOpen(true, false, 0) === true);
check("task add: closed otherwise", taskAddOpen(true, false, 3) === false);
check("task add: never for a viewer", taskAddOpen(false, true, 0) === false);

// Assets
check("assets: bare", JSON.stringify(readAssetsState({})) === JSON.stringify({ q: "", favs: false, channelId: null, add: false }));
check("assets: q trimmed", readAssetsState({ q: "  city  " }).q === "city");
check("assets: q capped at 120", readAssetsState({ q: "x".repeat(300) }).q.length === 120);
check("assets: favs", readAssetsState({ favs: "1" }).favs === true);
check("assets: a forged channel filters nothing", readAssetsState({ channelId: "'; drop" }).channelId === null);
check("assets: a channel cuid", readAssetsState({ channelId: ID }).channelId === ID);
check("assets href: bare", assetsHref({}) === "/production/assets");
check("assets href: all four", assetsHref({ q: "sky line", favs: true, channelId: ID, add: true }) === `/production/assets?q=sky%20line&favs=1&channelId=${ID}&add=1`);

// Swipes
check("swipes: bare = all", readSwipesState({}).kind === "all");
check("swipes: a kind", readSwipesState({ kind: "set" }).kind === "set");
check("swipes: an unknown kind = all", readSwipesState({ kind: "poster" }).kind === "all");
check("swipes: add", readSwipesState({ add: "1" }).add === true);
check("swipes href: all is bare", swipesHref({ kind: "all" }) === "/production/swipes");
check("swipes href: kind + add", swipesHref({ kind: "landing", add: true }) === "/production/swipes?kind=landing&add=1");
const sc = swipeCounts([{ kind: "thumbnail" }, { kind: "thumbnail" }, { kind: "set" }, { kind: "odd" }]);
check("swipe counts: all counts every row", sc.all === 4);
check("swipe counts: per kind", sc.thumbnail === 2 && sc.set === 1 && sc.landing === 0);
check("swipe counts: a row of kind 'all' doesn't double", swipeCounts([{ kind: "all" }]).all === 1);
check("swipe counts: no kind counts in All only", JSON.stringify(swipeCounts([{ kind: null }, { kind: "set" }])) === JSON.stringify({ all: 2, thumbnail: 0, set: 1, landing: 0 }));

// Wiki
check("wiki: bare", readWikiState({}).channelId === null);
check("wiki: a channel", readWikiState({ channelId: ID }).channelId === ID);
check("wiki: forged", readWikiState({ channelId: "a b" }).channelId === null);
check("wiki href: bare", wikiHref(null) === "/production/wiki");
check("wiki href: channel", wikiHref(ID) === `/production/wiki?channelId=${ID}`);

// Tone & motifs
check("tone: bare = The 7 Motifs", JSON.stringify(readToneState({})) === JSON.stringify({ show: "motifs", open: null }));
check("tone: a section", readToneState({ show: "kit" }).show === "kit");
check("tone: an unknown section = motifs", readToneState({ show: "admin" }).show === "motifs");
check("tone: a motif key opens", readToneState({ open: "succinct" }).open === "succinct");
check("tone: a forged open opens nothing", readToneState({ open: "x\"><script>" }).open === null && readToneState({ open: "AB" }).open === null);
check("tone href: motifs is the bare page", toneHref({ show: "motifs" }) === "/blog/brand");
check("tone href: a section", toneHref({ show: "networks" }) === "/blog/brand?show=networks");
check("tone href: a motif opened", toneHref({ show: "motifs", open: "social" }) === "/blog/brand?open=social");
check("tone href: open only in The 7 Motifs", toneHref({ show: "kit", open: "social" }) === "/blog/brand?show=kit");
check("tone done: section and message", toneDone("defaults", "ok", "Default saved.") === "/blog/brand?show=defaults&ok=Default%20saved.");
check("tone done: motif kept, & before the message", toneDone("motifs", "err", "Nothing was saved", "sincere") === "/blog/brand?open=sincere&err=Nothing%20was%20saved");
check("tone done: bare page takes ?", toneDone("motifs", "ok", "x") === "/blog/brand?ok=x");

console.log(`production-tabs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
