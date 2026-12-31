/**
 * A pressed button that asks an AI says what it made, or why it made nothing: `npm run eval:press-says`.
 * Reads the code (src/app/actions) and tries the pure half of lib/press-says.ts. No database, no key.
 */
import { readdirSync, readFileSync } from "node:fs";
import { failureSays, pressSays } from "../src/lib/press-says";
import { keepFromSection } from "../src/lib/richtext";

let n = 0, bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.error(`  ✗ ${what}`, got ?? ""); } };

/** Where a press ends up: Next throws the address. */
const goesTo = (...a: Parameters<typeof pressSays>): string => {
  try { pressSays(...a); } catch (e) { return String((e as { digest?: string }).digest).split(";")[2] ?? ""; }
};
check("a plain page", goesTo("/blog/a1", "ok", "Done & dusted.") === "/blog/a1?flash=Done%20%26%20dusted.", goesTo("/blog/a1", "ok", "Done & dusted."));
check("⚠ an address with a query and an anchor keeps both, the anchor last", goesTo("/blog/a1?open=search#group-search", "err", "No.") === "/blog/a1?open=search&flashErr=No.#group-search", goesTo("/blog/a1?open=search#group-search", "err", "No."));
check("a long reason is cut, not refused", decodeURIComponent(goesTo("/x", "err", "a".repeat(900))).length < 420);
check("what a maker said, on one line", failureSays("Not made.", new Error("a\n  b")) === "Not made. a b" && failureSays("Not made.", "why") === "Not made. why");

const WAS = '<h2>Flour</h2><p>Use <a href="https://a.example/rye">rye</a>.</p><figure><img src="/x/loaf.jpg" alt="A loaf"><figcaption>Day one</figcaption></figure><img src="/x/oven.jpg">';
const k = keepFromSection(WAS, "<h2>Flour</h2><p>Weigh it.</p><p>Then mix.</p>");
check("⚠ a rewritten section keeps its pictures, caption and all, after its first paragraph", k.pictures === 2 && k.html.startsWith("<h2>Flour</h2><p>Weigh it.</p>\n<figure>") && k.html.includes("Day one") && k.html.endsWith("<p>Then mix.</p>") && k.html.split("loaf.jpg").length === 2, k);
check("a link that went is counted", k.linksGone === 1);
const same = keepFromSection(WAS, WAS.replace("Use", "Take"));
check("what the answer kept is not doubled", same.pictures === 0 && same.linksGone === 0 && same.html === WAS.replace("Use", "Take"), same);
check("a section without a paragraph gets its picture at the end", keepFromSection(WAS, "<h2>Flour</h2>").html.endsWith('<img src="/x/oven.jpg">'));

const DIR = "src/app/actions/";
const ASKS = /\bllm\.complete\(|\bimages\.generate\(|\.speak\(|\baskAboutImage\(/;
const SPEAKS = /redirect|pressSays\(|voiceBack\(|refusePlaceholder\(|backToOptimize\(|return \{|return [a-z"`]/;
const actions = readdirSync(DIR).filter((f) => f.endsWith(".ts")).flatMap((f) => {
  const code = readFileSync(DIR + f, "utf8").replace(/\r\n/g, "\n").replace(/^\s*\/\/.*$/gm, "");
  return [...code.matchAll(/^export async function (\w+)\(/gm)].map((m) => ({ name: `${f} ${m[1]}`, body: code.slice(m.index, code.indexOf("\n}\n", m.index) + 2) }));
});
const asking = actions.filter((a) => ASKS.test(a.body));
check("the actions are found", actions.length > 300 && asking.length > 20, [actions.length, asking.length]);
const paused = actions.filter((a) => /isGloballyPaused\([^\n]*\)\) return;/.test(a.body)).map((a) => a.name);
check("⚠ a press refused because everything is paused says so", !paused.length, paused);
/** Says it in the conversation itself: the answer that stands there is "No answer: …". */
const IN_ITS_OWN_WAY = ["chat.ts postMessageAction"];
const quiet = asking.filter((a) => !IN_ITS_OWN_WAY.includes(a.name)).filter((a) => /^\s*(?:if \([^\n]*\) )?return;/m.test(a.body.slice(a.body.search(ASKS)))).map((a) => a.name);
check("⚠ no press ends without a word once the AI was asked", !quiet.length, quiet);
const mute = asking.filter((a) => !SPEAKS.test(a.body)).map((a) => a.name);
check("⚠ every press that asks an AI can say what went wrong", !mute.length, mute);
const unread = asking.filter((a) => /\bllm\.complete\(/.test(a.body) && !/provider === "mock"|placeholderProblem\(|refusePlaceholder\(|isMock|onlyReal/.test(a.body)).map((a) => a.name);
check("⚠ the stand-in's text is told from an AI's answer", !unread.length, unread);

const breaks = asking.filter((a) => (a.body.match(/images\.generate\(|\.speak\(/g) ?? []).length > (a.body.match(/\.catch\(|\} catch/g) ?? []).length).map((a) => a.name);
check("⚠ a picture or a voice that fails is said, not an error page", !breaks.length, breaks);

if (bad) { console.error(`press-says: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`press-says: all ${n} passed (${asking.length} presses ask an AI)`);
