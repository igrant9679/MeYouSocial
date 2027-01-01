// Adding an AI key: whose it is, what a failed test means, and what is said (2027-01-01).   npm run eval:add-key
// Pure functions from src/lib/add-key.ts. No database, no key, no network. Exit 1 on any failure.
import { KEY_GUIDES, KEY_NAME, TRIED, answerOf, checkSays, isTried, plainWhy, whoseKey } from "../src/lib/add-key";
import { checkKeyFormat } from "../src/lib/key-format";
import { OWN_KEYS_FOR } from "../src/lib/own-key-words";

let n = 0, bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.error(`  ✗ ${what}`, got ?? ""); } };

const made = (start: string) => start + "x".repeat(40);
check("each company's key is told by how it starts", whoseKey(made("sk-ant-")) === "anthropic" && whoseKey(made("sk-or-v1-")) === "openrouter" && whoseKey(made("AIza")) === "google" && whoseKey(` ${made("AQ.")} `) === "google" && whoseKey(made("sk-proj-")) === "openai");
check("anything else is left open", [made("sk-"), made("ya29."), "", "hello"].every((v) => whoseKey(v) === null));
check("⚠ a key the box takes for a company passes that company's own check", ["sk-ant-", "sk-or-v1-", "AIza", "AQ.", "sk-proj-"].every((s) => checkKeyFormat(whoseKey(made(s))!, made(s)) === null));
check("the guides are the companies whose key lets a workspace write", KEY_GUIDES.map((g) => `api_key:${g.id}`).sort().join() === [...OWN_KEYS_FOR.text].sort().join());
check("every guide opens its company's page, over https", KEY_GUIDES.every((g) => g.page.href.startsWith("https://") && g.steps.length > 1 && !/[$€]\s?\d/.test(JSON.stringify(g))));
check("only these four are tried", TRIED.every(isTried) && !isTried("deepseek") && !isTried("auto"));

// What the companies really answer.
const A401 = '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}';
const A400 = '400 {"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits."}}';
const G400 = '{"error":{"message":"{\\n  \\"error\\": {\\n    \\"code\\": 400,\\n    \\"message\\": \\"API key not valid. Please pass a valid API key.\\",\\n    \\"status\\": \\"INVALID_ARGUMENT\\"}}","code":400,"status":"Bad Request"}}';
const G403 = '{"error":{"code":403,"message":"Generative Language API has not been used in project 1 before or it is disabled.","status":"PERMISSION_DENIED"}}';
const G429 = '{"error":{"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}}';
check("an unknown key is rejected", [A401, G400, "openrouter 401: User not found.", "401 Incorrect API key provided: [key]."].every((w) => answerOf(w) === "rejected"), [A401, G400].map(answerOf));
check("⚠ a key the company knows is never called unknown", answerOf(A400) === "credits" && answerOf(G403) === "away" && answerOf(G429) === "quota" && answerOf("openrouter 402: insufficient credits") === "credits");
check("⚠ no answer is not a refusal", ["google timed out after 30000ms", "fetch failed", "Claude returned no text", ""].every((w) => answerOf(w) === "silent"));
check("a model it doesn't offer is its own thing", answerOf('404 {"type":"error","error":{"type":"not_found_error","message":"model: x"}}') === "model");
check("a company's words are taken out of its answer", plainWhy(G403).startsWith("Generative Language API has not been used") && plainWhy(G400) === "API key not valid. Please pass a valid API key." && plainWhy("openrouter 403: Not allowed") === "Not allowed", [plainWhy(G403), plainWhy(G400), plainWhy("openrouter 403: Not allowed")]);
check("an answer cut short still gives its words, and bare JSON none", plainWhy(A400.slice(0, 120)).startsWith("Your credit balance") && plainWhy('{"a":1}') === "", plainWhy(A400.slice(0, 120)));

const writes = { label: "Gemini 2.5 Pro", here: true };
const say = (a: Parameters<typeof checkSays>[1], o: Partial<Parameters<typeof checkSays>[2]> = {}) => checkSays("google", a, { saving: true, ...o });
check("a key that works says so, and what writes now", say("works", { writes }).text === "Saved, and it works: Google answered on this key. Publisher writes with Gemini 2.5 Pro here.", say("works", { writes }));
check("⚠ it isn't said to write when another company's model does", say("works", { writes: { label: "Claude Sonnet", here: false } }).text.includes("still writes with Claude Sonnet"));
check("OpenAI never claims to write", !/writes/.test(checkSays("openai", "works", { saving: true, writes }).text));
check("⚠ only a rejected key is not saved", say("rejected").text.startsWith("Not saved") && (["away", "credits", "quota", "model", "silent"] as const).every((a) => say(a).text.startsWith("Saved, but ") && !say(a).ok));
check("a rejected key never costs the one that was there", say("rejected", { replaces: true }).text.includes("The key that was here stays") && !say("rejected").text.includes("stays"));
check("checking a stored key never talks of saving", (["works", "rejected", "away", "credits", "quota", "model", "silent"] as const).every((a) => !/^(Not )?[Ss]aved/.test(say(a, { saving: false }).text)));
check("no credit says where to add it, for each company", TRIED.every((p) => /The account has no credit|the account has no credit/.test(checkSays(p, "credits", { saving: true }).text) && /\.(com|ai)\b/.test(checkSays(p, "credits", { saving: true }).text) && checkSays(p, "credits", { saving: true }).text.includes(KEY_NAME[p])));

if (bad) { console.error(`add-key: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`add-key: all ${n} passed`);
