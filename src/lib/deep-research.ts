/**
 * A channel's Deep research page (`/channels/[id]/research`, 2026-12-05, the
 * "Deep research" mock-up; the owner's "proceed on all the way thru"): the
 * report is the page, what it was given sits in a folding column beside it.
 *
 * Pure on purpose: no database and no server import, so
 * scripts/deep-research-eval.mts can pin it, the page stays a loader plus
 * markup, and the "Make N ideas" count on the page comes from the same
 * functions the action makes the ideas with.
 *
 * ⚠ A report's text and its sources are OUTSIDE text. Nothing here turns them
 * into markup that runs: `linkCitations` only wraps a bare "[3]" in a link to a
 * row on this same page, and only for a number the report was stored with.
 * ⚠ Nothing here invents a figure. A report saved without its sources says so;
 * a citation whose number can't be vouched for stays plain text.
 */
import type { ReportAngle } from "@/lib/report-angles";

export const deepResearchPath = (channelId: string) => `/channels/${channelId}/research`;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const isSourceId = (s: unknown): s is string => typeof s === "string" && ID.test(s);

/** The longest question the address carries back to the box (a refused run, "Ask again"). */
export const QUESTION_IN_ADDRESS = 300;

/** The one fold the address can hold open: where a link is added. */
export const SAVED_FOLD = "saved";

/**
 * The view is the address: which item is open, a question waiting in the box,
 * and the Saved links fold held open (a refused link comes back to the field
 * it was typed in, not to a closed fold).
 */
export function deepResearchHref(channelId: string, view: { focus?: string | null; q?: string | null; open?: typeof SAVED_FOLD | null } = {}, hash?: string): string {
  const p = new URLSearchParams();
  if (isSourceId(view.focus)) p.set("focus", view.focus);
  const q = (view.q ?? "").trim();
  if (q && q.length <= QUESTION_IN_ADDRESS) p.set("q", q);
  if (view.open === SAVED_FOLD) p.set("open", SAVED_FOLD);
  const qs = p.toString();
  return deepResearchPath(channelId) + (qs ? `?${qs}` : "") + (hash ? `#${hash}` : "");
}

/** A question read back from the address: plain text for the box, or nothing. */
export function questionFromAddress(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const q = raw.trim();
  return q.length <= QUESTION_IN_ADDRESS ? q : "";
}

// ── What the library holds ───────────────────────────────────────────────────

export const REPORT_KIND = "ai_research";
export const FILE_KINDS = ["pdf", "word", "text", "image"] as const;
export const isFileKind = (kind: string) => (FILE_KINDS as readonly string[]).includes(kind);

const KIND_LABEL: Record<string, string> = {
  ai_research: "Report", web: "Page", youtube: "YouTube", reddit: "Reddit", github: "GitHub", social: "Social post",
  pdf: "PDF", word: "Word", text: "Text", image: "Image",
};
/** A stored kind in words; one the app doesn't know is shown as stored, never renamed. */
export const kindLabel = (kind: string) => KIND_LABEL[kind] ?? kind;

export type LibraryRow = { id: string; kind: string; createdAt: number; starred: boolean };

/** What opens when the address names nothing: the newest report, else the first item. */
export function defaultFocus<T extends LibraryRow>(rows: readonly T[]): string | null {
  let newest: T | null = null;
  for (const r of rows) if (r.kind === REPORT_KIND && (!newest || r.createdAt > newest.createdAt)) newest = r;
  return newest?.id ?? rows[0]?.id ?? null;
}

/**
 * The other reports, and what to call them. "Earlier" only when every one of
 * them IS earlier than the open report; with a link or a file open they are
 * simply the reports.
 */
export function otherReports<T extends LibraryRow>(rows: readonly T[], open: LibraryRow | null): { label: "Earlier reports" | "Other reports" | "Reports"; reports: T[] } {
  const reports = rows.filter((r) => r.kind === REPORT_KIND && r.id !== open?.id);
  if (!open || open.kind !== REPORT_KIND) return { label: "Reports", reports };
  return { label: reports.every((r) => r.createdAt <= open.createdAt) ? "Earlier reports" : "Other reports", reports };
}

// ── What a report was given ──────────────────────────────────────────────────

export type GivenSource = {
  /** The number the report cites it by, when the report was stored with one. */
  n: number | null;
  title: string;
  url: string;
  /** The host, without "www.". */
  site: string;
  /** Reddit, or a social platform's name; null for a plain web result. */
  from: string | null;
  /** Read as a whole page, not a search excerpt. */
  read: boolean;
};

/** How many rows of the column show before "Show all". */
export const SOURCES_SHOWN = 7;

export function siteOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./i, ""); } catch { return ""; }
}

const isCiteNumber = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 999;

/**
 * The stored list (`ResearchSource.webSources`, already parsed), http(s) links
 * only. `numbered` is true only when EVERY entry carries its own number and no
 * two share one: reports saved before 2026-12-05 stored the list without
 * numbers, and a position is not a citation number when a result was dropped
 * on the way in. Unnumbered, the rows count 1, 2, 3 as they always did and no
 * "[n]" in the text is linked.
 */
