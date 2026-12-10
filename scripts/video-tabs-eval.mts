// Video's tabs (2026-12-10, the owner's "Mock up the Video tabs and keep going", after the "Video's tabs" mock-ups).
//
//   npx tsx scripts/video-tabs-eval.mts        (npm run eval:video-tabs)
//
// Pure functions from src/lib/video-tabs-view.ts: the Scripts tab (status names, chips, address, sentence, foot, empty
// lines), the builder (how far it is done — the old sidebar's rule —, the step on screen, the one filled button, the
// sentence, the neighbours), Thumbnails (mode, address, tile line, sentence), Renders (address, chips, sentence, and
// each row's controls against the OLD row's conditions) and Production (next stage, each card's controls against the
// OLD card's, sentence, the quick-add's fold). A redesign moves functions; it adds and removes none. Exit 1 on any
// failure. Made-up data; no customer data.

// VIDEO_TABS_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/video-tabs-view") = await import(process.env.VIDEO_TABS_VIEW_MODULE ?? "../src/lib/video-tabs-view");
const {
  statusName, statusHue, readScriptsQuery, scriptsHref, statusChips, shownStatus, scriptsSentence, scriptsFoot, scriptsEmpty,
  BUILDER_STEPS, completedThrough, builderStep, builderPrimary, builderSentence, builderNeighbours,
  thumbMode, thumbHref, tileLine, thumbSentence,
  renderLabel, readRendersQuery, rendersHref, renderChips, rendersSentence, renderControls,
  PRODUCTION_STAGES, nextStage, cardControls, boardSentence, addOpen,
} = V;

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

// ── Scripts: statuses ────────────────────────────────────────────────────────────────────────────────────────────
check("draft reads In draft, ready Ready, published Published", statusName("draft") === "In draft" && statusName("ready") === "Ready" && statusName("published") === "Published");
check("another status reads as itself, capitalised, underscores as spaces", statusName("on_hold") === "On hold" && statusName("archived") === "Archived", statusName("on_hold"));
check("an empty status says so", statusName("") === "No status" && statusName("  ") === "No status");
check("draft amber, ready green, published blue, others indigo", statusHue("draft") === "amber" && statusHue("ready") === "green" && statusHue("published") === "blue" && statusHue("archived") === "indigo");

// ── Scripts: the address ─────────────────────────────────────────────────────────────────────────────────────────
check("an empty address is every script, newest edit first", same(readScriptsQuery({}), { q: "", only: "all", order: "edited" }), readScriptsQuery({}));
check("q, only and order are read", same(readScriptsQuery({ q: " demo ", only: "Ready", order: "title" }), { q: "demo", only: "ready", order: "title" }), readScriptsQuery({ q: " demo ", only: "Ready", order: "title" }));
check("an odd order is the default", readScriptsQuery({ order: "views" }).order === "edited");
check("an only that isn't a word is all", readScriptsQuery({ only: "dr aft" }).only === "all" && readScriptsQuery({ only: "<x>" }).only === "all" && readScriptsQuery({ only: "9a" }).only === "all");
check("a long search is cut to 120 characters", readScriptsQuery({ q: "x".repeat(300) }).q.length === 120);
check("a repeated field takes its first", readScriptsQuery({ q: ["one", "two"] }).q === "one");
check("the defaults are left out of the address", scriptsHref("c1", { q: "", only: "all", order: "edited" }) === "/channels/c1/scripts", scriptsHref("c1", { q: "", only: "all", order: "edited" }));
check("a view's address carries what differs", scriptsHref("c1", { q: "a b", only: "ready", order: "title" }) === "/channels/c1/scripts?q=a+b&only=ready&order=title", scriptsHref("c1", { q: "a b", only: "ready", order: "title" }));

