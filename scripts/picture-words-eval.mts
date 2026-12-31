// What a picture shows, in words (2026-12-31): tidied to the shortest network's limit, a slide's from its heading and
// text, found for every file a post and its legs name, and read by the brand check.   npm run eval:picture-words
import { partsOf } from "../src/lib/social/brand-check";
import { keysOf, slideWords, tidyWords, wordsFor, WORDS_MAX } from "../src/lib/social/picture-words";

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

console.log(`picture words: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
