// Video as two screens (2026-12-09, the owner's "Build Video" after the "Video" mock-ups).
//
//   npx tsx scripts/video-eval.mts        (npm run eval:video)
//
// Pure functions from src/lib/video-view.ts: the overview's rows (their chip, line and one button), its chips and
// address, its sentence and empty lines; one script's part and fold from the address (old tabs included), and the head
// line's buttons against the OLD header's conditions — a redesign moves functions; it adds and removes none. Exit 1
// on any failure. Made-up scripts; no customer data.

// VIDEO_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/video-view") = await import(process.env.VIDEO_VIEW_MODULE ?? "../src/lib/video-view");
const {
  shortDay, mmss, workflowName, scriptHref, rowState, rowLine, rowNext, readOnly, keepRow, readStudioQuery, studioHref, chips,
  videoSentence, shownLine, emptyLine, everyScriptHref, viewFromAddress, foldFromAddress, viewHref, headButtons, settingsLine,
  wordsLine, chatSummary, versionsSummary,
} = V;
type Row = import("../src/lib/video-view").ScriptRowInput;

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

const TZ = "America/New_York";
const row = (o: Partial<Row> = {}): Row => ({
  id: "s1", title: "A made-up script", workflow: "canvas", wordCount: 0, durationSeconds: 0,
  updatedAt: new Date("2026-08-12T15:00:00Z"), channelName: "Made-up Channel", hasOutline: false, agentRunning: false, ...o,
});

// ── Dates and lengths ──────────────────────────────────────────────────────────────────────────────────────────
check("a short day is day and month", shortDay(new Date("2026-08-12T15:00:00Z"), TZ) === "12 Aug", shortDay(new Date("2026-08-12T15:00:00Z"), TZ));
check("September is Sept, June and July in full", shortDay(new Date("2026-09-03T15:00:00Z"), TZ) === "3 Sept" && shortDay(new Date("2026-06-03T15:00:00Z"), TZ) === "3 June" && shortDay(new Date("2026-07-03T15:00:00Z"), TZ) === "3 July");
check("the short day is the posting zone's, not UTC's", shortDay(new Date("2026-12-09T03:30:00Z"), TZ) === "8 Dec", shortDay(new Date("2026-12-09T03:30:00Z"), TZ));
check("33 seconds read 0:33", mmss(33) === "0:33", mmss(33));
check("754 seconds read 12:34; a minute pads its seconds", mmss(754) === "12:34" && mmss(60) === "1:00" && mmss(65) === "1:05", [mmss(754), mmss(60), mmss(65)]);
check("nothing, a negative or not a number reads 0:00", mmss(0) === "0:00" && mmss(-5) === "0:00" && mmss(Number.NaN) === "0:00");
check("half a second rounds", mmss(59.6) === "1:00" && mmss(59.4) === "0:59");

// ── The overview's rows ──────────────────────────────────────────────────────────────────────────────────────────
check("a builder script is Builder; anything else Canvas", workflowName("builder") === "Builder" && workflowName("canvas") === "Canvas" && workflowName("") === "Canvas");
check("a builder script opens its builder, a canvas script its page", scriptHref({ id: "a", workflow: "builder" }) === "/scripts/a/builder" && scriptHref({ id: "b", workflow: "canvas" }) === "/scripts/b");
check("words make it Written, green", same(rowState({ wordCount: 82, agentRunning: false }), { label: "Written", hue: "green" }), rowState({ wordCount: 82, agentRunning: false }));
check("no words: No words yet, amber", same(rowState({ wordCount: 0, agentRunning: false }), { label: "No words yet", hue: "amber" }));
check("an agent run outranks the words", same(rowState({ wordCount: 82, agentRunning: true }), { label: "Agent writing", hue: "blue" }) && rowState({ wordCount: 0, agentRunning: true }).label === "Agent writing");
check("a written row says its words, how long they read and when it changed",
  rowLine(row({ wordCount: 82, durationSeconds: 33 }), TZ, false) === "Canvas · 82 words · about 0:33 spoken · updated 12 Aug", rowLine(row({ wordCount: 82, durationSeconds: 33 }), TZ, false));
check("one word is a word; thousands are grouped", rowLine(row({ wordCount: 1, durationSeconds: 1 }), TZ, false).includes("1 word ·") && rowLine(row({ wordCount: 1234, durationSeconds: 494 }), TZ, false).includes("1,234 words · about 8:14 spoken"));
check("an empty canvas row says how its words start",
  rowLine(row(), TZ, false) === "Canvas · no words yet: run the agent on it, or answer its plan first · updated 12 Aug", rowLine(row(), TZ, false));
