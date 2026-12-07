// Help, as the page shows it (2026-12-07, the owner's "Build Help", from the "Help" mock-up): one search over
// every answer, the answers grouped by topic, one answer open beside the list, and the address saying which
// (/help?q=…&cat=…&a=…), so a link opens the same view and Back undoes a step. Pure, so the page, Ctrl+K
// (lib/global-search.ts) and scripts/help-search-eval.mts read the same rules; the answers themselves stay in
// lib/help.ts. The page owns no data.

/** The parts of a lib/help.ts category this reads. */
export type HelpTopic = {
  id: string;
  label: string;
  color: string;
  entries: Array<{ q: string; a: string; tags?: string[]; links?: Array<{ label: string; href: string }>; movedFrom?: string[] }>;
};

export type HelpAnswer = {
  /** Stable: the topic and the start of the question — the same as the old page's #faq-… anchors, so old links still open. */
  id: string;
  topic: string;
  q: string;
  a: string;
  tags: string[];
  links: Array<{ label: string; href: string }>;
  /** The ids it had under the topics it was filed under before (an entry's `movedFrom`), so links to its old place open it. */
  formerIds: string[];
};

/** What the address says. `cat` and `a` are null unless they name a real topic / answer. */
export type HelpParams = { q: string; cat: string | null; a: string | null };

/** What's new has its own tab beside Help, so it isn't one of the topics to browse. */
export const WHATS_NEW_TOPIC = "whats-new";
/** The longest search kept from an address. */
export const MAX_QUERY = 100;

/** The old page's anchor for an answer, kept as its id (links people saved still work). */
export function answerId(topicId: string, q: string): string {
  return `faq-${topicId}-${q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}`;
}

/** Every answer, in the order lib/help.ts lists them. Two questions that start the same get -2, -3… so each id opens one answer. */
export function answersOf(topics: HelpTopic[]): HelpAnswer[] {
  const seen = new Map<string, number>();
  return topics.flatMap((t) =>
    t.entries.map((e) => {
      const base = answerId(t.id, e.q);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return {
        id: n === 1 ? base : `${base}-${n}`,
        topic: t.id,
        q: e.q,
        a: e.a,
        tags: e.tags ?? [],
        links: e.links ?? [],
        formerIds: (e.movedFrom ?? []).map((from) => answerId(from, e.q)),
      };
    }),
  );
}

/**
 * Reads /help's address. `hash` is the old page's #faq-… link: it opens its answer when the address names none (an id
 * is letters, digits and hyphens, so a hash never needs decoding). An answer's id from before it moved topic opens it
 * too, as its id now — the page redirects such an address to the new one.
 * The search is kept as typed (cut to MAX_QUERY), so the box shows what the person typed.
 */
