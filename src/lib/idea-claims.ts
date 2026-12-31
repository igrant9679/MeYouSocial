import { hasRow } from "@/lib/citations-extract";
import { inventedIn, sentencesOf } from "@/lib/draft-claims";

/**
 * Ideas that state a figure, a study or a result nobody has a source for (2026-12-31): an idea's title becomes the headline, the script's title or the
 * post's first line, and those from before the checks, or made another way than discovery, were never read. No AI. Pure; the data is
 * `lib/idea-claims-run.ts`. `npm run eval:idea-claims`.
 *
 * ⚠ It only points. An idea is never hidden, blocked or rejected for it: a person says it's fine, or says it another way.
 */

/** `source` is the idea's own column; video ideas have none (null). */
export type IdeaText = { title: string; why: string | null; source: string | null; /** Made from a researched video. */ fromVideo: boolean };
export type IdeaSays = { /** The title states one. */ title: boolean; /** The sentences of the "why" that do. */ why: string[] };

// A person's own words, another site's headline, or a live article's: whoever wrote the idea knew where it came from.
const KNOWN = new Set(["manual", "import", "refresh", "rss", "share"]);
/** Whether an idea's own words count as told to whoever writes from it. ⚠ Not a research idea's: that figure is another channel's. */
export const ideaVouches = (source: string) => KNOWN.has(source);
/** Only discovery writes a "why" out of nothing; the others carry what Publisher measured. */
const PROPOSED = new Set(["ai", "discovered", "article", "elsie"]);
/** Numbers about being found or watched were measured, not made up. */
const MEASURED = /\b(?:search(?:es|ed)?|views?|clicks?|impressions?|rank(?:s|ed|ing)?|outliers?|subscribers?)\b/i;

const lines = (why: string) => why.split(/\n+/).map((l) => sentencesOf(l).map((s) => s.trim()));
const unsaid = (s: string, given: string, fine: { claim: string }[]) => inventedIn(s, given).length > 0 && !hasRow(fine, s);
/** "How to Win a $5,000 Grant": in a how-to title a plain amount says which kind of thing it is about. Millions are still a claim. */
const subject = (title: string) =>
  /^(?:how (?:to|do|can|should)|what to|when to|\d+ (?:ways|steps|tips) (?:to|for))\b/i.test(title) ? title.replace(/\b(an?|your|the) \$\d[\d,]*(?![\d.,]*\s?(?:[mbk]\b|million|billion|\d))/gi, "$1") : title;

export function ideaSays(i: IdeaText, given: string, fine: { claim: string }[]): IdeaSays {
  if (i.source !== null && KNOWN.has(i.source)) return { title: false, why: [] };
  const checkWhy = i.source === null ? !i.fromVideo : PROPOSED.has(i.source);
  return {
    title: unsaid(subject(i.title), given, fine),
    why: checkWhy && i.why ? lines(i.why).flat().filter((s) => !MEASURED.test(s) && unsaid(s, given, fine)) : [],
  };
}

export const saysAny = (s: IdeaSays | undefined): s is IdeaSays => !!s && (s.title || s.why.length > 0);

/** The "why" without the sentences nobody can back; null when nothing is left. */
export const whyWithout = (why: string | null, said: string[]): string | null =>
  (why ? lines(why).map((l) => l.filter((s) => !said.includes(s)).join(" ")).filter(Boolean).join("\n") : "") || null;

/** A freshly proposed idea as it is stored: null when its title rests on something made up, and never with a "why" that does. */
export function keptIdea<T extends { title: string; why: string | null }>(i: T, given: string): T | null {
  if (inventedIn(subject(i.title), given).length) return null;
  return i.why && inventedIn(i.why, given).length ? { ...i, why: whyWithout(i.why, lines(i.why).flat().filter((s) => inventedIn(s, given).length > 0)) } : i;
}

export const RETITLE_SYSTEM =
  "You rewrite the one-line title of a content idea. Nobody can give a source for what it states, so it can't be used. " +
  "Keep its subject, its promise and its language, and leave out the figure, study, quotation, named organization's result or customer. " +
  "Don't put another one, or a hedge such as \"many\" or \"studies show\", in its place. About the same length or shorter. Return ONLY the new title: no quotes, no explanation.";
