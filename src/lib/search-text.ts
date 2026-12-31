import { sentencesOf } from "@/lib/sentences";
import { cutAtWord } from "@/lib/writing-language";

/**
 * An article's search description, whole (2026-12-31). Google shows about 155 characters, the AI often writes more, and the text used to be cut
 * there: every article of one company ended mid-word in Google. Now a long one is asked for again, else it keeps its whole sentences.
 * Pure; `npm run eval:search-text`. The stored ones are read by `lib/broken-descriptions.ts`.
 */

export const TITLE_MAX = 60;
export const DESC_MAX = 155;
/** Shorter than this, a description without a full stop is a phrase somebody meant; a cut one stands near the limit. */
const NEAR = 135;
/** Whole sentences shorter than this say too little to stand alone. */
const LEAST = 50;
/** The old cut left 155, less a space at the end. Shorter without a full stop is somebody's own phrase, and there is no way to say so: not listed. */
export const CUT_NEAR = 150;
const ENDED = /[.!?…。！？؟।]["'”’»)\]*]*$/u;
/** Emoji closing a text: it ends there on purpose. */
const EMOJI_END = /(?:\s*\p{Extended_Pictographic}[\u{FE0F}\u{200D}\p{Emoji_Modifier}]*)+$/u;

/** Does it stop in the middle of a sentence? Thai marks no sentence ends, so nothing is said about it. */
export const breaksOff = (text: string | null | undefined, near = NEAR): boolean => {
  const t = (text ?? "").trim();
  return t.length >= near && !ENDED.test(t) && !EMOJI_END.test(t) && !/\p{Script=Thai}/u.test(t);
};

/** Its first whole sentences that fit, exactly as written; null when none says enough alone. */
export function wholeSentences(text: string, max = DESC_MAX): string | null {
  const t = text.trim();
  let end = 0;
  for (const s of sentencesOf(t)) {
    const words = s.trim(), at = t.indexOf(words, end);
    if (at < 0 || !ENDED.test(words) || at + words.length > max) break;
    end = at + words.length;
  }
  const least = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t) ? 20 : LEAST;
  return end >= least ? t.slice(0, end) : null;
}

/** The most of it that can be stored: all of it, else its whole sentences, else a cut that says it is one. */
export function settleDescription(text: string, max = DESC_MAX): string {
  const t = text.trim();
  if (t.length <= max && !breaksOff(t)) return t;
  return wholeSentences(t, max) ?? `${cutAtWord(t, max - 1)}…`;
}

const DANGLING = /(?:\s+(?:a|an|the|and|or|of|for|to|in|on|at|by|with|from|your|our|&)|\s*[,;:&–—|-])+$/i;
/** A title that fits, without a word left hanging at the cut ("Grant Software for"). One that fits already is left alone. */
export const settleTitle = (text: string, max = TITLE_MAX): string => {
  const t = text.trim();
  if (t.length <= max) return t;
  const whole = cutAtWord(t, max);
  // A bracket that lost its other half goes with what stands in it.
  const cut = whole.lastIndexOf("(") > whole.lastIndexOf(")") ? whole.slice(0, whole.lastIndexOf("(")).trim() || whole : whole;
  return cut.replace(DANGLING, "") || cut;
};

export type Meta = { metaTitle?: string; metaDescription?: string; slug?: string };

/** What the writer is told to put right, or null when both fit and read whole. `invented` = what the description states and nobody gave it. */
export function metaRequest(m: Meta, invented: string[]): string | null {
  const t = m.metaTitle?.trim() ?? "", d = m.metaDescription?.trim() ?? "";
  const wrong = [
    t.length > TITLE_MAX ? `metaTitle has ${t.length} characters; at most ${TITLE_MAX} are shown.` : "",
    d.length > DESC_MAX ? `metaDescription has ${d.length} characters; at most ${DESC_MAX} are shown.` : breaksOff(d) ? "metaDescription stops in the middle of a sentence." : "",
    invented.length ? `Nobody gave you a source for this, so leave it out and put no other figure in its place: ${invented.map((s) => `"${s}"`).join(" ")}` : "",
  ].filter(Boolean);
  return wrong.length ? `${wrong.join(" ")} Write it again: metaDescription in one or two short, complete sentences of at most 140 characters together. Answer with the same JSON, all three keys.` : null;
}
