import { jsonList, pageLabel, standsIn, type PageRow } from "@/lib/find-answers";
import { keptIdea } from "@/lib/idea-claims";
import { normalizeUrl } from "@/lib/link-inventory";
import { cleanTitle } from "@/lib/list-marker";
import { quoteForPrompt, QUOTED_MATERIAL_RULE } from "@/lib/reach/core";

/**
 * Posts from the company's own website (2027-01-01): a person ticks pages, one AI call proposes a few posts from them, each
 * resting on a sentence that really stands on the page, and the person approves the ones they want. Each post then leads to
 * its page. Pure; lib/site-posts-run.ts reads and stores. `npm run eval:site-posts`.
 */
export const SITE_IDEAS_PATH = "/ideas/website";
/** What `SocialIdea.source` says. `sourceUrl` is the page. */
export const FROM_SITE = "website";

/** One AI call reads them all, and a person looks at every idea. */
export const PICK_MAX = 4;
export const PER_PAGE = 3;
export const HOOK_MAX = 240;
/** With its label it must fit the idea's "why" (300). */
export const PASSAGE_MAX = 265;
/** Characters of a page the model sees. */
export const PAGE_CHARS = 8_000;
const LIST_MAX = 400;

export type SitePage = { url: string; /** Its title, else its address as words. */ name: string; label: string; post: boolean; /** Ideas made from it that weren't turned down. */ made: number; /** The Topic it seems to be about. */ topicId: string | null };
export type Offer = { url: string; page: string; hook: string; passage: string; topicId: string | null };

// A list of posts, or a page no reader is sent to.
const LISTS = /(^|\/)(tag|tags|category|categories|author|authors|page|feed|archive)(\/|$)|\/\d{4}(\/\d{1,2}){0,2}\/?$|^\/(blog|news|articles?|posts?|insights|press|events?|resources|updates|aktuelles|noticias|notizie|nieuws)\/?$/i;
const ASIDE = /(^|[/-])(privacy|cookies?|terms|legal|login|log-in|sign-?in|sign-?up|register|careers?|jobs|cart|checkout|account|thank-you|thanks|unsubscribe|sitemap|search|404|accessibility|impressum|datenschutz(erkl(ä|ae)rung)?|agb|widerruf(sbelehrung)?|karriere)([/-]|$)/i;
const CONTACT = /(^|\/)(contact(-us)?|kontakt|contacto)\/?$/i;
const POST = /(^|\/)(blog|news|articles?|posts?|insights|press(-releases?)?|stories|aktuelles|noticias|notizie|nieuws|\d{4}\/\d{2})\/./i;

const asWords = (url: string): string => {
  let last = "";
  try { last = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).pop() ?? ""; } catch { /* named by its address below */ }
  const s = last.replace(/\.(html?|php|aspx?)$/i, "").replace(/[-_+]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "Home page";
};

/**
 * The pages to pick from: each address once, no terms, no sign-in and no lists of posts. What Publisher published itself stays
 * out: an article has its own share and its own angles. Those nobody used yet come first, in the order the site lists them.
 */
export function pagesToPick(rows: PageRow[], own: Set<string>, made: Map<string, number>, topicOf: Map<string, string>, nameOf: (title: string | null) => string | null): SitePage[] {
  const filed = new Set(rows.flatMap((r) => (r.kind === "post" ? normalizeUrl(r.url) ?? [] : [])));
  const out = new Map<string, SitePage>();
  for (const r of rows) {
    const key = normalizeUrl(r.url);
    if (!key || own.has(key)) continue;
    let u: URL, path: string;
    try { u = new URL(r.url); path = decodeURIComponent(u.pathname); } catch { continue; }
    if (u.search || LISTS.test(path) || ASIDE.test(path) || CONTACT.test(path) || /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xml)$/i.test(path)) continue;
    const name = nameOf(r.title), had = out.get(key);
    if (had) { if (name && had.name === asWords(had.url)) had.name = name; continue; }
    out.set(key, { url: r.url, name: name ?? asWords(r.url), label: pageLabel(r.url), post: path !== "/" && (filed.has(key) || POST.test(path)), made: made.get(key) ?? 0, topicId: topicOf.get(key) ?? null });
  }
  return [...out.values()].sort((a, b) => Number(a.made > 0) - Number(b.made > 0)).slice(0, LIST_MAX);
}

