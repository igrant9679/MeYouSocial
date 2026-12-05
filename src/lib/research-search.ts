/**
 * Research's search screen (`/research`, 2026-12-05, the "Research search"
 * mock-up): what a view is, in the address, and the arithmetic of the list.
 * Pure — no database, no request — so the page and the check script
 * (scripts/research-search-eval.mts) read the same rules.
 *
 * The screen owns no data. It searches what Publisher already holds for the
 * workspace: videos Intel indexed, the sources saved in a channel's research
 * library, and bookmarks. ⚠ It never searches YouTube or the web when a person
 * types — don't word it as if it did.
 */

export const RESEARCH_PATH = "/research";

/** The id of the selected-result pane the list's rows open. Here, not in the client component: a server page can't read a client module's constant. */
export const SELECTED_PANE = "research-selected";

/** Where a result can come from. A video is `tracked` or `indexed`, and `marked` as well when bookmarked. */
export const SCOPES = ["tracked", "indexed", "saved", "marked"] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABEL: Record<Scope, string> = {
  tracked: "Channels you track",
  indexed: "Other indexed channels",
  saved: "Saved sources",
  marked: "Your bookmarks",
};

export const SCOPE_TITLE: Record<Scope, string> = {
  tracked: "Videos Intel indexed from channels on a Competitors list",
  indexed: "Videos Intel indexed from channels nobody tracks yet",
  saved: "Pages, threads, files and reports saved in a channel's research library",
  marked: "Videos you bookmarked",
};

/** `in` when every place is off. An absent `in` means every place is on. */
export const NO_SCOPES = "none";

const isScope = (s: string): s is Scope => (SCOPES as readonly string[]).includes(s);

/**
 * The places that are on, in the fixed order, limited to those this workspace
 * has (`offered`). Absent, or nothing recognisable, is all of them — a broken
 * link should show results, not an empty list.
 */
export function parseScopes(raw: string | null | undefined, offered: readonly Scope[] = SCOPES): Scope[] {
  if (raw === NO_SCOPES) return [];
  const named = (raw ?? "").split(",").map((s) => s.trim()).filter(isScope);
  const on = offered.filter((s) => named.includes(s));
  return on.length ? on : [...offered];
}

/** The `in` value for a set of places: null (left out of the address) when all are on. */
export function scopesParam(on: readonly Scope[], offered: readonly Scope[] = SCOPES): string | null {
  const kept = offered.filter((s) => on.includes(s));
  if (kept.length === offered.length) return null;
  return kept.length ? kept.join(",") : NO_SCOPES;
}

export function toggleScope(on: readonly Scope[], s: Scope): Scope[] {
  return on.includes(s) ? on.filter((x) => x !== s) : [...on, s];
}

export const SORTS = ["outlier", "views", "newest"] as const;
export type Sort = (typeof SORTS)[number];
export const isSort = (s: string | null | undefined): s is Sort => !!s && (SORTS as readonly string[]).includes(s);

export type VideoFormat = "long" | "short";
export const isVideoFormat = (s: string | null | undefined): s is VideoFormat => s === "long" || s === "short";

/** A result's key: `v:<IntelVideo id>` or `s:<ResearchSource id>`. */
export const isResultKey = (k: string | null | undefined): k is string => !!k && /^[vs]:[A-Za-z0-9_-]{1,64}$/.test(k);

/** How many results a list shows at first, and how many "Show more" adds. */
export const PAGE = 40;
export const MAX_SHOWN = 400;
export function parseShown(raw: string | null | undefined): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= PAGE) return PAGE;
  return Math.min(n, MAX_SHOWN);
}

/** What a view is made of, in the address. */
export const VIEW_KEYS = ["q", "in", "format", "sort", "topic", "subsMin", "subsMax", "n", "at"] as const;
export type ViewKey = (typeof VIEW_KEYS)[number];
export type ResearchView = Partial<Record<ViewKey, string | null | undefined>>;

