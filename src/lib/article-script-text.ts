import { countWords, WORDS_PER_MINUTE } from "@/lib/canvas/duration";
import { spokenWords } from "@/lib/script-outline";

/**
 * A video script from an article (2027-01-01): what the writer is asked, and what its answer has to be. Pure; the work is
 * `lib/article-script.ts`. `npm run eval:article-script`.
 */

/** Minutes a person can pick, and the one picked for them. */
export const SCRIPT_MINUTES = [2, 4, 8] as const;
export const USUAL_MINUTES = 4;
export const minutesFrom = (v: unknown): number => SCRIPT_MINUTES.find((m) => String(m) === String(v)) ?? USUAL_MINUTES;
/** Under this many words there is no video in it. */
export const ARTICLE_MIN_WORDS = 150;
/** The lengths an article of so many words can fill. ⚠ Asked for more than it holds, a writer pads it or makes things up. */
export const lengthsFor = (words: number): number[] => (words < ARTICLE_MIN_WORDS ? [] : SCRIPT_MINUTES.filter((m, i) => i === 0 || words >= m * WORDS_PER_MINUTE * 0.8));
/** The length asked for, or the longest the article can fill. */
export const fitting = (minutes: number, lengths: number[]): number => Math.min(minutes, lengths[lengths.length - 1] ?? minutes);

/** The kind of `ResearchSource` that holds the article a script was written from; its `ref` is the article's id. */
export const ARTICLE_KIND = "article";
/** How much of an article a writer is given. */
export const ARTICLE_MAX = 16_000;

/** The article as every writer of that script is told it. */
export const articleBlock = (title: string | null, text: string): string => `The article this video is made from${title ? `, "${title}"` : ""}:\n${text.slice(0, ARTICLE_MAX)}`;

export function articleAsk(o: { minutes: number; language: string; live: boolean }): string {
  const words = o.minutes * WORDS_PER_MINUTE;
  return [
    "There is no outline this time: turn the article below into the script of one video.",
    `- Length: about ${o.minutes} minutes read aloud, ${Math.round(words * 0.85)} to ${Math.round(words * 1.1)} spoken words. Where the template asks for another length, this one counts.`,
    "- It is a video, not the article read out. Open with what the viewer gets or the problem they have, in the first two sentences. Keep the points that matter most and leave the rest out.",
    "- Say only what the article says. Keep its figures, names and examples exactly as they stand there, and leave out notes such as (source).",
    `- Write it in ${o.language}, the way a person talks: short sentences, no lists read out.`,
    "- Start each part with a line of its own: ## and the part's name.",
    "- Three to six times, put a line of its own with what to show: [B-roll: ...] for footage, [Graphic: ...] for words or a figure on screen. Only things this company can film or draw.",
    `- ${o.live ? "End by inviting viewers to read the full article, linked below the video." : "End with one thing the viewer can do next."} Never say a web address.`,
    "- Leave no blanks to fill in, such as [your name].",
    "Your answer's first line is Title: and a title for the video, at most 70 characters. Then the script, and nothing else.",
  ].join("\n");
}

const BLANK = /\[\s*(?:your|name|host|insert (?!:)|company|channel|presenter)\b[^\]:]*\]|\bTODO\b|lorem ipsum/i;

/** The writer's answer as a title and a script, or why it can't be used. */
export function readScriptAnswer(content: string, minutes: number): { title: string | null; body: string } | { problem: string } {
  const text = content.replace(/\r\n/g, "\n").replace(/^\s*```[a-z]*\n|\n```\s*$/gi, "").trim();
  const lines = text.split("\n");
  // Words before the title ("Here is the script:") are the model's, not the script's.
  const at = lines.slice(0, 5).findIndex((l) => /^[#*\s]*title\s*[:：]/i.test(l));
  const title = at < 0 ? null : lines[at].replace(/^[#*\s]*title\s*[:：]/i, "").replace(/[*_`#]/g, "").trim().replace(/^["“](.*)["”]$/, "$1").trim();
  const body = lines.slice(at + 1)
    // The outline, the teleprompter and the shot list know a part by ##.
    .map((l) => l.replace(/^\s*(?:#{1,6}\s*)?\*\*([^*]{1,80})\*\*:?\s*$/, "## $1").replace(/^\s*#{1,6}\s*(?=\S)/, "## "))
    .join("\n").replace(/^(?:\s*(?:-{3,}|\*{3,})\s*\n)+/, "").replace(/\n{3,}/g, "\n\n").trim();
  const words = spokenWords(body);
  if (words < minutes * WORDS_PER_MINUTE * 0.4) return { problem: words ? `it came back with ${words} words, too short for ${minutes} minutes` : "it came back empty" };
  if (BLANK.test(body)) return { problem: "it left a blank to fill in" };
  return { title: title && countWords(title) ? title.slice(0, 120) : null, body };
}

/** "4 minutes", "1 minute", "45 seconds": how long it takes to say. */
export function saidIn(seconds: number): string {
  if (seconds < 55) return `${Math.max(5, Math.round(seconds / 5) * 5)} seconds`;
  const m = Math.max(1, Math.round(seconds / 60));
  return `${m} minute${m === 1 ? "" : "s"}`;
}
