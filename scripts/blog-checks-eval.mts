// The focus keyword as the article checks read it (2026-12-09, the owner's "Yes, fix it").
//
//   npx tsx scripts/blog-checks-eval.mts        (npm run eval:blog-checks)
//
// A focus keyword can hold several phrases separated by commas. The required check "Focus keyword in title or meta
// title" looked for the WHOLE text, commas included, so a keyword of two phrases could never pass and the article
// could never reach final approval (LSI Media's, seen on production 2026-12-09; the words here are made up). Now each
// phrase is looked for and any one passes; a keyword of one phrase reads exactly as before. The same reading feeds
// the optional body check and the score's keyword part. Exit 1 on any failure.

// BLOG_CHECKS_MODULE / BLOG_SCORE_MODULE point the checks at other copies (a mutation test); nothing else sets them.
const C: typeof import("../src/lib/blog-checks") = await import(process.env.BLOG_CHECKS_MODULE ?? "../src/lib/blog-checks");
const S: typeof import("../src/lib/blog-score") = await import(process.env.BLOG_SCORE_MODULE ?? "../src/lib/blog-score");
const { runBlogChecks, requiredChecksPass, publishStops, focusPhrases, phraseFound } = C;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const base = {
  title: "Dog Food in 2026: What Actually Works",
  metaTitle: "Dog Food Trends 2026: Feed Better",
  metaDescription: "What changed in dog food this year, and what is worth paying for.",
  slug: "dog-food-2026",
  body: `<h2>Why kibble changed</h2><p>Most owners buy on habit. ${words(60)}</p>`,
  focusKeyword: null as string | null,
  wordCountTarget: 50,
};
const post = (focusKeyword: string | null, over: Partial<typeof base> = {}) => ({ ...base, ...over, focusKeyword });
const kwTitle = (p: ReturnType<typeof post>) => runBlogChecks(p, 0).find((c) => c.id === "kw-title")!;
const kwBody = (p: ReturnType<typeof post>) => runBlogChecks(p, 0).find((c) => c.id === "kw-body")!;

// ── What stops publishing (2026-12-14): the one answer publishing and every screen share ─────────────────────
{
  const ids = (x: Array<{ id: string }>) => x.map((c) => c.id).join(",");
  const bad = { ...post(null), metaTitle: null as unknown as string, body: `${base.body}<p>Nine in ten owners agree. [Needs a source]</p>` };
  const checks = runBlogChecks(bad, 1);
  check("no override: every failing required check stops it", ids(publishStops(checks, false, bad.body)) === "meta-title,needs-source,citations", ids(publishStops(checks, false, bad.body)));
  check("overridden: only the marker stops it, in any spelling", ids(publishStops(checks, true, bad.body)) === "needs-source", ids(publishStops(checks, true, bad.body)));
  const clean = { ...bad, body: base.body };
  check("overridden with no marker: nothing stops it, an unverified citation included", publishStops(runBlogChecks(clean, 1), true, clean.body).length === 0);
  const empty = { ...bad, body: "" };
  check("overridden with no text at all: that stops it", ids(publishStops(runBlogChecks(empty, 0), true, empty.body)) === "body", ids(publishStops(runBlogChecks(empty, 0), true, empty.body)));
  const picture = { ...bad, body: `<p><img src="/a.png" alt="A chart"></p>` };
  check("overridden with a picture and no words: an admin's call, it goes", publishStops(runBlogChecks(picture, 0), true, picture.body).length === 0);
  const fine = runBlogChecks(post(null), 0);
  check("passing: nothing stops it either way", requiredChecksPass(fine) && publishStops(fine, false, base.body).length === 0 && publishStops(fine, true, base.body).length === 0);
}

// ── The phrases ─────────────────────────────────────────────────────────────
check("phrases: split on commas, lower-cased, trimmed", JSON.stringify(focusPhrases("Dog Food Trends 2026, best dog food strategy")) === JSON.stringify(["dog food trends 2026", "best dog food strategy"]), focusPhrases("Dog Food Trends 2026, best dog food strategy"));
check("phrases: runs of spaces become one", JSON.stringify(focusPhrases("  dog   food\ttrends ")) === JSON.stringify(["dog food trends"]), focusPhrases("  dog   food\ttrends "));
check("phrases: repeats and empty parts dropped", JSON.stringify(focusPhrases("dog food, Dog  Food, , cat food,")) === JSON.stringify(["dog food", "cat food"]), focusPhrases("dog food, Dog  Food, , cat food,"));
check("phrases: nothing → none", focusPhrases(null).length === 0 && focusPhrases(undefined).length === 0 && focusPhrases("").length === 0 && focusPhrases(" , ,  ").length === 0);
check("found: the first phrase in the list's order that any text holds", phraseFound(["cat food", "dog food"], "Dog food first, then CAT  FOOD") === "cat food");
check("found: none → null; a null text is no text", phraseFound(["cat food"], "Dog food", null, undefined) === null && phraseFound([], "anything") === null);

