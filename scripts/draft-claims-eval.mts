/** A fresh draft is read for what nobody gave the writer. Pure: `npm run eval:draft-claims`. */
import { amountsIn, linkAfterClaim, unsourcedFields, unsourcedIn, withoutClaims, unwrap, claimsIn, inventedIn, outLine, settleDraft, settleInvented, takenOutOf, type Given } from "../src/lib/draft-claims";
import { sentencesOf } from "../src/lib/sentences";
import { partsOf } from "../src/lib/take-out";
import { claimsFromMarkers, countMarkers, hasRow, markerText } from "../src/lib/citations-extract";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const none: Given = { facts: "", brief: "" };
const id = (h: string) => h;
const flags = (html: string, g = none) => claimsIn(partsOf({ body: html }), g);
const is = (s: string, g = none) => flags(`<p>${s}</p>`, g).length === 1;

for (const s of [
  "About 40% of renewals are lost to paperwork.", "Roughly 40 percent of renewals are lost.", "One in three applicants gives up.", "4 out of 5 schools agree.", "Staff spend $12,000 a year on it.",
  "Teams finish 3x faster.", "It costs 2.5 million a year.", "Studies show that reminders work.", "According to a recent industry survey, reminders work.", "A 2023 study by the Reporting Institute found that forms are too long.",
  "Experts agree that forms are too long.", "One mid-sized foundation cut its review time in half.", "Our clients report fewer late forms.", "In our own data, renewals drop in March.", "We've analyzed thousands of forms.",
  "“We stopped chasing people for papers every spring,” said a program director.", "Un 40 % de las becas se pierde.",
]) check(`a claim: ${s}`, is(s));
for (const s of ["Set a date for each renewal.", "The report shows who is late.".replace("shows", "lists"), "Send three reminders in two weeks.", "Your organization can cut the work.", "A form has five parts.", "In 2026 the rules change."]) check(`no claim: ${s}`, !is(s), flags(`<p>${s}</p>`));

check("⚠ a report that shows something may be a feature: the AI may say it's fine", (() => { const r = settleDraft("<p>The report shows who is late.</p><p>Research shows that forms are long.</p>", none, JSON.stringify({ claims: [{ n: 1, is: "fine" }, { n: 2, is: "fine" }], changes: [] }), id); return r.marked === 1 && r.body.startsWith("<p>The report shows who is late.</p>"); })());
check("your own data is yours", !is("Plan the next round according to your data."));
check("a marker, before or after the full stop, is enough", !is("40% are lost [NEEDS SOURCE].") && !is("40% are lost. [NEEDS SOURCE]") && flags("<p>40% are lost. [NEEDS SOURCE] Then 60% leave.</p>").length === 1);
const given: Given = { facts: "We are a grants firm. Our software cut review time by 40% for scholarship teams.\nGuide: https://example.org/guide", brief: "Why 1 in 3 renewals fail\nWhat late forms cost" };
check("what the company told the writer is no made-up claim", !is("Review time fell by 40% for scholarship teams.", given));
check("⚠ the same figure about something else is", is("Late forms cost 40% of the budget.", given));
check("⚠ a link nobody gave proves nothing; one they gave does", is('As <a href="https://made.up/study">a study</a> found, 40% leave.', given) && !is('As <a href="https://example.org/guide">the guide</a> says, 70% leave.', given));
check("a figure from the title or the outline is mentioned", flags("<p>1 in 3 renewals fail.</p>", given)[0]?.mentioned === true && flags("<p>70% of renewals fail.</p>", given)[0]?.mentioned === false);
check("sentences keep their markup and their marker", sentencesOf("<strong>One.</strong> Two. [NEEDS SOURCE] Three.").join("|") === "<strong>One.</strong>|Two. [NEEDS SOURCE]|Three.", sentencesOf("<strong>One.</strong> Two. [NEEDS SOURCE] Three."));