// ── Scripts: chips, sentence, foot, empty ────────────────────────────────────────────────────────────────────────
const counts = { ready: 3, published: 1, draft: 4, archived: 2, on_hold: 1, gone: 0 };
const ch = statusChips(counts, "all");
check("All first, then draft, ready, published, then the rest by name; a zero is left out",
  same(ch.map((c) => c.key), ["all", "draft", "ready", "published", "archived", "on_hold"]), ch.map((c) => c.key));
check("All counts every script", ch[0].n === 11 && ch[0].label === "All", ch[0]);
check("each chip says its status in words and its count", same(ch[1], { key: "draft", label: "In draft", n: 4, on: false }), ch[1]);
check("All is lit with no status", ch[0].on && ch.filter((c) => c.on).length === 1);
check("a status the channel has is lit alone", statusChips(counts, "ready").filter((c) => c.on).map((c) => c.key).join() === "ready");
check("a stale status lights All", statusChips(counts, "gone").filter((c) => c.on).map((c) => c.key).join() === "all" && statusChips(counts, "nope")[0].on);
check("a channel with no scripts has All at 0", same(statusChips({}, "all"), [{ key: "all", label: "All", n: 0, on: true }]));
check("the list narrows only to a status the channel has", shownStatus(counts, "ready") === "ready" && shownStatus(counts, "gone") === null && shownStatus(counts, "all") === null && shownStatus(counts, "nope") === null);
check("the sentence counts each status in the chips' order",
  scriptsSentence("Northwind Studio", { draft: 4, ready: 3, published: 2 }) === "Northwind Studio has 9 scripts: 4 in draft, 3 ready, 2 published.", scriptsSentence("Northwind Studio", { draft: 4, ready: 3, published: 2 }));
check("one script is a script", scriptsSentence("Harbour Lab", { draft: 1 }) === "Harbour Lab has 1 script: 1 in draft.");
check("none yet", scriptsSentence("Harbour Lab", {}) === "Harbour Lab has no scripts yet." && scriptsSentence("Harbour Lab", { draft: 0 }) === "Harbour Lab has no scripts yet.");
check("the foot says nothing when everything is listed", scriptsFoot(12, 12, false) === null && scriptsFoot(50, 50, true) === null);
check("the foot says the newest 50 of more, and that a search finds any", scriptsFoot(50, 80, false) === "The newest 50 of 80 are listed; a search finds any of them.", scriptsFoot(50, 80, false));
check("searching, it says how many match", scriptsFoot(50, 61, true) === "The newest 50 of the 61 that match are listed.");
check("an empty search names the words", scriptsEmpty("demo", null, 9) === "No script of this channel has “demo” in its title.");
check("an empty status names the status", scriptsEmpty("", "ready", 9) === "No script is ready.");
check("a channel with none says so", scriptsEmpty("", null, 0) === "No scripts in this channel yet." && scriptsEmpty("", null, 3) === "No script in this group.");

