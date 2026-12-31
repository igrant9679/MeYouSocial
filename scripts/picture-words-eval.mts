// What a picture shows, in words (2026-12-31): tidied to the shortest network's limit, a slide's from its heading and
// text, found for every file a post and its legs name, and read by the brand check.   npm run eval:picture-words
import { partsOf } from "../src/lib/social/brand-check";
import { readFileSync } from "node:fs";
import { entryToKeep, restoreCase, NO_FIELDS, type KeptState } from "../src/lib/social/composer-keep";
import { cleanAnswer, describePrompt, fileId, fromDescription, heardLines, keysOf, readFormWords, reheaded, slideWords, takesWords, tidyWords, wordsFor, WORDS_MAX } from "../src/lib/social/picture-words";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};

check("spaces and lines are tidied; nothing is nothing", tidyWords("  A loaf\n\n on a  board ") === "A loaf on a board" && tidyWords(null) === "" && tidyWords(" \n") === "");
const long = tidyWords("word ".repeat(200));
check("too long ends on a whole word, within Pinterest's limit", long.length <= WORDS_MAX && /word…?$/.test(long), long.length);
check("a slide: its heading, then its text", slideWords({ heading: "Score it twice", text: "Two people read each one." }) === "Score it twice. Two people read each one.");
check("a heading that ends itself gets no second full stop; no text is fine", slideWords({ heading: "Ready?", text: "Yes." }) === "Ready? Yes." && slideWords({ heading: "Thanks", text: "" }) === "Thanks.");
check("a picture with only a line under it", slideWords({ heading: "", text: "A loaf." }) === "A loaf.");

const post = { text: "Hi", mediaKeys: '["a","b"]', targets: [{ provider: "facebook", mediaKeys: '["b","c"]' }, { provider: "linkedin", mediaKeys: null }] };
check("every file of a post and its legs, once", keysOf(post).join() === "a,b,c", keysOf(post));
check("a post with none, or a broken list, has none", !keysOf({ mediaKeys: "[]", targets: [] }).length && !keysOf({ mediaKeys: "x" }).length);
const words = new Map([["c", "Third"], ["a", "First"]]);
check("their words in the post's order; one nobody described adds none", wordsFor(keysOf(post), words).join() === "First,Third");

const parts = partsOf({ ...post, pictures: ["We leverage grants."] });
check("the brand check reads them as the pictures'", parts.some((p) => p.where === "The pictures" && p.text === "We leverage grants."), parts);
check("no words: the post is read as before", JSON.stringify(partsOf({ ...post, pictures: [] })) === JSON.stringify(partsOf(post)));

// ── What is sent, where, and what a screen says of it ────────────────────────
check("the networks that take words; Instagram's Story and Reel, TikTok and YouTube don't", takesWords("LINKEDIN") && takesWords("instagram") && !takesWords("instagram", "reel") && !takesWords("instagram", "story") && !takesWords("tiktok") && !takesWords("youtube"));
const two = [{ video: false, alt: "A loaf" }, { video: true }, { video: false }];
check("the preview says what is read out, and which picture has nothing", JSON.stringify(heardLines("facebook", null, two).map((l) => l.value)) === '["A loaf","not described"]', heardLines("facebook", null, two));
check("one picture isn't numbered; none described says nothing; nor a network that takes none", heardLines("facebook", null, [two[0]])[0].label === "Picture, read out" && !heardLines("facebook", null, [two[2]]).length && !heardLines("tiktok", null, two).length);

// ── Media's description, a frame's headline ──────────────────────────────────
check("a person's description is offered; one the app wrote about where a file came from isn't", fromDescription("A loaf on a board") === "A loaf on a board" && ["From the feed item “Bread”", "Made on Video → Renders.", "Sent from Producer Studio."].every((d) => !fromDescription(d)) && !fromDescription(null));
check("a new headline stands where the old one did, the rest stays", reheaded("Old news. A loaf.", "Old news", "Fresh bread") === "Fresh bread. A loaf." && reheaded("A loaf.", null, "Fresh bread") === "Fresh bread. A loaf.");
check("the headline taken off leaves the rest", reheaded("Old news. A loaf.", "Old news", null) === "A loaf.");

// ── The form ─────────────────────────────────────────────────────────────────
const form = readFormWords(JSON.stringify({ stored: { k1: "  A  loaf " , k2: "" }, files: { media: ["", "Two"], media_FACEBOOK: "x" } }));
check("words by stored picture, blank included, and by a file's place", form.stored.k1 === "A loaf" && form.stored.k2 === "" && form.files.media[1] === "Two" && !form.files.media_FACEBOOK.length, form);
check("nothing sent, or something odd, is nothing", [null, "", "x", "null", "[]", '{"stored":5}'].every((r) => { const f = readFormWords(r); return !Object.keys(f.stored).length && !Object.keys(f.files).length; }));
check("a file is known again when it is picked again, another one isn't", fileId({ name: "a.jpg", size: 5, lastModified: 9 }) === fileId({ name: "a.jpg", size: 5, lastModified: 9 }) && fileId({ name: "a.jpg", size: 5, lastModified: 9 }) !== fileId({ name: "a.jpg", size: 6, lastModified: 9 }));

// ── Describe it ──────────────────────────────────────────────────────────────
check("the answer without quotes, marks or “Image of”", cleanAnswer('"Image of a loaf on a board."') === "A loaf on a board." && cleanAnswer("**A photo of two people baking.**") === "Two people baking." && cleanAnswer(" A sign reading “Open”. ").startsWith("A sign reading “Open”"), [cleanAnswer('"Image of a loaf on a board."'), cleanAnswer("**A photo of two people baking.**"), cleanAnswer(" A sign reading “Open”. ")]);
check("it is told not to guess who or where, and the workspace's language", /Never guess who a person is/.test(describePrompt(null)) && describePrompt("Language: Spanish.").endsWith("Language: Spanish."));
const action = readFileSync("src/app/actions/picture-words.ts", "utf8");
check("⚠ a press asks whether AI may run first, and another company's picture is never read", action.indexOf("await aiStop(") > 0 && action.indexOf("await aiStop(") < action.indexOf("await askAboutImage(") && action.includes("ownsStoredKey(workspace.id, key)"));

// ── Kept in the browser with the rest of the post ────────────────────────────
const state: KeptState = { selected: [], text: "", topicId: "", campaignId: "", evergreen: false, recycleEveryDays: "30", variants: {}, customizing: [], when: "draft", scheduledAt: "", category: "", categoryNew: "", firstComment: "", linkToComment: false, ownComments: {}, subFormats: {}, tiktok: {} as KeptState["tiktok"], fields: NO_FIELDS, watermark: "", clearMedia: false, images: [], deviceFiles: 0 };
const typed = entryToKeep({ ...state, words: { k: "A loaf" } }, state, { now: 1 });
check("words typed are a change worth keeping, and come back", typed?.state.words?.k === "A loaf" && restoreCase(typed, { start: state }) === "restore");
check("nothing typed keeps nothing", entryToKeep(state, state, { now: 1 }) === null);

console.log(`picture words: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
