import { hasRow } from "@/lib/citations-extract";
import { inventedIn } from "@/lib/draft-claims";
import { sentencesOf } from "@/lib/sentences";
import { decodeEntities } from "@/lib/html-safety";

/**
 * What a video script states that nobody gave its writer (2026-12-31): a figure, a study, a quotation or a customer's result. About ten
 * places write scripts, and one repeated the budget that an idea the AI made up had put in its title. So the words themselves are read, whoever wrote them, each time the script is opened. No AI. Pure; the data is
 * `lib/script-claims-run.ts`. `npm run eval:script-claims`.
 *
 * ⚠ The script's title and outline prove nothing: the AI wrote most of them.
 */

export type Said = { /** With the bullet or label it stands behind. */ start: number; from: number; to: number; /** As a person reads it: no markup. */ shown: string };

const HEADING = /^\s*(?:#{1,6}\s|\*\*[^*]+\*\*:?\s*$)/;
/** "- ", "> ", "2. ", "**Narrator:** ", "Host: " and "DR LEE (V.O.): ": the script's own, never part of what is said. A label without bold is one of these roles, or in capitals. */
const ROLE = "(?:[Hh]ost|[Nn]arrator|[Ss]peaker|[Pp]resenter|[Gg]uest|[Vv]oice-? ?over|[Ii]nterviewer|[Ii]nterviewee)(?: ?\\d{1,2})?|\\p{Lu}[\\p{Lu}\\d .'’&/-]{1,30}";
const LEAD = new RegExp(`^\\s*(?:(?:[-*•>]|\\d+[.)])\\s+)*(?:(?:\\*\\*[^*\\n]{1,40}(?::\\*\\*|\\*\\*:)|(?:${ROLE})(?: ?\\([^()\\n]{1,30}\\))?:)\\s*(?=\\S))?`, "u");
const plain = (s: string) => decodeEntities(s).replace(/\*\*|__|`/g, "").replace(/^\s*(?:[-*•>]\s+|\d+[.)]\s+)+/, "").replace(/\s+/g, " ").trim();

/** A script's sentences and where each stands. Markdown, or the paragraphs a Short is stored as; stage cues count (a viewer reads what is on screen), headings don't. */
export function saidIn(body: string): Said[] {
  const out: Said[] = [];
  let offset = 0, inHeading = false;
  for (const piece of body.split(/(<\/?[a-z][^>]*>|\n)/i)) {
    const at = offset;
    offset += piece.length;
    if (/^<\/?h[1-6]\b/i.test(piece)) inHeading = piece[1] !== "/";
    if (/^(?:<\/?[a-z]|\n$)/i.test(piece) || !piece.trim() || inHeading || HEADING.test(piece)) continue;
    let seen = 0;
    for (const s of sentencesOf(piece)) {
      const i = piece.indexOf(s, seen);
      if (i < 0) continue;
      seen = i + s.length;
      const start = at + i + (s.length - s.trimStart().length), from = at + i + s.match(LEAD)![0].length;
      const to = start + s.trim().length;
      if (from < to) out.push({ start, from, to, shown: plain(body.slice(from, to)) });
    }
  }
  return out;
}

/** The statements with nothing to show for them, each once. `settled` = what a person called fine. */
export function scriptClaims(body: string, given: string, settled: { claim: string }[]): string[] {
  return [...new Set(saidIn(body).filter((s) => inventedIn(s.shown, given).length && !hasRow(settled, s.shown)).map((s) => s.shown))];
}

/** A title is one statement, however many sentences it has. */
export const titleClaims = (title: string, given: string, settled: { claim: string }[]): boolean => inventedIn(plain(title), given).length > 0 && !hasRow(settled, title);

/** The script with one statement put another way wherever it stands, or null when it isn't there any more. An empty `next` takes it out. */
export function replaceSaid(body: string, claims: string[], next: string): string | null {
  const hits = saidIn(body).filter((s) => claims.includes(s.shown));
  if (!hits.length) return null;
  let out = "", at = 0;
  for (const h of hits) {
    // Nothing else on its line: the bullet or the label goes with it.
    out += body.slice(at, next || !/^[ \t]*(?:[\r\n<]|$)/.test(body.slice(h.to)) ? h.from : h.start) + next;
    at = h.to;
    if (!next) while (body[at] === " ") at++;
  }
  return out + body.slice(at);
}

/** What the writer of one sentence is asked. */
export const REWORD_SYSTEM =
  "You rewrite one sentence of a spoken video script. Nobody can give a source for what it states, so it can't be said. " +
  "Make the same point without the figure, study, quotation, named customer or result, and don't put another one, or a hedge such as \"many\" or \"studies show\", in its place. " +
  "Match the voice of the script around it. Keep the brackets it starts with, if any. Return ONLY the new sentence.";
