import type { FindingQuestion } from "@/lib/blog-findings";
import type { LinkGroup } from "@/lib/link-group";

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

/** `found`: words from the company's own page or document (lib/find-answers.ts), `by` naming it, not a person's answer. */
type Said = { a: string; by: string; found?: true; url?: string; /** Found in what this person answered before: their words, saved as theirs. */ who?: string; /** A public page's words (lib/web-answers.ts): never the company's own. */ web?: true; why?: string };
/** `before`: what was there earlier for the same question, kept so that asking a second person loses nothing. */
export type Suggested = Said & { at: string; before?: Said[] };
const BEFORE_MAX = 3;
/** The open link for an article's questions. `since`: it asks only what was open when it was made. */
export type Asked = { id: string; name: string; since: Date; until: Date; views: number; /** Made together with links for other articles. */ group: LinkGroup | null };

/** Did this link ask this question? One found later was never sent to them. */
export const wasAsked = (since: Date, question: { createdAt: Date }): boolean => question.createdAt <= since;

export function parseQuestions(raw: string): FindingQuestion[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v as FindingQuestion[]).filter((q) => typeof q?.q === "string") : [];
  } catch {
    return [];
  }
}

const said = (s: Said): Said => ({ a: s.a, by: s.by, ...(s.found === true ? { found: true as const } : {}), ...(s.found === true && typeof s.url === "string" && /^https?:\/\//i.test(s.url) ? { url: s.url } : {}), ...(s.found === true && typeof s.who === "string" && s.who ? { who: s.who } : {}),
  ...(s.found === true && s.web === true ? { web: true as const, ...(typeof s.why === "string" ? { why: s.why } : {}) } : {}) });

/** One entry per question, null where nothing was sent. */
export function readSuggested(raw: string | null | undefined, questions: number): (Suggested | null)[] {
  let v: unknown = null;
  try { v = JSON.parse(raw ?? ""); } catch { v = null; }
  const list = Array.isArray(v) ? (v as Partial<Suggested>[]) : [];
  return Array.from({ length: questions }, (_, i) => {
    const s = list[i];
    if (!s || typeof s.a !== "string" || !s.a.trim() || typeof s.by !== "string") return null;
    const before = (Array.isArray(s.before) ? s.before : []).filter((b) => typeof b?.a === "string" && typeof b.by === "string").map(said).slice(-BEFORE_MAX);
    return { ...said(s as Said), at: typeof s.at === "string" ? s.at : "", ...(before.length ? { before } : {}) };
  });
}

/** What someone typed, as it is kept: no control characters, no more than a box holds. The two joiners (200C, 200D) stay:
 *  Persian, Hindi and joined emoji are spelled with them. */
export const cleanAnswer = (raw: unknown): string =>
  (typeof raw === "string" ? raw : "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, ANSWER_MAX);

/** Put new answers over the old ones, which stay in `before`; a box left blank keeps what an earlier person sent. Null when nothing was sent. */
export function addSuggested(raw: string | null, answers: string[], by: string, at: string, questions: number): string | null {
  const had = readSuggested(raw, questions);
  let any = false;
  const out = had.map((s, i) => {
    const a = cleanAnswer(answers[i]);
    if (!a) return s;
    any = true;
    const before = s ? [...(s.before ?? []), said(s)].slice(-BEFORE_MAX) : [];
    return { a, by, at, ...(before.length ? { before } : {}) };
  });
  return any ? JSON.stringify(out) : null;
}

const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** The waiting words a saved answer is, while it is as it came. */
export const sameAs = (suggested: Suggested | null, saved: string): Said | null =>
  (suggested ? [suggested, ...(suggested.before ?? [])] : []).find((s) => flat(s.a) === flat(saved)) ?? null;
/** Whose words a saved answer is: the colleague's while it is as they sent it, else the person's who saved it. */
export function saidBy(suggested: Suggested | null, saved: string): string | null {
  const s = sameAs(suggested, saved);
  return s?.found ? s.who ?? null : s?.by ?? null;
}

/** Who has answered and waits to be read: a person's answer, never words from a page. */
export const answeredBy = (sent: (Suggested | null)[]): string | null => sent.find((s) => s && !s.found)?.by ?? null;

/** When the newest of these was sent, "" for none: what a form knew when it was drawn. */
export const lastSent = (sent: (Suggested | null)[]): string => sent.reduce((last, s) => (s && s.at > last ? s.at : last), "");

/** Answers that were sent but not saved as they were, or came once the question was closed: shown on its card, so none is lost. */
export const notSaved = (sent: (Suggested | null)[], saved: string[]): Suggested[] =>
  sent.flatMap((s, i) => (s && !s.found && flat(s.a) !== flat(saved[i] ?? "") ? [s] : []));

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

/** The same for a link that covers several articles (lib/link-group.ts). */
export function askManyMessage(i: { name: string; titles: string[]; url: string; until: string }): string {
  return [
    `Hi ${i.name},`,
    "",
    `We're writing ${i.titles.length} articles, and each has a few questions only someone like you can answer:`,
    "",
    ...i.titles.map((t) => `· “${t}”`),
    "",
    "They are all behind this link, one article after the other. You don't need an account, you can do one now and the rest later, and you can leave blank what you don't know:",
    "",
    i.url,
    "",
    `The link works until ${i.until}. Thank you!`,
  ].join("\n");
}

/** What the page says while someone is being asked. */
export function askedLine(a: Pick<Asked, "name" | "views">, until: string): string {
  return `${a.name} has a link to answer these, open until ${until}. ${a.views ? `The link was opened ${a.views === 1 ? "once" : `${a.views} times`} so far.` : "Not opened yet."}`;
}
