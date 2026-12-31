// The language articles, posts and captions are written in (2026-12-30), Workspace.defaultLanguage.
//
//   npx tsx scripts/writing-language-eval.mts        (npm run eval:writing-language)
//
// Pure functions from src/lib/writing-language.ts and the checks that assumed English. Exit 1 on any failure.
import { readFileSync } from "node:fs";
import { contentScore } from "../src/lib/blog-score";
import { fleschReadingEase, noScoreWhy, runBlogChecks } from "../src/lib/blog-checks";
import { extractFaq } from "../src/lib/blog-jsonld";
import { drawable } from "../src/lib/images/social-frame";
import { PURPOSE_TIER, UNTIERED_PURPOSES } from "../src/lib/llm/tiers";
import { cleanQuestions } from "../src/lib/what-to-write";
import { hasSection, articleHeading, articleLanguage, countWords, FAQ_WORDS, FOR_READERS, isLanguage, languageName, languageRule, LANGUAGES, looksEnglish, slugOf, TAKEAWAY_WORDS, withLanguage, writesForReaders } from "../src/lib/writing-language";

let passed = 0, failed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}

// ── Who is told ──
const known = Object.keys(PURPOSE_TIER);
check("every kind of job is placed", known.every((p) => typeof FOR_READERS[p] === "boolean"), known.filter((p) => !(p in FOR_READERS)));
check("…and nothing is placed that isn't a job", Object.keys(FOR_READERS).every((p) => known.includes(p) || UNTIERED_PURPOSES.includes(p)));
check("articles, ideas, posts and captions are for readers", ["article.draft", "article.seo", "ideas.discover", "social.draft", "captions"].every((p) => writesForReaders(p)));
check("Elsie, the reviews and scripts are not", ["assistant", "article.review", "blog.brand_check", "script.generate", "article.sources"].every((p) => !writesForReaders(p)));
check("a call can say so itself", writesForReaders("assist", true) && !writesForReaders("assist") && !writesForReaders("article.draft", false));
check("an unnamed job is not told", !writesForReaders(undefined) && !writesForReaders("made.up"));

