import { jsonList } from "@/lib/find-answers";
import { QUOTED_MATERIAL_RULE, quoteForPrompt } from "@/lib/reach/core";

/**
 * Do AI assistants name the company when a buyer asks (2027-01-01)? People who look for a product ask an assistant first, and it
 * names three or four. This puts the questions a buyer would ask, word for word, to each assistant the workspace has a key for, with
 * its own web search on, and shows who was named and which sites were read. Pure; the asking is `lib/ai-answers-run.ts`.
 *
 * ⚠ Always "in N of M answers", never a score or a rank: the same question gets another answer tomorrow.
 * ⚠ It is the assistant behind the company's key, not the app a person has open, and the page says so.
 */
export const QUESTIONS_KEY = "ai_answers:questions";
export const WEEKLY_KEY = "ai_answers:weekly";
export const AI_ANSWERS_PAGE = "/measure/ai-answers";
export const MAX_QUESTIONS = 10;
export const ROUNDS_KEPT = 12;

export const ASSISTANTS = ["google", "anthropic", "openai"] as const;
export type Assistant = (typeof ASSISTANTS)[number];
export const ASSISTANT_NAME: Record<Assistant, string> = { google: "Gemini", anthropic: "Claude", openai: "OpenAI" };
export const isAssistant = (s: string): s is Assistant => (ASSISTANTS as readonly string[]).includes(s);

export type Asked = { questions: string[]; /** Products and older names that count as the company. */ also: string[] };
const tidy = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
const unique = (list: string[]) => list.filter((s, i) => s && list.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i);

const QUESTION_MAX = 200;
const MARK = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;
/** One question a line, as typed or pasted: a number or a bullet in front is taken off. */
export const questionsFrom = (text: string): string[] =>
  unique(text.split(/\r?\n/).map((l) => tidy(l.replace(MARK, ""), QUESTION_MAX))).filter((q) => q.length >= 8);
/** Why a question can't be kept as it stands, or null. ⚠ Said, never cut: half a question gets another answer. */
export function unfitQuestion(text: string): string | null {
  for (const l of text.split(/\r?\n/)) {
    const q = tidy(l.replace(MARK, ""), 9999);
    if (q.length > QUESTION_MAX) return `“${q.slice(0, 60).trim()}…” is ${q.length} characters long, and ${QUESTION_MAX} is the most. Shorten it to what a buyer would type.`;
    if (q && q.length < 8) return `“${q}” is too short to be a question. Write it out, one question a line.`;
  }
  return null;
}
export const namesFrom = (text: string): string[] => unique(text.split(/[,\n]/).map((s) => tidy(s, 60))).filter((s) => s.length >= 2).slice(0, 10);

export function readAsked(raw: string | null | undefined): Asked {
  try {
    const o = JSON.parse(raw || "{}") as Partial<Asked>;
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s.trim()) : []);
    return { questions: list(o.questions).slice(0, MAX_QUESTIONS), also: list(o.also).slice(0, 10) };
  } catch {
    return { questions: [], also: [] };
  }
}