const body = '<h2>Why it matters</h2>\n<p>Forms are easy to miss. One foundation cut its late forms by 70% in a year. Send a reminder.</p>\n<h2>Costs</h2>\n<ul>\n<li>Keep 10% of the budget back</li>\n<li>The federal rate is 15%</li>\n</ul>\n<p>Studies show that short forms work.</p>';
const c = flags(body);
check("four sentences are asked about", c.length === 4, c);
const reply = (claims: object[], changes: object[]) => JSON.stringify({ claims, changes });
const good = settleDraft(body, none, reply([{ n: 1, is: "out" }, { n: 2, is: "fine" }, { n: 3, is: "source" }, { n: 4, is: "fine" }], [{ part: 2, text: "Forms are easy to miss. Send a reminder." }]), id);
check("made up: gone; advice: left; a fact: marked", good.out.length === 1 && /70%/.test(good.out[0]) && good.body.includes("Forms are easy to miss. Send a reminder.") && good.body.includes("Keep 10% of the budget back</li>") && good.body.includes("The federal rate is 15% [NEEDS SOURCE]</li>"), good);
check("⚠ the AI can't call a study fine", good.body.includes("short forms work. [NEEDS SOURCE]</p>") && good.marked === 2, good);
check("everything else is as it was", good.body.startsWith("<h2>Why it matters</h2>\n<p>") && good.body.includes("</p>\n<h2>Costs</h2>\n<ul>\n<li>"));
const silent = settleDraft(body, none, null, id);
check("⚠ no answer from the AI: every one is marked, nothing goes", silent.marked === 4 && silent.out.length === 0 && countMarkers(silent.body) === 4, silent);
check("⚠ an unreadable answer is no answer", settleDraft(body, none, "Sure! All fine.", id).marked === 4);
const grown = settleDraft(body, none, reply([{ n: 1, is: "out" }], [{ part: 2, text: "Forms are easy to miss. One foundation cut its late forms by 90%. Send a reminder." }]), id);
check("⚠ a new figure instead of the old one is refused, and the sentence marked", grown.out.length === 0 && !grown.body.includes("90%") && /by 70% in a year\. \[NEEDS SOURCE\]/.test(grown.body), grown);
const two = "<p>One school saved $9,000. The state pays 15% of the cost. Plan early.</p>";
const greedy = settleDraft(two, none, reply([{ n: 1, is: "out" }, { n: 2, is: "source" }], [{ part: 1, text: "Plan early." }]), id);
check("⚠ taking out one claim can't take another with it", greedy.out.length === 0 && greedy.marked === 2 && greedy.body.includes("15%"), greedy);
const brief: Given = { facts: "", brief: "Why 70% of late forms are lost" };
check("⚠ a figure from the title is marked, never taken out", (() => { const r = settleDraft(body, brief, reply([{ n: 1, is: "out" }], [{ part: 2, text: "Forms are easy to miss. Send a reminder." }]), id); return r.out.length === 0 && r.body.includes("70% in a year. [NEEDS SOURCE]"); })());
const sole = "<h2>One</h2>\n<p>One school saved $9,000.</p>\n<h2>Two</h2>\n<p>Plan early.</p>";
const empty = settleDraft(sole, none, reply([{ n: 1, is: "out" }], [{ part: 2, text: "" }]), id);
check("⚠ a section is never left with only its heading", empty.out.length === 0 && empty.marked === 1, empty);
check("an item that goes takes its list along", !/<ul|<li/.test(settleDraft("<p>Plan.</p><ul><li>One school saved $9,000</li></ul>", none, reply([{ n: 1, is: "out" }], [{ part: 2, text: "" }]), id).body));
check("a made-up link goes with its marker", settleDraft('<p>A <a href="https://made.up/x">study</a> of 40% of schools.</p>', none, null, id).body === "<p>A study of 40% of schools. [NEEDS SOURCE]</p>");
check("a heading isn't marked", settleDraft("<h2>Why 40% leave</h2><p>They leave.</p>", none, null, id).marked === 0);
check("a clean draft is untouched", settleDraft("<p>Plan  early.</p>\n\n\n\n<p>Go.</p>", none, null, id).body === "<p>Plan  early.</p>\n\n\n\n<p>Go.</p>");
check("the same block twice: each is dealt with", settleDraft("<p>40% leave.</p><p>40% leave.</p>", none, null, id).marked === 2);
check("running it again changes nothing", settleDraft(silent.body, none, null, id).body === silent.body);