// ── What it says ──
check("English adds nothing, word for word", withLanguage("Write.", "en") === "Write." && withLanguage(undefined, "en") === undefined && languageRule(null) === null);
check("a code that isn't ours adds nothing", languageRule("xx") === null && !isLanguage("xx") && !isLanguage(null));
const es = languageRule("es")!;
check("Spanish is named, after the prompt", withLanguage("Write.", "es")!.startsWith("Write.\n\n") && es.includes("in Spanish"));
check("the marker, the JSON keys and links stay", ["[NEEDS SOURCE]", "JSON keys", "links", "HTML tags"].every((w) => es.includes(w)));
check("a text that exists keeps its language", es.includes("use the language THAT text is in"));
check("every language has a name", LANGUAGES.every((l) => languageName(l).length > 2), LANGUAGES.filter((l) => languageName(l).length <= 2));
const router = readFileSync("src/lib/llm/index.ts", "utf8");
check("the router adds it for whole and streamed answers", (router.match(/req = await inItsLanguage\(/g) ?? []).length === 2);

// ── Telling English apart ──
const EN = "The grant team reads each application in the order it came in, and the first thing they look for is a budget that adds up. When it does not, they will write to you and ask for a new one before they read the rest of it.";
const ES = "El equipo de subvenciones lee cada solicitud en el orden en que llegó, y lo primero que busca es un presupuesto que cuadre. Cuando no cuadra, escriben a la organización y piden uno nuevo antes de leer el resto de la solicitud.";
const DE = "Das Team liest jeden Antrag in der Reihenfolge, in der er eingegangen ist, und achtet zuerst auf ein Budget, das aufgeht. Wenn es nicht aufgeht, schreibt das Team an die Organisation und bittet um eine neue Fassung vor dem Lesen.";
const NL = "Het team leest elke aanvraag in de volgorde waarin die is binnengekomen en kijkt eerst of de begroting klopt. Als dat niet zo is, schrijft het team de organisatie aan en vraagt om een nieuwe versie voordat de rest wordt gelezen.";
const JA = "助成金チームは届いた順に申請書を読み、まず予算が合っているかを確認します。合わない場合は、残りを読む前に新しい予算書を求めます。";
check("English is English", looksEnglish(EN));
check("Spanish, German, Dutch and Japanese are not", ![ES, DE, NL, JA].some(looksEnglish), [ES, DE, NL, JA].map(looksEnglish));
check("a few words count as English, as before", looksEnglish("A short line") && looksEnglish(""));
check("English is still scored", typeof fleschReadingEase(EN) === "number");
check("another language isn't, and says why", fleschReadingEase(ES) === null && noScoreWhy(ES) === "only English is scored" && noScoreWhy("Too short") === "too short to score");
check("an article's page declares its own language", articleLanguage(ES, "es") === "es" && articleLanguage(EN, "es") === "en" && articleLanguage(ES, "en") === "en" && articleLanguage(ES, null) === "en");

// ── The checks and the score ──
const base = { title: "Guía de presupuestos", slug: "guia-de-presupuestos", metaTitle: "Guía de presupuestos", metaDescription: "Cómo preparar un presupuesto que cuadre.", focusKeyword: "presupuestos", secondaryKeywords: null, wordCountTarget: 40, contentTier: null, status: "review", internalLinks: null } as unknown as Parameters<typeof runBlogChecks>[0];
const esPost = { ...base, body: `<h2>Presupuestos</h2><p>${ES}</p>` };
const read = runBlogChecks(esPost, 0).find((c) => c.id === "readability");
check("the readability check passes and says only English is scored", read?.pass === true && read.detail === "only English is scored", read);
const score = contentScore(esPost as Parameters<typeof contentScore>[0]);
check("the score leaves readability out and stays 0 to 100", !score.parts.some((p) => p.label === "Readability") && score.total >= 0 && score.total <= 100, score);
const enScore = contentScore({ ...base, body: `<h2>Budgets</h2><p>${EN}</p>` } as Parameters<typeof contentScore>[0]);
check("English keeps it, and the total is the sum of its parts", enScore.parts.some((p) => p.label === "Readability") && enScore.total === enScore.parts.reduce((n, p) => n + p.score, 0));
check("words are counted without spaces too", countWords("one two  three") === 3 && countWords(" ") === 0 && countWords(JA) > 20 && countWords(JA) < 80, countWords(JA));

// ── Headings ──
check("an FAQ is found in each language it is written in", ["es", "fr", "de", "it", "pt", "nl", "en"].every((l) => FAQ_WORDS.test(articleHeading("faq", l)) && TAKEAWAY_WORDS.test(articleHeading("takeaways", l))));
check("other languages keep the English heading", articleHeading("faq", "ja") === "Frequently asked questions");
check("a Spanish FAQ reaches the search data", extractFaq("<p>Hola</p><h2>Preguntas frecuentes</h2><h3>¿Cuándo?</h3><p>En marzo.</p>").length === 1);
check("…and an English one still does", extractFaq("<h2>Other</h2><h3>No</h3><p>x</p><h2>Frequently asked questions</h2><h3>When?</h3><p>March.</p>").length === 1 && extractFaq("<h2>Other</h2><h3>No</h3><p>x</p>").length === 0);

check("a phrase in a sentence is no section", !hasSection("<p>Voici les points clés à vérifier.</p><p>Voici les <strong>points clés</strong>.</p>", TAKEAWAY_WORDS));
check("…a heading is, and so is a paragraph that opens in bold", hasSection("<h2 id=\"a\"><span>Points clés</span></h2>", TAKEAWAY_WORDS) && hasSection("<p><strong>Key takeaways:</strong></p>", TAKEAWAY_WORDS) && hasSection("<h3>FAQ</h3>", FAQ_WORDS));

// ── Addresses, questions, pictures ──
check("accents become plain letters", slugOf("Guía rápida: ¿cómo financiarse?") === "guia-rapida-como-financiarse" && slugOf("Straße für Ærø") === "strasse-fur-aero", slugOf("Straße für Ærø"));
check("Vietnamese and Turkish letters too", slugOf("Hướng dẫn đầu tư") === "huong-dan-dau-tu" && slugOf("Bağışçılar için") === "bagiscilar-icin", slugOf("Bağışçılar için"));
check("a plain address is as it was", slugOf("The 2026 Grant-Writing Guide!") === "the-2026-grant-writing-guide");
check("questions in another script aren't all one question", cleanQuestions([{ q: "كيف أكتب طلب منحة؟" }, { q: "ما هي المنح المتاحة؟" }]).length === 2);
check("…and repeats still are", cleanQuestions([{ q: "What is a grant?" }, { q: "What is a grant" }]).length === 1);
check("the picture font draws Latin, Greek and Cyrillic", drawable("¿Listo para 2027?") && drawable("Готово") && drawable("Έτοιμο") && drawable("50% off!"));
check("…and no headline is drawn as boxes", !drawable("助成金") && !drawable("منحة") && !drawable("अनुदान") && !drawable("ทุน"));

console.log(`writing language: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
