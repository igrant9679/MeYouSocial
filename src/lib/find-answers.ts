import { cleanAnswer, readSuggested, type Suggested } from "@/lib/ask-expert";
import { NOTES_LABEL } from "@/lib/article-notes-text";
import { plain } from "@/lib/find-source";
import { normalizeUrl } from "@/lib/link-inventory";

/**
 * Look for the answers ourselves (2026-12-31): an article's open questions, looked up in what the company has already
 * said: its website, the documents on Brand, its products, and its experts' earlier answers. Pure decisions; the reading
 * is `lib/find-answers-run.ts`. `npm run eval:find-answers`.
 *
 * ⚠ What goes in a box is the company's own words, copied: a passage that isn't on its page or in its document is
 *   dropped. Nothing here is written by a model.
 * ⚠ An article Publisher published is never a source: that would be the writer quoting itself.
 * ⚠ It only fills a box nobody has answered, and the question stays open until a person saves it.
 */

export type Source = { label: string; url: string | null; text: string; /** Whose words these are, when a person said them. */ who?: string; /** Characters of it the model may see, when it is more than the others'. */ room?: number };
export type Looked = { at: string; pages: number; docs: number; /** Pages that couldn't be read. */ unread: number; asked: number; found: number; problem: string | null; /** Questions that weren't looked up after all: the search or the AI gave no answer. */ missed?: number; /** The questions of this card looked up on the web (lib/web-answers.ts), and those the AI says only the company can answer: not offered again. */ tried?: number[]; inside?: number[] };
/** `kind`: what the site's own sitemap files it under ("post-sitemap.xml"). Many sites keep their posts at the top level, where the address says nothing. */
export type PageRow = { url: string; title: string | null; topic?: string | null; kind?: "post" | "page" };

/** What a sitemap lists, by its name: WordPress and its SEO plugins keep posts, pages and archives in files of their own. */
export function sitemapKind(url: string): PageRow["kind"] {
  let name = "";
  // ⚠ WordPress calls every type's file "wp-sitemap-posts-<type>": services and products stood there as posts, and were never read.
  try { name = (new URL(url).pathname.split("/").pop() ?? "").replace(/^wp-sitemap-posts-/i, ""); } catch { return undefined; }
  if (/(^|[-_])pages?([-_.\d]|$)/i.test(name)) return "page";
  return /(^|[-_])(posts?|blog|news|articles?|events?|category|categories|tags?|authors?)([-_.\d]|$)/i.test(name) ? "post" : undefined;
}

/** A page that says what the company does has a short name; "secrets-to-success-with-a-digital-agency" only sounds like one. */
const named = (path: string): number => 3 - Math.max(0, (path.split("/").filter(Boolean).pop() ?? "").split("-").filter(Boolean).length - 4) * 0.75;
/** One question: its card and its place there. */
export type Ask = { findingId: string; n: number; q: string };
/** `web`: a public page's words, not the company's (lib/web-answers.ts); `why` says whose page it is. */
export type FoundAnswer = { a: string; by: string; url: string | null; who?: string; web?: true; why?: string };

/** Pages read, and the ones whose text fits the questions best, which the model sees. */
export const MAX_PAGES = 12;
export const BEST_PAGES = 8;
export const MAX_DOCS = 5;
const PASSAGE_MAX = 700;

const STOP = new Set("about after also anonymized been before being between both cite client clients company could describe does each every example from give happen happened happens have into just kind long made make many more most much only other over real same share show some specific such take takes tell than that their them then there these they this those through type under used using very was were what when where which while will with would your youre article".split(" "));
const stem = (w: string) => { const one = w.replace(/(?<!s)s$/, ""); return one.length > 4 ? one.replace(/(ing|ed|e)$/, "") : one; };
/** The words of a question worth looking for: long enough to mean something, and its abbreviations (CSV, GPA, AI). */
const wordsOf = (s: string) => {
  const long = (s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => !STOP.has(w)).map(stem);
  return [...new Set([...long, ...(s.match(/(?<![\p{L}\p{N}])\p{Lu}[\p{Lu}\p{N}]{1,4}(?![\p{L}\p{N}])/gu) ?? []).map((w) => stem(w.toLowerCase()))])];
};
const wordSet = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).map(stem));

