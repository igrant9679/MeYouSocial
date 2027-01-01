// AI answers (2027-01-01, lib/ai-answers.ts): who is named, by what, and against what. No database, no network.
//   npx tsx scripts/ai-answers-eval.mts   (npm run eval:ai-answers)
import { readFileSync } from "node:fs";
import { byQuestion, ideaAngle, isNamed, missingLines, namedLine, namesFrom, namesRead, namesUs, openAt, ownOf, questionsFrom, unfitQuestion, namesAsk, readAsked, resultOf, SILENT, sinceBefore, sourcesFrom, type Row } from "../src/lib/ai-answers";

let n = 0, bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.error("FAIL", what, got ?? ""); } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Questions as pasted
const q = questionsFrom("1. Which bakery tools are best?\n\n- Who sells ovens to schools?\n2) which bakery tools are BEST?\nhm\n  What should a small bakery use?  ");
check("numbers and bullets come off, doubles and scraps go", same(q, ["Which bakery tools are best?", "Who sells ovens to schools?", "What should a small bakery use?"]), q);
check("a question that starts with a figure keeps it", questionsFrom("10 ovens for a school: which brand?")[0] === "10 ovens for a school: which brand?");
check("names by comma", same(namesFrom("OvenPro, Dough Desk,, x"), ["OvenPro", "Dough Desk"]));
check("what is stored is read back, and rubbish is nothing", same(readAsked('{"questions":["A question"],"also":["B"]}'), { questions: ["A question"], also: ["B"] }) && same(readAsked("{"), { questions: [], also: [] }) && same(readAsked(null), { questions: [], also: [] }));

// What counts as the company
const own = ownOf("BreadWorks Software, Inc.", ["https://www.breadworks.example/", "https://breadworks.example/about"], ["Dough Desk"]);
check("Inc. goes, the site's name stays once", same(own, { names: ["BreadWorks Software", "Dough Desk"], hosts: ["breadworks.example"] }), own);
const bw = ownOf("BreadWorks", ["https://breadworks.example"]);
check("named", isNamed("Options are OvenCo and BreadWorks.", bw));
check("spelled in two words, or with a hyphen", isNamed("Try Bread Works.", bw) && isNamed("Try Bread-Works (US).", bw) && isNamed("**BREADWORKS** is one", bw));
check("⚠ small letters are ordinary words", !isNamed("Any of these will make your bread works better", bw));
check("⚠ part of another name isn't it", !isNamed("BreadWorksmith and SuperBreadWorks are others", bw));
check("its web address is its name", isNamed("see breadworks.example for more", bw) && isNamed("https://www.breadworks.example/pricing", bw));
check("⚠ another site's address isn't", !isNamed("see notbreadworks.example or breadworks.example.evil-site.org", ownOf("Zzz", ["https://breadworks.example"])) || !isNamed("see notbreadworks.example", ownOf("Zzz", ["https://breadworks.example"])));
check("a name written small by its owner is found small", isNamed("people like doughly a lot", ownOf("doughly", [])));
check("a product counts", isNamed("Dough Desk leads the list", own));
check("names in other letters", isNamed("Ein Beispiel ist Bäckerei Süß.", ownOf("Bäckerei Süß GmbH", [])));
check("odd characters in a name don't break the search", isNamed("We like C++ (Pro) here", ownOf("C++ (Pro)", [])) !== undefined);
check("⚠ a question with the company in it is found, in small letters too", same(namesUs(["is bread works any good?", "Which oven is best?"], bw), ["is bread works any good?"]));

// What is typed
check("⚠ a question that is too long is refused, never cut", /201 characters long/.test(unfitQuestion(`1. ${"x".repeat(201)}`) ?? "") && unfitQuestion(`1. ${"x".repeat(200)}`) === null);
check("one that is too short is said, an empty line isn't", /“Ovens\?” is too short/.test(unfitQuestion("Which oven is best?\n- Ovens?") ?? "") && unfitQuestion("\n  \nWhich oven is best?\n") === null);
check("a name at the end of a long answer is read", namesAsk([`${"word ".repeat(2000)}OvenCo.`]).includes("OvenCo."));

