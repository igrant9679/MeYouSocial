/**
 * The language a workspace's articles, posts and captions are written in (2026-12-30): `Workspace.defaultLanguage`,
 * Settings → Workspace. It could be chosen since the first version and nothing read it, so everything came out in English.
 *
 * ONE SEAM: the AI router (lib/llm/index.ts) adds `languageRule` to the system prompt of every call whose `purpose` is
 * marked here as writing for readers. No call site says the language itself.
 *
 * ⚠ English adds nothing: such a workspace's prompts are word for word what they were.
 * ⚠ Text that exists keeps its own language. An English article's FAQ is English in a Spanish workspace, and so is its
 *   search title: the rule says so, since the writer sees the text and this file doesn't.
 * ⚠ Scripts, voice and thumbnails follow the CHANNEL's language (`Channel.defaultLanguage`), never this one.
 *
 * Pure and import-free: pages, checks and the router read it.
 */

export const LANGUAGES = [
  "en", "es", "fr", "de", "it", "pt", "nl", "sv", "da", "fi", "no", "pl", "cs", "ro", "tr", "el", "ru", "uk", "ar", "hi", "bn", "ja", "ko", "zh", "th", "vi", "id", "ms",
] as const;

export const isLanguage = (v: unknown): v is (typeof LANGUAGES)[number] => (LANGUAGES as readonly unknown[]).includes(v);

/** A language code's English name ("es" → "Spanish"); the code itself when the runtime can't name it. */
export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * Does this kind of job write what a reader or follower sees? Every purpose in lib/llm/tiers.ts is placed here on
 * purpose (`npm run eval:writing-language` fails otherwise).
 */
export const FOR_READERS: Record<string, boolean> = {
  "article.draft": true,
  "article.outline": true,
  "article.seo": true,
  "article.craft": true,
  "article.optimize": true,
  "article.variants": true,
  "article.images": true, // the alt text
  "article.newsletter": true,
  "article.slides": true,
  "article.video": true, // the words on screen
  "ideas.discover": true,
  "answers.questions": true, // as the company's buyers would ask them
  "social.draft": true,
  "social.tailor": true,
  "social.hashtags": true,
  "social.headline": true,
  captions: true,
  // Judging, quoting exactly, or talking to the team.
  "article.review": false,
  "article.findings": false,
  "article.sources": false,
  "article.claims": false, // takes sentences away; the draft keeps its language
  "article.take_out": false, // takes sentences away; the article keeps its own language
  "article.answers": false, // copies the company's own words, in the language they are in
  "article.said": false, // sorts sentences by number
  "article.translate": false, // its own prompt names the language (lib/translate-text.ts)
  "social.reply": false, // in the language of the person it answers
  "social.brand_check": false,
  "blog.brand_check": false,
  keywords: false,
  "answers.names": false, // copies names
  "answers.ask": false, // the question as it stands
  research: false,
  assistant: false,
  "assistant.summary": false,
  chat: false,
  assist: false, // a team's own fields, but for the post box (`forReaders` on the call)
  experts: false,
  templates: false,
  onboarding: false,
  // A channel's own language.
  "ideas.sort": false, // its reasons are for the team, on an English page
  "ideas.remix": false,
  thumbnails: false,
  voice: false,
  "script.builder": false,
  "script.canvas": false,
  "script.publish": false,
  "script.short": false,
  "script.article": false, // its own prompt names the channel's language (lib/article-script-text.ts)
  "script.generate": false,
  "script.agent": false,
};

export function writesForReaders(purpose: string | null | undefined, said?: boolean): boolean {
  return said ?? (!!purpose && FOR_READERS[purpose] === true);
}

/** What the writer is told; null for English, or for a code that isn't one of ours. */
export function languageRule(code: string | null | undefined): string | null {
  if (!code || code === "en" || !isLanguage(code)) return null;
  const name = languageName(code);
  return (
    `Language: write everything a reader or follower will see in ${name}, natural and correct as a native writer would put it, even though these instructions and the company's facts are in English. ` +
    `If you are given an existing article or post to add to, improve or describe, use the language THAT text is in instead. ` +
    "Keep exactly as they are: JSON keys and any fixed values asked for, HTML tags, the marker [NEEDS SOURCE], links, the names of people, companies, products and special days with no usual translation, and any keyword or phrase you are told to use word for word. " +
    "A web address slug uses plain letters a to z without accents. Instructions for a picture or video generator stay in English."
  );
}

