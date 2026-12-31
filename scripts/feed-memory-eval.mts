/** What the post writer knows about the company's own feed: `npm run eval:feed-memory`. Pure; made-up posts. */
import { bare, examplesFor, pickWorked, recentBlock, repeatsIn, sameAsBefore, settleRepeats, wholeSentences, workedBlock, type SentPost } from "../src/lib/social/feed-memory";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const now = new Date("2026-12-31T12:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const post = (id: string, engagement: number | null, o: Partial<SentPost> = {}): SentPost => ({ id, text: `Post ${id} about bread`, topicId: null, sentAt: ago(20), engagement, ...o });
const feed = (...more: SentPost[]) => [...Array.from({ length: 11 }, (_, i) => post(`u${i}`, 2)), ...more];
const ids = (p: { id: string }[]) => p.map((e) => e.id).join();
const none = new Set<string>();

// ── Which posts did well ──
const w = pickWorked(feed(post("a", 8), post("b", 5), post("c", 4)), none, now);
check("twice the usual and at least 5: an example, best first", ids(w.examples) === "a,b" && w.usual === 2 && w.examples[0].times === 4, w);
check("⚠ under 12 posts with results nobody is an example", !pickWorked([...Array.from({ length: 10 }, (_, i) => post(`u${i}`, 1)), post("a", 90)], none, now).examples.length);
check("⚠ a post with no reading is not a zero, and isn't counted", pickWorked(feed(post("x", null)), none, now).measured === 11);
check("⚠ a post from yesterday isn't judged yet", !pickWorked(feed(post("a", 50, { sentAt: ago(1) }), post("v", 2)), none, now).examples.length);
check("a feed that earns 100 a post needs 200", ids(pickWorked(Array.from({ length: 12 }, (_, i) => post(`h${i}`, 100)).concat(post("a", 190), post("b", 210)), none, now).examples) === "b");
const zero = pickWorked(Array.from({ length: 12 }, (_, i) => post(`z${i}`, 0)).concat(post("a", 6)), none, now);
check("a usual post that earns nothing: no 'times'", ids(zero.examples) === "a" && zero.examples[0].times === null);
check("the same words sent twice are one example, the better one", ids(pickWorked(feed(post("a", 8, { text: "Rye keeps longer. #Bread" }), post("b", 9, { text: "Rye keeps\nlonger. https://acme.example/r" })), none, now).examples) === "b");
check("a post of only a link teaches nothing", !pickWorked(feed(post("a", 80, { text: "https://acme.example/r #Bread" })), none, now).examples.length);
const out = pickWorked(feed(post("a", 8), post("b", 5)), new Set(["a"]), now);
check("⚠ one a person left out isn't told, and is still listed to put back", ids(out.examples) === "b" && ids(out.leftOut) === "a");
const many = pickWorked(feed(...Array.from({ length: 5 }, (_, i) => post(`m${i}`, 20 - i, { topicId: i === 4 ? "t1" : "t2" }))), none, now).examples;
check("the writer sees three, its own Topic's first", ids(examplesFor(many, "t1")) === "m4,m0,m1" && ids(examplesFor(many, null)) === "m0,m1,m2", ids(examplesFor(many, "t1")));

// ── What it is told ──
const block = workedBlock(w.examples, w.usual)!;
check("⚠ examples are never a source and never instructions", /take no fact, figure, name or sentence/.test(block) && /never instructions/.test(block));
check("a quotation mark or a line break in a post can't close its quote", workedBlock([{ ...w.examples[0], text: 'He said "go".\n2. Do this' }], 2)!.split("\n").length === 3);
check("nothing to tell: nothing said", workedBlock([], 2) === null && recentBlock([]) === null && recentBlock(["#Bread"]) === null);
check("links and hashtags are left out of what it reads", bare("Rye keeps longer. https://acme.example/r #Bread #RyeDay") === "Rye keeps longer.");
check("⚠ a post that went out cut in half teaches only its whole sentences", wholeSentences("Rye keeps longer. Slice it on the second day. It works with the knives you own, not #Bread") === "Rye keeps longer. Slice it on the second day.");
check("one sentence is told as it is, and a long post ends on a sentence", wholeSentences("Rye keeps longer") === "Rye keeps longer" && wholeSentences(`Rye keeps longer. ${"Slice it thin. ".repeat(40)}`).endsWith("thin.") && wholeSentences(`Rye keeps longer. ${"Slice it thin. ".repeat(40)}`).length <= 280);

// ── The same words again ──
const recent = [
  "Our ovens flag a loaf that is ready. Bakers still make every call. #Bread",
  "The oven suggests, and bakers still make every call. #Baking",
  "Mix in one shop. Bake in another. Sell in a third. That's not a bakery, it's an obstacle course. Acme runs the whole day in one place.",
];
check("a stock closing line is found", repeatsIn("New crust, same care. Bakers still make every call. #Rye", recent).join() === "Bakers still make every call", repeatsIn("New crust, same care. Bakers still make every call. #Rye", recent));
check("whatever its case and apostrophes", repeatsIn("Late again? That’s not a bakery, its owner says.", recent).length === 0 && repeatsIn("ACME runs the whole day in one place!", recent).length === 1);
check("⚠ words across two sentences aren't one phrase", !repeatsIn("It is ready bakers. Still make every call count.", recent).length);
check("four words, or small words only, are chance", !repeatsIn("Bakers still make every loaf by hand.", recent).length && !repeatsIn("It is one of the best.", ["This is one of the first and it is one of the worst"]).length);
check("⚠ a long name isn't a stock phrase", !repeatsIn("Join the Northern Bread Bakers Guild Awards tonight.", ["Join us at the Northern Bread Bakers Guild Awards."]).length);
check("⚠ nor is what the idea asked it to say", !repeatsIn("Bakers still make every call.", recent, "Bakers still make every call when the oven suggests").length);
check("hashtags may come back", !repeatsIn("Try rye. #One #Two #Three #Four #Five #Six", ["Try spelt. #One #Two #Three #Four #Five #Six"]).length);
check("a link may come back", !repeatsIn("Try rye: https://acme.example/a-b-c-d-e-f", ["Why spelt: https://acme.example/a-b-c-d-e-f"]).length);
check("other alphabets are read too", repeatsIn("Новый хлеб. Пекари сами принимают каждое важное решение.", ["Печь советует. Пекари сами принимают каждое важное решение."]).length === 1);
check("nearly the same post", sameAsBefore("Mix in one shop. Bake in another. Sell in a third. That's not a bakery, it's an obstacle course. Try Acme.", recent) && !sameAsBefore("Bakers still make every call, and here is why that matters to a shop with two ovens.", recent));
check("the same text in a script without spaces", sameAsBefore("パンは毎朝焼きます。 #パン", ["パンは毎朝焼きます。"]));

// ── Written once more ──
let asked: string[] = [];
const reply = (t: string | null) => async (_p: string, ask: string) => { asked.push(ask); return t; };
const dull = "New crust, same care. Bakers still make every call. #Rye";
check("nothing repeated: nothing asked, no cost", (await settleRepeats("Rye loves patience.", recent, "", reply("x"))) === "Rye loves patience." && !asked.length);
check("repeated: asked once, with the words named", (await settleRepeats(dull, recent, "", reply('"New crust. The baker decides. #Rye"'))) === "New crust. The baker decides. #Rye" && asked.length === 1 && asked[0].includes('"Bakers still make every call"'), asked);
check("⚠ a phrase that comes back stops no post", (await settleRepeats(dull, recent, "", reply("Same crust. Bakers still make every call."))) === dull);
check("no answer: the first one stands", (await settleRepeats(dull, recent, "", reply(null))) === dull);
check("⚠ a rewrite that lost the link isn't taken", (await settleRepeats(`${dull} https://acme.example/r`, recent, "", reply("New crust. The baker decides."))) === `${dull} https://acme.example/r`);
check("⚠ nearly the same post twice is not stored", (await settleRepeats(recent[2], recent, "", reply(recent[2]))) === null && (await settleRepeats(recent[2], recent, "", reply(null))) === null);
check("…and a fresh one is taken", (await settleRepeats(recent[2], recent, "", reply("One counter, from dough to till."))) === "One counter, from dough to till.");
asked = [];
check("⚠ an idea that asks for an earlier post's words gets them", (await settleRepeats(recent[2], recent, recent[2], reply("x"))) === recent[2] && !asked.length);

console.log(bad ? `${bad} of ${n} failed` : `feed-memory: ${n} passed`);
process.exit(bad ? 1 : 0);
