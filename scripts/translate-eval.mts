// An article in another language: the cutting, and what a translated piece must keep (2026-12-30). src/lib/translate-text.ts.
//
//   npx tsx scripts/translate-eval.mts        (npm run eval:translate)
import { readdirSync, readFileSync } from "node:fs";
import { claimsFromMarkers } from "../src/lib/citations-extract";
import { JOB_LABELS } from "../src/lib/jobs/admin";
import { cutAtWord } from "../src/lib/writing-language";
import { bodyAsk, cantTranslate, cutForTranslation, languagesLeft, missingFigures, pieceProblem, readShort, shortAsk, translatorRules, unfenced, type ShortTexts } from "../src/lib/translate-text";

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}

// ── Cutting ──
const p = (n: number) => `<p>${"Grant teams read every form. ".repeat(n)}</p>\n`;
const section = (i: number, n = 20) => `<h2>Part ${i}</h2>\n${p(n)}<ul><li>One</li><li>Two</li></ul>\n`;
const article = `${p(3)}${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => section(i)).join("")}`;
const pieces = cutForTranslation(article);
check("joined, the pieces are the article", pieces.join("") === article);
check("none is over the size, and each but the first starts at a heading", pieces.length > 1 && pieces.every((x) => x.length <= 7000) && pieces.slice(1).every((x) => x.startsWith("<h2")), pieces.map((x) => x.length));
check("a short article is one piece", cutForTranslation(section(1)).length === 1);
const long = `<h2>Long</h2>${p(100)}${p(100)}<table><tbody>${"<tr><td>A</td><td>B</td></tr>".repeat(40)}</tbody></table>${p(100)}`;
const cut = cutForTranslation(long);
check("a section over the size is cut between blocks", cut.length > 1 && cut.join("") === long);
check("…never inside a table", cut.every((x) => (x.match(/<table/g) ?? []).length === (x.match(/<\/table/g) ?? []).length));
check("text with no tags stays whole", cutForTranslation("Just words.").join("") === "Just words." && cutForTranslation("").length === 0);

// ── What a piece must keep ──
const src = `<h2>Deadlines</h2><p>Send it by 1 March to <a href="https://a.example/x?a=1&amp;b=2">the fund</a>. About 1,250 groups apply [NEEDS SOURCE].</p><p><img src="/uploads/a.png" alt="A desk"></p>`;
const good = `<h2>Plazos</h2><p>Envíela antes del 1 de marzo a <a href="https://a.example/x?a=1&b=2">el fondo</a>. Se presentan unos 1.250 grupos [NEEDS SOURCE].</p><p><img src="/uploads/a.png" alt="Un escritorio"></p>`;
check("a good answer passes, however & is written", pieceProblem(src, good) === null, pieceProblem(src, good));
check("emphasis may move", pieceProblem("<p><strong>Now</strong> go</p>", "<p>Vaya ya</p>") === null);
check("a lost paragraph is refused", !!pieceProblem(src, good.replace("<p><img", "<img").replace('escritorio"></p>', 'escritorio">')));
check("a changed link is refused", pieceProblem(src, good.replace("a.example", "b.example")) === "a link or a picture changed");
check("a lost marker is refused", pieceProblem(src, good.replace(" [NEEDS SOURCE]", ""))?.includes("marker") === true);
check("a translated marker is refused", pieceProblem(src, good.replace("[NEEDS SOURCE]", "[FALTA FUENTE]"))?.includes("marker") === true);
check("an empty answer is refused", pieceProblem(src, "") !== null);
check("the same English back is refused", pieceProblem(p(20), p(20)) === "it came back untranslated");
check("an answer cut short is refused", pieceProblem(p(40), "<p>Los equipos.</p>") === "part of the text is missing");
check("an added script is refused", pieceProblem(src, `${good}<script>x</script>`) !== null);

// ── Figures ──
check("the same amounts written the other way are found", missingFigures("<p>$1,250.50, 12% of 10,000 in 2026</p>", "<p>1.250,50 $, el 12 % de 10 000 en 2026</p>").length === 0, missingFigures("<p>$1,250.50, 12% of 10,000 in 2026</p>", "<p>1.250,50 $, el 12 % de 10 000 en 2026</p>"));
check("a wrong one is named, once", JSON.stringify(missingFigures("<p>40 of 90, and 40 more</p>", "<p>4 de 90</p>")) === '["40"]');
check("a word for a number is only something to look at", JSON.stringify(missingFigures("<p>3 steps</p>", "<p>tres pasos</p>")) === '["3"]');