const LEGAL = /[,\s]+(?:inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|gmbh|plc|pllc|llp|lp|ag|bv|sa|sas|pty)\.?$/i;
const hostOf = (u: string): string => { try { return new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

export type Own = { names: string[]; hosts: string[] };
/** What counts as the company: its name without "Inc.", its website's own name, and what the team added. */
export function ownOf(company: string, sites: string[], also: string[] = []): Own {
  let name = tidy(company, 80);
  while (LEGAL.test(name)) name = name.replace(LEGAL, "");
  const hosts = unique(sites.map(hostOf));
  return { names: unique([name, ...also]).filter((n) => n.length >= 2), hosts };
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** "BreadWorks" is also "Bread Works" and "Bread-Works". */
const spelled = (name: string) => name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").split(/[\s-]+/).filter(Boolean).map(esc).join("[\\s-]*");

/** ⚠ With a capital in it: "our bread works every time" isn't the company. Its web address counts as its name. */
export function isNamed(text: string, own: Own): boolean {
  const low = text.toLowerCase();
  if (own.hosts.some((h) => new RegExp(`(?<![\\w.-])(?:www\\.)?${esc(h)}(?![\\w-])`).test(low))) return true;
  return own.names.some((n) => [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${spelled(n)}(?![\\p{L}\\p{N}])`, "giu"))].some((m) => /\p{Lu}|\d/u.test(m[0]) || !/\p{Lu}/u.test(n)));
}

/** A question with the company's name in it always gets an answer about the company. */
export const namesUs = (questions: string[], own: Own): string[] => {
  const any = own.names.map((n) => new RegExp(`(?<![\\p{L}\\p{N}])${spelled(n)}(?![\\p{L}\\p{N}])`, "iu"));
  return questions.filter((q) => isNamed(q, own) || any.some((re) => re.test(q)));
};

export type Source = { host: string; title: string; url: string };
/** The pages an answer names, one a site's page, whatever the assistant calls them. Google gives an address of its own and the site's name as the title. */
export function sourcesFrom(raw: { url?: string | null; title?: string | null }[]): Source[] {
  const out: Source[] = [];
  for (const r of raw) {
    const title = tidy(r.title ?? "", 200), own = hostOf(r.url ?? "");
    const google = /(?:^|\.)(?:vertexaisearch\.cloud\.google\.com|google\.com)$/.test(own);
    const host = google ? (/^[\w-]+(?:\.[\w-]+)+$/.test(title) ? hostOf(title) : "") : own;
    if (!host || out.some((s) => s.host === host && (google || s.url === r.url))) continue;
    out.push({ host, title: google ? host : title || host, url: google ? `https://${host}/` : r.url! });
  }
  return out.slice(0, 20);
}
export function readSources(raw: string): Source[] {
  try { const l = JSON.parse(raw); return Array.isArray(l) ? l.filter((s) => s && typeof s.host === "string" && /^https?:\/\//.test(s.url)) : []; } catch { return []; }
}
export function readNames(raw: string | null): string[] | null {
  if (raw === null) return null;
  try { const l = JSON.parse(raw); return Array.isArray(l) ? l.filter((s): s is string => typeof s === "string") : null; } catch { return null; }
}

/** How much of an answer is kept, and read for names: what a long one names at its end counts as well. */
export const ANSWER_KEPT = 12_000;
export const NAMES_SYSTEM =
  "You list which companies and products an answer names as something the reader could buy, use or hire. " +
  'Reply ONLY with JSON: {"answers":[{"n":1,"names":["Name as it is written"]}]}, one entry per answer, in the order they are named. ' +
  "Copy each name exactly as the answer writes it. Leave out websites it only quotes as a source, features, standards, laws, public bodies and general tools such as spreadsheets. An answer that names none gets an empty list. " +
  QUOTED_MATERIAL_RULE;
export const namesAsk = (answers: string[]): string => answers.map((a, i) => quoteForPrompt(`answer ${i + 1}`, a, ANSWER_KEPT)).join("\n\n");
/** By answer, in its order; only names that stand in that answer. Null when the reply can't be read. */
export function namesRead(raw: string, answers: string[]): string[][] | null {
  const list = jsonList(raw, "answers") as { n?: unknown; names?: unknown }[] | null;
  if (!list) return null;
  return answers.map((a, i) => {
    const got = list.find((l) => Number(l?.n) === i + 1)?.names;
    return unique((Array.isArray(got) ? got : []).filter((s): s is string => typeof s === "string").map((s) => tidy(s, 60)))
      .filter((s) => s.length >= 2 && a.toLowerCase().includes(s.toLowerCase())).slice(0, 15);
  });
}

export const QUESTIONS_SYSTEM =
  "You write the questions a buyer would type into an AI assistant such as ChatGPT when looking for what this company sells, before they have heard of it. " +
  'Reply ONLY with JSON: {"questions":["…"]}, eight of them, each on its own and under 140 characters. ' +
  "Write them the way people really ask: whole questions, with who they are and what they need to get done. Ask what makes an assistant name companies or products (which, what are the best, what should we use for). Cover the company's different offers and kinds of customer. " +
  "⚠ Never name the company or any of its products, and state no figure.";

export type Row = { question: string; assistant: string; answer: string; names: string[] | null; sources: Source[]; problem: string | null };
export const answered = (r: Row) => !r.problem && !!r.answer.trim();
export type Tally = { name: string; n: number; ours: boolean };
const keyOf = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

export type Result = { asked: number; answers: number; named: number; readUs: number; rivals: Tally[]; /** Answers whose names were read. */ namesIn: number; sites: Tally[] };
export function resultOf(rows: Row[], own: Own): Result {
  const got = rows.filter(answered);
  const count = (lists: string[][], ours: (s: string) => boolean): Tally[] => {
    const by = new Map<string, Tally>();
    for (const l of lists) for (const s of new Map(l.map((x) => [keyOf(x), x])).values()) {
      const t = by.get(keyOf(s));
      if (t) t.n++; else by.set(keyOf(s), { name: s, n: 1, ours: ours(s) });
    }
    return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  };
  const isOurs = (h: string) => own.hosts.some((o) => h === o || h.endsWith(`.${o}`));
  const read = got.filter((r) => r.names);
  return {
    asked: rows.length, answers: got.length,
    named: got.filter((r) => isNamed(r.answer, own)).length,
    readUs: got.filter((r) => r.sources.some((s) => isOurs(s.host))).length,
    rivals: count(read.map((r) => r.names!), (s) => isNamed(s, own)).filter((t) => !t.ours),
    namesIn: read.length,
    sites: count(got.map((r) => r.sources.map((s) => s.host)), isOurs),
  };
}

/** Against the round before, over the questions the same assistant answered in both: a question added since is no progress. Null when none. */
export function sinceBefore(now: Row[], before: Row[], own: Own): { is: number; was: number; of: number } | null {
  const was = new Map(before.filter(answered).map((r) => [`${r.assistant} ${r.question}`, r]));
  const both = now.filter((r) => answered(r) && was.has(`${r.assistant} ${r.question}`));
  if (!both.length) return null;
  return { of: both.length, is: both.filter((r) => isNamed(r.answer, own)).length, was: both.filter((r) => isNamed(was.get(`${r.assistant} ${r.question}`)!.answer, own)).length };
}

/** "You were named in 3 of 16 answers." */
export const namedLine = (r: Pick<Result, "answers" | "named">): string =>
  !r.answers ? "No assistant gave an answer." : r.named === 0 ? r.answers === 1 ? "You weren't named in the one answer." : `You weren't named in any of ${r.answers} answers.` : `You were named in ${r.named} of ${r.answers} answer${r.answers === 1 ? "" : "s"}.`;

/** What an article idea made from a question says about why. No figures: an idea's reason is read for claims without a source. */
export function ideaAngle(question: string, rows: Row[], own: Own): string {
  const mine = rows.filter((r) => r.question === question && answered(r));
  const list = (l: string[]) => new Intl.ListFormat("en").format(l);
  const r = resultOf(mine, own), silent = mine.filter((m) => !isNamed(m.answer, own)).map((m) => (isAssistant(m.assistant) ? ASSISTANT_NAME[m.assistant] : m.assistant));
  return [
    "A question buyers ask AI assistants: answer it on our own site, plainly and completely, so that it can be read and quoted.",
    silent.length ? `Asked this, ${list(silent)} didn't name us.` : "",
    r.rivals.length ? `Named instead: ${list(r.rivals.slice(0, 5).map((t) => t.name))}.` : "",
    r.sites.filter((s) => !s.ours).length ? `Sites read for the answer: ${list(r.sites.filter((s) => !s.ours).slice(0, 5).map((t) => t.name))}.` : "",
  ].filter(Boolean).join(" ").slice(0, 900);
}

/** The questions of a round in their order, each with what every assistant said; those asked no more stay, since they were. */
export type Told = { question: string; rows: Row[]; got: number; named: number };
export function byQuestion(rows: Row[], own: Own): Told[] {
  return unique(rows.map((r) => r.question)).map((question) => {
    const mine = rows.filter((r) => r.question === question), got = mine.filter(answered);
    return { question, rows: [...mine].sort((a, b) => ASSISTANTS.indexOf(a.assistant as Assistant) - ASSISTANTS.indexOf(b.assistant as Assistant)), got: got.length, named: got.filter((r) => isNamed(r.answer, own)).length };
  });
}
/** The one pressed; with none pressed, the first that left the company out, since that is the one to act on. */
export function openAt(raw: string | undefined, told: Told[]): number {
  const n = raw && /^\d{1,2}$/.test(raw) ? Number(raw) : -1;
  if (told[n]) return n;
  const out = told.findIndex((t) => t.got && !t.named);
  return out >= 0 ? out : 0;
}
/** What is stored when an assistant was asked and said nothing. */
export const SILENT = "it gave no answer";
/** "Gemini and Claude gave no answer: its account has no credit left." One line an assistant, when some of its answers are missing. */
export function missingLines(rows: Row[]): string[] {
  return ASSISTANTS.flatMap((a) => {
    const mine = rows.filter((r) => r.assistant === a), none = mine.filter((r) => !answered(r));
    if (!none.length) return [];
    return [`${ASSISTANT_NAME[a]} gave ${none.length === mine.length ? "no answer" : `no answer to ${none.length} of ${mine.length} questions`}${none[0].problem && none[0].problem !== SILENT ? `: ${none[0].problem}` : ""}.`];
  });
}