// ── The builder ──────────────────────────────────────────────────────────────────────────────────────────────────
const none = { researchItems: 0, framed: false, title: false, thumbnail: false, hook: false, payoffs: 0, sections: 0, body: false };
check("ten steps in the old order", BUILDER_STEPS.length === 10 && BUILDER_STEPS[0] === "Research" && BUILDER_STEPS[6] === "Draft" && BUILDER_STEPS[9] === "Publish");
check("nothing in place: no step done", completedThrough(none) === 0);
check("each fact marks its own step", [
  completedThrough({ ...none, researchItems: 2 }), completedThrough({ ...none, framed: true }), completedThrough({ ...none, title: true }),
  completedThrough({ ...none, thumbnail: true }), completedThrough({ ...none, hook: true }), completedThrough({ ...none, payoffs: 3 }),
  completedThrough({ ...none, sections: 1 }), completedThrough({ ...none, body: true }),
].join() === "1,2,3,4,5,6,7,8");
check("the furthest fact wins, as the old sidebar counted", completedThrough({ ...none, researchItems: 1, hook: true }) === 5 && completedThrough({ ...none, body: true, researchItems: 1 }) === 8);
check("no fact reaches Export or Publish", completedThrough({ researchItems: 1, framed: true, title: true, thumbnail: true, hook: true, payoffs: 1, sections: 1, body: true }) === 8);
check("the stored step is kept within 1 to 10", builderStep(3) === 3 && builderStep(0) === 1 && builderStep(11) === 10 && builderStep("7") === 7 && builderStep(undefined) === 1 && builderStep("x") === 1 && builderStep(2.6) === 3);
check("a step not done keeps its own filled button", builderPrimary(3, 2) === "step" && builderPrimary(1, 0) === "step");
check("a done step hands it to Next", builderPrimary(3, 3) === "next" && builderPrimary(2, 5) === "next");
check("Export has no one action: Next is filled there", builderPrimary(9, 0) === "next" && builderPrimary(9, 8) === "next");
check("the last step keeps its own: there is no Next", builderPrimary(10, 8) === "step" && builderPrimary(10, 10) === "step");
check("the sentence names the step and what is done", builderSentence(3, 2) === "Step 3 of 10, Title. Research and Frame are done.", builderSentence(3, 2));
check("one done step is", builderSentence(2, 1) === "Step 2 of 10, Frame. Research is done.");
check("three done read as a list", builderSentence(4, 3) === "Step 4 of 10, Thumbnail. Research, Frame and Title are done.", builderSentence(4, 3));
check("nothing done yet", builderSentence(1, 0) === "Step 1 of 10, Research. No step is done yet.");
check("the neighbours are named", same(builderNeighbours(3), { prev: { n: 2, label: "Frame" }, next: { n: 4, label: "Next: Thumbnail" } }), builderNeighbours(3));
check("the first step has no Back, the last no Next", builderNeighbours(1).prev === null && builderNeighbours(1).next?.n === 2 && builderNeighbours(10).next === null && builderNeighbours(10).prev?.label === "Export");

// ── Thumbnails ───────────────────────────────────────────────────────────────────────────────────────────────────
check("clone only when asked; anything else is four ideas", thumbMode("clone") === "clone" && thumbMode(undefined) === "brainstorm" && thumbMode("brainstorm") === "brainstorm" && thumbMode("CLONE") === "brainstorm" && thumbMode(["clone"]) === "clone");
check("the modes' addresses are the old ones", thumbHref("clone") === "/thumbnails?mode=clone" && thumbHref("brainstorm") === "/thumbnails");
check("a tile says how it was made, and rendered when drawn", tileLine("brainstorm", true) === "Four ideas · rendered" && tileLine("clone", false) === "Copied style" && tileLine("remix", false) === "Remix");
check("the sentence counts what was made and names the channel in use", thumbSentence(8, "Northwind Studio", false) === "8 made in this workspace. New ones are made for Northwind Studio, the channel in use.");
check("at the 12 shown it says the newest", thumbSentence(12, "Northwind Studio", true).startsWith("The newest 12 made in this workspace."));
check("none made yet", thumbSentence(0, "Harbour Lab", false) === "None made yet. New ones are made for Harbour Lab, the channel in use.");