check("two numbers side by side stay two, a grouped one stays one", JSON.stringify(missingFigures("<p>In 2026 40 groups of 10 000</p>", "<p>40 grupos, 10.000</p>")) === '["2026"]', missingFigures("<p>In 2026 40 groups of 10 000</p>", "<p>40 grupos, 10.000</p>"));

// ── The short texts ──
check("a long one ends on a whole word", cutAtWord("Plazos de subvenciones para organizaciones comunitarias de todo el país", 60) === "Plazos de subvenciones para organizaciones comunitarias de", cutAtWord("Plazos de subvenciones para organizaciones comunitarias de todo el país", 60));
check("…a word that ends at the limit is kept, and one with no spaces is cut", cutAtWord("abcd efgh ijkl", 9) === "abcd efgh" && cutAtWord("字".repeat(80), 60).length === 60 && cutAtWord("Corto", 60) === "Corto");
const asked: ShortTexts = { title: "Grant deadlines", metaTitle: "Grant deadlines", metaDescription: null, focusKeyword: "grant deadline", secondaryKeywords: ["apply for a grant"], ogTitle: null, ogDescription: null, claims: ["Half are late."], alts: [] };
const answer = { title: "Plazos de subvenciones", metaTitle: "Plazos", metaDescription: "Invented", focusKeyword: "plazo de subvención", secondaryKeywords: ["pedir una subvención"], ogTitle: null, ogDescription: null, claims: ["La mitad llega tarde."], alts: [], slug: "plazos-de-subvenciones" };
const read = readShort(`Here it is:\n${JSON.stringify(answer)}`, asked);
check("they are read back", read?.title === "Plazos de subvenciones" && read.slug === "plazos-de-subvenciones" && read.claims.length === 1);
check("what was empty stays empty", read?.metaDescription === null);
check("a list that lost an item is refused", readShort(JSON.stringify({ ...answer, claims: [] }), asked) === null);
check("no title, or no JSON, is refused", readShort(JSON.stringify({ ...answer, title: " " }), asked) === null && readShort("Sorry", asked) === null);
check("a fence is taken off", unfenced("```html\n<p>Hola</p>\n```") === "<p>Hola</p>" && unfenced("<p>Hola</p>") === "<p>Hola</p>");

check("the search texts of every article are cut that way", !/meta\.meta(Title|Description)\.slice/.test(readFileSync("src/lib/blog-seo.ts", "utf8")) && !readFileSync("src/app/actions/blog-craft.ts", "utf8").includes("title.slice(0, 60)"));

check("an apostrophe's code is no figure, and one is listed as it is written", missingFigures("<p>It&#8217;s 3.5% of 1,250</p>", "<p>Es 1.250</p>").join() === "3.5", missingFigures("<p>It&#8217;s 3.5% of 1,250</p>", "<p>Es 1.250</p>"));

check("figures in Arabic, Hindi or full-width digits are the same figures", missingFigures("<p>1,250 of 3.5 in 2026</p>", "<p>١٬٢٥٠ ٣٫٥ ٢٠٢٦</p>").length === 0 && missingFigures("<p>25 in 2026</p>", "<p>२५ ２０２６</p>").length === 0 && missingFigures("<p>25</p>", "<p>٢٤</p>").join() === "25", missingFigures("<p>1,250 of 3.5 in 2026</p>", "<p>١٬٢٥٠ ٣٫٥ ٢٠٢٦</p>"));
const dense = "Nonprofit organizations that communicate consistently with their supporters throughout the year generally retain considerably more donors than organizations that communicate only when they are requesting contributions. ";
check("a dense text in Chinese isn't taken for a cut one", pieceProblem(`<p>${dense}</p>`, "<p>全年持续与支持者沟通的非营利组织，通常比只在募捐时联系的组织留住更多捐赠者。</p>") === null && pieceProblem(`<p>${dense.repeat(3)}</p>`, "<p>全年沟通很重要。</p>") === "part of the text is missing");
check("every spelling of the marker is made the one the translator keeps", /post\.body!\.replace\(markerRegex\(\), NEEDS_SOURCE\)/.test(readFileSync("src/lib/translate-article.ts", "utf8")));
check("a claim in Chinese is its own sentence", claimsFromMarkers("预算很重要，请尽早开始。大约有一半的申请都迟交了[NEEDS SOURCE]。").join() === "大约有一半的申请都迟交了");

