/**
 * What is typed and not saved stays (lib/typed-keep.ts): `npm run eval:typed-keep`. Pure, and one look at the code:
 * a form with a text box says `data-keep`, or stands on the list below with its reason.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { judge, mergeKept, namesLine, readDraft, readKey, readTyped, saysRefused, typedKey, withoutRefusal, wordsLeft } from "../src/lib/typed-keep";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };

const e = { v: "new words", base: "old" };
check("the box as it was: the words come back", judge(e, { base: "old", value: "old" }, false) === "back");
check("⚠ somebody is typing in it, or the press isn't answered yet: left alone", judge(e, { base: "old", value: "other" }, false) === "wait" && judge({ ...e, sent: true }, { base: "old", value: "new words" }, true) === "wait");
check("already saved: over", judge(e, { base: "new words", value: "new words" }, false) === "over");
check("⚠ something else saved since: never put over it", judge(e, { base: "theirs", value: "theirs" }, false) === "clash");
check("⚠ words only WAITING in the box (a colleague's, or found on the website) aren't saved ones: the typed words go back over them", judge(e, { base: "found", value: "found", offered: true }, false) === "back" && judge(e, { base: "found", value: "typing now", offered: true }, false) === "wait" && judge({ ...e, sent: true }, { base: "found", value: "found", offered: true }, false) === "over");
check("⚠ sent and not refused: never back, even into a box that empties itself", judge({ v: "A comment", base: "", sent: true }, { base: "", value: "" }, false) === "over");
check("sent and refused: back", judge({ v: "A comment", base: "", sent: true }, { base: "", value: "" }, true) === "back");
check("saved a little differently (spaces cut off): over, not a clash", judge({ v: "Words ", base: "old", sent: true }, { base: "Words", value: "Words" }, false) === "over");
check("a box somebody emptied comes back empty", judge({ v: "", base: "old" }, { base: "old", value: "old" }, false) === "back");

check("a refusal is read from the address", ["?err=No", "?tab=1&flashErr=No", "?error=invalid"].every(saysRefused) && !["", "?ok=Saved", "?flash=Saved", "?err="].some(saysRefused));
check("⚠ pressing again takes the old refusal out, and nothing else", withoutRefusal("?tab=plan&flashErr=No&err=x") === "tab=plan" && withoutRefusal("?err=x") === "");

check("⚠ a refusal of something else, the words saved: not refused", !saysRefused("?flashErr=Answered%2C%20no%20script&went=1") && withoutRefusal("?flashErr=x&went=1") === "");
check("⚠ a text of two lines equals itself, whichever line end it was stored with", readTyped(JSON.stringify({ v: "a\nb", base: "a\r\nb\rc" }))?.base === "a\nb\nc");

const k = typedKey("ws1", "finding:f1", "a0");
check("a key names its form and box", JSON.stringify(readKey(k, "ws1")) === '{"form":"finding:f1","name":"a0"}');
check("⚠ another workspace's words are not ours", readKey(k, "ws2") === null && readKey(k, "ws") === null);
check("another key, or a broken one: nothing", readKey("mys:reply:x", "ws1") === null && readKey("mys:typed:ws1|x", "ws1") === null);
check("broken words: nothing", [null, "", "{", "null", "5", '{"v":1,"base":""}', '{"v":"x"}'].every((r) => readTyped(r) === null) && readTyped('{"v":"x","base":"","sent":"yes"}')?.sent === undefined);

type P = { name: string; colour: string; facts: { t: string }[] };
const base: P = { name: "A", colour: "red", facts: [{ t: "1" }] };
const mine: P = { ...base, name: "B", facts: [{ t: "1" }, { t: "2" }] };
const m1 = mergeKept({ base, draft: mine }, base);
check("nobody saved since: every change is back", m1.draft.name === "B" && m1.draft.facts.length === 2 && m1.back.join() === "name,facts" && !m1.left.length, m1);
const m2 = mergeKept({ base, draft: mine }, { ...base, name: "C", colour: "blue" });
check("⚠ a field saved since keeps that; the rest is back, and what they changed elsewhere stays", m2.draft.name === "C" && m2.draft.colour === "blue" && m2.draft.facts.length === 2 && m2.left.join() === "name", m2);
check("the changes are what is stored now: nothing to put back, nothing to say", (({ back, left }) => !back.length && !left.length)(mergeKept({ base, draft: mine }, mine)));
check("a field the page didn't have then is left as it is", mergeKept({ base: { name: "A" } as P, draft: { name: "B" } as P }, base).draft.colour === "red");
type G = { sections: { pain: string; wish: string }; bio: string; bioHtml: string; on: boolean };
const g: G = { sections: { pain: "p", wish: "w" }, bio: "b", bioHtml: "<p>b</p>", on: false };
const gm: G = { sections: { pain: "mine", wish: "mine too" }, bio: "my bio", bioHtml: "<p>my bio</p>", on: true };
const m3 = mergeKept({ base: g, draft: gm }, { ...g, sections: { pain: "theirs", wish: "w" }, bio: "their bio", bioHtml: "<p>their bio</p>" });
check("⚠ in a group, one field saved since doesn't take the others with it", m3.draft.sections.pain === "theirs" && m3.draft.sections.wish === "mine too" && m3.draft.on && m3.left.join() === "sections.pain,bio,bioHtml", m3);
check("the words that were left are shown, once", wordsLeft(gm, m3.left).join("|") === "mine|my bio" && !wordsLeft({ facts: [{ t: "1" }] }, ["facts"]).length);
check("a broken draft: nothing", [null, "{", "[]", '{"base":{}}', '{"base":[],"draft":{}}'].every((r) => readDraft(r) === null) && !!readDraft('{"base":{},"draft":{}}'));
check("names read as a sentence", namesLine(["A?"]) === "“A?”" && namesLine(["A", "B"]) === "“A” and “B”" && namesLine(["A", "B", "C", "D", "E"]) === "“A”, “B”, “C” and 2 more" && namesLine(["A", "A"]) === "“A”" && namesLine([]) === "");

// ── Every text box in the app ──
/** Files whose text boxes keep nothing here, and why. */
const EXCUSED: Record<string, string> = {
  "src/app/(app)/admin/analytics/page.tsx": "a service account's key",
  "src/app/(app)/admin/api-keys/page.tsx": "keys",
  "src/app/(app)/admin/incident/page.tsx": "one line, the operator's",
  "src/app/(app)/social/compose/page.tsx": "a hashtag set beside the post, which Compose keeps itself",
  "src/app/submit/[channelId]/page.tsx": "a public form, sent once",
  "src/components/AnswerByLink.tsx": "keeps its own, for a week",
  "src/components/StoryForm.tsx": "a customer's page keeps its own, until it is sent",
  "src/components/IdeaClaims.tsx": "one title, written over what stands there",
  "src/components/InboxReply.tsx": "keeps its own (reply-keep.ts)",
  "src/components/SocialComposer.tsx": "keeps its own (composer-keep.ts)",
  "src/components/BrandEditor.tsx": "use-kept-draft.ts",
  "src/components/ChannelEditor.tsx": "use-kept-draft.ts",
  "src/components/EnginePostsForm.tsx": "use-kept-draft.ts",
  "src/components/RichTextEditor.tsx": "a hidden copy of the text",
  "src/components/AnswerBox.tsx": "its form is FindingCards'",
  "src/components/NotesBox.tsx": "its forms are ArticlesHead's and NotesCard's",
  "src/app/(app)/scripts/[id]/ScriptEditor.tsx": "saves by itself",
  "src/app/(app)/blog/[id]/NewsletterCard.tsx": "saves when the box is left",
};
const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? files(p) : p.endsWith(".tsx") ? [p.replace(/\\/g, "/")] : []; });
const all = files("src");
/** AnswerBox draws one for whoever uses it, tied to that file's form. */
const boxed = all.filter((f) => /<textarea[^>]*\sname=|<AnswerBox\s/.test(readFileSync(f, "utf8").replace(/=>/g, "")));
const bare = boxed.filter((f) => !/data-keep(=|-own)/.test(readFileSync(f, "utf8")) && !EXCUSED[f]);
check("⚠ every page with a large text box keeps its words, or says why not", !bare.length, bare);
check("⚠ the Inbox draws new boxes for each item", /<InboxItem\s+key=\{item\.key\}/.test(readFileSync("src/app/(app)/inbox/page.tsx", "utf8")));
check("nobody is excused for a file that is gone", Object.keys(EXCUSED).every((f) => all.includes(f)), Object.keys(EXCUSED).filter((f) => !all.includes(f)));
const timed = readFileSync("src/components/FlashBanner.tsx", "utf8");
check("⚠ the message that closes itself waits for a running press before it touches the address", /if \(pressWaiting\(\)\) return false;\s+router\.replace\(/.test(timed) && timed.split("router.replace(").length === 2);
const keeper = readFileSync("src/components/TypedKeeper.tsx", "utf8");
check("⚠ the keeper changes the address only while it holds the press back", keeper.split("replaceState(").length === 2 && /ev\.stopImmediatePropagation\(\);[\s\S]*replaceState\(/.test(keeper));
const secret = all.filter((f) => /data-keep=/.test(readFileSync(f, "utf8")) && /type="password"|api_key|service_account/.test(readFileSync(f, "utf8")));
check("⚠ no form with a password or a key keeps anything", !secret.length, secret);

if (bad) { console.error(`typed-keep: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`typed-keep: all ${n} passed (${boxed.length} files with a large text box)`);