/** Ticked as the page opens: the one that fits each Topic best, where nobody used it yet. */
export const startsTicked = (pages: SitePage[]): string[] => {
  const seen = new Set<string>();
  return pages.filter((p) => p.topicId && !p.made && !seen.has(p.topicId) && seen.add(p.topicId)).slice(0, PICK_MAX).map((p) => p.url);
};

export const SITE_POSTS_SYSTEM =
  "You propose social media post IDEAS for a company's feed from pages of its own website. Not finished posts. " +
  `For each page propose up to ${PER_PAGE} ideas, fewer when the page has little to say, none when it has nothing a reader could use. ` +
  `hook = the post's point in one line, at most ${HOOK_MAX} characters: something a reader can use, decide or recognise, not "check out our page". Each idea makes a different point. ` +
  `passage = the one or two sentences next to each other on that page the idea rests on, copied letter for letter, at most ${PASSAGE_MAX} characters. Not a heading, a menu, a button or a slogan. ` +
  "The hook says nothing the page doesn't say: no figure, result, customer or promise that isn't on it. " +
  "topic = the number of the listed topic it belongs to, or 0. " +
  'Reply ONLY with JSON: {"ideas":[{"page":1,"hook":"","passage":"copied words","topic":1}]} and {"ideas":[]} when no page holds anything worth a post. ' +
  QUOTED_MATERIAL_RULE;

export const pagesAsk = (pages: { url: string; name: string; text: string }[]): string =>
  pages.map((p, i) => quoteForPrompt(`Page ${i + 1}: ${p.name} (${pageLabel(p.url)})`, p.text, PAGE_CHARS)).join("\n\n");

/** The marks a page's text was formatted with, which are no part of its words. */
const bare = (s: string) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^\s*(?:#+|[-*•])\s+/g, "").replace(/\s+/g, " ").trim();

/**
 * What the model proposed, kept only where its sentence stands on that page and the hook states nothing the page doesn't.
 * `taken` says whether the same idea is there already. Null when the reply can't be read.
 */
export function offersFrom(raw: string, pages: { url: string; name: string; text: string }[], topics: { id: string }[], known: string, taken: (hook: string) => boolean): Offer[] | null {
  const list = jsonList(raw, "ideas");
  if (!list) return null;
  const out: Offer[] = [], used = new Map<string, number>(), said = new Set<string>();
  for (const item of list as Array<{ page?: unknown; hook?: unknown; passage?: unknown; topic?: unknown }>) {
    const page = pages[Number(item?.page) - 1];
    if (!page || (used.get(page.url) ?? 0) >= PER_PAGE) continue;
    const hook = typeof item.hook === "string" ? cleanTitle(item.hook, 1_000) : "";
    const passage = String(item.passage ?? "").trim().replace(/^["“]([^"“”]*)["”]$/, "$1").trim();
    // ⚠ A hook too long is left out, never cut in the middle of a sentence.
    if (hook.length < 9 || hook.length > HOOK_MAX || passage.length < 20 || !standsIn(page.text, passage)) continue;
    const words = bare(passage);
    if (words.length < 20 || words.length > PASSAGE_MAX || said.has(words)) continue;
    if (!keptIdea({ title: hook, why: null }, `${page.text}\n${known}`) || taken(hook) || out.some((o) => o.hook.toLowerCase() === hook.toLowerCase())) continue;
    said.add(words);
    used.set(page.url, (used.get(page.url) ?? 0) + 1);
    out.push({ url: page.url, page: page.name, hook, passage: words, topicId: topics[Number(item.topic) - 1]?.id ?? null });
  }
  return out;
}

/** The idea's "why": the page's own words, which the writer is told and its figures are checked against. */
export const whyFrom = (passage: string): string => `From the page: “${passage}”`;

const n = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

/** How the press ended, in a sentence. */
export function offeredLine(offers: number, read: number, unread: string[]): string {
  const missed = unread.length ? ` ${unread.length === 1 ? `${unread[0]} couldn't be read` : `${unread.length} pages couldn't be read`}, so ${unread.length === 1 ? "it was" : "they were"} left out.` : "";
  return `${offers ? `${n(offers, "post idea")} from ${n(read, "page")}. Nothing is saved until you approve.` : `Nothing on ${read === 1 ? "that page" : "those pages"} gave a post that isn't on your board already. Try other pages.`}${missed}`;
}
