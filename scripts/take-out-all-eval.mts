import * as T from "../src/lib/take-out";
import { askAll, settle, shareOut, TAKE_OUT_ALL_SYSTEM, together, type Pressed } from "../src/lib/take-out-all";

/** One look for all of an article's open questions, the pure half: `npm run eval:take-out-all`. */
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const same = (h: string) => h;

const art: T.Article = {
  title: "Renewals", metaDescription: "Up to 40% are lost. A checklist.",
  body: [
    "<h2>The 40% trap</h2>",
    "<p>Renewals are easy to miss. 40% of them are lost. It takes sixteen hours a week. Set a date for each.</p>",
    "<p>One college lost a whole round.</p>",
    "<p>Send a reminder two weeks before.</p>",
    "<p>40% are lost.</p>", "<p>40% are lost.</p>",
  ].join("\n"),
};
const parts = T.partsOf(art);
const ids = ["rate", "hours", "story", "formats"], heads = ["Back the 40% claim", "Who measured it?", "Name the college", "Say which formats you take"], abouts = ["Where is the 40% from?", "Who measured the sixteen hours?", "Which college was it?", "Which file formats do you take?"];
const qs = ids.map((id, i) => ({ id, title: abouts[i], head: heads[i], about: abouts[i] }));
const reply = (changes: unknown) => JSON.stringify({ changes });
const full = [
  { part: 2, for: [1], text: "A checklist." }, { part: 3, for: [1], text: "Keep renewals on time" },
  { part: 4, for: [1, 2], text: "Renewals are easy to miss. Set a date for each." }, { part: 5, for: [3], text: "" },
  { part: 7, for: [1], text: "" }, { part: 8, for: [1], text: "" },
];
const look = (changes: unknown, at = "2027-01-01T10:00:00Z") => shareOut(reply(changes), parts, same, qs, at)!;
const rows = (found: T.TakeOut[]) => qs.map((q, i) => ({ ...q, takeOut: JSON.stringify(found[i]) }));
const t = together(rows(look(full)))!;

check("the model is told every question by its number, and to give the numbers back", askAll(qs).includes("(2) Who measured") && TAKE_OUT_ALL_SYSTEM.includes('"for"') && TAKE_OUT_ALL_SYSTEM.startsWith(T.TAKE_OUT_RULES));
check("each place once, in the article's order, the same sentence twice as one", t.edits.map((e) => e.i).join() === "1,3,4,6", t.edits);
check("a place two questions rest on names both", t.edits[1].by!.join() === "rate,hours");
check("a heading that is only the claim is offered new words", t.left.length === 1 && t.left[0].then === "Keep renewals on time" && t.left[0].by!.join() === "rate", t.left);
check("a question nothing rests on is one that asks for more", t.more.map((m) => m.id).join() === "formats" && t.members.length === 4);

const all: Pressed = { take: [1, 3, 4, 6], words: new Map([[2, "Keep renewals on time"]]), close: ["formats"] };
const s = settle(t, all);
const next = T.applyEdits(art, s.edits)!;
check("everything ticked: all out, every question settled", !/40%|sixteen|college/.test(next.body + next.metaDescription) && next.body.includes("<h2>Keep renewals on time</h2>") && next.body.includes("Send a reminder") && s.out.join() === "rate,hours,story" && s.dismissed.join() === "formats" && !s.open.length && s.worded === 1, { s, next });
const noHead = settle(t, { ...all, words: new Map() });
check("⚠ a heading left as it is keeps its question open, and only that one", noHead.open.join() === "rate" && noHead.out.join() === "hours,story", noHead);
const noTick = settle(t, { ...all, take: [1, 4, 6] });
check("⚠ a place left unticked keeps every question that rests on it open, and stays in the text", noTick.open.join() === "rate,hours" && noTick.out.join() === "story" && T.applyEdits(art, noTick.edits)!.body.includes("sixteen hours"), noTick);
check("a question that asks for more stays when it isn't ticked", settle(t, { ...all, close: [] }).open.join() === "formats");
check("⚠ only what nothing rests on can be closed by its own tick", settle(t, { take: [], words: new Map(), close: ["rate", "formats", "elsewhere"] }).dismissed.join() === "formats");
check("nothing ticked: nothing to do", ((x) => !x.edits.length && !x.dismissed.length && !x.out.length)(settle(t, { take: [], words: new Map(), close: [] })));

const rest = together(rows(look(full)).filter((q) => q.id !== "rate"))!;
check("⚠ a question answered since: what rested on it stays, and so does a question that shared a place with it", rest.edits.map((e) => e.i).join() === "4" && rest.members.find((m) => m.id === "hours")!.stays && !rest.more.some((m) => m.id === "hours") && settle(rest, all).open.join() === "hours", rest);
const twice = together(rows(look([{ part: 4, for: [1], text: "Renewals are easy to miss. It takes sixteen hours a week. Set a date for each." }, { part: 4, for: [2], text: "Renewals are easy to miss. 40% of them are lost. Set a date for each." }])))!;
check("⚠ a part named twice: the second question isn't taken for settled", twice.edits.length === 1 && settle(twice, { take: [3], words: new Map(), close: ids }).open.join() === "hours", twice);
check("⚠ a change that adds a figure is no change, and its question stays open", ((x) => x.edits.length === 0 && x.left.length === 1 && settle(x, all).open.includes("story"))(together(rows(look([{ part: 5, for: [3], text: "One college lost 12 awards." }])))!));
check("a change for no question of ours isn't shown", !together(rows(look([{ part: 5, for: [9], text: "" }, { part: 5, text: "" }])))!.edits.length);
check("one question and no number given: it is that one's", shareOut(reply([{ part: 5, text: "" }]), parts, same, [qs[2]], "x")![0].edits.length === 1);
check("a reply that can't be read is not 'nothing rests on them'", shareOut("I can't", parts, same, qs, "x") === null && shareOut('{"changes":[]}', parts, same, qs, "x")!.length === 4);
check("⚠ the article states the figure the question is about and the model named no place: it isn't offered to close", ((x) => x.unsettled.map((m) => m.id).join() === "rate" && x.more.map((m) => m.id).join() === "hours,story,formats" && settle(x, { take: [], words: new Map(), close: ids }).open.join() === "rate")(together(rows(look([])))!));
check("an older look, and one for a single question, aren't in the newest look for all", ((x) => x.members.length === 3)(together([{ id: "old", title: "", takeOut: JSON.stringify(look(full, "2026-12-31T10:00:00Z")[0]) }, { id: "own", title: "", takeOut: JSON.stringify({ at: "2028-01-01", edits: [], problem: null }) }, ...rows(look(full)).slice(1)])!));
check("no look yet: nothing", together(qs.map((q) => ({ ...q, takeOut: null }))) === null);
const many: T.Article = { body: Array.from({ length: 40 }, (_, i) => `<p>Claim ${i}.</p>`).join("") };
const big = shareOut(reply(Array.from({ length: 40 }, (_, i) => ({ part: i + 1, for: [i < 30 ? 1 : 2], text: "" }))), T.partsOf(many), same, [{ id: "a", head: "", about: "" }, { id: "b", head: "", about: "" }], "x")!;
check("⚠ more places than are shown: the questions left short stay open", big[0].stays === true && big[1].stays === true && big[0].edits.length === 24, big.map((b) => b.edits.length));

console.log(bad ? `${bad} of ${n} failed` : `take-out-all: all ${n} passed`);
process.exit(bad ? 1 : 0);
