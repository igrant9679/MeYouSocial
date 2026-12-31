// Where sentences end, and whether two texts say the same. ⚠ Import-free: the browser loads it with the translation card (through lib/search-text.ts).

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

/** The same words, whatever the line breaks: a browser sends "\n" back as "\r\n", so a text with one never equalled the stored one. */
export const sameWords = (a: string, b: string): boolean => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** A block's sentences with their markup. A marker written after the full stop stays with the sentence it is about. */
export function sentencesOf(inner: string): string[] {
  const out: string[] = [];
  const pieces: string[] = [];
  let from = 0;
  for (const m of inner.matchAll(/(?<=[.!?]["'”’)\]]*(?:<\/[a-z]+>)*)\s+|(?<=[。！？])/gi)) {
    if (m[0] && !endsSentence(inner.slice(from, m.index), inner.slice(m.index))) continue;
    pieces.push(inner.slice(from, m.index));
    from = m.index + m[0].length;
  }
  pieces.push(inner.slice(from));
  for (const s of pieces.filter((x) => x.trim())) {
    const lead = s.match(/^\s*(?:(?:<a\b[^>]*>\s*)?\[\s*(?:needs?|citations?|sources?|references?)\b[^\]]*\](?:\s*<\/a>)?[.!?]?\s*)+/i)?.[0];
    if (!lead || !out.length) { out.push(s); continue; }
    out[out.length - 1] += ` ${lead.trim()}`;
    if (s.slice(lead.length).trim()) out.push(s.slice(lead.length));
  }
  return out;
}
