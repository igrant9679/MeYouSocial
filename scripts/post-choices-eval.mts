/** Automatic posts (lib/social/post-choices.ts): `npm run eval:post-choices`. Pure, and one look at the code: an example must never store. */
import { readFileSync } from "node:fs";
import { NO_LEAD } from "../src/lib/social/lead-to";
import { readChoices, savedLine, turnLine, type PostChoices } from "../src/lib/social/post-choices";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const off = { every: 0, also: [], lead: { on: false, x: false, page: "", topics: {} }, fuller: [] };
for (const junk of [null, 7, "x", [], {}, { every: 9, also: "x", lead: [], fuller: {} }, { every: "2", lead: { on: "yes", x: 1, page: 4, topics: "t" } }]) check(`junk is off: ${JSON.stringify(junk)}`, JSON.stringify(readChoices(junk)) === JSON.stringify(off), readChoices(junk));
const r = readChoices({ every: 2, also: ["Loafly", "Loafly", 4], lead: { on: true, x: false, page: "example.com", topics: { t1: "example.com/rye", t2: 5 } }, fuller: ["facebook", "linkedin", "x"] });
check("what was chosen comes through", r.every === 2 && r.also.join() === "Loafly" && r.lead.on && r.lead.topics.t1 === "example.com/rye" && r.lead.topics.t2 === "" && r.fuller.join() === "linkedin,facebook", r);
check("an address is cut at 500 characters", readChoices({ lead: { page: "a".repeat(900) } }).lead.page.length === 500);

const was: PostChoices = { about: { every: 0, also: [] }, lead: NO_LEAD, fuller: [] };
const page = { url: "https://example.com/", title: null };
check("nothing different", savedLine(was, was, "No link") === "Nothing was different, so nothing was changed.");
const all = savedLine(was, { about: { every: 2, also: ["Loafly"] }, lead: { ...NO_LEAD, on: true, page }, fuller: ["linkedin"] }, "All to the home page");
check("all three", all === "Saved. From now on about every other post is about you, they lead to your website (all to the home page), and LinkedIn gets a longer text. Posts already written stay as they are.", all);
check("one only", savedLine(was, { ...was, fuller: ["linkedin", "facebook"] }, "No link") === "Saved. From now on LinkedIn and Facebook get a longer text. Posts already written stay as they are.", savedLine(was, { ...was, fuller: ["linkedin", "facebook"] }, "No link"));
check("a name alone", savedLine(was, { ...was, about: { every: 0, also: ["Loafly"] } }, "No link").includes("the names that count as you are kept"));
check("the link off again", savedLine({ ...was, lead: { ...NO_LEAD, on: true, page } }, was, "No link").includes("no link of their own"));

check("about us, with the name", turnLine(2, ["Crumbson", "Loafly"]).startsWith("This one is about you: it names Crumbson and Loafly. The one after it"));
check("nothing promised without a share", !turnLine(0, ["Crumbson"]).includes("after"));
check("for the reader", turnLine(2, []).startsWith("This one is for your readers"));

const code = readFileSync("src/lib/social/example-post.ts", "utf8"), writer = readFileSync("src/lib/social/drafting.ts", "utf8");
check("⚠ the example writes nothing to the database", !/\.(create|update|upsert|delete)(Many)?\(|setWorkspaceSetting|writeAudit|recordTry|jobs\./.test(code));
const compose = writer.slice(writer.indexOf("export async function composePost"), writer.indexOf("async function writePostFromIdea"));
check("⚠ nor does the half of the writer it uses", compose.length > 5000 && !/\.(create|update|upsert|delete)(Many)?\(|setWorkspaceSetting|writeAudit|recordTry|notify\(|jobs\.|claimNextFreeSlot\(/.test(compose), compose.length);

console.log(bad ? `post-choices: ${bad} of ${n} FAILED` : `post-choices: all ${n} passed`);
process.exit(bad ? 1 : 0);
