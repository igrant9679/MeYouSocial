// Answers said aloud, sorted into an article's questions: which words land where, and that none of them is the AI's. src/lib/said-answers.ts.
//   npx tsx scripts/said-answers-eval.mts   (npm run eval:said-answers)
import { readFileSync } from "node:fs";
import { ANSWER_MAX } from "../src/lib/ask-expert";
import { addedTo, allInOne, numbered, onlyWaiting, placed, saidLine, SORT_SYSTEM, sortQuestions, spokenSentences } from "../src/lib/said-answers";

let n = 0, bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, got === undefined ? "" : JSON.stringify(got)); } };
const src = (f: string) => readFileSync(f, "utf8");

const asks = [{ key: "f1:0", q: "How long do you rest the dough?" }, { key: "f1:1", q: "How much flour do you waste?" }, { key: "f2:0", q: "Name one bakery." }];
const said = "Question one, how long do you rest the dough?\nWe rest it for 18 hours. In the U.S. shop it is 20.\nThe waste. That is about 2.5 kilos a week. Oh, and the dough, it is never under 16 hours. We also bake for three schools every Friday morning.";
const s = spokenSentences(said);
check("one sentence at a time, an abbreviation and a decimal don't end one", s.length === 7 && s[2] === "In the U.S. shop it is 20." && s[4] === "That is about 2.5 kilos a week.", s);
check("two speakers never share a sentence", spokenSentences("yes we do\nno never").length === 2);
check("sentences without a space between them", spokenSentences("我们休息一天。然后烤。").length === 2);

const r = placed('```json\n{"answers":[{"question":1,"sentences":[6,2,3]},{"question":2,"sentences":[4,5]}],"aside":[1,7]}\n```', asks, s)!;
check("each answer is in its box, in the order it was said, letter for letter", r.answers["f1:0"] === "We rest it for 18 hours. In the U.S. shop it is 20. Oh, and the dough, it is never under 16 hours." && r.answers["f1:1"] === "The waste. That is about 2.5 kilos a week.", r);
check("a question nobody answered gets nothing", !("f2:0" in r.answers));
check("⚠ an answer the AI sets aside is shown all the same", r.rest === "We also bake for three schools every Friday morning.", r.rest);
check("…and a question read aloud isn't", !/Question one/.test(r.rest));
check("what it forgot is shown", placed('{"answers":[{"question":1,"sentences":[2]}]}', asks, s)!.rest.includes("never under 16 hours"));
const odd = placed('{"answers":[{"question":9,"sentences":[1]},{"question":"2","sentences":["4",5,5,99,-1,"x"]},{"question":2,"sentences":[2]},{"question":3,"sentences":[]},null],"aside":"no"}', asks, s);
check("numbers that don't exist are ignored, a question given twice is joined", odd?.answers["f1:1"] === "We rest it for 18 hours. The waste. That is about 2.5 kilos a week." && Object.keys(odd.answers).length === 1, odd);
check("words of its own never reach a box", !JSON.stringify(placed('{"answers":[{"question":1,"sentences":[2],"text":"We rest it for 90 hours."}]}', asks, s)).includes("90"));
check("a reply that can't be read is no answer", [placed("I can't", asks, s), placed("{", asks, s), placed('{"aside":[1]}', asks, s)].every((x) => x === null));
const long = Array.from({ length: 60 }, (_, i) => `This is sentence number ${i} of a very long answer about dough.`);
const full = allInOne(asks[0], long);
check("⚠ what doesn't fit a box is shown, never cut", full.answers["f1:0"].length <= ANSWER_MAX && full.answers["f1:0"].endsWith("dough.") && `${full.answers["f1:0"]} ${full.rest}` === long.join(" "), full.rest.length);
const gap = allInOne(asks[0], ["a".repeat(ANSWER_MAX - 10) + ".", "This one is far too long to fit.", "Short."]);
check("⚠ nothing later slips in after a sentence that didn't fit", !gap.answers["f1:0"].includes("Short.") && gap.rest === "This one is far too long to fit. Short.", gap.rest);
check("one question takes all of it", allInOne(asks[2], s).answers["f2:0"].includes("three schools") && !allInOne(asks[2], s).rest);

