/** All the waiting ideas in one look: `npm run eval:idea-sort`. Pure. */
import { readFileSync } from "node:fs";
import { BLANK_WHY, hasBlank, pressText } from "../src/lib/idea-words";
import { BUILDS_WHY, canUndo, choices, decidedSays, keptAfter, lineUp, listIdeas, readSort, readSorted, startsAs, type Waiting } from "../src/lib/idea-sort";
import { keptIdea } from "../src/lib/idea-claims";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const w = (id: string, over: Partial<Waiting> = {}): Waiting => ({ key: `article:${id}`, title: `Idea ${id}`, why: null, kind: "article", topic: null, audience: null, like: [], builds: false, flaw: null, ...over });
const say = (...ideas: object[]) => JSON.stringify({ ideas });
const sort = (ws: Waiting[], ...ideas: object[]) => readSort(say(...ideas), ws, ["Article: Old one"])!;

const three = [w("a"), w("b"), w("c")];
let r = sort(three, { n: 1, say: "yes", why: "It fits." }, { n: 2, say: "no", because: "duplicate", of: "E1", why: "You have it." }, { n: 3, say: "ask", why: "Is there such an offer?" });
check("a yes, a no and a question", r.get("article:a")?.say === "yes" && r.get("article:b")?.say === "no" && r.get("article:c")?.say === "ask", [...r]);
check("a duplicate names what it is the same as", r.get("article:b")?.of === "Article: Old one");
check("⚠ a no without a ground is the person's call", sort(three, { n: 1, say: "no", why: "Meh." }).get("article:a")?.say === "ask");
check("⚠ and one with a made-up ground", sort(three, { n: 1, say: "no", because: "boring", why: "Meh." }).get("article:a")?.say === "ask");
check("⚠ a duplicate of nothing, or of itself", ["E9", "1", 1, "", undefined].every((of) => sort(three, { n: 1, say: "no", because: "duplicate", of, why: "Same." }).get("article:a")?.say === "ask"));
check("a number may come as a number", sort(three, { n: 1, say: "no", because: "duplicate", of: 2, why: "Same." }).get("article:a")?.of === "Idea b");
r = sort(three, { n: 1, say: "no", because: "duplicate", of: 2, why: "Same." }, { n: 2, say: "no", because: "duplicate", of: 1, why: "Same." });
check("⚠ two alike are never both thrown out", [...r.values()].filter((e) => e.say === "no").length === 1, [...r]);
check("and the one kept back has no ground on it", [...r.values()].filter((e) => e.say === "ask").every((e) => !e.because));
r = sort(three, { n: 1, say: "no", because: "duplicate", of: 2, why: "Same." }, { n: 2, say: "no", because: "off_brand", why: "Not yours." });
check("⚠ nor one that is the same as an idea going out", r.get("article:a")?.say === "ask");
r = sort([w("a", { like: ["article:b"] }), w("b", { like: ["article:a"] })], { n: 1, say: "yes", why: "x." }, { n: 2, say: "yes", why: "x." });
check("⚠ two alike are never both suggested", r.get("article:a")?.say === "yes" && r.get("article:b")?.say === "ask" && r.get("article:b")?.of === "Idea a", [...r]);
check("⚠ an idea with a flaw is never suggested", sort([w("a", { flaw: BLANK_WHY })], { n: 1, say: "yes", why: "x." }).get("article:a")?.why === BLANK_WHY);
check("but it can be turned down", sort([w("a", { flaw: BLANK_WHY })], { n: 1, say: "no", because: "too_broad", why: "x." }).get("article:a")?.say === "no");
check("⚠ an update or a share of an article is no copy of it", sort([w("a", { builds: true })], { n: 1, say: "no", because: "duplicate", of: "E1", why: "You have it." }).get("article:a")?.why === BUILDS_WHY && sort([w("a", { builds: true }), w("b")], { n: 1, say: "no", because: "duplicate", of: 2, why: "Same." }).get("article:a")?.say === "no");
check("an idea it forgot isn't in the answer", sort(three, { n: 1, say: "yes", why: "x." }).size === 1);
check("nor one without a reason, a strange word or a number that isn't there", sort(three, { n: 1, say: "yes" }, { n: 2, say: "maybe", why: "x." }, { n: 9, say: "yes", why: "x." }).size === 0);
check("the first answer for an idea counts", sort(three, { n: 1, say: "yes", why: "x." }, { n: 1, say: "ask", why: "y." }).get("article:a")?.say === "yes");
check("prose around the JSON is fine", readSort(`Here you go:\n${say({ n: 1, say: "yes", why: "x." })}\nBye`, three, [])?.size === 1);
check("no JSON is no answer", readSort("I can't do that.", three, []) === null);
check("markup in a reason is dropped, and a long one cut at a word", (() => { const e = sort(three, { n: 1, say: "yes", why: `<b>Good</b> ${"word ".repeat(100)}` }).get("article:a")!; return !e.why.includes("<") && e.why.length <= 301 && e.why.endsWith("word…"); })());

