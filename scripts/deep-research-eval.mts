// Deep research: the report is the page (2026-12-05, the "Deep research" mock-up).
//
//   npx tsx scripts/deep-research-eval.mts        (npm run eval:deep-research)
//
// Pure functions from src/lib/deep-research.ts — what opens, what the stored source list becomes,
// which "[n]" in a report may link to a source and what that link is, which of a report's suggested
// ideas a form may make, and what the address carries. The action and the page both import these,
// so the count on the button and what gets made cannot disagree. No browser, no database; the
// screen itself is checked in a real browser (see the INVARIANTS section). Exit 1 on any failure.

const {
  FILE_KINDS, GIVEN_ANCHOR, QUESTION_IN_ADDRESS, REPORT_KIND, SAVED_FOLD, SOURCES_SHOWN,
  citable, deepResearchHref, deepResearchPath, defaultFocus, givenAnchor, givenSummary, isFileKind, isSourceId, kindLabel,
  linkCitations, madeLine, otherReports, parseGiven, pickSuggested, questionFromAddress, siteOf, suggest,
} = await import("../src/lib/deep-research");
const { anglesFromReport } = await import("../src/lib/report-angles");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 5, 12);
const row = (id: string, kind: string, daysAgo: number, starred = false) => ({ id, kind, createdAt: NOW - daysAgo * DAY, starred });

// ── The address ──────────────────────────────────────────────────────────────
check("the page's path", deepResearchPath("ch1") === "/channels/ch1/research");
check("nothing to say → the bare path", deepResearchHref("ch1") === "/channels/ch1/research");
check("an open item is in the address", deepResearchHref("ch1", { focus: "abc123" }) === "/channels/ch1/research?focus=abc123");
check("a question rides with it, and the box's anchor", deepResearchHref("ch1", { focus: "abc123", q: "  why now?  " }, "ask") === "/channels/ch1/research?focus=abc123&q=why+now%3F#ask");
check("an id that is not an id is left out", deepResearchHref("ch1", { focus: "../../admin" }) === "/channels/ch1/research" && !isSourceId("a b") && !isSourceId(7) && isSourceId("cmabc_12-x"));
const long = "x".repeat(QUESTION_IN_ADDRESS + 1);
check("a question too long for an address is left out, never cut", deepResearchHref("ch1", { q: long }) === "/channels/ch1/research" && deepResearchHref("ch1", { q: "x".repeat(QUESTION_IN_ADDRESS) }).includes("q="));
check("the Saved fold can be held open, and only that fold", deepResearchHref("ch1", { open: SAVED_FOLD }) === "/channels/ch1/research?open=saved" && deepResearchHref("ch1", { focus: "abc123", open: SAVED_FOLD }) === "/channels/ch1/research?focus=abc123&open=saved" && deepResearchHref("ch1", { open: "reports" as never }) === "/channels/ch1/research");
check("the box takes a question back as plain text", questionFromAddress("  how long?  ") === "how long?" && questionFromAddress(long) === "" && questionFromAddress(["a"]) === "" && questionFromAddress(undefined) === "");

// ── What the library holds ───────────────────────────────────────────────────
check("the kinds, in words", kindLabel(REPORT_KIND) === "Report" && kindLabel("web") === "Page" && kindLabel("pdf") === "PDF" && kindLabel("social") === "Social post");
check("a kind the app doesn't know is shown as stored", kindLabel("wiki") === "wiki");
check("the four file kinds", FILE_KINDS.length === 4 && isFileKind("word") && !isFileKind("web") && !isFileKind(REPORT_KIND));

const lib = [row("star-old", REPORT_KIND, 20, true), row("link", "web", 0), row("new", REPORT_KIND, 1), row("mid", REPORT_KIND, 8)];
check("with nothing named, the NEWEST report opens — not the starred one, not a newer link", defaultFocus(lib) === "new");
check("no report → the first item", defaultFocus([row("link", "web", 0), row("file", "pdf", 3)]) === "link");
check("an empty library opens nothing", defaultFocus([]) === null);