// ── The required check: two phrases ─────────────────────────────────────────
const firstInMeta = kwTitle(post("Dog food trends 2026, best dog food strategy"));
check("two phrases: the first in the meta title → passes", firstInMeta.pass, firstInMeta);
check("two phrases: says which phrase was found", firstInMeta.detail === 'found "dog food trends 2026"', firstInMeta.detail);
const secondInTitle = kwTitle(post("cat toys, dog food in 2026"));
check("two phrases: only the second, in the title → passes", secondInTitle.pass && secondInTitle.detail === 'found "dog food in 2026"', secondInTitle);
const neither = kwTitle(post("cat toys, bird seed"));
check("two phrases: neither in the title or meta title → fails", !neither.pass && neither.detail === "none of its 2 phrases", neither);
check("three phrases: the count in the detail", kwTitle(post("cat toys, bird seed, fish flakes")).detail === "none of its 3 phrases");
check("two phrases: found only in the body is not enough", !kwTitle(post("cat toys, why kibble changed")).pass);
check("still required", firstInMeta.required === true && neither.required === true);

// ── The required check: one phrase reads as before ─────────────────────────
const one = kwTitle(post("dog food in 2026"));
check("one phrase in the title → passes, no detail", one.pass && one.detail === undefined, one);
check("one phrase in the meta title only → passes", kwTitle(post("dog food trends 2026")).pass);
const oneMissing = kwTitle(post("cat toys"));
check("one phrase in neither → fails, no detail", !oneMissing.pass && oneMissing.detail === undefined, oneMissing);
check("one phrase: case and spacing aside", kwTitle(post("DOG   food  TRENDS 2026")).pass);
check("one phrase: a repeat or a trailing comma is still one phrase", kwTitle(post("Dog food in 2026, dog food in 2026,")).detail === undefined && kwTitle(post("Dog food in 2026, dog food in 2026,")).pass);
check("one phrase: spacing in the title doesn't hide it", kwTitle(post("dog food in 2026", { title: "Dog  Food in   2026: notes" })).pass);
check("no meta title: the title alone is read", kwTitle(post("dog food in 2026", { metaTitle: null as unknown as string })).pass && !kwTitle(post("dog food trends 2026", { metaTitle: null as unknown as string })).pass);

// ── No keyword ──────────────────────────────────────────────────────────────
for (const k of [null, "", "   ", " , , "]) {
  const r = kwTitle(post(k));
  check(`no keyword (${JSON.stringify(k)}) → passes and says so`, r.pass && r.detail === "no keyword set (check passes)", r);
}

// ── The gate as a whole ─────────────────────────────────────────────────────
check("gate: two phrases, one in the meta title, everything else in place → required checks pass", requiredChecksPass(runBlogChecks(post("Dog food trends 2026, best dog food strategy"), 0)));
check("gate: two phrases, neither found → held", !requiredChecksPass(runBlogChecks(post("cat toys, bird seed"), 0)));

// ── The optional body check ─────────────────────────────────────────────────
check("body: the second phrase in the body → passes", kwBody(post("cat toys, why kibble changed")).pass);
check("body: neither phrase → fails", !kwBody(post("cat toys, bird seed")).pass);
check("body: no keyword → passes", kwBody(post(null)).pass && kwBody(post(" , ")).pass);
check("body: never required", kwBody(post("cat toys")).required === false);

// ── The score's keyword part ────────────────────────────────────────────────
const scorePost = (focusKeyword: string | null, over: Partial<typeof base> = {}) => ({ ...post(focusKeyword, over), secondaryKeywords: "[]" });
const kwPart = (p: ReturnType<typeof scorePost>) => S.contentScore(p).parts.find((x) => x.label === "Keyword coverage")!;
// 100 words; "dog food" twice = 4 words = 4%; once = 2%.
const scored = scorePost("cat toys, dog food", {
  title: "Dog Food in 2026",
  body: `<p>Dog food is changing. ${words(45)}</p><h2>Choosing dog food</h2><p>${words(48)}</p>`,
});
const sp = kwPart(scored);
check("score: the second phrase in the title, an h2 and the opening → no misses named", !/not in title|not in any h2|not in opening/.test(sp.detail ?? ""), sp);
check("score: density counts the phrases' words (2 × 2 of 100 = 4%, outside 0.4–2.5)", /density 4\.0%/.test(sp.detail ?? ""), sp.detail);
check("score: 7 + 5 + 5 for the placements, 3 with no secondary keywords", sp.score === 20, sp.score);
const once = kwPart(scorePost("cat toys, dog food", { title: "Dog Food in 2026", body: `<p>Dog food is changing. ${words(44)}</p><h2>Choosing well</h2><p>${words(50)}</p>` }));
check("score: one use in 100 words is 2%, inside the range", once.detail === "not in any h2" && once.score === 20, once);
const missed = kwPart(scorePost("cat toys, bird seed"));
check("score: neither phrase anywhere → every placement missed", /not in title/.test(missed.detail ?? "") && /not in any h2/.test(missed.detail ?? "") && /not in opening/.test(missed.detail ?? "") && /density 0\.0%/.test(missed.detail ?? ""), missed);
check("score: no keyword → says so", kwPart(scorePost(null)).detail === "no focus keyword" && kwPart(scorePost(" , ")).detail === "no focus keyword");
check("score: a keyword but no body → says so", kwPart(scorePost("dog food", { body: "" })).detail === "no body yet");

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