const li = "<ul><li>Keep receipts</li><li>40% of forms are late [NEEDS SOURCE]</li></ul><p>Send it. 15% is the rate. [NEEDS SOURCE] Go on.</p>";
check("a list item's claim is the item alone", claimsFromMarkers(markerText(li), 9).join("|") === "40% of forms are late|15% is the rate.", claimsFromMarkers(markerText(li), 9));
check("a row kept with the words before it is still that claim's", hasRow([{ claim: "Keep receipts 40% of forms are late" }], "40% of forms are late") && !hasRow([{ claim: "Keep receipts" }], "40% of forms are late"));

check("the line", outLine(0) === null && /^One statement was taken out/.test(outLine(1)!) && /^3 statements were/.test(outLine(3)!));
check("what was taken out is read back", takenOutOf('{"takenOut":["a",3]}').join() === "a" && !takenOutOf("{}").length && !takenOutOf(null).length && !takenOutOf("x").length);
const facts = "Company: Acme Grants\nWhat it does: Our software cut review time by 40% for scholarship teams.\n<p>In 2025 the state raised the match to 15% of the award.</p><p>Plan early.</p>";
check("a post: made up is found, given isn't, tags and links are left alone", inventedIn("Late forms cost 1 in 3 awards.\n\nReview time fell 40% for scholarship teams. The state match is now 15% of the award.\nhttps://example.org/a?b=40%25\n#Grants", facts).join() === "Late forms cost 1 in 3 awards.", inventedIn("Late forms cost 1 in 3 awards.\n\nReview time fell 40% for scholarship teams. The state match is now 15% of the award.\nhttps://example.org/a?b=40%25\n#Grants", facts));
const tell: string[] = [];
const via = (reply: string | null) => (_p: string, ask: string) => { tell.push(ask); return Promise.resolve(reply); };
check("a clean post isn't sent back", (await settleInvented("Plan early.", facts, via("x"))) === "Plan early." && tell.length === 0);
check("a made-up one is written once more, told which words", (await settleInvented("Studies show that 40% quit.", facts, via("Plan early."))) === "Plan early." && tell.length === 1 && tell[0].includes("Studies show that 40% quit."));
check("⚠ still made up, or no answer: nothing is stored", (await settleInvented("Studies show it.", facts, via("Research shows it."))) === null && (await settleInvented("Studies show it.", facts, via(null))) === null);
const wrapped = "Founded in 2010, Acme has\nprocessed over 165 million applications and paid more than $569 million\nin awards across 200+ organizations, including\nUniversities.\n\n-\nPre-Award: forms\n- 40 staff\n- Two offices";
check("⚠ a description pasted with broken lines still gives its figures", !inventedIn("Since 2010, Acme has processed 165 million applications and paid $569 million in awards.", wrapped).length, inventedIn("Since 2010, Acme has processed 165 million applications and paid $569 million in awards.", wrapped));
check("…and a figure it doesn't give is still found", inventedIn("Since 2010, Acme has processed 170 million applications.", wrapped).length === 1);
check("a list keeps its lines", unwrap(wrapped).split("\n").filter(Boolean).length === 6 && unwrap("40% of schools\nTwo offices") === "40% of schools\nTwo offices" && unwrap("It ends here.\nand goes on") === "It ends here.\nand goes on", unwrap(wrapped));
// Turn by turn, what slipped through or was stopped for nothing (31 December 2026).
for (const s of ["Half of all applicants never finish the form.", "Two-thirds of donors give once.", "Roughly forty percent of renewals are lost.", "1.5M nonprofits file each year.", "Research from Harvard shows it works.", "A client in Ohio halved its workload.", "We helped a community foundation cut review time in half.", "“It saved us weeks,” says one program director."]) check(`found: ${s}`, is(s) && inventedIn(s, "").length === 1);
for (const s of ["Our report shows who is late.", "Your data shows where you lose people.", "Open a 401K for staff.", "What began in 2012 as a digital agency grew into something broader.", "Half of the work is listening."]) check(`no claim: ${s}`, !is(s), s);
for (const s of ["Aim for 80% complete by Friday.", "Give 100% to your mission.", "If you raise $5,000, thank every donor.", "Say you award $10,000 to each student."]) check(`a post may advise: ${s}`, !inventedIn(s, "").length);
for (const s of ["Save 40% of your staff's time with one form.", "If you're like 40% of nonprofits, you file late.", "Try it and spend 40% less time.", "Imagine it: studies show 40% leave."]) check(`⚠ advice doesn't cover a promise: ${s}`, inventedIn(s, "").length === 1);
check("one amount, however it is written", ["165M+", "165 million", "165,000,000"].every((s) => amountsIn(s).join() === "165000000") && amountsIn("forty-five percent").join() === amountsIn("45%").join() && amountsIn("cut in half").join() === amountsIn("50%").join() && amountsIn("45K").join() === "45000", amountsIn("forty-five percent"));
const site = "- 165M+ applications processed — Stated on https://acme.example/\n- Over 45,000 members\nRules: https://law.example/match says so.";
check("a big figure needs one word in common, a small one two", !inventedIn("45,000 members rely on us every day.", site).length && !inventedIn("165,000,000 applications so far.", site).length && inventedIn("Cut costs by 15% with us.", site).length === 1);
check("⚠ a link to the home page, or to the page a Brand figure came from, sources nothing", ["https://acme.example/", "https://acme.example", "https://law.example"].every((u) => is(`About 40% of renewals are lost, says <a href="${u}">Acme</a>.`, { facts: site, brief: "" })));
check("…a page the writer was given does", !is('The match is <a href="https://law.example/match">15%</a> of the award.', { facts: site, brief: "" }));
// An article that is already there: read, never changed (31 December 2026).
const old = (html: string, o: { facts?: string; settled?: string[]; own?: string[] } = {}) => unsourcedIn(html, o.facts ?? "", (o.settled ?? []).map((claim) => ({ claim })), o.own ?? ["https://www.acme.example/"]);
const stored = "<h2>Why 40% leave</h2><p>Viewers retain 95% of a message in a video. Plan early.</p><ul><li>Research shows that short forms work</li></ul><table><tr><td>40%</td></tr></table>";
check("an old article: what it states with nothing to show for it, not its headings or a table's bare figures", old(stored).join("|") === "Viewers retain 95% of a message in a video.|Research shows that short forms work", old(stored));
check("a link to another site's page in the same paragraph is a source", !old('<p>Renewals slip. About 40% of schools lose some. See <a href="https://nces.example/report">the report</a>.</p>').length);
check("⚠ a link to its own site, or to a home page, is not", old('<p>About 40% of schools lose some, says <a href="https://acme.example/blog/x">our post</a>.</p>').length === 1 && old('<p>About 40% of schools lose some, says <a href="https://nces.example/">NCES</a>.</p>').length === 1);
check("⚠ …nor is a link to another address of the company's, like its blog", old('<p>About 40% of schools lose some, says <a href="https://blog.acme.example/x">our post</a>.</p>', { own: ["https://www.acme.example/", "https://blog.acme.example/"] }).length === 1);
check("a figure on Brand, a claim already listed or called fine, and a marked one are left out", !old("<p>We serve 45,000 members.</p>", { facts: "Over 45,000 members" }).length && !old("<p>About 40% of schools lose some.</p>", { settled: ["About 40% of schools lose some."] }).length && !old("<p>About 40% of schools lose some. [NEEDS SOURCE]</p>").length);
check("advice, a way of speaking and a page's own words are no claims", !old("<p>Take 10% to 20% of your budget and plan. Say, “A $500 gift fills one classroom.” They send 100% of their traffic to one page. It’s a static page that says, “Look at the good work we do every day.”</p>").length, old("<p>Take 10% to 20% of your budget and plan. Say, “A $500 gift fills one classroom.” They send 100% of their traffic to one page. It’s a static page that says, “Look at the good work we do every day.”</p>"));
check("the same sentence twice is one, and entities are read as people see them", old("<p>Donors&#8217; gifts fell 40% in May.</p><p>Donors&#8217; gifts fell 40% in May.</p>").join("|") === "Donors’ gifts fell 40% in May.");
const pair = "<h2>40% leave</h2><p>Plan. About <strong>40%</strong>, or so, leave. Donors&#8217; gifts fell 30% in May.</p>";
const L = '<a href="https://a.example/x">(source)</a>';
const linkedOnce = linkAfterClaim(pair, "About 40%, or so, leave.", L)!;
check("a source goes right after its own sentence, bold or not", linkedOnce.includes(`or so, leave. ${L} Donors&#8217;`) && linkAfterClaim(pair, "Donors’ gifts fell 30% in May.", L)!.endsWith(`in May. ${L}</p>`), linkedOnce);
check("a second source takes the first one's place", linkAfterClaim(linkedOnce, "About 40%, or so, leave.", L.replace("/x", "/y"))!.match(/\(source\)/g)!.length === 1);
check("no such sentence, no link; a heading never gets one", linkAfterClaim(pair, "Something else entirely.", L) === null && linkAfterClaim("<h2>About 40% of them leave</h2>", "About 40% of them leave", L) === null);
check("⚠ a source is for its own sentence, not for the next one in the paragraph", old(linkedOnce).join("|") === "Donors’ gifts fell 30% in May.", old(linkedOnce));
const whole = "<h2>40% leave</h2><p>Plan early. About <strong>40%</strong> leave each year. Ask why.</p><p>Rates rose to 15%. [NEEDS SOURCE]</p><h2>Next</h2><ul><li>Call them</li></ul>";
check("⚠ what other texts may use: no unsourced sentence, marked sentence or heading that states it; the rest as it was", withoutClaims(whole, [{ claim: "About 40% leave each year." }]) === "<p>Plan early. Ask why.</p><h2>Next</h2><ul><li>Call them</li></ul>", withoutClaims(whole, [{ claim: "About 40% leave each year." }]));
check("nothing to leave out: the article as it is", withoutClaims("<p>A.  B.</p><table><tr><td>1</td></tr></table>", []) === "<p>A.  B.</p><table><tr><td>1</td></tr></table>");
check("⚠ a post can't promise money off as advice", inventedIn("Take 10% off your first order.", "").length === 1);
check("what the check of a draft called fine is handed on", (() => { const r = settleDraft("<p>Award $500 to each student.</p>", { facts: "", brief: "" }, JSON.stringify({ claims: [{ n: 1, is: "fine" }], changes: [] }), id); return r.marked === 0 && r.fine?.length === 1 && takenOutOf(JSON.stringify({ fineClaims: r.fine }), "fineClaims").length === 1; })());
// Turn 18's read-through: ten ways it said too much or too little (31 December 2026). Every figure here is made up.
const brand = "Acme Grants has processed over 88 million forms.\nFounded in 2009.\nMore than 52,000 members use it.\nOur team brings 25 years of experience in grants.";
for (const s of ["Since 2009, we have processed over 88 million forms for 52,000 members.", `In ${new Date().getUTCFullYear()}, our 52,000 members file online.`]) check(`two facts of Brand in one sentence are given: ${s}`, !inventedIn(s, brand).length);
check("⚠ …and one made-up figure or year beside them isn't", inventedIn("Since 1987, we have processed over 88 million forms.", brand).length === 1 && inventedIn("Our 52,000 members save 31% on forms.", brand).length === 1);
check("⚠ the same number of something else backs nothing", inventedIn("Grants teams with experience lose 25% of forms.", brand).length === 1 && inventedIn("Members spend $52,000 on it.", brand).length === 1 && amountsIn("10–20% off")[0] === "10%" && amountsIn("$5,000").join() === amountsIn("5,000 dollars").join(), amountsIn("10–20% off"));
for (const s of ["Every client we work with gets a named contact.", "We never sell our data.", "Take our survey.", "Our research team can help.", "Our customers have questions.", "The nonprofits we serve deserve better tools.", "What Our Clients Say", "We tracked down the form."]) check(`ordinary words about our own: ${s}`, !is(s) && !inventedIn(s, "").length);
for (const s of ["The clients we work with cut their review time.", "Our clients have cut their review time.", "Our clients see results in weeks.", "Our survey of schools surprised us.", "Based on our data, spring is late.", "Our research shows it works.", "The nonprofits we serve get 30% more forms."]) check(`⚠ still a claim: ${s}`, is(s) && inventedIn(s, "").length === 1);
check("an abbreviation doesn't end a sentence", ["The U.S. Department of Forms counts 40% late.", "Dr. Lee and St. Mary cut it by 40%.", "Acme Inc. cut it by 40%.", "Paper vs. Online forms.", "See No. 5 first."].every((s) => sentencesOf(s).length === 1) && sentencesOf("It is new in the U.S. The rate is 15%. Plan early!").length === 3 && sentencesOf("Is it late? No. Forty are.").length === 3, sentencesOf("It is new in the U.S. The rate is 15%. Plan early!"));
check("…nor where a marker's claim begins", claimsFromMarkers("Plan early. The U.S. Department of Forms counts 40% late [NEEDS SOURCE].").join() === "The U.S. Department of Forms counts 40% late");
const tail = " of all the forms that arrive at the office in the last week of the month are late.";
check("⚠ two sentences that end alike are two claims, and an edited figure is a new one", !hasRow([{ claim: `About 40%${tail}` }], `About 60%${tail}`) && !hasRow([{ claim: `15%${tail}` }], `5%${tail}`) && hasRow([{ claim: `About 40%${tail}`.slice(-70) }], `About 40%${tail}`));
check("⚠ …and each gets its own source", linkAfterClaim(`<p>About 40%${tail} About 60%${tail}</p>`, `About 60%${tail}`, L)!.endsWith(`${L}</p>`) && !linkAfterClaim(`<p>About 40%${tail} About 60%${tail}</p>`, `About 40%${tail}`, L)!.endsWith(`${L}</p>`));
check("a second marker in one sentence is still found", hasRow([{ claim: "40% are late and 30% are lost" }], "40% are late [NEEDS SOURCE] and 30% are lost"));
const nest = "<ul><li>About 40% of forms are late<ul><li>Plan early</li></ul></li></ul><div>About 30% of forms are lost.</div>";
check("words before a list inside an item, and a bare block's, are read", old(nest).length === 2, old(nest));
check("⚠ taking them out leaves the list whole", withoutClaims(nest, old(nest).map((claim) => ({ claim }))) === "<ul><li><ul><li>Plan early</li></ul></li></ul>", withoutClaims(nest, old(nest).map((claim) => ({ claim }))));
check("marking them does too", settleDraft(nest, none, null, id).body === "<ul><li>About 40% of forms are late [NEEDS SOURCE]<ul><li>Plan early</li></ul></li></ul><div>About 30% of forms are lost. [NEEDS SOURCE]</div>", settleDraft(nest, none, null, id).body);
const short = "How 64% of Loaves Dry Out";
for (const s of ["In our kitchen 64% of loaves dry out in a day.", "Did you know 64% of all loaves end up dry?", "64% of loaves dry out."]) check(`a short headline a person vouched for is said: ${s}`, !inventedIn(s, short).length);
check("…nor does a third word in the headline change that", !inventedIn("In our kitchen 64% of loaves dry out in two days.", "How 64% of Loaves Dry Out Early").length && inventedIn("Bakers waste 64% of loaves.", "How 64% of Loaves Dry Out Early").length === 1);
for (const s of ["64% of bakers quit.", "About 64% of our loaves win a prize.", "74% of loaves dry out."]) check(`⚠ …but not by its number, or by one word: ${s}`, inventedIn(s, short).length === 1);
const f = (a: object, given: string[] = [], settled: string[] = []) => unsourcedFields({ body: "<p>Plan early.</p>", ...a }, given, settled.map((claim) => ({ claim }))).map((x) => `${x.where}: ${x.claim}`).join("|");
const T = "Why 60% of Forms Come Late";
check("a headline's figure the text doesn't say is found", f({ title: T }) === `title: ${T}`, f({ title: T }));
check("not when the text says it: it is dealt with there", !f({ title: T, body: "<p>About 60% of forms come late.</p>" }));
check("⚠ a heading that repeats it is no proof", !!f({ title: T, body: "<h2>Why 60% of forms come late</h2><p>Plan early.</p>" }));
check("nor when Brand says it, or somebody settled it", !f({ title: T }, ["60% of forms come late."]) && !f({ title: T }, [], [T]));
check("the same words in two places are one statement", f({ title: T, metaTitle: T, ogTitle: T }) === `title: ${T}`);
check("a description is read by the sentence", f({ title: "Plan Early", metaDescription: "Plan early. About 60% of forms come late." }) === "metaDescription: About 60% of forms come late.", f({ title: "Plan Early", metaDescription: "Plan early. About 60% of forms come late." }));
for (const t of ["How to Write a $500 Award Letter", "7 Ways to Plan a Renewal", "Give 100% to Your Members", "Grants in 2027"]) check(`an ordinary headline: ${t}`, !f({ title: t }), f({ title: t }));
console.log(bad ? `${bad} of ${n} failed` : `draft-claims: all ${n} passed`);
process.exit(bad ? 1 : 0);
