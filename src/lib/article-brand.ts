import type { CheckResult } from "@/lib/blog-checks";
import { decodeEntities } from "@/lib/html-safety";
import { breakLine, checkKey, readBrandCheck, stillThere, type BrandBreak, type CheckedPart } from "@/lib/social/brand-check";

/**
 * The brand check on articles (2026-12-30, the owner's five next steps, the fifth): an article read for meaning against the
 * company's own written rules, as posts are. Pure; the reading is `lib/article-brand-read.ts`.
 *
 * ⚠ Only written rules are checked, and only a real reading counts: an article nobody has read yet is "not read yet",
 *   which holds nothing, never "fine".
 * ⚠ A broken rule is a required check, so everything that already asks "will it publish?" (`publishStops`) knows about it,
 *   and an admin's Override is the way past it, for those words.
 */

export const ARTICLE_CHECK_ID = "brand-rules";

export type CheckableArticle = {
  title: string; body?: string | null; metaTitle?: string | null; metaDescription?: string | null; ogTitle?: string | null; ogDescription?: string | null; brandCheck?: string | null;
};

/** An article's HTML as the lines a reader sees: a heading, a paragraph or a list item each on its own. */
export function readerText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(?:\/(?:p|h[1-6]|li|tr|td|th|blockquote|figcaption|div)|br)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  ).split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** Everything a reader will see of the article, each different text once. */
export function partsOfArticle(a: CheckableArticle): CheckedPart[] {
  const out: CheckedPart[] = [];
  const add = (where: string, text: string | null | undefined) => {
    const t = (text ?? "").trim();
    if (t && !out.some((p) => p.text === t)) out.push({ where, text: t.slice(0, 60_000) });
  };
  add("Title", a.title);
  add("The article", readerText(a.body ?? ""));
  add("Search title", a.metaTitle);
  add("Search description", a.metaDescription);
  add("Share title", a.ogTitle);
  add("Share description", a.ogDescription);
  return out;
}

export const articleKey = (a: CheckableArticle, rules: string[]) => checkKey(rules, partsOfArticle(a));

/** Whether the kept reading is of these words under these rules. */
export const isRead = (a: CheckableArticle, rules: string[]) => readBrandCheck(a.brandCheck)?.key === articleKey(a, rules);

/** The breaches that still stand: a rule still written, and words still in the text. */
export function standingBreaks(a: CheckableArticle, rules: string[]): BrandBreak[] {
  const known = readBrandCheck(a.brandCheck);
  if (!known?.breaks.length || !rules.length) return [];
  return stillThere(known.breaks, partsOfArticle(a)).filter((b) => rules.includes(b.rule));
}

/** The whole sentence the words are in, for a person to find it by. The words alone when no sentence holds them. */
export function sentenceWith(a: CheckableArticle, quote: string): string {
  for (const part of partsOfArticle(a)) {
    for (const line of part.text.split("\n")) {
      for (const sentence of line.split(/(?<=[.!?…]["”’»)]?)\s+(?=["“‘«(¿¡]*[\p{Lu}\p{Nd}])/u)) {
        if (stillThere([{ rule: "", quote, why: "" }], [{ where: "", text: sentence }]).length) return sentence.length > 320 ? quote : sentence;
      }
    }
  }
  return quote;
}

/** The line in the article's checks; none where no rules are written, or the check is off. */
export function articleBrandCheck(a: CheckableArticle, rules: string[] | undefined): CheckResult | null {
  if (!rules?.length || !a.body?.trim()) return null;
  const breaks = standingBreaks(a, rules);
  const label = "Keeps to your brand rules";
  if (breaks.length) return { id: ARTICLE_CHECK_ID, label, pass: false, required: true, detail: breaks.map(breakLine).join(" ") };
  return { id: ARTICLE_CHECK_ID, label, pass: true, required: false, detail: isRead(a, rules) ? `read against ${rules.length === 1 ? "1 rule" : `${rules.length} rules`}` : "not read yet; it is read within a few minutes, and before it publishes" };
}

/** Why the article is held, for its page: each rule with the sentence that breaks it. Null when none stands. */
export function articleReason(a: CheckableArticle, rules: string[] | undefined): { heading: string; breaks: BrandBreak[] } | null {
  const breaks = rules?.length && a.body?.trim() ? standingBreaks(a, rules) : [];
  if (!breaks.length) return null;
  return {
    heading: breaks.length === 1 ? "It breaks one of your brand rules" : `It breaks ${breaks.length} of your brand rules`,
    breaks: breaks.map((b) => ({ ...b, quote: b.quote === null ? null : sentenceWith(a, b.quote) })),
  };
}