// ── What it is told, and when ──
check("the language, the marker and the claims are in the rules", ["Spanish", "[NEEDS SOURCE]", "Add nothing", "not for you"].every((w) => translatorRules("es").includes(w)));
check("the piece and the JSON are sent", bodyAsk(src).endsWith(src) && shortAsk(asked).includes(JSON.stringify(asked)));
const can = { body: "<p>x</p>", own: "en", made: ["fr"] };
check("Spanish can be made", cantTranslate({ ...can, to: "es" }) === null);
check("its own language, one it has, no text and no language can't", [{ ...can, to: "en" }, { ...can, to: "fr" }, { ...can, to: "es", body: " " }, { ...can, to: "" }].every((i) => !!cantTranslate(i)));
check("the picker leaves out what there is", !languagesLeft("en", ["fr"]).some((l) => l === "en" || l === "fr") && languagesLeft("en", ["fr"]).includes("es"));

check("one in a language nobody recorded can be made in English too", cantTranslate({ ...can, own: "", to: "en" }) === null && languagesLeft("", []).includes("en"));

// ── What is written into it, or from it, afterwards ──
// Every AI call that writes readers' words about one article says that article's language: in an English workspace the
// router adds nothing, so an FAQ, a search title or a post for a Spanish article came back in English.
const WRITES = /purpose: "article\.(outline|draft|seo|craft|variants|images|video)",/g;
for (const f of ["src/app/actions/blog-craft.ts", "src/lib/blog-seo.ts", "src/lib/blog-images.ts", "src/lib/blog-autopilot.ts", "src/lib/social/ideation.ts"]) {
  const s = readFileSync(f, "utf8");
  const calls = [...s.matchAll(WRITES)];
  check(`${f} says the article's language on every call`, calls.length > 0 && calls.every((m) => /language: post\.language/.test(s.slice(m.index, m.index! + 1200).split("llm.complete(")[0])), calls.length);
}
const optimize = readFileSync("src/app/actions/blog-optimize.ts", "utf8");
check("…and so do the FAQ and the takeaways, their headings too", (optimize.match(/language: post\.language,/g) ?? []).length === 2 && (optimize.match(/post\.language \?\? articleLanguage\(/g) ?? []).length === 2);
check("…and the post for an article, its longer text too", (readFileSync("src/lib/social/drafting.ts", "utf8").match(/language: idea\.sourceBlogPost\?\.language,/g) ?? []).length === 3);

// ── It waits for a person ──
check("the new article is made in drafting, and nowhere else", (readFileSync("src/lib/translate-article.ts", "utf8").match(/status: "/g) ?? []).length === 1 && readFileSync("src/lib/translate-article.ts", "utf8").includes('status: "drafting"'));
check("nobody asks by the link to the original, which deleting it clears", !/post\.translationOfId &&/.test(readFileSync("src/app/(app)/blog/[id]/page.tsx", "utf8")) && !/translationOfId: null \}/.test(readFileSync("src/lib/blog-autopilot.ts", "utf8")));
check("a member's workspace with no key of its own waits", /WAITS_FOR_OWN_KEY = \[[^\]]*"blog\.translate"/.test(readFileSync("src/lib/jobs/index.ts", "utf8")));

// ── Every background job has a name people can read (Settings → Jobs, and the notice when one gives up) ──
const sources = (readdirSync("src", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(`src/${f}`, "utf8"));
const consts = new Map(sources.flatMap((s) => [...s.matchAll(/const (\w*JOB) = "([\w.]+)"/g)].map((m) => [m[1], m[2]] as const)));
const registered = [...new Set(sources.flatMap((s) => [...s.matchAll(/jobs\.register(?:<[^(]*>)?\(("[\w.]+"|\w+)/g)].map((m) => (m[1].startsWith('"') ? m[1].slice(1, -1) : consts.get(m[1]) ?? m[1]))))];
check("every background job has a name", registered.length >= 14 && registered.every((n) => JOB_LABELS[n]), registered.filter((n) => !JOB_LABELS[n]));

console.log(`translate: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
