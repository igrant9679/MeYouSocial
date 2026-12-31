import { readSuggested, type Suggested } from "@/lib/ask-expert";
import { plain } from "@/lib/find-source";
import { normalizeUrl } from "@/lib/link-inventory";

/**
 * Look for the answers ourselves (2026-12-31): an article's open questions, looked up in what the company has already
 * said: its website, the documents on Brand, its products, and its experts' earlier answers. Pure decisions; the reading
 * is `lib/find-answers-run.ts`. `npm run eval:find-answers`.
 *
 * ⚠ What goes in a box is the company's own words, copied: a passage that isn't on its page or in its document is
 *   dropped. Nothing here is written by a model.
 * ⚠ An article Publisher published is never a source: that would be the writer quoting itself.
 * ⚠ It only fills a box nobody has answered, and the question stays open until a person saves it.
 */

export type Source = { label: string; url: string | null; text: string };
export type Looked = { at: string; pages: number; docs: number; /** Pages that couldn't be read. */ unread: number; asked: number; found: number; problem: string | null };
export type PageRow = { url: string; title: string | null; topic?: string | null };
/** One question: its card and its place there. */
export type Ask = { findingId: string; n: number; q: string };
export type FoundAnswer = { a: string; by: string; url: string | null };

export const MAX_PAGES = 8;
export const MAX_DOCS = 5;
const PASSAGE_MAX = 700;

const STOP = new Set("about after also been before being between both could does each every from have into just more most much only other over same some such than that their them then there these they this those through under very was were what when where which while will with would your youre company article".split(" "));
const wordsOf = (s: string) => [...new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])].filter((w) => !STOP.has(w)).map((w) => (w.length > 5 ? w.replace(/(ing|ed|es|s)$/, "") : w.replace(/s$/, "")));

// Where a company says what it does, when no title shares a word with the questions.
const LIKELY = /(^|[/-])(faqs?|features?|products?|platform|solutions?|services?|integrations?|support|how-it-works|security|about)([/-]|$)/i;

/** The pages of the company's site to read, the ones closest to the questions first. A word on every page counts for little. */
export function pagesFor(questions: string[], rows: PageRow[], own: Set<string>, max = MAX_PAGES): PageRow[] {
  const seen = new Set<string>();
  const pages = rows.flatMap((r) => {
    const key = normalizeUrl(r.url);
    if (!key || seen.has(key) || own.has(key)) return [];
    seen.add(key);
    let path = "";
    try { path = decodeURIComponent(new URL(r.url).pathname); } catch { return []; }
    return [{ r, path, words: new Set(wordsOf(`${r.title ?? ""} ${r.topic ?? ""} ${path.replace(/[-_/]/g, " ")}`)) }];
  });
  const asked = [...new Set(questions.flatMap(wordsOf))];
  const weight = new Map(asked.map((w) => [w, Math.log((pages.length + 1) / (pages.filter((p) => p.words.has(w)).length + 0.5))]));
  return pages
    .map((p, i) => ({ ...p, i, score: asked.reduce((n, w) => n + (p.words.has(w) ? Math.max(0.1, weight.get(w)!) : 0), 0) + (p.path === "/" || LIKELY.test(p.path) ? 0.5 : 0) }))
    .filter((p) => p.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, max)
    .map((p) => p.r);
}

/** How many of the questions' words a text uses: which documents to read first. */
export function wordsShared(questions: string, text: string): number {
  const has = new Set(wordsOf(text));
  return wordsOf(questions).filter((w) => has.has(w)).length;
}

/** How a page is named over a box: its site and path, as a person would say it. */
export function pageLabel(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${decodeURIComponent(u.pathname).replace(/\/$/, "")}`.slice(0, 120);
  } catch { return "your website"; }
}

export const ANSWER_SYSTEM =
  "A company's writer has questions, and you look for their answers in the company's own pages and documents. For each question, find the passage that answers it directly: " +
  "one to three sentences next to each other, or one line of a list, copied letter for letter from one source. " +
  "Leave a question out when no source answers it: a passage on the same subject that doesn't give the answer is not an answer, and neither is a slogan. " +
  "A question about something a person saw, did or thinks is answered only by a source that tells it. " +
  'Reply ONLY with JSON: {"answers":[{"question":1,"source":2,"passage":"copied words"}]} and {"answers":[]} when nothing answers any of them. ';

/** What the model found, kept only where the words are really in that source; one per question. Null when the reply can't be read. */
export function answersFrom(raw: string, questions: number, sources: Source[]): (FoundAnswer | null)[] | null {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return null;
  let list: unknown;
  try { list = (JSON.parse(m[0]) as { answers?: unknown }).answers; } catch { return null; }
  if (!Array.isArray(list)) return null;
  const out: (FoundAnswer | null)[] = Array.from({ length: questions }, () => null);
  for (const item of list as Array<{ question?: unknown; source?: unknown; passage?: unknown }>) {
    const i = Number(item?.question) - 1;
    const source = sources[Number(item?.source) - 1];
    if (!Number.isInteger(i) || i < 0 || i >= questions || !source || out[i]) continue;
    const a = String(item.passage ?? "").replace(/\s+/g, " ").trim().replace(/^["“]+|["”]+$/g, "").trim();
    if (a.length < 12 || a.length > PASSAGE_MAX || !plain(source.text).includes(plain(a))) continue;
    out[i] = { a: a.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|^#+\s*|^[*-]\s+/g, "").trim(), by: source.label, url: source.url };
  }
  return out;
}

/** Put what was found in the empty boxes; an answer already waiting is never touched. Null when no box took one. */
export function fillEmpty(raw: string | null, found: (FoundAnswer | null)[], at: string): string | null {
  let any = false;
  const out = readSuggested(raw, found.length).map((s, i): Suggested | null => {
    const f = found[i];
    if (s || !f) return s;
    any = true;
    return { a: f.a, by: f.by, at, found: true, ...(f.url ? { url: f.url } : {}) };
  });
  return any ? JSON.stringify(out) : null;
}

export function readLooked(raw: string | null | undefined): Looked | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<Looked> | null;
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
    return v && typeof v.at === "string" ? { at: v.at, pages: n(v.pages), docs: n(v.docs), unread: n(v.unread), asked: n(v.asked), found: n(v.found), problem: typeof v.problem === "string" ? v.problem : null } : null;
  } catch { return null; }
}

/** The newest look among an article's questions. */
export const newestLook = (raws: (string | null | undefined)[]): Looked | null =>
  raws.map(readLooked).reduce<Looked | null>((best, l) => (l && (!best || l.at > best.at) ? l : best), null);

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What the look did, in one line. */
export function lookedLine(l: Looked): string {
  if (l.problem) return l.problem;
  const read = [l.pages ? count(l.pages, "page") : "", l.docs ? count(l.docs, "document") : ""].filter(Boolean).join(" and ");
  const missed = l.unread ? ` ${count(l.unread, "page")} couldn't be read.` : "";
  if (!l.found) return `Read ${read}: none answers ${l.asked === 1 ? "the question" : "these questions"}. Someone has to.${missed}`;
  return `Read ${read}: found words for ${l.found} of ${count(l.asked, "question")}. Check each before you save.${missed}`;
}
