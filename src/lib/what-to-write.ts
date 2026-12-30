/**
 * Get found, part E (2026-12-20, the owner's "Approve part E"): what to write next, from the search-data provider.
 *
 *   - Keyword difficulty: how hard a phrase is to reach page one for, 0–100, from the provider. Shown on Keywords and
 *     counted in the idea scores, so a small site is steered to searches it can win. It is NOT "competition", which is
 *     the advertisers' index the provider already gives.
 *   - People also ask: the questions Google lists for a keyword, fetched one keyword at a time when a person asks,
 *     kept on the keyword, offered as ideas and given to the outline writer as questions an article can answer.
 *
 * Every lookup costs money at the provider, so lookups are counted per workspace per calendar month (UTC) and stop at
 * a cap an admin can change. A number the provider didn't give is null and shows as a dash — never a guess.
 *
 * Nothing here reads a database or the network. `npm run eval:what-to-write` checks it.
 */

// ── Keyword difficulty ────────────────────────────────────────────────────────

/** Bands for a 0–100 difficulty. Under 30 a young site can reach page one with a good article; 60 and over it rarely can. */
export const DIFFICULTY = { easyBelow: 30, hardFrom: 60 } as const;

export type DifficultyBand = "within-reach" | "takes-work" | "hard";

export function difficultyBand(d: number): DifficultyBand {
  if (d < DIFFICULTY.easyBelow) return "within-reach";
  if (d < DIFFICULTY.hardFrom) return "takes-work";
  return "hard";
}

export function difficultyLabel(d: number): { text: string; hue: "green" | "amber" | "rose" } {
  const b = difficultyBand(d);
  return b === "within-reach" ? { text: "within reach", hue: "green" } : b === "takes-work" ? { text: "takes work", hue: "amber" } : { text: "hard", hue: "rose" };
}

/** A provider's figure, kept only when it is a real 0–100 number. */
export function cleanDifficulty(v: unknown): number | null {
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n);
}

/**
 * What a keyword's difficulty adds to an idea's score, with the line the score's breakdown shows. Null when the
 * difficulty wasn't measured: an unmeasured keyword is neither rewarded nor punished.
 */
export function difficultyPoints(d: number | null | undefined, phrase: string): { pts: number; reason: string } | null {
  if (d == null) return null;
  const b = difficultyBand(d);
  if (b === "within-reach") return { pts: 10, reason: `+10 "${phrase}" is within reach (difficulty ${d} of 100)` };
  if (b === "takes-work") return { pts: 0, reason: `+0 "${phrase}" takes work to rank for (difficulty ${d} of 100)` };
  return { pts: -10, reason: `-10 "${phrase}" is hard to reach page one for (difficulty ${d} of 100)` };
}

// ── People also ask ───────────────────────────────────────────────────────────

export type AskedQuestion = { q: string; url: string | null };

/** At most this many questions are kept per keyword. */
export const MAX_QUESTIONS = 12;
/** Questions are fetched again for a keyword only after this many days: Google's list changes slowly, each fetch costs. */
export const QUESTIONS_FRESH_DAYS = 90;

const httpUrl = (u: unknown): string | null => {
  if (typeof u !== "string") return null;
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};

/** Trimmed, de-duplicated (case and punctuation aside), at most MAX_QUESTIONS, each at most 200 characters. */
export function cleanQuestions(raw: Array<{ q?: unknown; url?: unknown }>): AskedQuestion[] {
  const seen = new Set<string>();
  const out: AskedQuestion[] = [];
  for (const r of raw) {
    if (typeof r.q !== "string") continue;
    const q = r.q.replace(/\s+/g, " ").trim().slice(0, 200);
    const key = q.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (q.length < 8 || !key || seen.has(key)) continue;
    seen.add(key);
    out.push({ q, url: httpUrl(r.url) });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

export function parseQuestions(json: string | null | undefined): AskedQuestion[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? cleanQuestions(v) : [];
  } catch {
    return [];
  }
}

/** Fetch again only when never fetched, or the kept list is older than QUESTIONS_FRESH_DAYS. */
export function questionsDue(fetchedAt: Date | null | undefined, now: Date): boolean {
  return !fetchedAt || now.getTime() - fetchedAt.getTime() >= QUESTIONS_FRESH_DAYS * 86_400_000;
}

/** An idea's working title from a question: the question as asked, its first letter capitalised, a question mark kept. */
export function questionIdeaTitle(q: string): string {
  const t = q.replace(/\s+/g, " ").trim();
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 200);
}

