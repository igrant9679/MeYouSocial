import { decodeEntities } from "@/lib/html-safety";

/**
 * The claim behind each [NEEDS SOURCE] marker in a body: the sentence that
 * precedes it. Shared by the drafting core (rows at draft time) and
 * auto-review (rows for orphan markers), so a marker can never exist that
 * neither can turn into a workable citation row.
 *
 * ⚠ The previous regex, `([^.!?]*[.!?]?)\s*\[NEEDS SOURCE\]`, stopped at the
 * sentence's own full stop, so a sentence ending in a closing quote —
 * `…donor-advised fund." [NEEDS SOURCE]` — yielded a claim of `"`, which the
 * length filter dropped: no row, no search, no Inbox card, and the article
 * was held for good (LSI, 2026-09-04 → 06). A boundary here is terminal
 * punctuation, then any closing quotes or brackets, then whitespace (which Chinese and Japanese don't put there).
 */
export const NEEDS_SOURCE = "[NEEDS SOURCE]";

/**
 * Every spelling of the marker a writer (model or person) produces —
 * [NEEDS SOURCE], [Needs Source], [NEEDS SOURCE: 2023 survey], [NEEDS
 * CITATION], [needs a source], [citation needed], [SOURCE NEEDED]. Only the
 * exact upper-case string used to count, so the variants slipped through the
 * truth gate and were published verbatim (ART-20). One pattern, used by the
 * gate, the extractor and the code that links or removes markers.
 */
const MARKER_SOURCE = String.raw`\[\s*(?:needs?\s+(?:an?\s+)?(?:sources?|citations?|cites?|references?|refs?)|(?:citations?|sources?|references?)\s+needed)\b[^\]\n]{0,200}\]`;

/** A fresh global, case-insensitive matcher (regexes with /g carry state). */
export function markerRegex(): RegExp {
  return new RegExp(MARKER_SOURCE, "gi");
}

export function countMarkers(text: string): number {
  return (text.match(markerRegex()) ?? []).length;
}

export function hasMarker(text: string): boolean {
  return new RegExp(MARKER_SOURCE, "i").test(text);
}

/** An article's HTML as text for `claimsFromMarkers`: a list item, a cell or a heading ends its sentence even with no full stop. */
export const markerText = (html: string) =>
  html.replace(/([^\s.!?。！？>])((?:\s*\[[^\]\n]{0,240}\])?\s*(?:<\/(?:strong|em|b|i|a|span|p)>\s*)*<\/(?:li|h[1-6]|td|th|dt|dd|p|figcaption|blockquote)>)/gi, "$1$2. ").replace(/<[^>]+>/g, " ");

/** A sentence as it is compared: no markup, entities, spaces, case or quote style, no marker and no "(source)" link. A claim is kept as text, an article as HTML. */
export const claimKey = (s: string) =>
  decodeEntities(s.replace(/<[^>]+>/g, "")).replace(markerRegex(), "").replace(/\(source\)/gi, "").replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, "").toLowerCase();

/**
 * Whether `key` ends with the claim `tail`: a row may have been cut at its start (240–300 characters), or kept with the words before it.
 * ⚠ All of the shorter one counts (until 31 December 2026 only its last 60 characters: a sentence whose figure had changed passed for the old one),
 *   and "15%…" doesn't end with "5%…".
 */
export const endsWithClaim = (key: string, tail: string): boolean =>
  key === tail || (tail.length > 8 && key.endsWith(tail) && !(/^\d/.test(tail) && /(?:\d[.,]?|[$€£])$/.test(key.slice(0, -tail.length))));

/** Whether a claim already has a row: the same sentence, or one kept with the words before it (rows made before `markerText`). */
export function hasRow(rows: Array<{ claim: string }>, claim: string): boolean {
  const t = claimKey(claim);
  return rows.some((r) => { const k = claimKey(r.claim); return endsWithClaim(k, t) || endsWithClaim(t, k); });
}

const STARTER = /^(?:The|An?|In|We|It|This|That|These|Those|Our|But|And|They|You|If|For|One|Some|Most|Many|Its|Then|Here|Now|So|When|As|At|On|To|There|He|She|His|Her|Their|Your)\b/;
/** Whether a full stop, question or exclamation mark ends the sentence, or only an abbreviation ("the U.S. Department", "Dr. Lee", "Acme Inc. cut …"). `before` runs up to it, HTML or text. */
export function endsSentence(before: string, after: string): boolean {
  const last = before.replace(/(?:<[^>]+>|["'”’)\]])+$/, "").slice(-24);
  const next = after.replace(/^(?:\s|<[^>]+>|["'“‘(])+/, "");
  if (/^\p{Ll}/u.test(next) && !/^source\)/.test(next)) return false;
  if (/(?:^|[^\p{L}])(?:Dr|Mr|Mrs|Ms|Prof|St|Sen|Rep|Gov|Gen|vs|[Aa]pprox|Fig|e\.g|i\.e)\.$/u.test(last)) return false;
  if (/^\s*\d{1,3}\.$/.test(before)) return false; // "2. Plan early" is an item's number
  if (/^\d/.test(next) && /(?:^|[^\p{L}])[Nn]o\.$/u.test(last)) return false;
  // "U.S. Department", "J. Lee"; but "… in the U.S. The rate …" is two sentences.
  return !/(?:^|[^\p{L}])(?:\p{Lu}\.)+$/u.test(last) || !next || STARTER.test(next) || !/^\p{L}/u.test(next);
}

export function claimsFromMarkers(plainText: string, max = 3): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = markerRegex();
  let m: RegExpExecArray | null;
  while ((m = re.exec(plainText))) {
    // Earlier markers are not part of any claim — strip them before looking
    // for the sentence boundary, or the second of two markers would carry the
    // first one's text.
    const before = plainText.slice(Math.max(0, m.index - 600), m.index).replace(markerRegex(), " ").replace(/\s+/g, " ").trimEnd();
    const boundaries = [...before.matchAll(/[.!?]["'”’)\]]*\s+|[。！？।]["”’」』）\]]*\s*/g)]
      .filter((b) => /^[。！？।]/.test(b[0]) || endsSentence(before.slice(0, b.index + b[0].trimEnd().length), before.slice(b.index + b[0].length)));
    const last = boundaries.length ? boundaries[boundaries.length - 1] : null;
    let claim = before;
    if (last && last.index !== undefined) {
      const candidate = before.slice(last.index + last[0].length).trim();
      // A marker right after a stray quote or fragment: keep the previous
      // sentence too rather than drop the marker on the floor.
      claim = candidate.length > 8 ? candidate : before;
    }
    claim = claim.trim().slice(-300);
    if (claim.length <= 8) continue;
    const key = claimKey(claim);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(claim);
    if (out.length >= max) break;
  }
  return out;
}
