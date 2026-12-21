/**
 * Research's and Ideas' remaining tabs, one screen each (2026-12-11, the owner's "start with 1. Research and Ideas
 * remaining tabs … all the way through without needing intervention from me"): Intel, Bookmarks, Topics, Keywords
 * and Experts. Pure — the pages read rows and draw; every decision a page makes about what to show, which button is
 * the filled one and where an action comes back to is here, so `npm run eval:research-tabs` can check it (and
 * `RESEARCH_TABS_MODULE` points the eval at a mutant).
 *
 * ⚠ A redesign moves functions, it never adds or removes one: each `…Parts` / `…Menu` below is the old page's controls
 * under the old page's conditions.
 */

const CUID = /^c[a-z0-9]{20,32}$/;
const clean = (v: string | undefined, max: number): string => (v ?? "").trim().slice(0, max);
const num = (v: string | undefined): number | undefined => {
  if (v == null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : undefined;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The shared "opened row" rule: the id asked for when it is on the list, else none. */
export function pickOpen<T extends { id: string }>(rows: T[], open: string | null): T | null {
  if (!open) return null;
  return rows.find((r) => r.id === open) ?? null;
}

/** As pickOpen, but a list with nothing asked for opens its first row (Bookmarks: the item is the whole point). */
export function openOrFirst<T extends { id: string }>(rows: T[], open: string | null): T | null {
  return pickOpen(rows, open) ?? rows[0] ?? null;
}

/** A message on a return address that may already carry a query. */
export function withMessage(path: string, kind: "ok" | "err", msg: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`;
}

// ─── Intel ──────────────────────────────────────────────────────────────────

export type IntelFormat = "" | "short" | "long";
export type IntelShow = "videos" | "channels";
export type IntelState = { q: string; subsMin?: number; subsMax?: number; format: IntelFormat; language: string; show: IntelShow | null };

export function readIntelState(sp: { q?: string; subsMin?: string; subsMax?: string; format?: string; language?: string; show?: string }): IntelState {
  return {
    q: clean(sp.q, 200),
    subsMin: num(sp.subsMin),
    subsMax: num(sp.subsMax),
    format: sp.format === "short" || sp.format === "long" ? sp.format : "",
    language: clean(sp.language, 12),
    show: sp.show === "videos" || sp.show === "channels" ? sp.show : null,
  };
}

export function intelHref(s: Partial<IntelState>): string {
  const q = new URLSearchParams();
  if (s.q) q.set("q", s.q);
  if (s.subsMin != null) q.set("subsMin", String(s.subsMin));
  if (s.subsMax != null) q.set("subsMax", String(s.subsMax));
  if (s.format) q.set("format", s.format);
  if (s.language) q.set("language", s.language);
  if (s.show) q.set("show", s.show);
  const qs = q.toString();
  return qs ? `/intel?${qs}` : "/intel";
}

/** The filters fold away unless one of them is set. */
export function intelFiltersOpen(s: IntelState): boolean {
  return s.subsMin != null || s.subsMax != null || s.format !== "" || s.language !== "";
}

/**
 * A search's list: the one asked for; else channels when the query names them ("channels about…" — the old page showed
 * its Channels section first and even empty); else videos when there are any, else channels when there are any.
 */
export function intelShow(asked: IntelShow | null, videos: number, channels: number, biasChannels = false): IntelShow {
  if (asked) return asked;
  if (biasChannels) return "channels";
  if (videos > 0) return "videos";
  if (channels > 0) return "channels";
  return "videos";
}

/** What an empty search offers — Intel searches the workspace's own index, so a miss offers to pull from YouTube. */
export function intelOffer(q: string, hits: number): "handle" | "search" | null {
  if (hits > 0) return null;
  const t = q.trim();
  if (!t) return null;
  return t.startsWith("@") ? "handle" : "search";
}

export function intelSentence(channels: number, videos: number): string {
  return channels > 0
    ? `${plural(channels, "channel")} and ${plural(videos, "video")} indexed in this workspace. Outliers, upload cadence, filters.`
    : "Nothing indexed yet — search a keyword or @handle to pull channels in from YouTube.";
}

// ─── Bookmarks ──────────────────────────────────────────────────────────────

export const BOOKMARK_CHIPS = [["all", "All"], ["videos", "Videos"], ["channels", "Channels"]] as const;
export type BookmarkChip = (typeof BOOKMARK_CHIPS)[number][0];

export function readBookmarksState(sp: { only?: string; open?: string }): { only: BookmarkChip; open: string | null } {
  const only = BOOKMARK_CHIPS.some(([k]) => k === sp.only) ? (sp.only as BookmarkChip) : "all";
  return { only, open: sp.open && CUID.test(sp.open) ? sp.open : null };
}

export function bookmarksHref(v: { only?: BookmarkChip; open?: string | null }): string {
  const q = new URLSearchParams();
  if (v.only && v.only !== "all") q.set("only", v.only);
  if (v.open) q.set("open", v.open);
  const qs = q.toString();
  return qs ? `/intel/bookmarks?${qs}` : "/intel/bookmarks";
}

export function bookmarkCounts(kinds: Array<"video" | "channel">): Record<BookmarkChip, number> {
  const videos = kinds.filter((k) => k === "video").length;
  return { all: kinds.length, videos, channels: kinds.length - videos };
}

export function bookmarkShown(kind: "video" | "channel", only: BookmarkChip): boolean {
  return only === "all" || (only === "videos" ? kind === "video" : kind === "channel");
}

/** The opened bookmark's controls — the old row's: a video makes an idea (editors), a channel keeps tags and notes; anyone may remove. */
export function bookmarkParts(kind: "video" | "channel", editor: boolean): Array<"idea" | "notes" | "remove" | "open"> {
  const out: Array<"idea" | "notes" | "remove" | "open"> = ["open"];
  if (kind === "video" && editor) out.push("idea");
  if (kind === "channel") out.push("notes");
  out.push("remove");
  return out;
}

// ─── Topics ─────────────────────────────────────────────────────────────────

export const TOPIC_CHIPS = [["active", "Active"], ["suggested", "Suggested"], ["archived", "Archived"]] as const;
export type TopicChip = (typeof TOPIC_CHIPS)[number][0];
export const TOPICS_PATH = "/ideas/topics";

export function readTopicsState(sp: { only?: string; open?: string; add?: string }): { only: TopicChip; open: string | null; add: boolean } {
  const only = TOPIC_CHIPS.some(([k]) => k === sp.only) ? (sp.only as TopicChip) : "active";
  return { only, open: sp.open && CUID.test(sp.open) ? sp.open : null, add: sp.add === "1" };
}

export function topicsHref(v: { only?: TopicChip; open?: string | null; add?: boolean }): string {
  const q = new URLSearchParams();
  if (v.only && v.only !== "active") q.set("only", v.only);
  if (v.open) q.set("open", v.open);
  if (v.add) q.set("add", "1");
  const qs = q.toString();
  return qs ? `${TOPICS_PATH}?${qs}` : TOPICS_PATH;
}

/** Where a Topic form on the Topics tab comes back to: the same chip and Topic, nothing else; not this tab → null. */
export function topicsReturn(raw: string): string | null {
  const [path, query = ""] = raw.split("?");
  if (path !== TOPICS_PATH) return null;
  const sp = Object.fromEntries(new URLSearchParams(query));
  const s = readTopicsState(sp);
  return topicsHref({ only: s.only, open: s.open });
}

/** Which chips a person sees: Suggested is an editor's (only editors could add one). */
export function topicChips(editor: boolean): TopicChip[] {
  return TOPIC_CHIPS.map(([k]) => k).filter((k) => k !== "suggested" || editor);
}

/** The add form shows when asked for, or by itself when there is no Topic yet — editors only. */
export function topicAddOpen(editor: boolean, add: boolean, topics: number): boolean {
  return editor && (add || topics === 0);
}

/** The opened Topic's controls: the old row's, under its conditions. */
export function topicParts(v: { editor: boolean; admin: boolean; archived: boolean; others: number }): Array<"discover" | "edit" | "archive" | "merge" | "delete" | "page"> {
  const out: Array<"discover" | "edit" | "archive" | "merge" | "delete" | "page"> = ["page"];
  if (v.editor && !v.archived) out.push("discover");
  if (v.editor) out.push("edit", "archive");
  if (v.admin && v.others > 0) out.push("merge");
  if (v.admin) out.push("delete");
  return out;
}

export function topicsSentence(active: number, quiet: number): string {
  if (active === 0) return "The themes this company publishes about. Everything hangs off them — add one and discovery, the board and Measure all have somewhere to aim.";
  if (quiet > 0) return `${active} active Topic${active === 1 ? "" : "s"}; ${quiet} ${quiet === 1 ? "has" : "have"} no ideas yet — Discover fills ${quiet === 1 ? "it" : "them"}.`;
  return `${active} active Topic${active === 1 ? "" : "s"}, each with ideas in the pipeline.`;
}

// ─── Keywords ───────────────────────────────────────────────────────────────

export const KEYWORD_CHIPS = [["all", "All"], ["unclassified", "Not classified"], ["paused", "Paused"]] as const;
export type KeywordChip = (typeof KEYWORD_CHIPS)[number][0];
export const KEYWORDS_PATH = "/blog/keywords";
export type KeywordsState = { q: string; only: KeywordChip; edit: string | null; all: string | null; add: boolean };

export function readKeywordsState(sp: { q?: string; only?: string; edit?: string; all?: string; add?: string }): KeywordsState {
  return {
    q: clean(sp.q, 100),
    only: KEYWORD_CHIPS.some(([k]) => k === sp.only) ? (sp.only as KeywordChip) : "all",
    edit: sp.edit && CUID.test(sp.edit) ? sp.edit : null,
    all: sp.all ? sp.all.slice(0, 120) : null,
    add: sp.add === "1",
  };
}

export function keywordsHref(v: Partial<KeywordsState>, hash?: string): string {
  const q = new URLSearchParams();
  if (v.q) q.set("q", v.q);
  if (v.only && v.only !== "all") q.set("only", v.only);
  if (v.all) q.set("all", v.all);
  if (v.edit) q.set("edit", v.edit);
  if (v.add) q.set("add", "1");
  const qs = q.toString();
  return `${KEYWORDS_PATH}${qs ? `?${qs}` : ""}${hash ? `#${hash}` : ""}`;
}

/** Where a keyword action comes back to: the same search, chip and opened cluster — never an open editor; else the bare page. */
export function keywordsReturn(raw: string | null | undefined): string {
  const [path, query = ""] = String(raw ?? "").split("#")[0].split("?");
  if (path !== KEYWORDS_PATH) return KEYWORDS_PATH;
  const s = readKeywordsState(Object.fromEntries(new URLSearchParams(query)));
  return keywordsHref({ q: s.q, only: s.only, all: s.all });
}

/**
 * An action pressed ON a keyword comes back to that row, so its message must be drawn there: the head of the page can be
 * thousands of pixels up (found on production, 2026-12-21). `at` names the row, `asked` unfolds its questions. Both are
 * read once, off this landing: `keywordsHref` and `keywordsReturn` never carry them on.
 */
export function keywordRowDone(back: string | null | undefined, kind: "ok" | "err", msg: string, id: string, asked = false): string {
  return `${withMessage(keywordsReturn(back), kind, msg)}&at=${encodeURIComponent(id)}${asked ? "&asked=1" : ""}#kw-${id}`;
}

/** The drawn row the message belongs on, or null: the message then shows at the head of the page. */
export function keywordMessageRow(at: string | null | undefined, drawn: Iterable<string>): string | null {
  if (!at) return null;
  for (const id of drawn) if (id === at) return id;
  return null;
}

export function keywordMatches(k: { phrase: string; intent: string | null; cluster: string | null; status: string }, v: { q: string; only: KeywordChip }): boolean {
  if (v.q && !k.phrase.toLowerCase().includes(v.q.toLowerCase())) return false;
  if (v.only === "unclassified") return !k.intent || !k.cluster;
  if (v.only === "paused") return k.status === "paused";
  return true;
}

/** The head's ONE filled button — the old page's single next step: Discover on an empty list, Classify when none is classified, else Add. */
export function keywordsPrimary(v: { editor: boolean; total: number; unclassified: number }): "discover" | "classify" | "add" | null {
  if (!v.editor) return null;
  if (v.total === 0) return "discover";
  if (v.unclassified === v.total) return "classify";
  return "add";
}

/** More ▾ — the rest of the old toolbar, under its conditions; the filled button is never repeated. */
export function keywordsMenu(v: { editor: boolean; provider: boolean; total: number; unclassified: number }): Array<"discover" | "classify" | "refresh" | "export" | "import"> {
  const primary = keywordsPrimary(v);
  const out: Array<"discover" | "classify" | "refresh" | "export" | "import"> = [];
  if (v.editor && primary !== "discover") out.push("discover");
  if (v.editor && v.unclassified > 0 && primary !== "classify") out.push("classify");
  if (v.editor && v.provider && v.total > 0) out.push("refresh");
  out.push("export");
  if (v.editor) out.push("import");
  return out;
}

/** The add row shows when asked for (`add=1`, the head's Add a keyword) — editors only. */
export function keywordAddOpen(editor: boolean, add: boolean): boolean {
  return editor && add;
}

export function keywordsSentence(total: number, clusters: number, unclassified: number): string {
  if (total === 0) return "Keywords decide which ideas get written first.";
  const c = clusters > 0 ? ` in ${plural(clusters, "cluster")}` : "";
  return `${plural(total, "keyword")}${c}${unclassified > 0 ? `; ${unclassified} not classified yet` : ""}.`;
}

// ─── Experts ────────────────────────────────────────────────────────────────

export const EXPERT_CHIPS = [["experts", "Experts"], ["personas", "Audience personas"]] as const;
export type ExpertChip = (typeof EXPERT_CHIPS)[number][0];

export function readExpertsState(sp: { only?: string; add?: string }): { only: ExpertChip; add: boolean } {
  return { only: sp.only === "personas" ? "personas" : "experts", add: sp.add === "1" };
}

export function expertsHref(v: { only?: ExpertChip; add?: boolean }): string {
  const q = new URLSearchParams();
  if (v.only === "personas") q.set("only", "personas");
  if (v.add) q.set("add", "1");
  const qs = q.toString();
  return qs ? `/blog/experts?${qs}` : "/blog/experts";
}

/** The add form shows when asked for, or by itself when there is nobody yet — editors only. */
export function expertAddOpen(editor: boolean, add: boolean, profiles: number): boolean {
  return editor && (add || profiles === 0);
}

/** An expert's answers: all in green, some amber, none rose — the old chip. */
export function answeredHue(answered: number, total: number): "green" | "amber" | "rose" {
  return answered === total ? "green" : answered > 0 ? "amber" : "rose";
}

export function expertsSentence(experts: number, personas: number): string {
  if (experts === 0 && personas === 0) return "Real people whose knowledge drafts speak in, and the audiences the content is for.";
  // "no" for a zero, and the clause reads on its own (it was "11 experts drafts can speak as; 0 audience personas").
  const n = (k: number, word: string) => (k === 0 ? `no ${word}s` : plural(k, word));
  return `${n(experts, "expert")} a draft can speak as, and ${n(personas, "audience persona")} (they describe readers and never speak).`;
}
