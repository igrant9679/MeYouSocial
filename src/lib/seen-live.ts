import { isHomePage, isPrivatePage, sameLivePage } from "@/lib/live-link";
import { attr, decodeEntities, resolveHref } from "@/lib/site-audit/parse";

/**
 * Found on your website (2026-12-31): a finished article that a person puts on the site by hand waited in the Inbox until
 * somebody came back and pasted its address, so articles that had been live for weeks counted as unpublished and nobody
 * saw their visits. Publisher now looks for it on the company's own site and brings the address. Pure;
 * lib/seen-live-run.ts reads and keeps. `npm run eval:seen-live`.
 *
 * ⚠ It only offers an address. An admin opens the page and presses Mark as published: that press may announce the article.
 * ⚠ An address or a title that looks right is not enough: most of the article's own sentences have to stand on the page.
 */

/** Compared by letters and figures only: sites change quotes, dashes, spaces and bullets. */
const squash = (s: string): string => s.replace(/(\d)\s*[x×]\s*(?=\d)/gi, "$1x").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const HIDDEN = /<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi;
const text = (html: string): string => decodeEntities(html.replace(/<[^>]+>/g, ""));

/** The reader that runs a page's scripts answers in Markdown: a link's address stood in the middle of its sentence. */
export const fromReader = (md: string): string => md.replace(/!\[[^\]]*\]\([^()\s]*(?:\([^()]*\)[^()\s]*)*(?:\s+"[^"]*")?\)/g, " ").replace(/\[([^\][]*)\]\([^()\s]*(?:\([^()]*\)[^()\s]*)*(?:\s+"[^"]*")?\)/g, "$1");

/** What a reader sees of a page, for comparing. */
export const pageWords = (html: string): string => squash(text(html.replace(HIDDEN, " ")));