const fromNewest = otherReports(lib, lib[2]);
check("the newest report open → the rest are Earlier reports", fromNewest.label === "Earlier reports" && fromNewest.reports.map((r) => r.id).join() === "star-old,mid", fromNewest);
const fromOld = otherReports(lib, lib[3]);
check("an older report open → a newer one is listed, so they are Other reports", fromOld.label === "Other reports" && fromOld.reports.length === 2, fromOld);
const fromLink = otherReports(lib, lib[1]);
check("a link open → they are simply Reports, all of them", fromLink.label === "Reports" && fromLink.reports.length === 3, fromLink);
check("nothing open → Reports", otherReports(lib, null).label === "Reports");
check("the open report is never in its own list", !fromNewest.reports.some((r) => r.id === "new"));
check("the only report has no others", otherReports([lib[2]], lib[2]).reports.length === 0);

// ── What a report was given ──────────────────────────────────────────────────
check("a host without www.", siteOf("https://www.example.com/a?b=1") === "example.com" && siteOf("https://old.reddit.com/r/x") === "old.reddit.com" && siteOf("not a link") === "");

const stored = [
  { n: 1, title: "A study", url: "https://example.com/study", read: true },
  { n: 2, title: "  ", url: "https://www.example.org/post" },
  { n: 4, title: "A thread", url: "https://www.reddit.com/r/x/1", source: "reddit" },
  { n: 5, title: "A post", url: "https://www.threads.net/@a/post/1", source: "social", platform: "Threads" },
];
const g = parseGiven(stored);
check("a numbered list keeps its numbers, gap and all", g.numbered && g.sources.map((s) => s.n).join() === "1,2,4,5", g);
check("where each came from", g.sources[0].from === null && g.sources[2].from === "Reddit" && g.sources[3].from === "Threads");
check("read in full is only what was stored as read", g.sources[0].read && !g.sources[1].read);
check("a blank title falls back to the link", g.sources[1].title === "https://www.example.org/post" && g.sources[1].site === "example.org");
check("the summary counts the list", givenSummary(g.sources) === "4 sources given · 1 read in full" && givenSummary(g.sources.slice(1, 2)) === "1 source given" && givenSummary([]) === "no sources recorded");
check("only http(s) links survive", parseGiven([{ n: 1, title: "x", url: "javascript:alert(1)" }, { n: 2, title: "y", url: "data:text/html,x" }, { n: 3, title: "z", url: "//example.com" }, { n: 4, title: "f", url: "ftp://example.com/a" }, { n: 5, title: "l", url: "file:///etc/hosts" }]).sources.length === 0);
check("junk is not a list", parseGiven("nope").sources.length === 0 && parseGiven(null).sources.length === 0 && parseGiven([null, 3, "x", {}]).sources.length === 0);
check("a social source with no platform says Social", parseGiven([{ n: 1, url: "https://x.example/1", source: "social" }]).sources[0].from === "Social");
check("stored out of order → listed by number", parseGiven([{ n: 3, url: "https://c.example" }, { n: 1, url: "https://a.example" }]).sources.map((s) => s.n).join() === "1,3");

const old = parseGiven([{ title: "A", url: "https://a.example" }, { title: "B", url: "https://b.example" }]);
check("a list saved without numbers is NOT numbered: a position is not a citation", !old.numbered && old.sources.every((s) => s.n === null) && citable(old).size === 0, old);
const partial = parseGiven([{ n: 1, url: "https://a.example" }, { url: "https://b.example" }]);
check("one entry without a number un-numbers the whole list, and nothing in it can be cited", !partial.numbered && partial.sources.every((s) => s.n === null) && citable(partial).size === 0, partial);
const shared = parseGiven([{ n: 2, url: "https://a.example" }, { n: 2, url: "https://b.example" }]);
check("two entries sharing a number are not numbered, and neither can be cited", !shared.numbered && shared.sources.every((s) => s.n === null) && citable(shared).size === 0, shared);
check("a citation is never taken on a list's word alone", citable({ numbered: false, sources: [{ n: 1, title: "A", url: "https://a.example", site: "a.example", from: null, read: false }] }).size === 0);
check("a number that is not a whole number from 1 is no number", !parseGiven([{ n: 0, url: "https://a.example" }]).numbered && !parseGiven([{ n: "3", url: "https://a.example" }]).numbered && !parseGiven([{ n: 2.5, url: "https://a.example" }]).numbered);
check("an empty list is not numbered", !parseGiven([]).numbered);
check("the fold is seven rows", SOURCES_SHOWN === 7);