// Where a company says what it does; where anyone's news goes; and where no question is answered.
/** In the languages most of the sites we meet are written in. An English list read a German site's terms and left out its services. */
const LIKELY = /(^|[/-])(faqs?|features?|products?|platform|software|solutions?|services?|capabilit(y|ies)|integrations?|support|docs|help|how-it-works|why|security|reporting|pricing|prices?|plans?|industries|about|use-cases?|case-stud(y|ies)|customers?|clients?|success|stor(y|ies)|testimonials?|results|leistungen|produkte?|l(ö|oe)sungen|(ü|ue)ber-uns|preise|branchen|referenzen|kunden|produits?|tarifs?|(à|a)-propos|qui-sommes-nous|secteurs|r(é|e)f(é|e)rences|servicios|productos?|soluciones|sobre|nosotros|qui(é|e)nes-somos|precios|clientes|servi(ç|c)os|produtos?|solu(ç|c)(õ|o)es|pre(ç|c)os|servizi|prodotti|soluzioni|chi-siamo|prezzi|clienti|diensten|producten|oplossingen|over-ons|prijzen|klanten)([/-]|$)/i;
const POSTS = /(^|\/)(blog|news|articles?|posts?|insights|press(-releases?)?|events?|resources|updates|aktuelles|nachrichten|neuigkeiten|actualit(é|e)s|not(í|i)cias|notizie|nieuws|tag|category|author|\d{4}\/\d{2})(\/|$)/i;
const ASIDE = /(^|[/-])(privacy|cookies?|terms|legal|login|log-in|sign-?in|sign-?up|register|contact|careers?|jobs|cart|checkout|account|thank-you|unsubscribe|sitemap|search|impressum|datenschutz(erkl(ä|ae)rung)?|agb|widerruf(sbelehrung)?|kontakt|karriere|stellenangebote|warenkorb|kasse|anmelden|suche|mentions-l(é|e)gales|confidentialit(é|e)|cgv|cgu|contactez-nous|carri(è|e)res?|recrutement|panier|connexion|aviso-legal|privacidade?|contacto|contato|empleo|carrito|condiciones|termos|carreiras|carrinho|contatti|note-legali|lavora-con-noi|carrello|condizioni|privacybeleid|privacyverklaring|voorwaarden|vacatures|winkelwagen|inloggen)([/-]|$)/i;

/** The home page, or a page that lists posts: it can carry a piece of an article Publisher wrote. */
export const listsPosts = (url: string): boolean => { try { const p = new URL(url).pathname; return p === "/" || POSTS.test(p); } catch { return false; } };

/**
 * The pages of the company's site to read. Its own pages (products, use cases, about) come first, whatever their titles say:
 * that is where a company states what it does. A post is read when it shares two words with ONE question; a word on many
 * pages counts for little. Tried on a real site (419 addresses, 380 of them posts), where one shared word picked nonsense.
 */
export function pagesFor(questions: string[], rows: PageRow[], own: Set<string>, max = MAX_PAGES): PageRow[] {
  const seen = new Set<string>();
  // The sitemap may come after the same address from another list, so what it says of an address is looked up first.
  const filed = new Set(rows.flatMap((r) => (r.kind === "post" ? normalizeUrl(r.url) ?? [] : [])));
  const pages = rows.flatMap((r) => {
    const key = normalizeUrl(r.url);
    if (!key || seen.has(key) || own.has(key)) return [];
    seen.add(key);
    let path = "";
    try { path = decodeURIComponent(new URL(r.url).pathname); } catch { return []; }
    return [{ r, path, post: path !== "/" && filed.has(key), words: wordSet(`${r.title ?? ""} ${r.topic ?? ""} ${path}`) }];
  });
  const asked = questions.map(wordsOf);
  const weight = new Map([...new Set(asked.flat())].map((w) => [w, Math.max(0.1, Math.log((pages.length + 1) / (pages.filter((p) => p.words.has(w)).length + 0.5)))]));
  const scored = pages.map((p, i) => {
    const hits = asked.map((q) => q.filter((w) => p.words.has(w)));
    const best = Math.max(0, ...hits.map((h) => h.reduce((n, w) => n + weight.get(w)!, 0)));
    const core = !p.post && !POSTS.test(p.path) && !ASIDE.test(p.path);
    return { r: p.r, i, core, score: best + (core && (p.path === "/" || LIKELY.test(p.path)) ? Math.max(0, named(p.path)) : 0) - p.path.split("/").filter(Boolean).length * 0.1, fits: Math.max(0, ...hits.map((h) => h.length)) };
  }).sort((a, b) => b.score - a.score || a.i - b.i);
  const core = scored.filter((p) => p.core), posts = scored.filter((p) => !p.core && p.fits >= 2);
  const n = Math.max(Math.ceil(max * 0.6), max - posts.length);
  const first = core.slice(0, n);
  return [...first, ...posts.slice(0, max - first.length)].map((p) => p.r);
}