export function readHelpParams(
  raw: { q?: string | null; cat?: string | null; a?: string | null; hash?: string | null },
  topics: HelpTopic[],
  answers: HelpAnswer[],
): HelpParams {
  const q = typeof raw.q === "string" ? raw.q.slice(0, MAX_QUERY) : "";
  const cat = typeof raw.cat === "string" && topics.some((t) => t.id === raw.cat) ? raw.cat : null;
  const ids = new Set(answers.map((x) => x.id));
  const moved = new Map(answers.flatMap((x) => x.formerIds.map((f) => [f, x.id] as const)));
  const known = (id: string | null | undefined) => (typeof id !== "string" ? null : ids.has(id) ? id : moved.get(id) ?? null);
  const a = known(raw.a) ?? known(typeof raw.hash === "string" ? raw.hash.replace(/^#/, "") : null);
  return { q, cat, a };
}

/** The address for a view: only what differs from plain /help, always in the order q, cat, a. */
export function helpHref(p: HelpParams): string {
  const sp = new URLSearchParams();
  if (p.q.trim()) sp.set("q", p.q.trim());
  if (p.cat) sp.set("cat", p.cat);
  if (p.a) sp.set("a", p.a);
  const s = sp.toString();
  return s ? `/help?${s}` : "/help";
}

/** The link "Copy a link to it" copies, and Ctrl+K opens: that answer alone. */
export function answerHref(id: string): string {
  return helpHref({ q: "", cat: null, a: id });
}

/** The search's words: lower case, split on spaces, punctuation at either end dropped ("post?" finds "post"). */
export function wordsOf(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}

/**
 * A word without its ending, so "approve" finds "approval" and "approved", and "articles" finds "article". Kept
 * whole when what's left would be shorter than four letters ("mode", "news").
 */
export function stemOf(word: string): string {
  const s = word.replace(/(?:ing|ed|al|es|s|e)$/, "");
  return s.length >= 4 ? s : word;
}

/**
 * Every word appears somewhere in the question, the answer or the tags, in any order and with any ending: "approve a
 * post" finds "**Approval** … posts". Each word is looked for on its own, so the ** and ` marks can't hide one.
 */
export function matches(x: HelpAnswer, words: string[]): boolean {
  if (words.length === 0) return true;
  const hay = `${x.q} ${x.a} ${x.tags.join(" ")}`.toLowerCase();
  return words.every((w) => hay.includes(stemOf(w)));
}

/**
 * How well an answer fits the search, to order what was found: the search as a phrase in the question first, then
 * how many of its words the question has, then the tags. Words of one letter count for nothing ("a" is in everything)
 * except inside the phrase, so "a post" prefers "approve a post" to "post settings".
 */
export function fit(x: HelpAnswer, words: string[]): number {
  const real = words.filter((w) => w.length > 1);
  if (real.length === 0) return 0;
  const q = x.q.replace(/\*\*|`/g, "").toLowerCase();
  const tags = x.tags.join(" ").toLowerCase();
  const phrase = q.includes(words.join(" ")) ? 100 : 0;
  return phrase + real.filter((w) => q.includes(stemOf(w))).length * 10 + real.filter((w) => tags.includes(stemOf(w))).length;
}

/**
 * What's new's change notes go after every answer: a note's title names the feature it changed ("Approvals is a
 * Social posts tab"), so it fits a search as well as the answer that explains the feature, and would come first.
 * Help's search and Ctrl+K both sort with it.
 */
export function notesLast(a: { topic: string }, b: { topic: string }): number {
  return Number(a.topic === WHATS_NEW_TOPIC) - Number(b.topic === WHATS_NEW_TOPIC);
}

export type HelpView = {
  /** Every answer but What's new's change notes, for "N answers about Publisher". */
  total: number;
  /** No search and no topic picked: the topics are listed to browse. */
  browsing: boolean;
  /** The topics to browse (What's new has its own tab), each with how many answers it holds. */
  topics: Array<{ id: string; label: string; color: string; n: number }>;
  /** The answers found, by topic: the best fit first (fit), inside each topic and across them, What's new last. Empty while browsing. */
  groups: Array<{ id: string; label: string; color: string; answers: HelpAnswer[] }>;
  count: number;
  /** "1 answer" / "12 answers" — shown while searching. */
  countLine: string;
  /** Searched (or picked a topic) and found nothing. */
  noMatch: boolean;
  noMatchLine: string;
  /** The answer open beside the list — open whatever the list shows, so a search doesn't close what you're reading. */
  open: HelpAnswer | null;
};

export function helpView(p: HelpParams, topics: HelpTopic[], answers: HelpAnswer[]): HelpView {
  const words = wordsOf(p.q);
  const browsing = words.length === 0 && !p.cat;
  const found = browsing ? [] : answers.filter((x) => (!p.cat || x.topic === p.cat) && matches(x, words));
  // Best fit first, inside each topic and across them, What's new's notes after every answer (notesLast); equal fits
  // keep lib/help.ts's order (sort is stable).
  const score = new Map(found.map((x) => [x.id, fit(x, words)]));
  const by = (a: HelpAnswer, b: HelpAnswer) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0);
  const groups = topics
    .map((t) => ({ id: t.id, label: t.label, color: t.color, answers: found.filter((x) => x.topic === t.id).sort(by) }))
    .filter((g) => g.answers.length > 0)
    .sort((a, b) => notesLast(a.answers[0], b.answers[0]) || by(a.answers[0], b.answers[0]));
  const label = (id: string) => topics.find((t) => t.id === id)?.label ?? id;
  return {
    total: answers.filter((x) => x.topic !== WHATS_NEW_TOPIC).length,
    browsing,
    topics: topics
      .filter((t) => t.id !== WHATS_NEW_TOPIC)
      .map((t) => ({ id: t.id, label: t.label, color: t.color, n: answers.filter((x) => x.topic === t.id).length }))
      .filter((t) => t.n > 0),
    groups,
    count: found.length,
    countLine: found.length === 1 ? "1 answer" : `${found.length} answers`,
    noMatch: !browsing && found.length === 0,
    noMatchLine: words.length
      ? `No answer mentions “${p.q.trim()}”${p.cat ? ` in ${label(p.cat)}` : ""}.`
      : `${p.cat ? label(p.cat) : "This topic"} has no answers yet.`,
    open: p.a ? answers.find((x) => x.id === p.a) ?? null : null,
  };
}

/**
 * What Ask Elsie puts in her box — not sent; the person sends it. The open answer first (a question about what
 * they're reading), else the search as typed, else nothing (she just opens).
 */
export function askElsieText(p: HelpParams, open: HelpAnswer | null): string | null {
  if (open) return `About the help answer “${open.q}”: `;
  const q = p.q.trim();
  return q ? q : null;
}