// ── Which [n] may link, and to what ──────────────────────────────────────────
const ok = citable(g);
check("the citable numbers are exactly the stored ones", [...ok].join() === "1,2,4,5");
check("a source's row id", givenAnchor(4) === "given-4" && GIVEN_ANCHOR === "given-");
check("a citation becomes a link to its source's row", linkCitations("A claim [1].", ok) === "A claim [\\[1\\]](#given-1).");
check("a number the report was not stored with stays as written", linkCitations("Odd [3] and [9].", ok) === "Odd [3] and [9].");
check("a run of citations links each", linkCitations("Both [1][4].", ok) === "Both [\\[1\\]](#given-1)[\\[4\\]](#given-4).");
check("a list in one bracket links the ones it can", linkCitations("See [1, 3, 5].", ok) === "See \\[[1](#given-1), 3, [5](#given-5)\\].");
check("tight against a word still links", linkCitations("as shown[2]", ok) === "as shown[\\[2\\]](#given-2)");
check("a markdown link is left alone", linkCitations("[1](https://example.com) and [text][1]", ok) === "[1](https://example.com) and [text][1]");
check("a reference definition is left alone", linkCitations("[1]: https://example.com", ok) === "[1]: https://example.com");
check("an image and an escaped bracket are left alone", linkCitations("![1] and \\[1]", ok) === "![1] and \\[1]");
check("a code span is left alone", linkCitations("`arr[1]` then [1]", ok) === "`arr[1]` then [\\[1\\]](#given-1)");
check("a fenced block is left alone", linkCitations("```\nx[1]\n```\n[1]", ok) === "```\nx[1]\n```\n[\\[1\\]](#given-1)");
check("every line is handled, CRLF kept", linkCitations("a [1]\r\nb [2]", ok) === "a [\\[1\\]](#given-1)\r\nb [\\[2\\]](#given-2)");
check("with nothing citable the text is untouched", linkCitations("A claim [1].", new Set()) === "A claim [1]." && linkCitations("A claim [1].", citable(old)) === "A claim [1].");
check("no link ever leaves the page", !/\]\((?!#given-\d+\))/.test(linkCitations("x [1] y [2][4] z [1,2] [5]", ok)));
check("an empty report stays empty", linkCitations("", ok) === "");

// ── The ideas a report suggests ──────────────────────────────────────────────
const report = [
  "## Suggested angles",
  "1. **Alt text that lies** — generated alt text sounds right when it is wrong [2]",
  "2. **The two-person checklist** — a routine a small team can copy",
  "3. **Alt text that lies** — said twice",
  "4. **Captions and names** — why product terms come out wrong",
  "## Sources",
  "1. A study",
].join("\n");
const angles = anglesFromReport(report);
check("the report's own list is what is offered", angles.length === 4 && angles[1].title === "The two-person checklist", angles);
const sug = suggest(angles, ["  the TWO-person checklist ", "Something else"]);
check("a title the report lists twice is offered once", sug.length === 3 && sug.map((s) => s.index).join() === "0,1,3", sug);
check("an idea the channel already has is marked, whatever its case", sug[1].taken && !sug[0].taken && !sug[2].taken);
check("no angles → nothing suggested", suggest([], ["x"]).length === 0);

// A report whose angles each have a line of their own, with the list under it as
// the details. This is the shape of a real report on production (2026-12-05):
// read as a list, its twelve detail bullets were offered as eight ideas.
const blocks = [
  "#### 5. Suggested Angles",
  "",
  "**Angle 1: What AI Tools Can Actually Grow Your Social Media in 2026**",
  "* *Inspiration:* (@danmartell) What AI tools can actually make you money",
  "* *Concept:* A deep-dive into \"predictive media intelligence\" [5]. You predict trends *before* they happen.",
  "* *Hook:* \"Everybody is using ChatGPT to write captions.\"",
  "",
  "**Angle 2: 25 Years in Tech Taught Me This About Social Media Algorithms**",
  "* *Inspiration:* (@danmartell) You have more impact than you think",
  "* *Concept:* Contrast the automated side with the human element [3].",
  "* *Hook:* \"Automating your engagement is the fastest way to kill your channel.\"",
  "",
  "**Angle 3: Social Media Automation Roadmap 2026 | From Zero to Qualified Leads**",
  "* *Inspiration:* (@simplilearnofficial) Python Roadmap 2026",
  "* *Concept:* A whiteboard-style tutorial [1][6].",
  "* *Hook:* \"Stop trying to get more likes.\"",
  "",
  "**Angle 4: TikTok vs. LinkedIn in 2026: Where Should You Spend Your Time?**",
  "* *Inspiration:* The channel's focus on digital media.",
  "* *Concept:* Analyze the Sprinklr data [4].",
  "* *Hook:* \"You are posting in the wrong place.\"",
  "",
  "#### 6. Sources",
  "[1] A study",
].join("\n");
const blockAngles = anglesFromReport(blocks);
check("angles with a line of their own: one idea per angle, not one per detail", blockAngles.length === 4, blockAngles);
check("the angle's own line is the title, without its label", blockAngles[0]?.title === "What AI Tools Can Actually Grow Your Social Media in 2026" && blockAngles[2]?.title === "Social Media Automation Roadmap 2026 | From Zero to Qualified Leads", blockAngles.map((a) => a.title));
check("a colon inside the title is kept", blockAngles[3]?.title === "TikTok vs. LinkedIn in 2026: Where Should You Spend Your Time?", blockAngles[3]);
check("no detail is offered as an idea", blockAngles.every((a) => !/^\*|inspiration|concept:|hook:/i.test(a.title)));
check("the details under it are its angle, as plain text", blockAngles[0]?.angle === "Inspiration: (@danmartell) What AI tools can actually make you money Concept: A deep-dive into \"predictive media intelligence\". You predict trends before they happen. Hook: \"Everybody is using ChatGPT to write captions.\"", blockAngles[0]?.angle);
check("the next section still ends the list", blockAngles.every((a) => !/A study/.test(a.angle)));
check("all four are offered, none marked", suggest(blockAngles, []).length === 4 && suggest(blockAngles, []).every((x) => !x.taken));

const firstTitles = (md: string[]) => anglesFromReport(md.join("\n")).map((a) => a.title).join(" | ");
check("a bold label with the title after it", firstTitles(["## Suggested angles", "**Angle 1:** The quiet launch", "- Concept: say less", "**Angle 2:** The loud launch", "- Concept: say more"]) === "The quiet launch | The loud launch");
check("a bold title with its why on the same line", (() => { const a = anglesFromReport(["## Suggested angles", "**Idea 1: The quiet launch** — say less", "- *Hook:* shh"].join("\n")); return a.length === 1 && a[0].title === "The quiet launch" && a[0].angle === "say less Hook: shh"; })());
check("labelled lines with no list under them", firstTitles(["## Suggested angles", "Angle 1: The quiet launch", "Angle 2 — The loud launch", "## Sources", "1. A study"]) === "The quiet launch | The loud launch");
check("a deeper heading is one angle's own line", firstTitles(["## Suggested angles", "### Angle 1: The quiet launch", "- Concept: say less", "### The loud launch", "- Concept: say more", "## Sources", "- A study"]) === "The quiet launch | The loud launch");
check("a deeper heading naming another section ends the list", firstTitles(["## Suggested angles", "### Angle 1: The quiet launch", "### Sources", "- A study"]) === "The quiet launch");
check("under a bold label the blocks are read, and the next label ends them", firstTitles(["5. **Suggested angles** (3-5 video ideas)", "**Angle 1: The quiet launch**", "- Concept: say less", "**Angle 2: The loud launch**", "6. **Sources**", "1. A study"]) === "The quiet launch | The loud launch");
check("two bare bold lines are two titles", firstTitles(["## Suggested angles", "**The quiet launch**", "- Concept: say less", "**The loud launch**", "- Concept: say more"]) === "The quiet launch | The loud launch");
check("at most eight, each with its details", (() => { const md = ["## Suggested angles"]; for (let i = 1; i <= 10; i++) md.push(`**Angle ${i}: Title ${i}**`, `- Concept: detail ${i}`); const a = anglesFromReport(md.join("\n")); return a.length === 8 && a[7].title === "Title 8" && a[7].angle === "Concept: detail 8"; })());

// A list keeps meaning what it always did.
check("a bold line that ends in a colon introduces the list, it is not a title", firstTitles(["## Suggested angles", "**Here are the angles:**", "1. **Alpha** — why", "2. **Beta** — why"]) === "Alpha | Beta");
check("one bare bold line over a list is not a title", firstTitles(["## Suggested angles", "**Angles**", "1. **Alpha** — why", "2. **Beta** — why"]) === "Alpha | Beta");
check("a labelled line after the list began is a detail of the item above", (() => { const a = anglesFromReport(["## Suggested angles", "1. **Alpha** — why", "Angle 2: said in passing", "2. **Beta** — why"].join("\n")); return a.length === 2 && a[0].title === "Alpha" && /Angle 2: said in passing/.test(a[0].angle); })());
check("a heading after the list began still ends it", firstTitles(["## Suggested angles", "- **Alpha** — why", "### Notes", "- **Not an angle** — no"]) === "Alpha");
check("a sentence that starts like a label is not one", firstTitles(["## Suggested angles", "Video 10 tips are below", "- **Alpha** — why"]) === "Alpha");
check("a report with no such section offers nothing", anglesFromReport("## Key facts\n**Angle 1: Not offered**\n- a").length === 0);

const all = pickSuggested(sug, null);
check("a form with no boxes makes every one not yet an idea", all.make.map((s) => s.index).join() === "0,3" && all.already === 1, all);
const some = pickSuggested(sug, ["3"]);
check("ticked boxes make exactly what was ticked", some.make.length === 1 && some.make[0].title === "Captions and names" && some.already === 0, some);
check("a ticked idea the channel already has is counted, not made", (() => { const x = pickSuggested(sug, ["1", "0"]); return x.make.length === 1 && x.make[0].index === 0 && x.already === 1; })());
check("nothing ticked makes nothing", pickSuggested(sug, []).make.length === 0 && pickSuggested(sug, []).already === 0);
check("a value that is not a suggestion's index is ignored", pickSuggested(sug, ["2", "9", "-1", "1e0", " 0", "Alt text that lies", 0, null]).make.length === 0);
check("the same box twice is one idea", pickSuggested(sug, ["0", "0"]).make.length === 1);
check("what is made is the report's text, never the form's", pickSuggested(sug, ["0"]).make[0].title === "Alt text that lies" && pickSuggested(sug, ["0"]).make[0].angle.startsWith("generated alt text"));

check("made: says how many and where they went", madeLine(2, 0, true).msg === "2 ideas added to Ideas, under Discovered." && !madeLine(2, 0, true).err);
check("made one, one already there", madeLine(1, 1, true).msg === "1 idea added to Ideas, under Discovered (1 already there).");
check("all already there is said, and is not an error", madeLine(0, 3, false).msg === "All 3 of those ideas are already on this channel." && !madeLine(0, 3, false).err && madeLine(0, 1, true).msg === "That idea is already on this channel.");
check("nothing ticked is a refusal that says what to do", madeLine(0, 0, true).err && madeLine(0, 0, true).msg === "Tick at least one idea to make.");
check("nothing left is a refusal", madeLine(0, 0, false).err);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
