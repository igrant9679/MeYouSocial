/** How often the engine's posts are about the company: what counts, whose turn it is, and which names look like ours. `npm run eval:about-us` */
import { aboutLine, aboutUs, comparePhrase, ideasRule, inTurn, keepShare, namesSeen, quota, readAbout, readerRule, readersTurn, settleReader, sharePhrase } from "../src/lib/social/about-us";
import { ownOf } from "../src/lib/ai-answers";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const own = ownOf("Example Bakery, Inc.", ["https://examplebakery.com/"], ["Loafly"]);

// ── What is stored ──
check("blank, junk and a share nobody offers: as it comes", [null, "", "x", "[]", "{}", '{"every":7}', '{"every":"2"}', '{"every":null,"also":4}'].every((r) => readAbout(r).every === 0 && !readAbout(r).also.length));
const read = readAbout('{"every":3,"also":["Loafly","Crumb, Loafly","  ",4]}');
check("a share and its names, each once, commas apart", read.every === 3 && read.also.join("|") === "Loafly|Crumb", read);
check("in words", aboutLine(read) === "about one post in three" && aboutLine(readAbout("")) === "as it comes");

// ── What is about us ──
check("the company, a product and the website are", ["At Example Bakery we bake.", "Loafly plans your week.", "loafly's new mode? See Loafly's.", "Order at examplebakery.com today."].every((t) => aboutUs(t, own)));
check("a hashtag, a link and an ordinary word aren't", !aboutUs("Weigh the flour twice. #ExampleBakery #Loafly\n\nhttps://examplebakery.com/rye", own) && !aboutUs("A bakery example: weigh the flour twice.", own));

// ── Whose turn ──
check("nobody counts: never the reader's turn", !readersTurn([true, true], 0) && !readersTurn([], 2));
check("every other: after one about us", readersTurn([true], 2) && !readersTurn([false, true], 2));
check("one in three: until two in a row weren't", readersTurn([false, true], 3) && readersTurn([true, false], 3) && !readersTurn([false, false, true], 3));
const us = (i: string) => i.startsWith("U");
const line = ["U1", "U2", "U3", "R1", "R2", "R3"];
check("as it comes: the order it had", inTurn(line, us, [true], 0).join() === line.join());
check("every other, after one about us", inTurn(line, us, [true], 2).join() === "R1,U1,R2,U2,R3,U3", inTurn(line, us, [true], 2));
check("one in three", inTurn(line, us, [true, false], 3).join() === "R1,R2,U1,R3,U2,U3", inTurn(line, us, [true, false], 3));
check("an empty feed starts with the first", inTurn(line, us, [], 2)[0] === "U1");
check("only ideas about us: they go in their own order, none is lost", inTurn(["U1", "U2"], us, [true], 3).join() === "U1,U2");
check("the list given isn't changed", line.join() === "U1,U2,U3,R1,R2,R3");

// ── The ideas ──
check("how many may be about us", quota(4, 0) === 4 && quota(4, 2) === 2 && quota(4, 3) === 1 && quota(1, 3) === 1 && quota(8, 3) === 2);
check("the writer is told the number and the names, or nothing", /At most 1 of the 4/.test(ideasRule(4, 3, own)) && ideasRule(4, 3, own).includes("Example Bakery, Loafly") && ideasRule(4, 0, own) === "");
check("more than that are left out, the first kept", keepShare(["U1", "U2", "R1", "U3", "R2"], us, 4, 2).join() === "U1,U2,R1,R2" && keepShare(["U1", "U2"], us, 4, 3).join() === "U1" && keepShare(line, us, 4, 0).length === 6);

// ── A post on the reader's turn ──
check("told what to give and what to leave out", /for the reader/.test(readerRule(own)) && readerRule(own).includes("Example Bakery, Loafly"));
const asks: string[] = [];
const says = (t: string | null) => async (_: string, ask: string) => { asks.push(ask); return t; };
check("one that isn't about us is left alone, and nobody is asked", (await settleReader("Weigh it twice.", own, says("x"))) === "Weigh it twice." && !asks.length);
check("one that is gets written once more", (await settleReader("Loafly weighs it twice.", own, says("Weigh it twice."))) === "Weigh it twice." && asks.length === 1 && asks[0].includes("Loafly"));
for (const [why, t] of [["still about us", "Ask Loafly to weigh it."], ["no answer", null], ["blank", "  "]] as const) check(`${why}: the first stands`, (await settleReader("Loafly weighs it.", own, says(t))) === "Loafly weighs it.");
check("a link lost on the way: the first stands", (await settleReader("Loafly weighs it. https://a.example/b", own, says("Weigh it."))).includes("https://a.example/b"));

// ── Names that look like ours ──
const posts = [
  "Funders need time. Crumbson Agents read every file.", "Ask in plain words. Crumbson Copilot answers.", "Bakers log it. Crumbson Agents never decide.", "Flour matters. People decide, and Crumbson helps.",
  "Example Bakery bakes at night.", "Section 508 and FERPA matter in March.", "FERPA again, in March.", "FERPA once more, in May. Bakers know.", "People know. Bakers do too, and people wait.",
];
const seen = namesSeen(posts, own, "We help bakers and agents.");
check("a name that keeps coming back, with its posts; the word after it isn't a name of its own", seen.length === 1 && seen[0].name === "Crumbson" && seen[0].posts === 4, seen);
check("not ours already, not an acronym, not a word that only starts sentences", !namesSeen(["Your flour.", "Your salt.", "Your rye.", "Your yeast."], own).length && !namesSeen(posts, ownOf("X", [], ["Crumbson"]), "agents bakers").length);
check("twice is chance", !namesSeen(posts.slice(0, 2), own).length);
check("not a hashtag", !namesSeen(Array(5).fill("Weigh it. #Crumbson"), own).length);

// ── The card's sentences ──
check("counted in words", sharePhrase(["Loafly a", "b", "c"], own) === "1 of the 3 posts of the last 30 days names you." && sharePhrase(["Loafly", "Loafly b"], own) === "All 2 posts of the last 30 days name you." && sharePhrase(["a", "b"], own) === "None of the 2 posts of the last 30 days name you." && sharePhrase(["Loafly"], own) === "The one post of the last 30 days names you." && sharePhrase([], own) === null,
  [sharePhrase(["Loafly a", "b", "c"], own), sharePhrase(["Loafly", "Loafly b"], own), sharePhrase(["a", "b"], own)]);
const measured = (us: number, other: number) => [...Array(us).fill({ text: "Loafly", engagement: 2 }), ...Array(other).fill({ text: "Weigh it", engagement: 5 }), { text: "Loafly", engagement: null }];
check("compared only with enough of both, unmeasured left out", comparePhrase(measured(8, 8), own) === "Likes, comments and shares on a usual post: 2 when it names you (8 posts), 5 when it doesn't (8)." && comparePhrase(measured(7, 20), own) === null, comparePhrase(measured(8, 8), own));

console.log(`about-us: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
