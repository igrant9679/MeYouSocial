import { readFileSync } from "node:fs";
import * as T from "../src/lib/take-out";

/** Take out what nobody can back, the pure half: `npm run eval:take-out`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const same = (h: string) => h;

const art: T.Article = {
  title: "Why 40% of renewals get lost", metaTitle: null, metaDescription: "Up to 40% of renewals are lost. Here is a checklist.", ogTitle: "", ogDescription: null,
  body: [
    "<h2>The 40% problem</h2>",
    '<p>Renewals are easy to miss. In our data, 40% of them are lost to paperwork [NEEDS SOURCE]. Set a date for each one, as our <a href="https://x.test/guide">guide</a> says.</p>',
    "<ul>\n<li><p>40% lost</p></li>\n</ul>",
    "<table><tr><td>40%</td><td>Lost <strong>renewals</strong></td></tr></table>",
    "<p>Send a reminder two weeks before.</p>",
  ].join("\n"),
};
const parts = T.partsOf(art);
check("titles first, then each innermost block, empty ones left out", JSON.stringify(parts.map((p) => p.tag || p.where)) === JSON.stringify(["title", "metaDescription", "h2", "p", "p", "td", "td", "p"]), parts.map((p) => p.tag || p.where));
const reply = (changes: unknown) => `Sure: ${JSON.stringify({ changes })}`;
const longP = 'Renewals are easy to miss. Set a date for each one, as our <a href="https://x.test/guide">guide</a> says.';
const edits = T.editsFrom(reply([
  { part: 1, text: "Why renewals get lost" }, { part: 2, text: "Here is a checklist." }, { part: 3, text: "The problem" },
  { part: 4, text: `<p>${longP}</p>` }, { part: 5, text: "" }, { part: 6, text: "" }, { part: 8, text: "Send a reminder two weeks before." },
]), parts, same)!;
check("the sentence goes and the rest stays, in the title and description too", edits.length === 5 && edits.find((e) => e.before.includes("In our data"))?.after === `<p>${longP}</p>`, edits);
check("a cell is never left empty, and an unchanged part is no change", !edits.some((e) => e.before.startsWith("<td") || e.before.includes("two weeks")));
const next = T.applyEdits(art, edits)!;
check("applied: no figure and no marker left behind, an empty list gone", next.title === "Why renewals get lost" && next.metaDescription === "Here is a checklist." && !/NEEDS SOURCE|<ul>/.test(next.body) && next.body.includes(`<p>${longP}</p>`) && next.body.includes("<h2>The problem</h2>"), next);
check("⚠ an article that changed since is not touched", T.applyEdits({ ...art, body: art.body.replace("easy to miss", "easy to forget") }, edits) === null && T.applyEdits({ ...art, title: "Another" }, edits) === null);

const one = (text: string, part = 4) => T.editsFrom(reply([{ part, text }]), parts, same)!.length;
check("⚠ a new figure is refused", one("Renewals are easy to miss. In our data, 30% of them are lost to paperwork.") === 0);
check("⚠ a new link is refused", one('Renewals are easy to miss. Set a date for each one, as our <a href="https://evil.test">guide</a> says.') === 0);
check("⚠ a rewrite is refused", one("Many organisations struggle badly with renewals because staff forget deadlines and lose documents.") === 0);
check("⚠ a longer text is refused", one(art.body.slice(0, 400) + " and more") === 0);
check("a heading and a title are never emptied; a paragraph can go whole", one("", 3) === 0 && one("", 1) === 0 && one("", 5) === 1 && one("", 2) === 1);
check("a part that isn't there, or named twice, is dropped", T.editsFrom(reply([{ part: 99, text: "" }, { part: 5, text: "" }, { part: 5, text: "x" }]), parts, same)!.length === 1);
check("a reply that can't be read is said, not taken as nothing to do", T.editsFrom("I can't", parts, same) === null && T.editsFrom('{"changes":{}}', parts, same) === null && T.editsFrom('{"changes":[]}', parts, same)!.length === 0);
check("what is kept reads back, and nothing else does", T.readTakeOut(JSON.stringify({ at: "x", edits, problem: null }))!.edits.length === 5 && T.readTakeOut("no") === null && T.readTakeOut(JSON.stringify({ at: "x", edits: [{ where: "slug", before: "a", after: "b" }] }))!.edits.length === 0);
check("a person reads words, not HTML", T.shown(edits.find((e) => e.before.includes("In our data"))!).then === "Renewals are easy to miss. Set a date for each one, as our guide says." && T.shown(edits[0]).where === "Title");
const left: T.Part[] = [];
T.editsFrom(reply([{ part: 1, text: "" }, { part: 3, text: "" }, { part: 6, text: "" }, { part: 5, text: "" }, { part: 8, text: "Send a reminder two weeks before." }]), parts, same, left);
check("⚠ a title, heading or cell that says it and can't be emptied is told, not dropped", T.leftOver(left).map((l) => `${l.where}: ${l.now}`).join("|") === "Title: Why 40% of renewals get lost|Heading: The 40% problem|In a table: 40%", T.leftOver(left));
check("…and it is kept with the rest", T.readTakeOut(JSON.stringify({ at: "x", edits: [], problem: null, left: T.leftOver(left) }))!.left?.length === 3 && T.readTakeOut(JSON.stringify({ at: "x", edits: [], problem: null }))!.left === undefined);
// New words for a heading or a title: offered in a box, never put in by itself.
const offered = (part: number, text: string, about = "Where does the 40% come from?") => { const l: T.LeftPart[] = []; const e = T.editsFrom(reply([{ part, text }]), parts, same, l)!; return { edits: e.length, left: T.leftOver(l, about)[0] }; };
const head = offered(3, "Keep paperwork from holding up a renewal");
check("⚠ new words for a heading are offered, not made", head.edits === 0 && head.left?.then === "Keep paperwork from holding up a renewal" && head.left.put?.before === "<h2>The 40% problem</h2>", head);
check("⚠ words that say the figure again, bring one, or run long aren't offered", offered(3, "How the 40% of lost renewals adds up").left?.then === undefined && offered(3, "The 30% that nobody follows up on here").left?.then === undefined && offered(3, "Keep paperwork from holding up a renewal, ".repeat(4)).left?.then === undefined);
const para = offered(4, "Many organisations struggle badly with renewals because staff forget deadlines and lose documents.");
check("a paragraph is reworded in the editor: no words and no box", para.left?.then === undefined && para.left?.put === undefined && para.left?.where === "In the text", para);
const lefts: T.Left[] = [head.left!, offered(1, "How to stop losing renewals").left!, para.left!];
const typed = T.reworded(lefts, ["  Renewals & <b>paperwork</b>\n", "How to stop losing renewals", "Not used"]);
const fixed = T.applyEdits(art, typed)!;
check("⚠ what a person typed goes in as words, never as code, and the tags stay", fixed.body.includes("<h2>Renewals &amp; &lt;b&gt;paperwork&lt;/b&gt;</h2>") && fixed.title === "How to stop losing renewals" && typed.length === 2, fixed);
check("an empty box, or the words as they were, changes nothing", T.reworded(lefts, ["", " Why 40% of renewals get lost "]).length === 0);
const twice: T.Article = { title: "T", body: "<h2>The 40% problem</h2><p>a</p><h2>The 40% problem</h2>" };
check("the same heading twice is changed in both places", T.applyEdits(twice, [{ where: "body", before: "<h2>The 40% problem</h2>", after: "<h2>A</h2>" }, { where: "body", before: "<h2>The 40% problem</h2>", after: "<h2>A</h2>" }])?.body === "<h2>A</h2><p>a</p><h2>A</h2>");
const grid: T.Article = { title: "T", body: "<table><tr><th>Item</th><th>Cut</th></tr><tr><td>Lost renewals</td><td>40%</td></tr><tr><td>Discount</td><td>40%</td></tr></table>" }, cells = T.partsOf(grid);
const cell = (part: number) => T.leftOver([cells[part]])[0];
check("⚠ of two equal cells only the one that was shown is changed", T.applyEdits(grid, T.reworded([cell(4)], ["Not measured"]))?.body === grid.body.replace("40%", "Not measured"), T.applyEdits(grid, T.reworded([cell(4)], ["Not measured"])));
check("⚠ …and each gets its own words", T.applyEdits(grid, T.reworded([cell(4), cell(6)], ["Not measured", "Ask us"]))?.body === grid.body.replace("40%", "Not measured").replace("40%", "Ask us"));
check("a cell says which row it is in, and that is kept", cell(4).where === "In a table, beside “Lost renewals”" && T.readTakeOut(JSON.stringify({ at: "x", edits: [], problem: null, left: [cell(6)] }))!.left?.[0].put?.only?.nth === 1, cell(4));
check("⚠ a row more or less since then: nothing is changed", T.applyEdits({ ...grid, body: grid.body.replace("</table>", "<tr><td>New</td><td>40%</td></tr></table>") }, T.reworded([cell(4)], ["x"])) === null);
check("the offered words are kept with the rest", T.readTakeOut(JSON.stringify({ at: "x", edits: [], problem: null, left: lefts }))!.left?.[0].then === head.left!.then && T.readTakeOut(JSON.stringify({ at: "x", edits: [], problem: null, left: [{ where: "Heading", now: "a", put: { where: "slug" } }] }))!.left === undefined);
const deep: T.Article = { title: "T", body: "<ul><li>40% lost<ul><li>Plan</li></ul></li></ul>" }, deepParts = T.partsOf(deep);
check("an item's own words go without the list inside it", T.applyEdits(deep, T.editsFrom(reply([{ part: 2, text: "" }]), deepParts, same)!)!.body === "<ul><li><ul><li>Plan</li></ul></li></ul>");
check("the purpose is placed in all three lists", ["ai-spend", "llm/tiers", "writing-language"].every((f) => readFileSync(`src/lib/${f}.ts`, "utf8").includes('"article.take_out"')));

console.log(bad ? `${bad} of ${n} failed` : `take-out: all ${n} passed`);
process.exit(bad ? 1 : 0);