/** The questions an outline is offered: the first six Google listed (its own order is roughly how often they're asked). */
export function questionsForOutline(questions: AskedQuestion[], max = 6): string[] {
  return questions.slice(0, max).map((x) => x.q);
}

// ── Reading DataForSEO's answers ──────────────────────────────────────────────
// Keywords Everywhere's API gives neither (checked 2026-12-20: its "People also search for" is phrases, not questions),
// and SerpApi gives the questions only (below). 20000 = ok, on the answer and on
// its one task; anything else is the vendor refusing, said in its own words.

type D4sAnswer = {
  status_code?: number;
  status_message?: string;
  tasks?: Array<{ status_code?: number; status_message?: string; result?: Array<Record<string, unknown>> | null }> | null;
};

function d4sResult(json: unknown): Record<string, unknown> | null {
  const a = (json ?? {}) as D4sAnswer;
  if (a.status_code != null && a.status_code !== 20000) throw new Error(`DataForSEO: ${a.status_message ?? `status ${a.status_code}`}`);
  const task = a.tasks?.[0];
  if (!task) throw new Error(`DataForSEO: ${a.status_message ?? "no task in the answer"}`);
  if (task.status_code !== 20000) throw new Error(`DataForSEO: ${task.status_message ?? `status ${task.status_code}`}`);
  return task.result?.[0] ?? null;
}

/** Labs bulk_keyword_difficulty: items[] {keyword, keyword_difficulty}, not in the order sent — keyed by phrase. */
export function readDifficultyAnswer(json: unknown): Map<string, number | null> {
  const out = new Map<string, number | null>();
  const items = d4sResult(json)?.items;
  if (!Array.isArray(items)) return out;
  for (const it of items as Array<Record<string, unknown>>) {
    const phrase = typeof it.keyword === "string" ? it.keyword.trim().toLowerCase() : "";
    if (phrase) out.set(phrase, cleanDifficulty(it.keyword_difficulty));
  }
  return out;
}

/**
 * SERP organic/live/advanced: the `people_also_ask` item's elements, the question in `title`, the first answer's
 * page in `expanded_element[].url` when one is given. No box on the page = no questions, not an error.
 */
export function readQuestionsAnswer(json: unknown): AskedQuestion[] {
  const items = d4sResult(json)?.items;
  if (!Array.isArray(items)) return [];
  const raw: Array<{ q?: unknown; url?: unknown }> = [];
  for (const it of items as Array<Record<string, unknown>>) {
    if (it.type !== "people_also_ask" || !Array.isArray(it.items)) continue;
    for (const el of it.items as Array<Record<string, unknown>>) {
      const expanded = Array.isArray(el.expanded_element) ? (el.expanded_element as Array<Record<string, unknown>>) : [];
      raw.push({ q: el.title, url: expanded.find((x) => typeof x.url === "string")?.url ?? null });
    }
  }
  return cleanQuestions(raw);
}

// ── Reading SerpApi's answer (2026-12-21, the owner's "Add SerpApi") ──────────
// Asked first wherever it has a key. It reads Google's results page, so it gives the questions and nothing else.

/**
 * engine=google: `related_questions[]` {question, link}. A refusal is its own `error` sentence. ⚠ `error` also comes
 * with a search that worked and found nothing (status "Success"): that is no questions, not a failure.
 */