check("an empty row whose outline is written says so", rowLine(row({ hasOutline: true }), TZ, false).includes("outline ready: write the script from it"));
check("an empty builder row goes on with its steps, outline or not", rowLine(row({ workflow: "builder" }), TZ, false) === "Builder · no words yet: go on with its steps · updated 12 Aug" && rowLine(row({ workflow: "builder", hasOutline: true }), TZ, false).includes("go on with its steps"));
check("a row the agent is writing says so, words or not", rowLine(row({ agentRunning: true, wordCount: 82 }), TZ, false) === "Canvas · the agent is writing it · updated 12 Aug");
check("with several channels the row names its channel; with one it doesn't",
  rowLine(row(), TZ, true).startsWith("Canvas · Made-up Channel · ") && !rowLine(row(), TZ, false).includes("Made-up Channel"));
check("an editor's empty row: Write it; a written one: Open", rowNext({ wordCount: 0, agentRunning: false }, true) === "Write it" && rowNext({ wordCount: 5, agentRunning: false }, true) === "Open");
check("a viewer always opens, never writes", rowNext({ wordCount: 0, agentRunning: false }, false) === "Open");
check("while the agent writes, even an empty row opens", rowNext({ wordCount: 0, agentRunning: true }, true) === "Open");

// ── Chips and the address ────────────────────────────────────────────────────────────────────────────────────────
check("only reads empty and written; anything else is all", readOnly("empty") === "empty" && readOnly("written") === "written" && readOnly("x") === "all" && readOnly(undefined) === "all" && readOnly(["empty"]) === "all");
check("all keeps every row", keepRow("all", 0) && keepRow("all", 10));
check("No words yet keeps only empty rows", keepRow("empty", 0) && !keepRow("empty", 1));
check("Written keeps only rows with words", keepRow("written", 1) && !keepRow("written", 0));
const IDS = ["c1", "c2"];
check("the address reads its chip and a known channel", same(readStudioQuery({ only: "written", ch: "c2" }, IDS), { only: "written", ch: "c2" }));
check("a channel that isn't the workspace's is ignored", readStudioQuery({ ch: "elsewhere" }, IDS).ch === null);
check("a repeated field takes its first", same(readStudioQuery({ only: ["empty", "written"], ch: ["c1", "c2"] }, IDS), { only: "empty", ch: "c1" }));
check("an empty address is All and every channel", same(readStudioQuery({}, IDS), { only: "all", ch: null }));
check("the overview's plain address is /studio", studioHref({}) === "/studio" && studioHref({ only: "all", ch: null }) === "/studio");
check("a chip and a channel go in the address", studioHref({ only: "empty", ch: "c1" }) === "/studio?only=empty&ch=c1" && studioHref({ only: "written" }) === "/studio?only=written");
check("the address round-trips", same(readStudioQuery(Object.fromEntries(new URL(studioHref({ only: "written", ch: "c1" }), "http://x").searchParams), IDS), { only: "written", ch: "c1" }));
const cs = chips({ empty: 4, written: 1 }, "empty");
check("three chips: All, No words yet, Written", same(cs.map((c) => c.label), ["All", "No words yet", "Written"]) && same(cs.map((c) => c.key), ["all", "empty", "written"]));
check("All counts both; each chip its own", same(cs.map((c) => c.n), [5, 4, 1]), cs.map((c) => c.n));
check("only the picked chip is on", same(cs.map((c) => c.on), [false, true, false]) && same(chips({ empty: 0, written: 0 }, "all").map((c) => c.on), [true, false, false]));

// ── Sentences ────────────────────────────────────────────────────────────────────────────────────────────────────
check("five in draft, nothing rendering", videoSentence(5, 0) === "5 scripts in draft. Nothing is rendering.", videoSentence(5, 0));
check("one in draft, one rendering", videoSentence(1, 1) === "1 script in draft. 1 render running.", videoSentence(1, 1));
check("several rendering", videoSentence(2, 3) === "2 scripts in draft. 3 renders running.");
check("nothing at all says so once", videoSentence(0, 0) === "No script is in draft, and nothing is rendering.");
check("renders with no script in draft", videoSentence(0, 2) === "0 scripts in draft. 2 renders running.");
check("a list showing everything says nothing more", shownLine(5, 5) === null && shownLine(0, 0) === null);
check("a list cut short says how many of how many", shownLine(30, 41) === "The 30 most recently changed of 41. Every script is under Scripts.");
check("no script in draft at all", emptyLine("all", 0).startsWith("No script is in draft.") && emptyLine("empty", 0).startsWith("No script is in draft."));
check("a chip with nothing under it says which", emptyLine("empty", 3) === "Every script in draft has words." && emptyLine("written", 3) === "No script in draft has words yet.");
check("Every script goes to the picked channel, else the one in use, else Scripts",
  everyScriptHref("c2", "c1") === "/channels/c2/scripts" && everyScriptHref(null, "c1") === "/channels/c1/scripts" && everyScriptHref(null, null) === "/scripts");