/** The site's own pages that say what the company does: no posts, no lists of them, no terms or sign-in pages. Each address once. */
export function corePages(rows: PageRow[], own: Set<string>): PageRow[] {
  const filed = new Set(rows.flatMap((r) => (r.kind === "post" ? normalizeUrl(r.url) ?? [] : [])));
  const out = new Map<string, PageRow>();
  for (const r of rows) {
    const key = normalizeUrl(r.url);
    if (!key || own.has(key) || filed.has(key)) continue;
    let path = "";
    try { path = decodeURIComponent(new URL(r.url).pathname); } catch { continue; }
    if (path !== "/" && (POSTS.test(path) || ASIDE.test(path))) continue;
    const had = out.get(key);
    if (!had) out.set(key, r); else if (!had.title && r.title) out.set(key, { ...had, title: r.title });
  }
  return [...out.values()];
}

/** Words half the business pages in the world have: they say nothing about which page is meant. */
const GENERIC = new Set("software platform system solution service product management program programme tool technology partner company team online digital".split(" ").map(stem));

/**
 * How well each page fits a name, 0 to 1: the share of the name's own weight that the page's title and address have. A word on many of
 * the pages weighs little, one on none of them half, one the name repeats more, and generic ones nothing. `cover` is how much of the
 * address those words make up: /ai is about AI, /partners/some-ai is about something else too.
 */
export function weighWords(words: string, pages: PageRow[]): { share: number; cover: number }[] {
  const paths = pages.map((p) => { try { return wordSet(decodeURIComponent(new URL(p.url).pathname)); } catch { return new Set<string>(); } });
  const has = pages.map((p, i) => new Set([...paths[i], ...wordSet(p.title ?? "")]));
  const said = (words.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).map(stem);
  const asked = wordsOf(words).filter((w) => !GENERIC.has(w)).map((w) => {
    const on = has.filter((h) => h.has(w)).length;
    return { w, weight: Math.max(0.1, Math.log((pages.length + 1) / (on + 0.5))) * (on ? 1 : 0.5) * Math.min(3, Math.max(1, said.filter((x) => x === w).length)) };
  });
  const all = asked.reduce((n, a) => n + a.weight, 0) || 1;
  return has.map((h, i) => {
    const hit = asked.filter((a) => h.has(a.w)), own = [...paths[i]].filter((w) => !GENERIC.has(w));
    return { share: hit.reduce((n, a) => n + a.weight, 0) / all, cover: own.length ? own.filter((w) => hit.some((a) => a.w === w)).length / own.length : 0 };
  });
}

/** How many of the questions' words a text uses: which documents to read first. */
export function wordsShared(questions: string, text: string): number {
  const has = wordSet(text);
  return wordsOf(questions).filter((w) => has.has(w)).length;
}

/**
 * The saved answers a passage seems to leave out: none of the words that are that answer's own stand in it. What the question, the article's title or
 * another answer says too proves nothing, and an answer with no words of its own ("Yes.") isn't judged.
 */
export function leftOutOf(passage: string, title: string, questions: string[], answers: string[]): string[] {
  const has = wordSet(passage.replace(/<[^>]+>/g, " "));
  return answers.filter((a, i) => {
    const known = wordSet([title, questions[i] ?? "", ...answers.filter((_, n) => n !== i)].join(" "));
    const own = wordsOf(a ?? "").filter((w) => !known.has(w));
    return own.length > 0 && !own.some((w) => has.has(w));
  });
}