/** This view's address with some of it changed; null or "" removes a part. */
export function researchHref(view: ResearchView, over: ResearchView = {}): string {
  const q = new URLSearchParams();
  for (const k of VIEW_KEYS) {
    const v = k in over ? over[k] : view[k];
    if (v) q.set(k, v);
  }
  const s = q.toString();
  return s ? `${RESEARCH_PATH}?${s}` : RESEARCH_PATH;
}

/**
 * A form's `back` when — and only when — it is this screen's own address, with
 * a message put on it; null for anything else, so an action that takes `back`
 * keeps its own destination by default. One path: no other site, no other
 * page, no path tricks. (The same rule as lib/ideas-review.ts `reviewReturn`.)
 */
export function researchReturn(raw: unknown, kind: "ok" | "err", msg: string): string | null {
  if (typeof raw !== "string" || !(raw === RESEARCH_PATH || raw.startsWith(`${RESEARCH_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://research.local"); } catch { return null; }
  if (u.origin !== "http://research.local" || u.pathname !== RESEARCH_PATH) return null;
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  u.searchParams.set(kind, msg.slice(0, 300));
  return u.pathname + u.search;
}

/** What the list needs to know about a result to place and count it. */
export type Listed = {
  key: string;
  scopes: Scope[];
  /** Measured outlier ratio; null = not scored, or not a video. */
  outlier: number | null;
  /** Null = not read, or not a video. */
  views: number | null;
  /** When it was published (a video) or saved (a source), ms; 0 when unknown. */
  at: number;
  /** A video's format; null for a saved source. */
  format: VideoFormat | null;
  /** The Topic its title matches by keyword; null = none. */
  topicId: string | null;
};

export const inScopes = (r: Pick<Listed, "scopes">, on: readonly Scope[]) => r.scopes.some((s) => on.includes(s));

/** How many results each place holds — counted before the places narrow the list, so a chip says what turning it on brings. */
export function scopeCounts(rows: readonly Pick<Listed, "scopes">[]): Record<Scope, number> {
  const out: Record<Scope, number> = { tracked: 0, indexed: 0, saved: 0, marked: 0 };
  for (const r of rows) for (const s of r.scopes) out[s]++;
  return out;
}

/** The format select narrows videos only: a saved page has no format, so it stays. */
export const matchesFormat = (r: Pick<Listed, "format">, format: VideoFormat | null) => !format || r.format == null || r.format === format;

/** `topic` is a Topic's id, or "none" for results no Topic matches. */
export const matchesTopic = (r: Pick<Listed, "topicId">, topic: string | null | undefined) =>
  !topic ? true : topic === "none" ? r.topicId == null : r.topicId === topic;

/**
 * The list's order. A figure nobody measured sorts last, never as a zero:
 * an unscored video and a saved page come after every scored one, newest first
 * among themselves.
 */
export function sortResults<T extends Pick<Listed, "outlier" | "views" | "at" | "key">>(rows: readonly T[], sort: Sort): T[] {
  const num = (a: number | null, b: number | null) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : b - a);
  const tie = (a: T, b: T) => b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const by: Record<Sort, (a: T, b: T) => number> = {
    outlier: (a, b) => num(a.outlier, b.outlier) || tie(a, b),
    views: (a, b) => num(a.views, b.views) || tie(a, b),
    newest: (a, b) => tie(a, b),
  };
  return [...rows].sort(by[sort]);
}

/** The selected result: the one the address names while it is in the list, else the first. */
export function pickCurrent(keys: readonly string[], at: string | null | undefined): string | null {
  if (isResultKey(at) && keys.includes(at)) return at;
  return keys[0] ?? null;
}

/** A whole number of subscribers from a filter box; null when blank or not a number. */
export function parseSubs(raw: string | null | undefined): number | null {
  const s = (raw ?? "").trim().toLowerCase().replace(/,/g, "");
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]) * (m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

// Words that carry no signal in a query — the same list Intel's search drops.
const STOPWORDS = new Set(["a", "an", "and", "for", "in", "of", "on", "or", "the", "to", "with"]);

/** A query's match words: any of them matches, case ignored (Intel's rule, lib/intel.ts). */
export function queryWords(q: string | null | undefined): string[] {
  return (q ?? "")
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 1 && !STOPWORDS.has(t.toLowerCase()))
    .slice(0, 10);
}