/** The system prompt with the workspace's language, when the job writes for readers. */
export function withLanguage(system: string | undefined, code: string | null | undefined): string | undefined {
  const rule = languageRule(code);
  return rule ? [system, rule].filter(Boolean).join("\n\n") : system;
}

const ENGLISH = new Set("the and of to with that this for are is was were have has from by or your you we our their they it its be been will can not which when what how who more than about into as at on in an a".split(" "));

/**
 * Is this text English? By its small words, which no other language here shares in such numbers. Reading-ease scores and
 * passive voice are measured in English only. Text too short to tell counts as English, as before.
 */
export function looksEnglish(text: string): boolean {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 20) return !/[^\p{Script=Latin}\P{L}]/u.test(text);
  return words.filter((w) => ENGLISH.has(w)).length / words.length >= 0.2;
}

/** The language to declare on an article's page: English when it reads as English, else the workspace's. */
export function articleLanguage(text: string, workspaceLanguage: string | null | undefined): string {
  return !workspaceLanguage || workspaceLanguage === "en" || !isLanguage(workspaceLanguage) || looksEnglish(text) ? "en" : workspaceLanguage;
}

/** Words in a text. Chinese, Japanese, Thai put no spaces between them, so those are counted by the runtime's word finder. */
export function countWords(text: string): number {
  const t = text.trim();
  if (!t) return 0;
  if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(t)) return t.split(/\s+/).length;
  let n = 0;
  for (const s of new Intl.Segmenter(undefined, { granularity: "word" }).segment(t)) if (s.isWordLike) n++;
  return n;
}

/** At most `max` characters, ending on a whole word where the language has spaces to end on. */
export function cutAtWord(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max + 1), space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : s.slice(0, max)).replace(/[\s,;:–—|-]+$/u, "");
}

/** The last part of a web address: accents become their plain letter ("Guía rápida" → "guia-rapida"), the rest a hyphen. */
export function slugOf(text: string): string {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/ß/g, "ss").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ł/g, "l").replace(/[đð]/g, "d").replace(/ı/g, "i").replace(/þ/g, "th").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// The two headings Publisher itself puts into an article. Other languages keep the English one: a person can change it.
const HEADINGS: Record<string, { faq: string; takeaways: string }> = {
  en: { faq: "Frequently asked questions", takeaways: "Key takeaways" },
  es: { faq: "Preguntas frecuentes", takeaways: "Puntos clave" },
  fr: { faq: "Questions fréquentes", takeaways: "Points clés" },
  de: { faq: "Häufig gestellte Fragen", takeaways: "Das Wichtigste in Kürze" },
  it: { faq: "Domande frequenti", takeaways: "Punti chiave" },
  pt: { faq: "Perguntas frequentes", takeaways: "Pontos principais" },
  nl: { faq: "Veelgestelde vragen", takeaways: "Belangrijkste punten" },
};

export function articleHeading(which: "faq" | "takeaways", language: string): string {
  return (HEADINGS[language] ?? HEADINGS.en)[which];
}

const any = (which: "faq" | "takeaways", extra: string) => new RegExp([extra, ...Object.values(HEADINGS).map((h) => h[which])].join("|"), "i");
/** Does an article have a section headed so: a heading, or a paragraph that opens in bold? The words in a sentence are no section. */
export const hasSection = (body: string, words: RegExp) =>
  [...body.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>|<p\b[^>]*>\s*<(strong|b)\b[^>]*>([\s\S]*?)<\/\3>/gi)].some((m) => words.test((m[2] ?? m[4] ?? "").replace(/<[^>]+>/g, " ")));
/** An FAQ heading or a takeaways one, in any of those languages. Match against one heading, or a body through `hasSection`. */
export const FAQ_WORDS = any("faq", "\\bfaqs?\\b|frequently asked");
export const TAKEAWAY_WORDS = any("takeaways", "key takeaways");
