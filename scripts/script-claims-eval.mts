/** What a video script states that nobody gave its writer. Pure: `npm run eval:script-claims`. */
import { readFileSync } from "node:fs";
import { replaceSaid, saidIn, scriptClaims, titleClaims } from "../src/lib/script-claims";
import * as P from "../src/lib/canvas/prompts";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const SCRIPT = [
  "## Hook (0:00-0:30)",
  "**The 40% problem**",
  "",
  "Picture this. Your program pays out $74 million a year. Who checks it?",
  "[Text on screen: 36,000 applications]",
  "- One foundation **cut its review time by 60%** last year.",
  "Set a date for each renewal. We serve 45,000 members.",
].join("\r\n");
const facts = "Acme serves 45,000 members.";
const said = saidIn(SCRIPT);
check("every sentence stands where it says it does", said.length > 5 && said.every((s) => SCRIPT.slice(s.from, s.to).replace(/\*\*|^- /g, "") === s.shown), said);
check("a heading isn't something said", !said.some((s) => /Hook|40% problem/.test(s.shown)), said.map((s) => s.shown));
const list = scriptClaims(SCRIPT, facts, []);
check("a made-up amount, one on screen and a customer's result are listed; what Brand says isn't", list.join("|") === "Your program pays out $74 million a year.|[Text on screen: 36,000 applications]|One foundation cut its review time by 60% last year.", list);
check("what a person called fine isn't listed again", scriptClaims(SCRIPT, facts, [{ claim: list[0] }]).length === 2);
check("…however it was cut when it was kept", scriptClaims(SCRIPT, facts, [{ claim: list[0].slice(-240) }]).length === 2);
check("a sentence said twice is one statement", scriptClaims("It cost $5 million a year.\n\nIt cost $5 million a year.", "", []).length === 1);
check("a script with none has none", scriptClaims("Set a date for each renewal.\nSend three reminders in two weeks.", "", []).length === 0);

const next = replaceSaid(SCRIPT, [list[0]], "Your program pays out a lot of money.");
check("one sentence is put another way and nothing else moves", next === SCRIPT.replace(list[0], "Your program pays out a lot of money."), next);
check("taking them out leaves the rest reading on", replaceSaid(SCRIPT, list, "")!.includes("Picture this. Who checks it?") && !/74|36,000|60%/.test(replaceSaid(SCRIPT, list, "")!), replaceSaid(SCRIPT, list, ""));
check("⚠ a statement that isn't there changes nothing", replaceSaid(SCRIPT, ["Something else, 12% of it."], "x") === null);
check("both places go when it is said twice", replaceSaid("It cost $5 million. Yes.\nIt cost $5 million.", ["It cost $5 million."], "It cost a lot.") === "It cost a lot. Yes.\nIt cost a lot.");
const SHORT = "<h2>Cut 40% now</h2><p>We cut it by 70% &amp; more. Plan early.</p>";
check("a Short's paragraphs read the same", scriptClaims(SHORT, "", []).join() === "We cut it by 70% & more." && replaceSaid(SHORT, ["We cut it by 70% & more."], "")!.endsWith("<p>Plan early.</p>"), scriptClaims(SHORT, "", []));

const marked = "- We cut it by 40%.\n> We cut it by 50%.\n**Narrator:** We cut it by 60%. Plan early.\n2. We cut it by 70%.";
const four = scriptClaims(marked, "", []);
check("a bullet, a quote mark, a label and a number aren't part of what is said", four.join("|") === "We cut it by 40%.|We cut it by 50%.|We cut it by 60%.|We cut it by 70%.", four);
check("⚠ …and stay where they are when it is put another way", replaceSaid(marked, four, "We cut it.") === "- We cut it.\n> We cut it.\n**Narrator:** We cut it. Plan early.\n2. We cut it.", replaceSaid(marked, four, "We cut it."));
check("…and go with it when nothing else is on the line", replaceSaid(marked, four, "") === "\n\n**Narrator:** Plan early.\n", replaceSaid(marked, four, ""));
const spoken = "HOST: We cut it by 40%.\nNarrator: We cut it by 50%. Plan early.\n- Speaker 2: We cut it by 60%.\nDR. LEE (V.O.): We cut it by 70%.";
const said4 = scriptClaims(spoken, "", []);
check("a speaker's name without bold isn't part of what is said either", said4.join("|") === "We cut it by 40%.|We cut it by 50%.|We cut it by 60%.|We cut it by 70%.", said4);
check("⚠ …and stays when the line is put another way", replaceSaid(spoken, said4, "We cut it.") === "HOST: We cut it.\nNarrator: We cut it. Plan early.\n- Speaker 2: We cut it.\nDR. LEE (V.O.): We cut it.", replaceSaid(spoken, said4, "We cut it."));
check("words before a colon are no label", scriptClaims("Here is the thing: we cut it by 40%.", "", [])[0] === "Here is the thing: we cut it by 40%.", scriptClaims("Here is the thing: we cut it by 40%.", "", []));
check("a line called fine with its label still is", !scriptClaims("HOST: We cut it by 40%.", "", [{ claim: "HOST: We cut it by 40%." }]).length);
for (const t of ["Inside a Transit Office's $74M Grants Program", "What We Found in 8,500 Forms", "Exactly Where $58M Went", "90% of Applicants Get This Wrong"]) check(`a title that states one: ${t}`, titleClaims(t, "", []));
for (const t of ["The 80/20 Rule of Grant Writing", "5 Mistakes in Your First 30 Days", "I Tried 7 Tools for 30 Days", "Top 100 Grants for 2027", "Do This for 10 Minutes"]) check(`a title that doesn't: ${t}`, !titleClaims(t, "", []));
check("a title Brand backs, and one a person called fine", !titleClaims("How We Serve 45,000 Members", facts, []) && !titleClaims("Where $58M Went", "", [{ claim: "Where $58M Went" }]));

// Every writer is told, and everything written from a script reads what is backed.
check("the outline and the script writers are told", [P.systemForOutline({ channelName: "A", niche: "n", differentiation: "", audienceKQ: [], voice: "", template: "" }), P.systemForScript({ channelName: "A", niche: "n", voice: "", template: "", lengthGuide: "" })].every((s) => s.includes(P.NOTHING_MADE_UP)));
check("so are the passes that rewrite one", [P.HUMANIZE_SYSTEM, P.systemForImprove("x"), readFileSync("src/lib/jobs/agent.ts", "utf8")].every((s) => /Add no figure, study, quotation, customer or result/.test(s)));
for (const f of ["src/lib/jobs/agent.ts", "src/app/actions/canvas.ts", "src/app/api/scripts/[id]/generate/route.ts", "src/lib/shorts.ts", "src/app/actions/publish.ts", "src/app/actions/builder.ts"]) check(`⚠ ${f} writes from backedScript`, readFileSync(f, "utf8").includes("backedScript("));

console.log(bad ? `${bad} of ${n} failed` : `script-claims: all ${n} passed`);
process.exit(bad ? 1 : 0);