// ── Renders ──────────────────────────────────────────────────────────────────────────────────────────────────────
check("statuses in words", renderLabel("queued") === "Waiting" && renderLabel("rendering") === "Rendering" && renderLabel("done") === "Done" && renderLabel("failed") === "Failed" && renderLabel("stuck") === "Stuck");
check("an empty address is every render, none watched", same(readRendersQuery({}), { only: "all", watch: null }));
check("only and watch are read; odd values are dropped", same(readRendersQuery({ only: "Failed", watch: "r_1" }), { only: "failed", watch: "r_1" }) && readRendersQuery({ watch: "a b" }).watch === null && readRendersQuery({ only: "<x>" }).only === "all");
check("the address leaves out the defaults", rendersHref({ only: "all", watch: null }) === "/videos" && rendersHref({ only: "done", watch: "r1" }) === "/videos?only=done&watch=r1" && rendersHref({ watch: "r1" }) === "/videos?watch=r1");
const rc = renderChips({ done: 3, failed: 1, queued: 1, rendering: 2, extending: 1 }, "all");
check("All, then rendering, waiting, failed, done, then any other", same(rc.map((c) => c.key), ["all", "rendering", "queued", "failed", "done", "extending"]), rc.map((c) => c.key));
check("All counts them all and is lit", rc[0].n === 8 && rc[0].on);
check("a status present is lit alone; a stale one lights All", renderChips({ done: 1 }, "done").filter((c) => c.on).map((c) => c.key).join() === "done" && renderChips({ done: 1 }, "failed")[0].on);
check("the sentence counts what runs and what failed", rendersSentence({ done: 4, rendering: 1, queued: 1, failed: 1 }) === "7 renders. 1 rendering, 1 waiting to start, 1 failed.", rendersSentence({ done: 4, rendering: 1, queued: 1, failed: 1 }));
check("nothing running", rendersSentence({ done: 2 }) === "2 renders. Nothing is running." && rendersSentence({ done: 1 }) === "1 render. Nothing is running.");
check("none yet", rendersSentence({}) === "No renders yet.");
check("at 50 it says the newest 50", rendersSentence({ done: 50 }).startsWith("50 renders (the newest 50)."));

// The OLD row, control by control: Storyboard always; Retry (editor, failed); Cancel (editor, queued|rendering);
// Render now (admin, queued); Delete (admin); Topic (editor, topics); the video (done, has one).
const STATUSES = ["queued", "rendering", "done", "failed"];
for (const status of STATUSES) for (const admin of [false, true]) for (const editor of [false, true]) for (const topics of [false, true]) for (const hasVideo of [false, true]) {
  if (admin && !editor) continue; // an admin is always an editor
  const old = new Set<string>(["storyboard"]);
  if (editor && status === "failed") old.add("retry");
  if (editor && (status === "queued" || status === "rendering")) old.add("cancel");
  if (admin && status === "queued") old.add("renderNow");
  if (admin) old.add("delete");
  if (editor && topics) old.add("topic");
  if (status === "done" && hasVideo) old.add("watch");
  const got = renderControls({ status, hasVideo }, { admin, editor }, topics);
  const all = new Set<string>([got.button, ...got.menu]);
  const tag = `${status} admin=${admin} editor=${editor} topics=${topics} video=${hasVideo}`;
  check(`a render row has the old row's controls, no more, no fewer (${tag})`, same([...all].sort(), [...old].sort()), { got: [...all].sort(), old: [...old].sort() });
  check(`nothing is twice (${tag})`, got.menu.length === new Set(got.menu).size && !got.menu.includes(got.button));
}
check("a failed render's button is Try again for an editor", renderControls({ status: "failed", hasVideo: false }, { admin: false, editor: true }, false).button === "retry");
check("a viewer's failed render opens its storyboard", renderControls({ status: "failed", hasVideo: false }, { admin: false, editor: false }, false).button === "storyboard");
check("a waiting render's button is Render now for an admin, Storyboard for an editor",
  renderControls({ status: "queued", hasVideo: false }, { admin: true, editor: true }, false).button === "renderNow" && renderControls({ status: "queued", hasVideo: false }, { admin: false, editor: true }, false).button === "storyboard");
check("a finished render with a video is Watch; without one, Storyboard",
  renderControls({ status: "done", hasVideo: true }, { admin: false, editor: false }, false).button === "watch" && renderControls({ status: "done", hasVideo: false }, { admin: false, editor: false }, false).button === "storyboard");