// Sources
const src = sourcesFrom([
  { url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "ovens.example" },
  { url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/def", title: "ovens.example" },
  { url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/ghi", title: "Ten best ovens" },
  { url: "https://www.review.example/a", title: "Ten ovens" }, { url: "https://review.example/b", title: null }, { url: "https://review.example/b", title: "again" }, { url: "javascript:alert(1)", title: "x" }, {},
]);
check("Google's own address becomes the site, once; a page is a page", same(src.map((s) => [s.host, s.url]), [["ovens.example", "https://ovens.example/"], ["review.example", "https://www.review.example/a"], ["review.example", "https://review.example/b"]]), src);

// Who is named
const answers = ["OvenCo and Dough Desk lead. OvenCo is cheap.", "Nobody stands out."];
check("only names that stand in that answer", same(namesRead('{"answers":[{"n":1,"names":["OvenCo","ovenco","Dough Desk","Invented Ltd"]},{"n":2,"names":["OvenCo"]}]}', answers), [["OvenCo", "Dough Desk"], []]));
check("an answer left out has none; no list at all is not read", same(namesRead('{"answers":[{"n":2,"names":[]}]}', answers), [[], []]) && namesRead("sorry", answers) === null);

// The result
const row = (question: string, assistant: string, answer: string, names: string[] | null, hosts: string[] = [], problem: string | null = null): Row => ({ question, assistant, answer, names, sources: hosts.map((host) => ({ host, title: host, url: `https://${host}/` })), problem });
const rows = [
  row("Q1", "anthropic", "OvenCo, or BreadWorks.", ["OvenCo", "BreadWorks"], ["review.example", "blog.breadworks.example"]),
  row("Q1", "google", "OvenCo.", ["OvenCo"], ["review.example", "review.example"]),
  row("Q2", "google", "Ovenco or Bakr.", ["Ovenco", "Bakr"], []),
  row("Q2", "anthropic", "", null, [], "its account has no credit left"),
];
const r = resultOf(rows, bw);
check("counts are over the answers that came", r.asked === 4 && r.answers === 3 && r.named === 1 && r.readUs === 1 && r.namesIn === 3, r);
check("rivals by answer, one spelling, never ourselves", same(r.rivals.map((t) => [t.name.toLowerCase(), t.n]), [["ovenco", 3], ["bakr", 1]]), r.rivals);
check("a site once an answer, ours marked", same(r.sites.map((t) => [t.name, t.n, t.ours]), [["review.example", 2, false], ["blog.breadworks.example", 1, true]]), r.sites);
check("names that weren't read are no answer without names", resultOf([row("Q1", "google", "BreadWorks", null)], bw).namesIn === 0 && resultOf([row("Q1", "google", "BreadWorks", null)], bw).named === 1);
check("the sentence", namedLine(r) === "You were named in 1 of 3 answers." && namedLine({ answers: 1, named: 0 }) === "You weren't named in the one answer." && namedLine({ answers: 0, named: 0 }) === "No assistant gave an answer.");
check("⚠ the time before is compared over the same question and assistant only", same(sinceBefore(rows, [row("Q1", "google", "BreadWorks", null), row("Q9", "google", "BreadWorks", null), row("Q2", "anthropic", "BreadWorks", null)], bw), { of: 1, is: 0, was: 1 }));
check("nothing in common, nothing said", sinceBefore(rows, [row("Q9", "google", "x", null)], bw) === null);
const told = byQuestion(rows, bw);
check("by question, assistants in one order", same(told.map((t) => [t.question, t.got, t.named, t.rows.map((x) => x.assistant)]), [["Q1", 2, 1, ["google", "anthropic"]], ["Q2", 1, 0, ["google", "anthropic"]]]), told);
check("the one pressed, else the first that left us out", openAt("0", told) === 0 && openAt(undefined, told) === 1 && openAt("7", told) === 1 && openAt("x", []) === 0);
check("what is missing is said, per assistant", same(missingLines(rows), ["Claude gave no answer to 1 of 2 questions: its account has no credit left."]), missingLines(rows));
check("silence isn't its own reason", missingLines([row("Q1", "google", "", null, [], SILENT)])[0] === "Gemini gave no answer.");
check("all of them missing", missingLines([rows[3]])[0] === "Claude gave no answer: its account has no credit left.");
const angle = ideaAngle("Q1", rows, bw);
check("an idea says who didn't name us, who was named and what was read, without a figure", /Gemini didn't name us/.test(angle) && !/Claude/.test(angle) && /Named instead: OvenCo\./.test(angle) && /review\.example/.test(angle) && !/breadworks/i.test(angle) && !/\d/.test(angle), angle);

// The code
const run = readFileSync("src/lib/ai-answers-run.ts", "utf8"), page = readFileSync("src/app/(app)/measure/ai-answers/page.tsx", "utf8"), act = readFileSync("src/app/actions/ai-answers.ts", "utf8");
check("⚠ no instructions of ours go with a buyer's question", !/systemInstruction|system:/.test(run.slice(run.indexOf("const askLive"), run.indexOf("const WHY"))));
check("⚠ the weekly repeat is an admin's, and off unless ticked", /membership\.role === "ADMIN"\) await setWorkspaceSetting\(workspace\.id, WEEKLY_KEY/.test(act) && /value: "on"/.test(run));
check("⚠ it stops for a pause, a hold, a missing key and a trial", /aiStop\(workspaceId\)/.test(run) && /onFreeTrial/.test(run) && /"ai\.answers"/.test(readFileSync("src/lib/jobs/index.ts", "utf8")));
check("editors only press; anyone may look", /requireRole\("EDITOR"\)/.test(act) && !/dangerouslySetInnerHTML/.test(page));

if (bad) { console.error(`ai-answers: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`ai-answers: all ${n} passed`);