const BLOCK_END = /<\/(p|h[1-6]|li|td|th|blockquote|figcaption|div|pre)\s*>|<br\s*\/?>/gi;
/** Shorter ones ("Learn more", "Step 1") stand on any page. A script that writes a word in a letter or two says as much in less. */
const longEnough = (key: string): boolean => key.length >= (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(key) ? 10 : 20);
/** The article's sentences and longer headings, each once. */
export const sentencesOf = (body: string): string[] => piecesOf(body).filter((s) => longEnough(squash(s)));
/** …and the short ones too: a table's cells, an item of one word. */
function piecesOf(body: string): string[] {
  const seen = new Set<string>();
  return text(body.replace(HIDDEN, " ").replace(BLOCK_END, "$&\n")).split("\n").flatMap((l) => l.split(/(?<=[.!?])\s+|(?<=[。！？])/)).map((s) => s.replace(/\s+/g, " ").trim()).filter((s) => {
    const key = squash(s);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Fewer sentences than this prove nothing. */
const FEWEST = 4;
const MOST_OF_IT = 0.7;
export type Match = { there: number; of: number; /** The first sentence of ours that isn't on the page. */ missing: string | null; /** All of them are, and this cell, item or few words isn't. */ short?: string };
/** Why a page still counts as the old version: what it says and this one no longer does, or what it hasn't got yet. */
export type Stale = { still?: string; lacks?: string };
/** ⚠ A new version that only takes something away stands whole on the old page. `was`: the texts it had before. */
export function staleOn(body: string, html: string, was: string[]): Stale | null {
  const page = pageWords(html), ours = piecesOf(body), keys = squash(text(body.replace(HIDDEN, " ")));
  const lacks = ours.find((s) => longEnough(squash(s)) && !page.includes(squash(s)));
  if (lacks) return { lacks: lacks.slice(0, 160) };
  const before = was.map((w) => squash(text(w.replace(HIDDEN, " "))));
  const still = was.flatMap(sentencesOf).find((s) => !keys.includes(squash(s)) && page.includes(squash(s)));
  if (still) return { still: still.slice(0, 160) };
  // A price in a table: too short to be proof by itself, but it is new here and not on the page.
  const small = before.length ? ours.find((s) => { const k = squash(s); return !longEnough(k) && !page.includes(k) && !before.some((b) => b.includes(k)); }) : undefined;
  return small ? { lacks: small } : null;
}
/** How much of the article stands on a page; null when that isn't enough to call it the article. */
export function matchOf(body: string, html: string, /** A new version of this very page, with its earlier texts: all of it, or it is still the old one. */ was: string[] | null = null): Match | null {
  const ours = sentencesOf(body);
  if (ours.length < FEWEST) return null;
  const page = pageWords(html);
  const missing = ours.filter((s) => !page.includes(squash(s)));
  const there = ours.length - missing.length;
  if (was ? staleOn(body, html, was) : there / ours.length < MOST_OF_IT) return null;
  const short = missing.length ? undefined : piecesOf(body).find((s) => !page.includes(squash(s)));
  return { there, of: ours.length, missing: missing[0]?.slice(0, 160) ?? null, ...(short ? { short } : {}) };
}

const NOISE = new Set(["the", "and", "for", "with", "your", "you", "how", "what", "why", "when", "from", "that", "this", "into", "about", "blog", "news", "html", "index", "php"]);
const words = (s: string): Set<string> => new Set((s.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !NOISE.has(w)));
/** How alike two names are, 0 to 1. A shorter address ("grant-forms-guide") may leave words out. */
function alike(a: Set<string>, b: Set<string>): number {
  const shared = [...a].filter((w) => b.has(w)).length;
  const small = Math.min(a.size, b.size);
  if (!shared || !small) return 0;
  return Math.max(shared / (a.size + b.size - shared), shared >= 3 ? (shared / small) * 0.9 : 0);
}

export type Listed = { url: string; title?: string | null };
const lastPart = (url: string): string => { try { return decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean).pop() ?? ""; } catch { return ""; } };

/** The addresses worth opening for an article, the likeliest first. `taken`: other articles' own pages. */
export function likelyPages(article: { title: string; slug: string | null }, listed: Listed[], taken: string[], max = 4): string[] {
  const title = words(article.title), slug = words((article.slug ?? "").replace(/-/g, " "));
  const best = new Map<string, number>();
  for (const l of listed) {
    if (isHomePage(l.url) || isPrivatePage(l.url) || taken.some((t) => sameLivePage(t, l.url))) continue;
    const path = words(lastPart(l.url).replace(/[-_]/g, " "));
    const score = Math.max(alike(title, path), alike(slug, path), l.title ? alike(title, words(l.title)) : 0);
    if (score < 0.5) continue;
    const same = [...best.keys()].find((u) => sameLivePage(u, l.url));
    if (same === undefined) best.set(l.url, score);
    else best.set(same, Math.max(best.get(same)!, score));
  }
  return [...best].sort((a, b) => b[1] - a[1]).slice(0, max).map(([u]) => u);
}

/** The links on a page of the site, with their words: a new post is on the blog's own page before any sitemap has it. */
export function linksOn(html: string, pageUrl: string): Listed[] {
  let base: URL;
  try { base = new URL(pageUrl); } catch { return []; }
  return [...html.replace(HIDDEN, " ").matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)].flatMap((m) => {
    const url = resolveHref(attr(m[0].slice(0, m[0].indexOf(">") + 1), "href") ?? "", base);
    return url ? [{ url, title: text(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 300) }] : [];
  });
}

/** The pages that list the site's posts, by their address: one or two short parts, one of them "blog", "news" and so on. */
const LISTS = /^(blogs?|news|newsroom|articles?|posts?|insights|resources|stories|updates|press|learn|knowledge|journal|library)$/i;
export function listingPages(links: Listed[], max = 3): string[] {
  const out: string[] = [];
  for (const l of links) {
    let parts: string[];
    try { parts = new URL(l.url).pathname.split("/").filter(Boolean); } catch { continue; }
    if (parts.length < 1 || parts.length > 2 || !LISTS.test(parts[parts.length - 1]) || out.some((u) => sameLivePage(u, l.url))) continue;
    out.push(l.url);
  }
  return out.slice(0, max);
}

/** Where it would be if it was put next to the others: beside each folder our live articles stand in, and at the top. */
export function guesses(home: string, slug: string | null, live: string[], max = 3): string[] {
  if (!slug) return [];
  const folder = (u: string, own: string) => { try { return [new URL(own, u.replace(/[?#].*$/, "").replace(/\/*$/, "")).toString()]; } catch { return []; } };
  const folders = [...live.flatMap((u) => folder(u, ".")), ...folder(home, "/")];
  return [...new Set(folders)].map((f) => `${f}${slug}`).slice(0, max);
}

/** What was found, kept per article. `text`: which text it was compared with (`textOf`). */
export type Seen = Match & { url: string; at: string; text: string };
export function readSeen(raw: string | null | undefined): Record<string, Seen> {
  try {
    const v = JSON.parse(raw ?? "{}") as Record<string, Partial<Seen>> | null;
    return Object.fromEntries(Object.entries(v && typeof v === "object" && !Array.isArray(v) ? v : {}).filter((e): e is [string, Seen] =>
      typeof e[1]?.url === "string" && typeof e[1].text === "string" && typeof e[1].at === "string" && typeof e[1].there === "number" && typeof e[1].of === "number"));
  } catch {
    return {};
  }
}

/** How the page's text compares with ours. */
export function sameLine(m: Match): string {
  if (m.there === m.of) return m.short ? `All its sentences are there, but “${m.short}” isn't: look at its tables, lists and short lines.` : "The text there is the same as here.";
  const n = m.of - m.there;
  return `${m.there} of its ${m.of} sentences are there. ${n === 1 ? "One is" : `${n} are`} missing or worded differently${m.missing ? `: “${m.missing}”` : "."}`;
}

/** What a look without a find says. */
export function notSeenLine(i: { site: string; pages: number; refused: string | null; replaces: boolean; stale?: Stale | null }): string {
  if (i.refused) return `${i.site} couldn't be read: ${i.refused}. If the article is there, paste its address yourself.`;
  if (i.replaces) return `The page on your website still has the older text${i.stale?.still ? `: it says “${i.stale.still}”, which this version no longer does` : i.stale?.lacks ? `: “${i.stale.lacks}” isn't there` : ""}. Replace it with this version, then look again.`;
  return i.pages
    ? `Not found on ${i.site} yet. ${i.pages === 1 ? "One page with a similar name was" : `${i.pages} pages with a similar name were`} opened, and the text is not this article's. If it is there under another name, paste its address yourself.`
    : `Not found on ${i.site} yet: no page that opens there has a name like this article's. If it is there under another name, paste its address yourself.`;
}