const s = readSorted(JSON.stringify({ at: "2027-01-01T00:00:00Z", items: Object.fromEntries(sort(three, { n: 1, say: "yes", why: "x." }, { n: 2, say: "no", because: "past", why: "x." })) }));
const line = lineUp([{ key: "article:a", title: "Idea a" }, { key: "article:b", title: "Idea b" }, { key: "article:c", title: "Idea c" }], s);
check("the ideas by what is suggested", line.yes.length === 1 && line.no.length === 1 && line.ask.length === 0 && line.unread.length === 1);
check("⚠ an idea worded anew is read again", lineUp([{ key: "article:a", title: "Another" }], s).unread.length === 1);
check("a broken row reads as nothing suggested", readSorted("{oops").at === "" && readSorted(null).at === "" && readSorted("3").at === "");
check("the choices start from the suggestion", startsAs(line.yes[0].e) === "approve" && startsAs(line.no[0].e) === "reject" && startsAs({ title: "", say: "ask", why: "" }) === "leave");
check("⚠ what a person left stays left", startsAs({ ...line.yes[0].e, left: true }) === "leave" && startsAs({ ...line.no[0].e, left: true }) === "leave");
const c = choices([["d:article:a1", "approve"], ["d:video:b2", "reject"], ["d:social:c3", "leave"], ["d:article:x", "delete"], ["article:a", "approve"], ["d:script:a", "approve"], ["d:article:a/b", "approve"]]);
check("only the page's own fields are answers", c.size === 3 && c.get("video:b2") === "reject", [...c]);

const got = new Map([["article:a", { title: "Idea a", say: "yes" as const, why: "new" }]]);
const was = { "article:a": { title: "Idea a", say: "yes" as const, why: "old", left: true as const }, "article:b": { title: "Idea b", say: "no" as const, why: "old", left: true as const }, "article:gone": { title: "Gone", say: "yes" as const, why: "old" } };
const kept = keptAfter(was, got, ["article:a", "article:b", "article:new"], false), anew = keptAfter(was, got, ["article:a", "article:b"], true);
check("⚠ read again, an idea a person left stays left", kept["article:a"].left === true && kept["article:a"].why === "new");
check("the others keep their suggestion, and those decided go", kept["article:b"].why === "old" && Object.keys(kept).length === 2, kept);
check("⚠ suggesting again leaves no old suggestion standing", lineUp([{ key: "article:b", title: "Idea b" }], { at: "", items: anew }).unread.length === 1 && keptAfter(anew, new Map([["article:b", { title: "Idea b", say: "yes", why: "x" }]]), ["article:b"], false)["article:b"].left === true);
check("an idea worded anew starts afresh", !keptAfter(was, new Map([["article:a", { title: "Other words", say: "yes", why: "x" }]]), ["article:a"], false)["article:a"].left);

const now = Date.parse("2027-01-02T00:00:00Z");
const last = (over: object) => ({ ...s, last: { at: "2027-01-01T12:00:00Z", by: "me", yes: ["article:a"], no: [], ...over } });
check("my last press can be taken back", canUndo(last({}), "me", now));
check("⚠ not somebody else's, an old one or an empty one", !canUndo(last({}), "you", now) && !canUndo(last({ at: "2026-12-30T00:00:00Z" }), "me", now) && !canUndo(last({ yes: [] }), "me", now) && !canUndo(s, "me", now));

check("the button says what it does", pressText(12, 9) === "Approve 12, reject 9" && pressText(1, 0) === "Approve 1 idea" && pressText(0, 3) === "Reject 3 ideas" && /first/.test(pressText(0, 0)));
check("and the notice what happened", decidedSays(12, 9, 4, 0) === "12 ideas approved, 9 rejected. 4 ideas stay waiting." && decidedSays(0, 1, 1, 2) === "1 idea rejected. 1 idea stays waiting. 2 ideas had been decided already." && decidedSays(0, 0, 0, 3) === "Nothing was decided. 3 ideas had been decided already.");

check("a blank in a title", ["How [Industry Leader] Runs Its Awards", "What [Your Company] Does", "{Customer} cut its work", "A Plan for [Your Target Audience]", "Save XX% of Your Time", "Save $X a Month", "Inside [insert tool]"].every(hasBlank));
check("⚠ brackets that belong there", ["Grants 101 [Full Guide]", "The 2026 Rules [PDF]", "Budgets 101 [Your Guide]", "Award Management [Company Tour]", "A $10 Fix", "XL Budgets", "Why Product Teams Fail", "Case Study (Customer Story)"].every((t) => !hasBlank(t)), ["Grants 101 [Full Guide]", "The 2026 Rules [PDF]", "Award Management [Company Tour]", "A $10 Fix", "XL Budgets", "Why Product Teams Fail", "Case Study (Customer Story)"].filter(hasBlank));
check("⚠ a proposed idea with a blank is never kept", keptIdea({ title: "How [Industry Leader] Runs Its Awards", why: null }, "") === null && keptIdea({ title: "How a College Runs Its Awards", why: null }, "") !== null);
check("the list says what each idea is", listIdeas([w("a", { topic: "Grants", audience: "Deans", why: "Because\nof this" })]) === "1. (article; topic: Grants; for: Deans) Idea a\n   Because of this");
check("the purpose is placed in all three lists", ["ai-spend", "llm/tiers", "writing-language"].every((f) => readFileSync(`src/lib/${f}.ts`, "utf8").includes('"ideas.sort"')));

console.log(bad ? `idea-sort: ${bad} of ${n} FAILED` : `idea-sort: all ${n} passed`);
process.exit(bad ? 1 : 0);