export function parseGiven(raw: unknown): { sources: GivenSource[]; numbered: boolean } {
  const list = Array.isArray(raw) ? raw : [];
  const sources: GivenSource[] = [];
  for (const w of list) {
    if (!w || typeof w !== "object") continue;
    const o = w as Record<string, unknown>;
    if (typeof o.url !== "string" || !/^https?:\/\//i.test(o.url)) continue;
    const title = typeof o.title === "string" && o.title.trim() ? o.title.trim() : o.url;
    const from = o.source === "reddit" ? "Reddit"
      : o.source === "social" ? (typeof o.platform === "string" && o.platform.trim() ? o.platform.trim().slice(0, 40) : "Social")
      : null;
    sources.push({ n: isCiteNumber(o.n) ? o.n : null, title, url: o.url, site: siteOf(o.url), from, read: o.read === true });
  }
  const numbers = sources.map((s) => s.n);
  const numbered = sources.length > 0 && numbers.every((n) => n !== null) && new Set(numbers).size === numbers.length;
  if (!numbered) for (const s of sources) s.n = null;
  else sources.sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
  return { sources, numbered };
}

/** "14 sources given · 4 read in full" — counts of the stored list, nothing else. */
export function givenSummary(sources: readonly GivenSource[]): string {
  if (!sources.length) return "no sources recorded";
  const read = sources.filter((s) => s.read).length;
  return `${sources.length} source${sources.length === 1 ? "" : "s"} given${read ? ` · ${read} read in full` : ""}`;
}

/** The id of a source's row in the column: what a "[3]" in the text links to. */
export const GIVEN_ANCHOR = "given-";
export const givenAnchor = (n: number) => `${GIVEN_ANCHOR}${n}`;

/** The numbers a "[n]" may link to: none unless the report was stored numbered. */
export function citable(given: { sources: readonly GivenSource[]; numbered: boolean }): Set<number> {
  return new Set(given.numbered ? given.sources.map((s) => s.n).filter((n): n is number => n !== null) : []);
}

// One citation group — "[3]" or "[3, 7]" — or a run of them, "[3][7]". Not a
// markdown link ("[3](…)"), a reference ("[text][3]", "[3]: …"), an image or an
// escaped bracket.
const CITES = /(?<![\]\\!])((?:\[\d{1,3}(?:\s*,\s*\d{1,3})*\])+)(?![(:[])/g;
const FENCE = /^\s{0,3}(```|~~~)/;

/**
 * The report's markdown with each citation it can vouch for turned into a link
 * to that source's row. A number outside `ok` stays as written; code is left
 * alone. With nothing citable the text comes back untouched.
 */
export function linkCitations(markdown: string, ok: ReadonlySet<number>): string {
  if (!markdown || ok.size === 0) return markdown;
  let fenced = false;
  return markdown.split("\n").map((line) => {
    if (FENCE.test(line)) { fenced = !fenced; return line; }
    if (fenced) return line;
    // Odd pieces are inside `code spans`.
    return line.split("`").map((piece, i) => i % 2 ? piece : piece.replace(CITES, (run: string) =>
      run.replace(/\[([\d\s,]+)\]/g, (group: string, inner: string) => {
        const nums = inner.split(",").map((x) => Number(x.trim()));
        if (!nums.some((n) => ok.has(n))) return group;
        if (nums.length === 1) return `[\\[${nums[0]}\\]](#${givenAnchor(nums[0])})`;
        return "\\[" + nums.map((n) => (ok.has(n) ? `[${n}](#${givenAnchor(n)})` : String(n))).join(", ") + "\\]";
      }),
    )).join("`");
  }).join("\n");
}

// ── The ideas a report suggests ──────────────────────────────────────────────

export type Suggested = ReportAngle & {
  /** Its place in the report's own list: what a ticked box sends. */
  index: number;
  /** The channel already has an idea with this title. */
  taken: boolean;
};

const titleKey = (t: string) => t.trim().toLowerCase();

/**
 * The report's angles against the channel's ideas. A title the report lists
 * twice is offered once. `index` stays the angle's place in the report, so the
 * browser sends a number and never a title.
 */
export function suggest(angles: readonly ReportAngle[], existingTitles: Iterable<string>): Suggested[] {
  const have = new Set<string>();
  for (const t of existingTitles) have.add(titleKey(t));
  const seen = new Set<string>();
  const out: Suggested[] = [];
  angles.forEach((a, index) => {
    const key = titleKey(a.title);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ ...a, index, taken: have.has(key) });
  });
  return out;
}

/**
 * Which suggestions a form asked for. `picks` is every ticked value as sent, or
 * null for a form that carried no boxes at all (then: every one not yet an
 * idea). Anything that isn't a suggestion's own index is ignored.
 */
export function pickSuggested(suggested: readonly Suggested[], picks: readonly unknown[] | null): { make: Suggested[]; already: number } {
  const asked = picks === null
    ? [...suggested]
    : suggested.filter((s) => picks.some((p) => typeof p === "string" && /^\d{1,3}$/.test(p) && Number(p) === s.index));
  return { make: asked.filter((s) => !s.taken), already: asked.filter((s) => s.taken).length };
}

/** What the page says after the button: a sentence, and whether it is a refusal. */
export function madeLine(made: number, already: number, picked: boolean): { msg: string; err: boolean } {
  if (made > 0) return { msg: `${made} idea${made === 1 ? "" : "s"} added to Ideas, under Discovered${already ? ` (${already} already there)` : ""}.`, err: false };
  if (already > 0) return { msg: already === 1 ? "That idea is already on this channel." : `All ${already} of those ideas are already on this channel.`, err: false };
  return { msg: picked ? "Tick at least one idea to make." : "This report has no ideas left to make.", err: true };
}
