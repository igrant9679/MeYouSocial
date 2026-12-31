import type { FindingQuestion } from "@/lib/blog-findings";

/**
 * Ask someone who knows (2026-12-30): an article's open questions, answered by a colleague who has no account, through a
 * link an admin copies and sends. Pure; lib/ask-expert-data.ts reads and writes. `npm run eval:ask-expert`.
 *
 * ⚠ What they send is outside text. It waits in the question's boxes under their name (`BlogFinding.suggested`) and goes
 *   nowhere, no writer and no profile, until an editor has read it and pressed Save.
 * ⚠ Publisher sends nothing: the admin copies the message.
 * ⚠ The page shows the article's title and its questions, never the article.
 */

export const ASK_KIND = "article-questions";
export const ASK_DAYS = [7, 14, 30] as const;
export const NAME_MAX = 80;
export const ANSWER_MAX = 2_000;

export type Suggested = { a: string; by: string; at: string };
/** The open link for an article's questions. */
export type Asked = { id: string; name: string; until: Date; views: number };

export function parseQuestions(raw: string): FindingQuestion[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as FindingQuestion[]).filter((q) => typeof q?.q === "string") : [];
  } catch {
    return [];
  }
}

/** One entry per question, null where nothing was sent. */
export function readSuggested(raw: string | null | undefined, questions: number): (Suggested | null)[] {
  let v: unknown = null;
  try { v = JSON.parse(raw ?? ""); } catch { v = null; }
  const list = Array.isArray(v) ? (v as Partial<Suggested>[]) : [];
  return Array.from({ length: questions }, (_, i) => {
    const s = list[i];
    return s && typeof s.a === "string" && s.a.trim() && typeof s.by === "string" ? { a: s.a, by: s.by, at: typeof s.at === "string" ? s.at : "" } : null;
  });
}

/** What someone typed, as it is kept: no control characters, no more than a box holds. */
export const cleanAnswer = (raw: unknown): string =>
  (typeof raw === "string" ? raw : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, ANSWER_MAX);

/** Put new answers over the old ones; a box left blank keeps what an earlier person sent. Null when nothing was sent. */
export function addSuggested(raw: string | null, answers: string[], by: string, at: string, questions: number): string | null {
  const had = readSuggested(raw, questions);
  let any = false;
  const out = had.map((s, i) => {
    const a = cleanAnswer(answers[i]);
    if (!a) return s;
    any = true;
    return { a, by, at };
  });
  return any ? JSON.stringify(out) : null;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** Whose words a saved answer is: the colleague's while it is as they sent it, else the person's who saved it. */
export function saidBy(suggested: Suggested | null, saved: string): string | null {
  return suggested && flat(suggested.a) === flat(saved) ? suggested.by : null;
}

/** The message to copy, in the admin's own voice: they send it from their own mail or chat. */
export function askMessage(i: { name: string; title: string; url: string; until: string; questions: number }): string {
  return [
    `Hi ${i.name},`,
    "",
    `We're writing an article, “${i.title}”, and ${i.questions === 1 ? "there is a question" : `there are ${i.questions} questions`} only someone like you can answer. It takes a few minutes, you don't need an account, and you can leave blank what you don't know:`,
    "",
    i.url,
    "",
    `The link works until ${i.until}. Thank you!`,
  ].join("\n");
}

/** What the page says while someone is being asked. */
export function askedLine(a: Pick<Asked, "name" | "views">, until: string): string {
  return `${a.name} has a link to answer these, open until ${until}. ${a.views ? `Opened ${a.views === 1 ? "once" : `${a.views} times`} so far.` : "Not opened yet."}`;
}