/** How a page is named over a box: its site and path, as a person would say it. */
export function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${decodeURIComponent(u.pathname).replace(/\/$/, "")}`.slice(0, 120);
  } catch { return "your website"; }
}

export const ANSWER_SYSTEM =
  "A company's writer has questions, and you look for their answers in the company's own pages and documents. For each question, find the passage that answers it directly: " +
  "one to three sentences next to each other, or one line of a list, copied letter for letter from one source. " +
  "Leave a question out when no source answers it: a passage on the same subject that doesn't give the answer is not an answer, and neither is a slogan. " +
  "A question about something a person saw, did or thinks is answered only by a source that tells it. " +
  'Reply ONLY with JSON: {"answers":[{"question":1,"source":2,"passage":"copied words"}]} and {"answers":[]} when nothing answers any of them. ';

/** The objects of a model's list, read as well as they can be: a bad escape is mended, and a reply cut short keeps its whole ones. */
export function jsonList(raw: string, key: string): unknown[] | null {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  const mended = m[0].replace(/\\(?:(["\\/bfnrt]|u[0-9a-fA-F]{4})|)/g, (x, ok) => (ok ? x : "\\\\"));
  try {
    const list = (JSON.parse(mended) as Record<string, unknown>)[key];
    return Array.isArray(list) ? list : null;
  } catch {
    if (!mended.includes(`"${key}"`)) return null;
    const whole = [...mended.matchAll(/\{[^{}]*\}/g)].flatMap((x) => { try { return [JSON.parse(x[0]) as unknown]; } catch { return []; } });
    return whole.length ? whole : null;
  }
}

/** Whether the words stand in the text as a whole sentence, line or cell: half of "We do not store card data" says the opposite. */
export function standsIn(text: string, passage: string): boolean {
  const want = plain(passage);
  if (!want) return false;
  let all = "";
  const edge = new Set<number>([0]);
  for (const line of text.split(/[\n|]+/).map(plain).filter(Boolean)) {
    if (all) all += " ";
    edge.add(all.length);
    if (/^[-•·] /.test(line)) edge.add(all.length + 2);
    all += line;
    edge.add(all.length);
  }
  for (let i = all.indexOf(want); i >= 0; i = all.indexOf(want, i + 1)) {
    const end = i + want.length;
    const starts = edge.has(i) || /(?:[.!?:;]["')\]]*\s|[。！？]["'」』）]*)$/.test(all.slice(Math.max(0, i - 6), i));
    const ends = edge.has(end) || /[.!?;。！？]["'」』）)\]]*$/.test(want) || /^["')\]]*[.!?;。！？]/.test(all.slice(end, end + 4));
    if (starts && ends) return true;
  }
  return false;
}

/** The passage as it goes in a box: the source's words, without the marks that only formatted them. */
const tidy = (a: string) => cleanAnswer(a.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\\([^\p{L}\p{N}\s])/gu, "$1").replace(/\*\*|__|^#+\s*|^[*-]\s+/g, "").replace(/^\s*\||\|\s*$/g, "").replace(/\s*\|\s*/g, ", ").replace(/\s+/g, " "));

/** What the model found, kept only where the words are really in that source; one per question. Null when the reply can't be read. */
export function answersFrom(raw: string, questions: number, sources: Source[]): (FoundAnswer | null)[] | null {
  const list = jsonList(raw, "answers");
  if (!list) return null;
  const out: (FoundAnswer | null)[] = Array.from({ length: questions }, () => null);
  for (const item of list as Array<{ question?: unknown; source?: unknown; passage?: unknown }>) {
    const i = Number(item?.question) - 1;
    const source = sources[Number(item?.source) - 1];
    if (!Number.isInteger(i) || i < 0 || i >= questions || !source || out[i]) continue;
    // Quotes put around the whole passage are the model's; a quote inside it is the page's.
    const a = String(item.passage ?? "").trim().replace(/^["“]([^"“”]*)["”]$/, "$1").trim();
    if (a.length < 3 || a.length > PASSAGE_MAX || (a.length < 12 && !/\d/.test(a)) || !standsIn(source.text, a)) continue;
    out[i] = { a: tidy(a), by: source.label, url: source.url, ...(source.who ? { who: source.who } : {}) };
  }
  return out;
}

/** Is this saved answer what the article's own notes say? ⚠ Such words stay with the article: notes may be a private conversation, and the Experts profile is read for every other one. */
export function fromNotes(waiting: Suggested | null, saved: string): boolean {
  return !!waiting?.found && waiting.by === NOTES_LABEL && stillWaiting(waiting, saved);
}

/** Are the saved words still the waiting ones? They are while half of them stand there, whatever a person changed. */
export function stillWaiting(waiting: Suggested, saved: string): boolean {
  const said = wordSet(waiting.a), mine = wordsOf(saved);
  return !mine.length || mine.filter((w) => said.has(w)).length * 2 >= mine.length;
}

/** What the experts answered before, by who said it. Words that came from a page are left out: the page is read itself. */
export function expertSources(experts: { name: string; answers: string[] }[]): Source[] {
  const by = new Map<string, string[]>();
  for (const e of experts) {
    for (const entry of e.answers.flatMap((a) => a.split(/\n\n(?=On “[^\n]*” — )/))) {
      const head = entry.match(/^On “[^\n]*” — [^\n]*/)?.[0] ?? "";
      if (/ \(from [^\n]*\)$/.test(head)) continue;
      const who = head.match(/ \(answered by ([^\n]*)\)$/)?.[1] ?? e.name;
      const said = (head ? entry.slice(head.length) : entry).trim();
      if (said) by.set(who, [...(by.get(who) ?? []), said]);
    }
  }
  return [...by].map(([who, said]) => ({ label: `what ${who} answered before`, url: null, text: said.join("\n\n"), who }));
}

/** Put what was found in the empty boxes; an answer already waiting is never touched. Null when no box took one. */
export function fillEmpty(raw: string | null, found: (FoundAnswer | null)[], at: string): string | null {
  let any = false;
  const out = readSuggested(raw, found.length).map((s, i): Suggested | null => {
    const f = found[i];
    if (s || !f) return s;
    any = true;
    return { a: f.a, by: f.by, at, found: true, ...(f.url ? { url: f.url } : {}), ...(f.who ? { who: f.who } : {}), ...(f.web ? { web: true as const } : {}), ...(f.why ? { why: f.why } : {}) };
  });
  return any ? JSON.stringify(out) : null;
}

const places = (key: "tried" | "inside", v: unknown): { tried?: number[]; inside?: number[] } => (Array.isArray(v) ? { [key]: v.filter((x): x is number => typeof x === "number") } : {});

export function readLooked(raw: string | null | undefined): Looked | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<Looked> | null;
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
    return v && typeof v.at === "string" ? { at: v.at, pages: n(v.pages), docs: n(v.docs), unread: n(v.unread), asked: n(v.asked), found: n(v.found), problem: typeof v.problem === "string" ? v.problem : null, ...(n(v.missed) ? { missed: n(v.missed) } : {}), ...places("tried", v.tried), ...places("inside", v.inside) } : null;
  } catch { return null; }
}

/** The newest look among an article's questions. */
export const newestLook = (raws: (string | null | undefined)[]): Looked | null =>
  raws.map(readLooked).reduce<Looked | null>((best, l) => (l && (!best || l.at > best.at) ? l : best), null);

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What the look did, in one line. `waiting`: whether words it found are still in a box, unsaved. */
export function lookedLine(l: Looked, waiting = true): string {
  if (l.problem) return l.problem;
  const read = [l.pages ? count(l.pages, "page") : "", l.docs ? count(l.docs, "document") : ""].filter(Boolean).join(" and ");
  const missed = l.unread ? ` ${count(l.unread, "page")} couldn't be read.` : "";
  if (!l.found) return `Read ${read}: found no answer to ${l.asked === 1 ? "the question" : "these questions"} there.${missed}`;
  return `Read ${read}: found words for ${l.found} of ${count(l.asked, "question")}.${waiting ? " Check each before you save." : ""}${missed}`;
}