export function readSerpApiQuestions(json: unknown, httpStatus: number): AskedQuestion[] {
  const a = (json && typeof json === "object" ? json : {}) as { error?: unknown; search_metadata?: { status?: unknown } | null; related_questions?: unknown };
  const said = typeof a.error === "string" && a.error.trim() ? a.error.trim().slice(0, 250) : null;
  const status = a.search_metadata?.status;
  if (httpStatus !== 200 || status !== "Success") {
    throw new Error(`SerpApi: ${said ?? (httpStatus !== 200 ? `status ${httpStatus}` : typeof status === "string" ? `the search ended as "${status.slice(0, 40)}"` : "an answer it doesn't document")}`);
  }
  if (!Array.isArray(a.related_questions)) return [];
  return cleanQuestions((a.related_questions as Array<Record<string, unknown> | null>).map((r) => ({ q: r?.question, url: r?.link })));
}

/** What one question lookup costs, for the button's hint. SerpApi bills a plan of searches, never a price per search. */
export function questionCostLine(vendor: "dataforseo" | "serpapi"): string {
  return vendor === "serpapi" ? "one search of the SerpApi plan" : "about a quarter of a cent";
}

// ── What it costs: lookups per month ──────────────────────────────────────────

/** The setting that counts this month's lookups, and the one that caps them. */
export const LOOKUPS_KEY = "search_data:lookups";
export const LOOKUP_CAP_KEY = "search_data:monthly_cap";

/**
 * Default caps per workspace per month. A question lookup is one search of Google's results page; a difficulty
 * lookup is one keyword. At DataForSEO's prices read on 2026-12-20 — a results page $0.002 plus at most $0.0006 for
 * the clicks that open more questions; difficulty $0.012 a call plus $0.00012 a keyword — both caps used in full come
 * to under 40 cents a month.
 */
export const DEFAULT_CAPS = { questions: 100, difficulty: 1000 } as const;

export type LookupKind = keyof typeof DEFAULT_CAPS;
export type LookupUsage = { month: string; questions: number; difficulty: number };
export type LookupCaps = { questions: number; difficulty: number };

export const monthOf = (now: Date): string => now.toISOString().slice(0, 7);

/** This month's counts; last month's numbers don't carry over. */
export function parseUsage(raw: string | null | undefined, now: Date): LookupUsage {
  const month = monthOf(now);
  try {
    const v = JSON.parse(raw ?? "null") as Partial<LookupUsage> | null;
    if (v && v.month === month) {
      return { month, questions: Math.max(0, Number(v.questions) || 0), difficulty: Math.max(0, Number(v.difficulty) || 0) };
    }
  } catch {
    /* a broken row counts as a fresh month */
  }
  return { month, questions: 0, difficulty: 0 };
}

/** An admin's caps, each a whole number 0–100,000; anything else falls back to the default. 0 turns that lookup off. */
export function parseCaps(raw: string | null | undefined): LookupCaps {
  let v: Partial<LookupCaps> = {};
  try {
    v = (JSON.parse(raw ?? "null") as Partial<LookupCaps> | null) ?? {};
  } catch {
    v = {};
  }
  const pick = (x: unknown, d: number) => {
    const n = typeof x === "number" ? x : NaN;
    return Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : d;
  };
  return { questions: pick(v.questions, DEFAULT_CAPS.questions), difficulty: pick(v.difficulty, DEFAULT_CAPS.difficulty) };
}

export function lookupsLeft(usage: LookupUsage, caps: LookupCaps, kind: LookupKind): number {
  return Math.max(0, caps[kind] - usage[kind]);
}

export function addLookups(usage: LookupUsage, kind: LookupKind, n: number): LookupUsage {
  return { ...usage, [kind]: usage[kind] + Math.max(0, n) };
}

/** The sentence a refused lookup shows. */
export function capReachedLine(kind: LookupKind, caps: LookupCaps): string {
  if (caps[kind] === 0) {
    return kind === "questions"
      ? "Looking up the questions people ask is turned off for this workspace (Settings → Keys, Search data)."
      : "Looking up keyword difficulty is turned off for this workspace (Settings → Keys, Search data).";
  }
  return kind === "questions"
    ? `This month's ${caps.questions} question lookups are used. They start again on the 1st; an admin can raise the cap under Settings → Keys, Search data.`
    : `This month's ${caps.difficulty.toLocaleString("en-US")} difficulty lookups are used. They start again on the 1st; an admin can raise the cap under Settings → Keys, Search data.`;
}
