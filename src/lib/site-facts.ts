import { amountsIn, claimIn, says, telling, unwrap } from "@/lib/draft-claims";
import { pageLabel } from "@/lib/find-answers";
import { plain } from "@/lib/find-source";
import type { SiteFact } from "@/lib/site-fact";

/**
 * What the company's own website already says about itself in figures, offered on Brand (2026-12-31): a new draft loses a
 * figure the writer wasn't given (lib/draft-claims.ts), so the true ones have to get onto Brand. Pure rules, no AI; the
 * reading is `lib/site-facts-run.ts`. `npm run eval:site-facts`.
 *
 * ⚠ The words are the page's, whole and unchanged. Nothing is saved: a person adds each one and presses Save changes.
 * ⚠ Product pages show screens with made-up sample data ("$2.48M awarded of $12.1M"). A company rounds what it claims
 *   ("165M+", "more than 200") and a sample is exact, so an exact figure is offered only in a sentence about the company.
 */

export type SitePage = { url: string; text: string };

export const MAX_FACTS = 12;
/** As long as an entry on Brand may be (FACT_LIMITS.title): a longer sentence is left out, never cut. */
const LONGEST = 200;

const UNIT = "(?:[kmb]\\b|k(?=\\+)|m(?=\\+)|b(?=\\+)|million\\b|billion\\b|thousand\\b)";
const ROUNDED = new RegExp(`\\b(?:over|more than|nearly|almost|upwards of)\\s+[$€£]?\\d|\\d[\\d.,]*\\s?${UNIT}?%?\\+`, "i");
const TILE = new RegExp(`^[$€£]?\\d[\\d.,]*\\s?${UNIT}?%?\\+?\\s+\\p{L}[^\\d|]*$`, "iu");
const FIGURE_ALONE = new RegExp(`^[$€£]?\\d[\\d.,]*\\s?${UNIT}?%?\\+?$`, "i");
/** When it began, and where it ranks: about the company whoever the sentence names. */
const STORY = /\b(?:founded|established) in \d{4}\b|\branked\b[^.]*\d/i;
const US = /\b(?:we|our|us)\b/i;
const NOISE = /©|\bcopyright\b|\ball rights reserved\b|\bcookies?\b|\b(?:min(?:ute)?s?) read\b|\?$|^(?:if|when|how|what|why|imagine|suppose|for example)\b/i;
/** Somebody else is speaking: a customer's "we" isn't the company's. */
const QUOTED = /^["“„«']|["“][^"”]{20,}["”]?/;

/** What it sells for, not what it is: an offer goes stale. */
const OFFER = /%\s*(?:off|discount|down|apr|apy|cash ?back)\b|\b(?:apr|apy|free (?:[\w-]+ )?trial|discount|per month|a month|\/mo|starting at|starts at|down payment)\b/i;

const clean = (line: string) => line
  // "Where are you based?Ellis Harper2026-05-24T17:11:51+00:00": a stamp the page doesn't show.
  .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?/g, " ")
  .replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/\\([^\p{L}\p{N}\s])/gu, "$1")
  .replace(/^\s*(?:#+|[-*•·>]|\d+\.)\s+/, "")
  // A figure and its label in two boxes come out glued: "165M+Applications processed".
  .replace(/(\d[\d.,]*\s?(?:[KMB]?\+|%))(?=\p{L})/gu, "$1 ").replace(/\s+/g, " ").trim();

/** The page's sentences and figure boxes. A figure alone on its line belongs to the words under it. */
function piecesOf(text: string): string[] {
  const lines = text.split(/\n+/).map((l) => (/^\s*[|>]/.test(l) ? "" : clean(l))).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const next = lines[i + 1];
    if (FIGURE_ALONE.test(lines[i])) {
      if (next && next.length <= 60 && /^\p{L}/u.test(next) && !/\d/.test(next)) { out.push(`${lines[i]} ${next}`); i++; }
      continue;
    }
    out.push(...lines[i].split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“$€£])/u));
  }
  return out;
}

/** The company's name as its pages write it: without "Inc.", and its web address's. */
export function namesOf(company: string, home: string): string[] {
  const short = company.replace(/[,.]/g, " ").replace(/\b(?:inc|llc|ltd|limited|corp|corporation|co|gmbh|plc|pllc|the)\b/gi, " ").replace(/\s+/g, " ").trim();
  let host = "";
  try { host = new URL(home).hostname.replace(/^www\./, "").split(".")[0]; } catch { /* no address */ }
  return [short, host].map((n) => plain(n)).filter((n) => n.length >= 3);
}

const words = (s: string) => new Set(plain(s).match(/\p{L}{4,}/gu) ?? []);
/** `said` gives the same figures about the same thing: a big figure (165,000,000) is one on its own, "200" needs a word in common. */
function covers(said: string, text: string): boolean {
  const has = amountsIn(said), mine = amountsIn(text), w = words(text);
  return mine.length > 0 && mine.every((f) => has.includes(f)) && (mine.every(telling) || [...words(said)].some((x) => w.has(x)));
}

/** How well a piece states something about the company; 0 = not offered. */
function weigh(s: string, names: string[]): number {
  if (s.length < 8 || s.length > LONGEST || !/\d/.test(s) || !words(s).size || NOISE.test(s) || OFFER.test(s) || QUOTED.test(s)) return 0;
  const count = s.split(" ").length;
  if (TILE.test(s) && count <= 9 && !/[.!]$/.test(s)) return ROUNDED.test(s) || (/^\d[\d.]*%/.test(s) && count >= 4) ? 2 : 0;
  if (count < 5) return 0;
  const about = US.test(s) || names.some((n) => plain(s).includes(n));
  if (about && (claimIn(s) || ROUNDED.test(s) || STORY.test(s))) return 4;
  if (STORY.test(s)) return 3;
  return ROUNDED.test(s) ? 1 : 0;
}

/**
 * The figures to offer, the clearest first. `onBrand` = what Brand says already; `published` = the articles Publisher
 * published, whose words on the site are the writer's own and prove nothing. A line that opens with a time ("0:35") is a video's
 * chapter, run together with the words beside it.
 */
export function factsFrom(pages: SitePage[], names: string[], onBrand: string, published = ""): SiteFact[] {
  const all = pages.flatMap((p) => piecesOf(p.text).filter((text) => !/^\d{1,2}:\d{2}/.test(text)).map((text) => ({ text, url: p.url, weight: weigh(text, names) }))).filter((c) => c.weight > 0);
  const kept: typeof all = [];
  for (const c of all.map((c, i) => ({ c, i })).sort((a, b) => b.c.weight - a.c.weight || a.i - b.i).map((x) => x.c)) {
    if (kept.length >= MAX_FACTS) break;
    if (says(onBrand, c.text) || unwrap(onBrand).split(/(?<=[.!?])\s+|\n+/).some((l) => covers(l, c.text)) || (published && published.includes(plain(c.text)))) continue;
    if (kept.some((k) => covers(k.text, c.text))) continue;
    kept.push(c);
  }
  return kept.map((c) => ({ text: c.text, url: c.url, page: pageLabel(c.url) }));
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export function siteFactsLine(site: string, pages: number, unread: number, found: number): string {
  const missed = unread ? ` ${count(unread, "page")} couldn't be read.` : "";
  return `Read ${count(pages, "page")} of ${site}: ${found ? `${count(found, "figure")} that ${found === 1 ? "isn't" : "aren't"} on Brand yet. Add only what is still true.` : "found no figure about your company that isn't on Brand already."}${missed}`;
}