check("Watch is never in the menu", !renderControls({ status: "done", hasVideo: true }, { admin: true, editor: true }, true).menu.includes("watch"));
check("Cancel stays in the menu, never the button", renderControls({ status: "rendering", hasVideo: false }, { admin: true, editor: true }, false).button === "storyboard" && renderControls({ status: "rendering", hasVideo: false }, { admin: true, editor: true }, false).menu.includes("cancel"));
check("the menu keeps the old row's order", same(renderControls({ status: "queued", hasVideo: false }, { admin: true, editor: true }, true).menu, ["storyboard", "cancel", "topic", "delete"]), renderControls({ status: "queued", hasVideo: false }, { admin: true, editor: true }, true).menu);

// ── Production ───────────────────────────────────────────────────────────────────────────────────────────────────
check("six stages in the old order", PRODUCTION_STAGES.map((s) => s.key).join() === "idea,research_writing,recording,editing,scheduled,published");
check("each stage's next", nextStage("idea")?.key === "research_writing" && nextStage("editing")?.key === "scheduled" && nextStage("scheduled")?.label === "Published");
check("published has no next; an unknown status has none", nextStage("published") === null && nextStage("archived") === null && nextStage("") === null);
// The OLD card: the arrow (editor, a next stage); the project link (always); Topic (editor, topics); Delete (editor).
for (const status of ["idea", "recording", "published", "odd"]) for (const editor of [false, true]) for (const topics of [false, true]) {
  const old = new Set<string>(["project"]);
  if (editor && nextStage(status)) old.add("move");
  if (editor && topics) old.add("topic");
  if (editor) old.add("delete");
  const got = cardControls({ status }, editor, topics);
  const all = new Set<string>([...(got.button ? [got.button] : []), ...got.menu]);
  check(`a card has the old card's controls (${status} editor=${editor} topics=${topics})`, same([...all].sort(), [...old].sort()), { got: [...all].sort(), old: [...old].sort() });
}
check("the move is the card's button; the menu never holds it", cardControls({ status: "idea" }, true, true).button === "move" && !cardControls({ status: "idea" }, true, true).menu.includes("move" as never));
check("the menu keeps the old card's order", same(cardControls({ status: "idea" }, true, true).menu, ["project", "topic", "delete"]));
check("the sentence counts the board and what is moving", boardSentence(["idea", "recording", "recording", "scheduled", "published"]) === "5 videos tracked from idea to published. 2 being recorded, 1 scheduled.", boardSentence(["idea", "recording", "recording", "scheduled", "published"]));
check("editing is told too", boardSentence(["editing"]) === "1 video tracked from idea to published. 1 in editing.");
check("nothing moving: the count alone", boardSentence(["idea", "published"]) === "2 videos tracked from idea to published.");
check("an empty board says so", boardSentence([]) === "Nothing is on the board yet.");
check("the quick-add opens when asked", addOpen({ add: "1" }, 4, true) && !addOpen({}, 4, true) && !addOpen({ add: "yes" }, 4, true));
check("it opens by itself on an empty board", addOpen({}, 0, true));
check("it never opens for someone who can't add", !addOpen({ add: "1" }, 4, false) && !addOpen({}, 0, false));

// ── The smaller fix: one spoken time (the outline, the editor's count and the stored length) ─────────────────────
const { spokenWords, scriptSections } = await import("../src/lib/script-outline");
const { durationSeconds, countWords } = await import("../src/lib/canvas/duration");
const body = "## Hook\nYou have seen this happen before.\n[B-ROLL: a busy street]\n(pause)\n## Payoff\nHere is why it keeps happening.";
check("headings and whole-line cues are not read aloud", spokenWords(body) === 12 && countWords(body) > 12, [spokenWords(body), countWords(body)]);
check("the stored length equals the outline's total", durationSeconds(spokenWords(body)) === Math.round(scriptSections(body).reduce((n, x) => n + x.seconds, 0)));
check("a cue inside a sentence is said", spokenWords("Look at this [pointing] now.") === 5);
check("no text, no words", spokenWords("") === 0 && spokenWords("## Only a heading") === 0);

console.log(`\nvideo tabs: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