// ── One script: the part and the fold ───────────────────────────────────────────────────────────────────────────
check("an address naming a part gets it, words or not", viewFromAddress("plan", true) === "plan" && viewFromAddress("script", false) === "script" && viewFromAddress("shots", true) === "shots");
check("no part named: words open on the script, none on the plan", viewFromAddress(undefined, true) === "script" && viewFromAddress(undefined, false) === "plan");
check("the old chat and history tabs, and nonsense, open the default part", viewFromAddress("chat", true) === "script" && viewFromAddress("history", false) === "plan" && viewFromAddress("toString", true) === "script");
check("open names a fold", foldFromAddress(undefined, "settings") === "settings" && foldFromAddress(undefined, "chat") === "chat" && foldFromAddress("plan", "versions") === "versions");
check("the old chat tab opens the chat; history opens the versions", foldFromAddress("chat", undefined) === "chat" && foldFromAddress("history", undefined) === "versions");
check("open wins over an old tab, either way round", foldFromAddress("history", "chat") === "chat" && foldFromAddress("chat", "versions") === "versions" && foldFromAddress("chat", "settings") === "settings");
check("no fold named, or an unknown one: none open", foldFromAddress(undefined, undefined) === null && foldFromAddress("script", "x") === null && foldFromAddress("plan", undefined) === null);
check("a part's address", viewHref("s9", "shots") === "/scripts/s9?tab=shots" && viewHref("s9", "plan") === "/scripts/s9?tab=plan");

// ── The head line against the old header ─────────────────────────────────────────────────────────────────────────
// The OLD header (scripts/[id]/page.tsx before 2026-12-09), condition by condition, written out:
//   Run Agent / Re-run Agent   editor && !inFlight       ("Re-run" once there is a body)
//   Cut a Short                editor && body && !cutFromId
//   Publish →                  body
//   Track in production →      editor
//   Builder mode →             editor
//   Start over                 editor
let combos = 0;
for (const editor of [true, false]) for (const hasBody of [true, false]) for (const agentInFlight of [true, false]) for (const isShort of [true, false]) {
  combos++;
  const h = headButtons({ editor, hasBody, agentInFlight, isShort });
  const tag = JSON.stringify({ editor, hasBody, agentInFlight, isShort });
  const oldRun = editor && !agentInFlight;
  check(`agent button as before ${tag}`, (h.run !== false) === oldRun, h.run);
  if (oldRun) check(`agent label follows the body ${tag}`, h.run === (hasBody ? "Re-run the agent" : "Run the agent"), h.run);
  check(`Cut a Short as before ${tag}`, h.more.includes("cutShort") === (editor && hasBody && !isShort), h.more);
  check(`Publish as before ${tag}`, h.publish === hasBody, h.publish);
  check(`Track, Builder and Start over as before ${tag}`, ["track", "builder", "startOver"].every((k) => h.more.includes(k as never) === editor), h.more);
  check(`ONE filled button: Publish with words, else the agent ${tag}`, h.primary === (hasBody ? "publish" : oldRun ? "run" : null), h.primary);
  check(`More holds nothing else ${tag}`, h.more.every((k) => ["cutShort", "track", "builder", "startOver"].includes(k)) && new Set(h.more).size === h.more.length, h.more);
}
check("every combination was tried", combos === 16);
check("More's order: Cut a Short, Track, Builder, Start over", same(headButtons({ editor: true, hasBody: true, agentInFlight: false, isShort: false }).more, ["cutShort", "track", "builder", "startOver"]));
check("a viewer of a written script sees Publish only", same(headButtons({ editor: false, hasBody: true, agentInFlight: false, isShort: false }), { run: false, publish: true, primary: "publish", more: [] }));
check("a viewer of an empty script sees nothing to press", same(headButtons({ editor: false, hasBody: false, agentInFlight: false, isShort: false }), { run: false, publish: false, primary: null, more: [] }));

// ── Lines ────────────────────────────────────────────────────────────────────────────────────────────────────────
check("the settings line", settingsLine("Channel default (Claude Sonnet)", "None", "Channel default") === "Model: Channel default (Claude Sonnet) · template: None · voice: Channel default");
check("the words line", wordsLine(82, 33) === "82 words · about 0:33 spoken" && wordsLine(1, 0) === "1 word · about 0:00 spoken" && wordsLine(1500, 600) === "1,500 words · about 10:00 spoken", [wordsLine(82, 33), wordsLine(1500, 600)]);
check("no words says so", wordsLine(0, 0) === "No words yet" && wordsLine(-1, 0) === "No words yet");
check("the chat fold's summary", chatSummary(false, 0) === "No chat linked to this script" && chatSummary(true, 0) === "No messages yet" && chatSummary(true, 1) === "1 message" && chatSummary(true, 2) === "2 messages" && chatSummary(true, 1200) === "1,200 messages");
check("the versions fold's summary", versionsSummary(0).startsWith("None yet") && versionsSummary(1) === "1 kept" && versionsSummary(6) === "6 kept · compare any two" && versionsSummary(1200) === "1,200 kept · compare any two");

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
