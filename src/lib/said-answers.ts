import { ANSWER_MAX } from "@/lib/ask-expert";
import { sentencesOf } from "@/lib/sentences";
import { oneEnding } from "@/lib/typed-keep";

/**
 * Answers said aloud (2027-01-01): someone reads an article's open questions, answers them in one recording, in any order, and each answer is
 * put in its question's box. Pure; the listening is `lib/recording.ts`, the sorting `lib/said-answers-run.ts`. `npm run eval:said-answers`.
 *
 * ⚠ The AI only says which sentence belongs to which question, by number: not one word in a box is its own.
 * ⚠ What fits no box is shown, never dropped: the person said it for a reason.
 * ⚠ Nothing is saved: the boxes are filled on the page, and a person reads them and presses Save or Send.
 */

export const SAID_MAX = 100 * 1024 * 1024;
export const SAID_MAX_MIN = 30;

/** One question, and the box it is answered in (`<findingId>:<n>`, what `data-answer-for` holds). */
export type SaidAsk = { key: string; q: string };
export type SaidResult = { /** By box. */ answers: Record<string, string>; /** Said, but in no box. */ rest: string };

/** What was said, a sentence at a time. Another speaker's words (a new line) never share a sentence. */
export const spokenSentences = (text: string): string[] =>
  text.split("\n").flatMap((line) => sentencesOf(line)).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);

export const SORT_SYSTEM =
  "Somebody answered a list of questions aloud, in any order. You get the questions and what was said, each sentence with its number. " +
  "Say which sentences answer which question. Take every sentence that belongs to an answer, also the ones that only add to it, in the order they were said. " +
  "An answer corrected later belongs to its question as well, with the correction. A sentence that answers two questions may stand under both. " +
  "Leave out a question nobody answered. Never put a sentence under a question it has nothing to do with. " +
  'Under "aside" list the sentences that only read a question aloud, count the questions, greet, or talk about the recording. ' +
  'Reply ONLY with JSON: {"answers":[{"question":1,"sentences":[2,3]}],"aside":[1]}. ';

export const sortQuestions = (asks: SaidAsk[]): string => `Questions:\n${asks.map((a, i) => `${i + 1}. ${a.q.replace(/\s+/g, " ")}`).join("\n")}`;
export const numbered = (sentences: string[]): string => sentences.map((s, i) => `[${i + 1}] ${s}`).join("\n");

const numbers = (v: unknown, max: number): number[] =>
  [...new Set((Array.isArray(v) ? v : []).map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= max).sort((a, b) => a - b);

/** A sentence the AI may set aside without showing it: a question, or a few words. Anything longer may be an answer it missed. */
const isAside = (s: string): boolean => /[?？]["'”’)]*$/.test(s) || s.split(/\s+/).length <= 8 && !/\d/.test(s);

/** The boxes as the AI sorted them, or null when its reply can't be read. */
export function placed(raw: string, asks: SaidAsk[], sentences: string[]): SaidResult | null {
  let v: { answers?: unknown; aside?: unknown };
  try { v = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "") as typeof v; } catch { return null; }
  if (!Array.isArray(v.answers)) return null;
  const by = new Map<number, Set<number>>();
  for (const a of v.answers as { question?: unknown; sentences?: unknown }[]) {
    const q = Number(a?.question);
    if (!Number.isInteger(q) || q < 1 || q > asks.length) continue;
    by.set(q, new Set([...(by.get(q) ?? []), ...numbers(a.sentences, sentences.length)]));
  }
  const used = new Set<number>();
  const answers: Record<string, string> = {};
  for (const [q, set] of by) {
    let text = "", full = false;
    for (const n of [...set].sort((a, b) => a - b)) {
      const next = text ? `${text} ${sentences[n - 1]}` : sentences[n - 1];
      // ⚠ A box holds so much: from the first sentence that doesn't fit, all are shown with the rest. Never cut, and never with a gap.
      if (full ||= next.length > ANSWER_MAX) continue;
      text = next;
      used.add(n);
    }
    if (text) answers[asks[q - 1].key] = text;
  }
  const aside = new Set(numbers(v.aside, sentences.length).filter((n) => isAside(sentences[n - 1])));
  return { answers, rest: sentences.filter((_, i) => !used.has(i + 1) && !aside.has(i + 1)).join(" ") };
}

/** With one question there is nothing to sort. */
export const allInOne = (ask: SaidAsk, sentences: string[]): SaidResult =>
  placed(JSON.stringify({ answers: [{ question: 1, sentences: sentences.map((_, i) => i + 1) }] }), [ask], sentences)!;

/** What a box holds once words are added to it: never over what stands there, and null when they don't fit beside it. */
export function addedTo(had: string, said: string): string | null {
  const was = had.trim();
  if (!was) return said;
  if (was.includes(said)) return had;
  const next = `${was}\n\n${said}`;
  return next.length > ANSWER_MAX ? null : next;
}

/** A box nobody touched, holding words that wait to be read: a person's spoken answer takes their place, and AnswerBox offers them under it. ⚠ Mixed, a public page's words would be saved as the company's own, without their link. */
export const onlyWaiting = (box: { value: string; defaultValue: string; hasAttribute(name: string): boolean }): boolean =>
  box.hasAttribute("data-keep-offer") && !!box.value.trim() && box.value === oneEnding(box.defaultValue);

/** Under the button once it is done. `press`: the button that keeps or sends them. */
export function saidLine(i: { filled: number; asked: number; unclear: number; gaps: string; press: string; unsorted?: boolean }): string {
  const marks = (i.unclear ? ` ${i.unclear === 1 ? "One place is" : `${i.unclear} places are`} marked [unclear].` : "") + i.gaps;
  if (i.unsorted) return `It is written down, but no AI answered to put it in the boxes. It stands below: copy each answer into its box, or try again in a few minutes.${marks}`;
  if (!i.filled) return `Nothing that was said could be put in a box. It stands below: copy what you need.${marks}`;
  return `${i.filled} of ${i.asked} ${i.asked === 1 ? "question" : "questions"} filled in with what was said, written down by AI. Read the boxes over, names and figures first, then press ${i.press}.${marks}`;
}

/** For someone without an account: what stands in the way is the team's, and not theirs to know. */
export const NOT_NOW = "Recordings can't be listened to just now. Please type your answers.";
