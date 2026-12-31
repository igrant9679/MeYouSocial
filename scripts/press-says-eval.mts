/**
 * A pressed button that asks an AI says what it made, or why it made nothing: `npm run eval:press-says`.
 * Reads the code (src/app/actions) and tries the pure half of lib/press-says.ts. No database, no key.
 */
import { readdirSync, readFileSync } from "node:fs";
import { failureSays, pressSays } from "../src/lib/press-says";
import { keepFromSection } from "../src/lib/richtext";
import { contextName, PASTED_MAX, readAllAttached, readAttached, tooLongMessage } from "../src/lib/chat-attach";
import { refusedLine } from "../src/lib/wordpress";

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
check("a rejected key is said in words", failureSays("Not made.", new Error('ElevenLabs HTTP 401: {"error":{"message":"invalid x-api-key"}}')) === "Not made. ElevenLabs rejected the key. Check it under Settings → Keys."
  && failureSays("Not made.", new Error('OpenAI image generation failed (HTTP 401): {"error":{"message":"Incorrect API key provided"')).includes("OpenAI rejected the key"));
check("⚠ a used-up quota isn't called a bad key", failureSays("Not made.", new Error('ElevenLabs HTTP 401: {"detail":{"status":"quota_exceeded","message":"This request exceeds your quota of 10000."}}')) === "Not made. ElevenLabs answered: This request exceeds your quota of 10000.");

const WAS = '<h2>Flour</h2><p>Use <a href="https://a.example/rye">rye</a>.</p><figure><img src="/x/loaf.jpg" alt="A loaf"><figcaption>Day one</figcaption></figure><img src="/x/oven.jpg">';
const k = keepFromSection(WAS, "<h2>Flour</h2><p>Weigh it.</p><p>Then mix.</p>");
check("⚠ a rewritten section keeps its pictures, caption and all, after its first paragraph", k.pictures === 2 && k.html.startsWith("<h2>Flour</h2><p>Weigh it.</p>\n<figure>") && k.html.includes("Day one") && k.html.endsWith("<p>Then mix.</p>") && k.html.split("loaf.jpg").length === 2, k);
check("a link that went is counted", k.linksGone === 1);
const same = keepFromSection(WAS, WAS.replace("Use", "Take"));
check("what the answer kept is not doubled", same.pictures === 0 && same.linksGone === 0 && same.html === WAS.replace("Use", "Take"), same);
check("a section without a paragraph gets its picture at the end", keepFromSection(WAS, "<h2>Flour</h2>").html.endsWith('<img src="/x/oven.jpg">'));

const kind = (t: string) => { const r = readAttached(t); return "kind" in r ? `${r.kind} ${r.ref}` : "problem"; };
check("a chat's link is told by its address", kind(" https://youtu.be/abc ") === "youtube_url https://youtu.be/abc" && kind("https://www.youtube.com/watch?v=1") === "youtube_url https://www.youtube.com/watch?v=1" && kind("https://example.com/a") === "web_url https://example.com/a");
check("an address without https is still a link; one that only sounds like YouTube is a page", kind("example.com/a") === "web_url https://example.com/a" && kind("https://notyoutube.com/x").startsWith("web_url"));
check("⚠ words stay words, lines and all, a link among them too", kind("First line.\r\nSee https://youtu.be/abc") === "text First line.\nSee https://youtu.be/abc" && kind("Hello") === "text Hello" && kind("e.g.") === "text e.g.");
const long = readAttached("a b".repeat(5000));
check("⚠ text that is too long is refused with both numbers, never dropped", "problem" in long && long.problem.includes("15,000") && long.problem.includes(PASTED_MAX.toLocaleString("en-US")) && tooLongMessage(10_500).includes("10,500"), long);
const all = (t: string) => { const r = readAllAttached(t); return "items" in r ? r.items.map((i) => i.kind).join(" ") : "problem"; };
check("⚠ a list of links is one item each, a double once", all("https://youtu.be/abc\nexample.com/a  https://youtu.be/abc") === "youtube_url web_url", all("https://youtu.be/abc\nexample.com/a  https://youtu.be/abc"));
check("⚠ a link shared with words around it goes in beside the words", all("Good talk (https://youtu.be/abc).") === "text youtube_url" && all(`${"Long page. ".repeat(80)} https://example.com/a`) === "text" && all("Just words") === "text");
check("too many links are refused, and nothing typed too", all(Array.from({ length: 11 }, (_, i) => `https://example.com/${i}`).join("\n")) === "problem" && all(" ") === "problem");
check("a file's name is a word, an address that ends like one isn't", kind("Node.js") === "text Node.js" && kind("notes.txt") === "text notes.txt" && kind("example.com/notes.txt") === "web_url https://example.com/notes.txt" && kind("example.com") === "web_url https://example.com");
check("nothing typed is said", "problem" in readAttached("  "));
check("an attached item has a name", contextName({ kind: "upload", ref: "r1", metadata: '{"title":"Plan.pdf"}' }) === "Plan.pdf" && contextName({ kind: "upload", ref: "r1", metadata: "{" }) === "An uploaded file" && contextName({ kind: "text", ref: "One\ntwo" }) === "One two");
check("why a site refused is said in words", /application password/.test(refusedLine("HTTP 401 from /users/me")) && /403/.test(refusedLine("HTTP 403 from /users/me")) && /404/.test(refusedLine("HTTP 404 from /users/me")) && /500/.test(refusedLine("HTTP 500 from /users/me")) && /15 seconds/.test(refusedLine("The operation was aborted due to timeout")) && /couldn't be reached/.test(refusedLine("fetch failed")));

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
/** Its only rule is that the fields are there: nothing a person types is refused. */
const UNTYPED = ["onboarding.ts saveCompetitorsAction"];
/** Says it in the conversation itself: the answer that stands there is "No answer: …". */
const IN_ITS_OWN_WAY = ["chat.ts postMessageAction"];
const swallowed = actions.filter((a) => /\.success\) return;/.test(a.body)).map((a) => a.name).filter((x) => !UNTYPED.includes(x));
check("⚠ words a form refuses are answered, never swallowed", !swallowed.length, swallowed);
const PAUSE = /isGloballyPaused\(|aiStop\(|stopWithoutAi\(/;
/** Their only call stands in a try, and what it threw is the answer. */
const CAUGHT = ["assist.ts draftFieldAction", "social-hashtags.ts suggestHashtagsAction", "social-tailor.ts tailorPostForNetworksAction"];
const writes = actions.filter((a) => /\bllm\.complete\(/.test(a.body));
const bare = writes.filter((a) => { const at = a.body.search(PAUSE); return at < 0 || at > a.body.search(/\bllm\.complete\(/); }).map((a) => a.name).filter((x) => !CAUGHT.includes(x));
check("⚠ a press asks whether AI may run before it asks the AI: paused ended on the error page", writes.length > 20 && !bare.length, bare);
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