check("an empty box takes it, a filled one keeps its words above", addedTo(" ", "New.") === "New." && addedTo("Old.", "New.") === "Old.\n\nNew.");
check("the same twice is there once", addedTo("Old.\n\nNew.", "New.") === "Old.\n\nNew.");
check("no room beside what stands there: null, never cut", addedTo("x".repeat(ANSWER_MAX - 3), "New.") === null);

const box = (value: string, defaultValue: string, offer = true) => ({ value, defaultValue, hasAttribute: () => offer });
check("⚠ words that only wait in an untouched box give way to what was said, whatever their line ends", onlyWaiting(box("A page's words.\nTwo.", "A page's words.\r\nTwo.")));
check("…typed ones, and a saved answer, never do", ![box("My words.", "A page's words."), box("Saved.", "Saved.", false), box("", "")].some(onlyWaiting));
check("nobody sorted it: said as that, not as nothing said", /no AI answered/.test(saidLine({ filled: 0, asked: 7, unclear: 0, gaps: "", press: "x", unsorted: true })));
check("says what is filled and what to press", saidLine({ filled: 3, asked: 7, unclear: 0, gaps: "", press: "Send your answers" }) === "3 of 7 questions filled in with what was said, written down by AI. Read the boxes over, names and figures first, then press Send your answers.");
check("one question, unclear words and a gap", saidLine({ filled: 1, asked: 1, unclear: 2, gaps: " Missing.", press: "Answer" }).startsWith("1 of 1 question filled in") && /2 places are marked \[unclear\]\. Missing\.$/.test(saidLine({ filled: 1, asked: 1, unclear: 2, gaps: " Missing.", press: "Answer" })));
check("nothing placed is said", /Nothing that was said could be put in a box/.test(saidLine({ filled: 0, asked: 7, unclear: 0, gaps: "", press: "x" })));
check("the AI sees numbers on both sides", sortQuestions(asks).includes("2. How much flour") && numbered(s).startsWith("[1] Question one"));
check("it is told to answer in numbers", /"sentences":\[2,3\]/.test(SORT_SYSTEM));

const route = src("src/app/api/blog/answers-said/route.ts"), run = src("src/lib/said-answers-run.ts"), part = src("src/components/SayAnswers.tsx");
check("⚠ nothing is stored by it", !/\bdb\b|blogFinding\.|update\(|create\(/.test(route + run));
check("⚠ no word of it is logged", ![...(route + run).matchAll(/console\.\w+\(([^;]*)/g)].some((m) => /heard|text|sentences|said\b(?!-)/.test(m[1])));
check("what was said is quoted for the AI", /quoteForPrompt\("the recording"/.test(run) && /QUOTED_MATERIAL_RULE/.test(run));
check("the link's token isn't in an address", !/token=/.test(part) && /x-answer-link/.test(part) && /x-answer-link/.test(route));
check("a link has its own limit", /recordingsPerLink/.test(route));
const keys = src("src/components/InboxKeys.tsx");
check("⚠ the Inbox's key A asks first while unread words stand in the boxes", /data-inbox-said/.test(keys) && /data-said-unread/.test(keys) && /data-said-unread/.test(part) && /data-inbox-said=/.test(src("src/components/InboxItem.tsx")));
check("every answer box says which question it is", ["src/components/AnswerBox.tsx", "src/components/AnswerByLink.tsx"].every((f) => /data-answer-for=\{/.test(src(f))));
const config = src("next.config.ts");
check("the microphone's rule and the Record button are one switch", /microphone=\(\$\{MIC_ON_PAGES/.test(config) && /MIC_ON_PAGES && <button/.test(part));
console.log(bad ? `said-answers: ${bad} of ${n} failed` : `said-answers: all ${n} passed`);
process.exit(bad ? 1 : 0);
