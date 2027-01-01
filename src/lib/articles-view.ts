import { countWords } from "@/lib/writing-language";
/**
 * Articles as three screens (2026-12-09, the owner's "Build Articles" after the "Articles" mock-ups): the overview
 * (`/publish`: four steps, what needs doing, what waits at final approval, what went out), All articles (`/blog`: one
 * toolbar over a board or a list) and one article (`/blog/[id]`: the text first, the checks and its settings folded
 * beside it, one group open at a time).
 *
 * PURE: no database, no Next. Every decision the three pages make about words, order, which button and where a link
 * goes is here, so `npm run eval:articles` can check it. The pages read rows and draw; they own no data, and the
 * actions they post to are the ones that already existed.
 *
 * ⚠ A redesign moves functions; it adds and removes none. `editorButtons` keeps the old header's conditions (Back,
 * Advance / Approve & publish, the by-hand publish, "Publishing needs an admin") exactly; the override in the held
 * notice is the Inbox's own action under the Inbox's own condition (an admin, an article held in review or at final
 * approval).
 */

// ── Steps ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const STEPS = ["drafting", "draft_review", "final_approval", "published"] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = { drafting: "Drafting", draft_review: "In review", final_approval: "Final approval", published: "Published" };
export const STEP_HUE: Record<Step, string> = { drafting: "amber", draft_review: "blue", final_approval: "violet", published: "green" };
export const isStep = (s: string): s is Step => (STEPS as readonly string[]).includes(s);

/** A draft untouched this long says so ("untouched since 21 Aug") instead of "updated". */
export const STALE_DAYS = 14;

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// ── Dates (the posting time zone; the server's clock is UTC) ─────────────────────────────────────────────────────

type Parts = { y: number; m: number; d: number; wd: number };
function partsIn(at: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), wd };
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec"];

/** "25 Nov" — the app's short day (lib/zoned-dates spells September "Sept" too). */
export function shortDay(at: Date, tz: string): string {
  const p = partsIn(at, tz);
  return `${p.d} ${MONTHS[p.m - 1]}`;
}

/** The publish day as a weekday name, or null when it's unset or not 0–6. */
export function publishDayName(raw: string | null | undefined): string | null {
  const n = Number.parseInt(String(raw ?? ""), 10);
  return Number.isInteger(n) && n >= 0 && n <= 6 ? DAY_NAMES[n] : null;
}

/**
 * The next publish day from `now`, today included, in the posting zone: "today, Wednesday 9 Dec" or
 * "Wednesday 16 Dec". Null when there is no publish day.
 */
export function nextPublishDay(now: Date, raw: string | null | undefined, tz: string): { today: boolean; label: string; weekday: string } | null {
  const day = Number.parseInt(String(raw ?? ""), 10);
  if (!(Number.isInteger(day) && day >= 0 && day <= 6)) return null;
  const p = partsIn(now, tz);
  const ahead = (day - p.wd + 7) % 7;
  // Calendar arithmetic on the local date, at noon UTC so no zone moves it across a day.
  const at = new Date(Date.UTC(p.y, p.m - 1, p.d + ahead, 12));
  const label = `${DAY_NAMES[day]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
  return { today: ahead === 0, label: ahead === 0 ? `today, ${label}` : label, weekday: DAY_NAMES[day] };
}

/** The next time publishing by itself may run, in words (roadmap step 3a: the publish day has hours). */
export type PublishRun = {
  /** The run is today (now, or later today). */
  today: boolean;
  /** "today, Thursday 18 Dec" or "Thursday 24 Dec". */
  label: string;
  weekday: string;
  /** It may run right now. */
  open: boolean;
  /** A publish day is set (else every day, inside the hours). */
  dayIsSet: boolean;
  /** The hours, or null for any time of day. */
  hours: { start: number; end: number } | null;
};

const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;

/**
 * When publishing by itself next runs — now, or the next opening `win` gives (lib/publish-hours `publishWindow`).
 * Null when nothing holds it: no publish day and no hours.
 */
export function nextPublishRun(
  now: Date, dayRaw: string | null | undefined, tz: string,
  win: { open: true } | { open: false; opens: Date }, hours: { start: number; end: number } | null,
): PublishRun | null {
  const day = Number.parseInt(String(dayRaw ?? ""), 10);
  const dayIsSet = Number.isInteger(day) && day >= 0 && day <= 6;
  if (!dayIsSet && !hours) return null;
  const at = win.open ? now : win.opens;
  const p = partsIn(at, tz);
  const n = partsIn(now, tz);
  const today = p.y === n.y && p.m === n.m && p.d === n.d;
  const date = `${DAY_NAMES[p.wd]} ${p.d} ${MONTHS[p.m - 1]}`;
  return { today, label: today ? `today, ${date}` : date, weekday: DAY_NAMES[p.wd], open: win.open, dayIsSet, hours };
}

/** Words in stored HTML — the count the old overview showed. */
export function wordsIn(html: string | null | undefined): number {
  const text = (html ?? "").replace(/<[^>]+>/g, " ").trim();
  return countWords(text);
}
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

// ── Checks: where each is fixed, and what it means in words ──────────────────────────────────────────────────────

export const GROUPS = [
  { key: "search", title: "Search" },
  { key: "share", title: "Share cards" },
  { key: "pictures", title: "Pictures" },
  { key: "writing", title: "Writing" },
  { key: "voice", title: "Voice" },
  { key: "going", title: "Going out" },
  { key: "review", title: "Review" },
  { key: "results", title: "Results" },
] as const;
export type GroupKey = (typeof GROUPS)[number]["key"];
/** Beside the groups: the text itself (its editor), and the folds under it that improve it. */
export type OpenKey = GroupKey | "text" | "improve" | "preview";
const GROUP_KEYS = GROUPS.map((g) => g.key) as readonly string[];

const CHECK_GROUP: Record<string, OpenKey> = {
  "meta-title": "search", "meta-desc": "search", slug: "search", "kw-title": "search", "kw-body": "search",
  "keyword-overlap": "search", "slug-duplicate": "search",
  "img-featured": "pictures", "img-og": "pictures", "img-alt": "pictures",
  "needs-source": "review", citations: "review", "client-changes": "review",
};
/** Where a check is fixed: its group, or the text for anything about the writing itself. */
export function groupForCheck(id: string): OpenKey {
  return CHECK_GROUP[id] ?? "text";
}

const REASON: Record<string, string> = {
  "meta-title": "the meta title is missing or longer than 60 characters",
  "meta-desc": "the meta description is missing or longer than 155 characters",
  slug: "the URL slug isn't lowercase words joined by hyphens",
  "kw-title": "the focus keyword isn't in the title or the meta title",
  body: "there is no text yet",
  "img-alt": "an image has no alt text",
  "img-featured": "the featured picture isn't attached and approved",
  "img-og": "the share-card picture isn't attached and approved",
  "needs-source": "a [NEEDS SOURCE] marker is still in the text",
  citations: "a citation isn't verified yet",
  "brand-rules": "it breaks one of your brand rules",
  "notes-names": "it names somebody who speaks in its notes",
};
/** A failing check in plain words; an unknown one reads as its own label. */
export function failReason(c: { id: string; label: string }): string {
  return REASON[c.id] ?? c.label.charAt(0).toLowerCase() + c.label.slice(1);
}

type Check = { id: string; label: string; pass: boolean; required: boolean };
export const failingRequired = <C extends Check>(checks: C[]): C[] => checks.filter((c) => c.required && !c.pass);

/**
 * What an admin's override leaves holding the article, and what to do about it. `stops` is what `publishStops`
 * (lib/blog-checks) returns under an override: a marker still in the text, or no text at all.
 */
export function cantOverrideLine(stops: Array<{ id: string; label: string }>): string {
  if (!stops.length) return "";
  const what = stops.map(failReason).join(", and ");
  const said = `${what.charAt(0).toUpperCase()}${what.slice(1)}. An override doesn't cover that`;
  return stops.some((c) => c.id === "needs-source")
    ? `${said}: readers would see the marker. Give its claim a source, or drop the claim.`
    : `${said}.`;
}

/** An article at final approval that won't go out, on one line. */
export function heldLine(stops: Array<{ id: string; label: string }>, overridden: boolean): string {
  return overridden
    ? `Held: ${stops.map(failReason).join("; ")}, and an override doesn't cover that`
    : `Held: it no longer passes ${stops.map((c) => c.label).join("; ")}`;
}

// ── The overview (/publish) ──────────────────────────────────────────────────────────────────────────────────────

export type Tile = { step: Step; n: number; line: string; warn: boolean; href: string };

/**
 * The four steps across the top. `held` = articles in review a required check holds; `heldAtFinal` = articles at
 * final approval that won't publish (they stopped passing, or an override can't cover what fails); `when` = the next publish day (auto publishing only).
 */
export function stepTiles(i: {
  counts: Record<Step, number>;
  held: number;
  heldAtFinal: number;
  newestPublished: Date | null;
  when: { today: boolean; label: string; weekday: string; open?: boolean; hours?: { start: number; end: number } | null } | null;
  auto: boolean;
  tz: string;
}): Tile[] {
  const href = (s: Step) => `/blog?view=list&status=${s}`;
  const { counts: c } = i;
  return [
    { step: "drafting", n: c.drafting, line: c.drafting ? "Being written" : "Nothing being written", warn: false, href: href("drafting") },
    {
      step: "draft_review", n: c.draft_review,
      line: c.draft_review === 0 ? "Nothing waiting on its checks" : i.held > 0 ? `${i.held} held by a check` : "Every check passes",
      warn: i.held > 0, href: href("draft_review"),
    },
    {
      step: "final_approval", n: c.final_approval,
      line: c.final_approval === 0
        ? (i.auto && i.when ? `Nothing goes out on ${i.when.weekday}` : "Nothing waiting to go out")
        : i.heldAtFinal > 0 ? `${i.heldAtFinal} held by a check`
        : i.auto && i.when ? `Goes out ${i.when.today ? (i.when.open === false && i.when.hours ? `today from ${hh(i.when.hours.start)}` : "today") : `on ${i.when.weekday}`}` : "Waiting for a person",
      warn: (c.final_approval === 0 && i.auto && !!i.when) || i.heldAtFinal > 0, href: href("final_approval"),
    },
    {
      step: "published", n: c.published,
      line: c.published && i.newestPublished ? `The newest on ${shortDay(i.newestPublished, i.tz)}` : "Nothing live yet",
      warn: false, href: href("published"),
    },
  ];
}

export type DoingRow = {
  id: string; status: Step; updatedAt: Date; words: number; failing: Check[] | null;
  /** A version in another language nobody has sent on yet: the language's name (lib/translate-article.ts). */
  version?: string | null;
};

/** What needs doing: the step nearest to going out first (in review before drafting), then whoever waited longest. */
export function orderDoing<R extends { status: string; updatedAt: Date }>(rows: R[]): R[] {
  const rank = (s: string) => STEPS.indexOf(s as Step);
  return [...rows].sort((a, b) => rank(b.status) - rank(a.status) || a.updatedAt.getTime() - b.updatedAt.getTime());
}

/** One row's line under its title and its one next step. */
export function doingLine(r: DoingRow, now: Date, tz: string): { why: string; warn: boolean; next: string; open: OpenKey | null } {
  const words = r.words ? plural(r.words, "word") : "No text yet";
  if (r.status === "draft_review") {
    const failing = r.failing ?? [];
    if (failing.length) {
      return {
        why: `${words} · ${failing.length === 1 ? "1 check fails" : `${failing.length} checks fail`}: ${failReason(failing[0])}`,
        warn: true, next: failing.length === 1 ? "Fix the check" : "Fix the checks", open: groupForCheck(failing[0].id),
      };
    }
    return { why: `${words} · every check passes, so it can go to final approval`, warn: false, next: "Open", open: null };
  }
  if (r.version) return { why: `${words} · in ${r.version}, waiting for someone to read it and send it to review`, warn: true, next: "Read it", open: null };
  const stale = now.getTime() - r.updatedAt.getTime() > STALE_DAYS * 86_400_000;
  return { why: `${words} · ${stale ? "untouched since" : "updated"} ${shortDay(r.updatedAt, tz)}`, warn: false, next: "Open", open: null };
}

/** The head's sentence: where articles go and how. */
export function headSentence(i: { site: string | null; mode: string; day: string | null }): string {
  if (!i.site) return "No website is connected: an article that reaches final approval waits here. Download it as HTML, add it to your site, and mark it published with its live link.";
  if (i.mode === "auto") return `Publishing is automatic: an article that passes every check goes to ${i.site} ${i.day ? `on ${i.day}s` : "on the next cycle"}.`;
  return `Publishing is ${i.mode}: a person sets the date or presses Publish.`;
}

/**
 * The line under the head: when publishing by itself next runs and how many are ready — and, outside the publishing
 * hours, that what is ready waits until then (roadmap step 3a). Null unless publishing is automatic.
 */
export function nextLine(i: { auto: boolean; when: { label: string; open?: boolean; dayIsSet?: boolean; hours?: { start: number; end: number } | null } | null; ready: number }): string | null {
  if (!i.auto) return null;
  const w = i.when;
  const ready = i.ready === 0 ? "nothing ready" : `${i.ready} ready`;
  if (!w) return `Publish day: any day · ${ready}`;
  const h = w.hours ?? null;
  const closed = w.open === false;
  const span = h ? (closed ? `, from ${hh(h.start)}` : `, until ${hh(h.end)}`) : "";
  const head = w.dayIsSet === false
    ? `Publishing hours: ${h ? `${hh(h.start)} to ${hh(h.end)}` : "any time"}, ${closed ? `next ${w.label}${h ? `, ${hh(h.start)}` : ""}` : "now"}`
    : `Publish day: ${w.label}${span}`;
  return `${head} · ${ready}${closed && i.ready > 0 ? ", waiting until then" : ""}`;
}

/** Final approval with nothing in it. */
export function finalEmptyLine(i: { auto: boolean; when: { today: boolean; label: string } | null; site: boolean }): string {
  const then = i.site ? "Publish now, Download HTML and Open" : "Download HTML and Open";
  const goes = i.auto && i.when ? `, so nothing goes out ${i.when.today ? i.when.label : `on ${i.when.label}`}` : "";
  return `Nothing is at final approval${goes}. An article arrives here once every required check passes; it then has ${then}.`;
}

// ── All articles (/blog) ─────────────────────────────────────────────────────────────────────────────────────────

export const ARTICLES_PER_PAGE = 50;
/** The board shows this many published cards; the rest are on the list. */
export const BOARD_PUBLISHED = 6;

export type ArticleQuery = {
  status: Step | null;
  topic: string | null;
  /** A member's id, "none" for unassigned, or null for anyone. */
  reviewer: string | null;
  q: string;
  page: number;
};
export type ListState = { view: "board" | "list"; q: ArticleQuery; creating: boolean };
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const ID = /^[a-z0-9]{6,40}$/i;

export function parseArticleQuery(sp: Params): ArticleQuery {
  const status = one(sp.status);
  const page = Math.floor(Number(one(sp.page)));
  const topic = one(sp.topic).trim();
  const reviewer = one(sp.reviewer).trim();
  return {
    status: isStep(status) ? status : null,
    topic: ID.test(topic) ? topic : null,
    reviewer: reviewer === "none" || ID.test(reviewer) ? reviewer : null,
    q: one(sp.q).trim().slice(0, 120),
    page: Number.isFinite(page) && page > 1 ? page : 1,
  };
}

/** The whole view from the address: board (the default) or list, the filters, and the New article box. */
export function readListState(sp: Params): ListState {
  return { view: one(sp.view) === "list" ? "list" : "board", q: parseArticleQuery(sp), creating: one(sp.new) === "1" };
}

/** All articles' own address for a view — defaults left out, the page only on the list. */
export function allHref(s: ListState, patch: Partial<ArticleQuery> & { view?: "board" | "list"; creating?: boolean } = {}): string {
  const { view: v, creating: c, ...qp } = patch;
  const view = v ?? s.view;
  const q = { ...s.q, ...qp };
  const sp = new URLSearchParams();
  if (view === "list") sp.set("view", "list");
  if (q.status) sp.set("status", q.status);
  if (q.topic) sp.set("topic", q.topic);
  if (q.reviewer) sp.set("reviewer", q.reviewer);
  if (q.q) sp.set("q", q.q);
  if (view === "list" && q.page > 1) sp.set("page", String(q.page));
  if (c ?? s.creating) sp.set("new", "1");
  const qs = sp.toString();
  return qs ? `/blog?${qs}` : "/blog";
}

/** The list's own address (the bulk actions' `back`): always the list view. */
export function articlesHref(q: ArticleQuery, patch: Partial<ArticleQuery> = {}): string {
  return allHref({ view: "list", q, creating: false }, patch);
}

/** The only `back` an Articles bulk action accepts: All articles itself, never anywhere else. */
export function allReturn(raw: FormDataEntryValue | null | undefined): string | null {
  const s = typeof raw === "string" ? raw : "";
  return /^\/blog(\?[A-Za-z0-9=&%._+-]*)?$/.test(s) ? s : null;
}

export type Chip = { key: Step | null; label: string; n: number; on: boolean; href: string };
/** The status chips: All and the four steps, counted within the other filters. */
export function chips(s: ListState, counts: Partial<Record<string, number>>): Chip[] {
  const all = STEPS.reduce((a, k) => a + (counts[k] ?? 0), 0);
  return [
    { key: null, label: "All", n: all, on: !s.q.status, href: allHref(s, { status: null, page: 1 }) },
    ...STEPS.map((k) => ({ key: k, label: STEP_LABEL[k], n: counts[k] ?? 0, on: s.q.status === k, href: allHref(s, { status: k, page: 1 }) })),
  ];
}

/** How many of the folded filters are set: "" or " · 1". */
export function filterCount(q: ArticleQuery): string {
  const n = (q.topic ? 1 : 0) + (q.reviewer ? 1 : 0);
  return n ? ` · ${n}` : "";
}
export const filtered = (q: ArticleQuery) => !!(q.status || q.topic || q.reviewer || q.q);

/** "14 of 14 articles": how many the toolbar lets through, of every article in the workspace. */
export function shownLine(shown: number, total: number): string {
  return `${shown.toLocaleString("en-GB")} of ${plural(total, "article")}`;
}

export function pagerLine(page: number, pages: number, total: number): string {
  return `Page ${page} of ${pages} · ${plural(total, "article")}, newest edit first`;
}

export type CardInput = {
  status: string;
  topic: string | null;
  motif: string | null;
  unverified: number;
  missingImages: boolean;
  openComments: number;
  failing: number;
  position: number | null;
  clicks: number | null;
  scheduled: string | null;
};
export type CardChip = { label: string; hue: string };
/** A board card's chips: the old card's, in its order, plus how many required checks hold it (in review or at final approval). */
export function cardChips(p: CardInput): CardChip[] {
  const out: CardChip[] = [];
  if (p.topic) out.push({ label: p.topic, hue: "indigo" });
  if (p.motif) out.push({ label: p.motif, hue: "violet" });
  if ((p.status === "draft_review" || p.status === "final_approval") && p.failing > 0) out.push({ label: p.failing === 1 ? "1 check fails" : `${p.failing} checks fail`, hue: "amber" });
  if (p.unverified > 0) out.push({ label: `${p.unverified} citation${p.unverified > 1 ? "s" : ""}`, hue: "amber" });
  if (p.status !== "published" && p.status !== "drafting" && p.missingImages) out.push({ label: "images", hue: "rose" });
  if (p.openComments > 0) out.push({ label: `${p.openComments} note${p.openComments > 1 ? "s" : ""}`, hue: "blue" });
  if (p.status === "published" && p.position != null) out.push({ label: `pos ${p.position.toFixed(1)}${p.clicks != null ? ` · ${p.clicks}c` : ""}`, hue: "green" });
  if (p.scheduled && p.status === "final_approval") out.push({ label: p.scheduled, hue: "cyan" });
  return out;
}

export const COLUMN_EMPTY: Record<Step, string> = {
  drafting: "Nothing is being written.",
  draft_review: "Nothing is waiting on its checks.",
  final_approval: "Nothing is cleared to go out.",
  published: "Nothing has gone live yet.",
};

/** The board's four columns from the articles the toolbar let through; published stops at six. */
export function boardColumns<P extends { status: string; publishedAt?: Date | null }>(posts: P[]): Array<{ step: Step; items: P[]; shown: P[]; more: number }> {
  return STEPS.map((step) => {
    const items = posts.filter((p) => p.status === step);
    // Published reads newest first by when it went live (one never dated last); the rest keep the order given.
    if (step === "published") items.sort((x, y) => (y.publishedAt?.getTime() ?? -Infinity) - (x.publishedAt?.getTime() ?? -Infinity));
    const shown = step === "published" ? items.slice(0, BOARD_PUBLISHED) : items;
    return { step, items, shown, more: items.length - shown.length };
  });
}

/** The folded foot's summary: the next seven days and the top ideas. */
export function weekSummary(publishes: number, renders: number, ideas: number): string {
  const week = publishes === 0 && renders === 0
    ? "Nothing is set to publish in the next 7 days"
    : [publishes ? `${plural(publishes, "article")} set to publish in the next 7 days` : null, renders ? `${plural(renders, "render")} running` : null].filter(Boolean).join(" · ");
  const top = ideas === 0 ? "no open ideas" : ideas === 1 ? "the top idea" : `the ${["", "", "two", "three", "four"][ideas] ?? ideas} top ideas`;
  return `${week} · ${top}`;
}

// ── One article (/blog/[id]) ─────────────────────────────────────────────────────────────────────────────────────

const OLD_TABS: Record<string, OpenKey | null> = { write: null, optimize: "improve", assets: "pictures", distribute: "going", review: "review", performance: "results" };

/**
 * What is open: `open` names a group (or the text / its folds); the old tab addresses (`?tab=review`, every redirect
 * and link made before 2026-12-09) open the group their tab became, so none of them breaks; `pv` (the site preview's
 * Desktop / Phone) opens the preview.
 */
export function openFromAddress(sp: { open?: string; tab?: string; pv?: string }): OpenKey | null {
  const o = sp.open ?? "";
  if (GROUP_KEYS.includes(o) || o === "text" || o === "improve" || o === "preview") return o as OpenKey;
  if (sp.pv === "desktop" || sp.pv === "phone") return "preview";
  if (sp.tab && Object.hasOwn(OLD_TABS, sp.tab)) return OLD_TABS[sp.tab];
  return null;
}

/** The article's own address with a group open (the Fix links; also an override's way back). */
export function articleHref(id: string, open: OpenKey | null = null): string {
  return `/blog/${id}${open ? `?open=${open}` : ""}${open && open !== "text" && open !== "improve" && open !== "preview" ? `#group-${open}` : open ? `#${open}` : ""}`;
}

/** The only article address an action takes as `back`: exactly `/blog/<that id>`, with an `open` and nothing else. */
export function articleReturn(raw: FormDataEntryValue | null | undefined, id: string): string | null {
  const s = typeof raw === "string" ? raw : "";
  const m = /^\/blog\/([a-z0-9]{6,40})(?:\?open=([a-z]+))?$/i.exec(s);
  if (!m || m[1] !== id) return null;
  if (m[2] && !(GROUP_KEYS.includes(m[2]) || ["text", "improve", "preview"].includes(m[2]))) return null;
  return s;
}

export type HeldNotice = { line: string; reason: string; open: OpenKey; override: "move" | "checks" | null; overrideSays: string | null };
/**
 * The notice under the title when required checks hold the article: in review (it can't go to final approval) or at
 * final approval (it can't publish). Never while drafting. The override is the Inbox's: an admin's, "Override and
 * move it on" in review, "Override the checks" at final approval. `cant` is what no override can set aside
 * (`publishStops` under one): an override that covers this text ends the notice, except at final approval while
 * something is in `cant` — that article won't publish. `overrideSays` is what pressing the override would really do;
 * at final approval it isn't offered when it would change nothing.
 */
export function heldNotice<C extends Check>(i: { status: string; checks: C[]; cant: C[]; overridden: boolean; admin: boolean }): HeldNotice | null {
  if (i.status !== "draft_review" && i.status !== "final_approval") return null;
  const failing = failingRequired(i.checks);
  if (!failing.length) return null;
  const review = i.status === "draft_review";
  if (i.overridden) {
    if (review || !i.cant.length) return null;
    return {
      line: "It can't be published yet, and an override doesn't cover this:",
      reason: failReason(i.cant[0]), open: groupForCheck(i.cant[0].id), override: null, overrideSays: null,
    };
  }
  const n = failing.length === 1 ? "1 check fails" : `${failing.length} checks fail`;
  const although = `although ${failing.length === 1 ? "the check fails" : `${failing.length} checks fail`}`;
  const override = !i.admin ? null : review ? "move" : failing.length > i.cant.length ? "checks" : null;
  const still = i.cant.length ? failReason(i.cant[0]) : null;
  return {
    line: `${n}, so ${review ? "it can't go to final approval yet" : "it can't be published yet"}:`,
    reason: failReason(failing[0]),
    open: groupForCheck(failing[0].id),
    override,
    overrideSays: override === null ? null
      : override === "move"
        ? (still ? `It goes to final approval ${although}, but it can't be published from there yet: ${still}.` : `It goes to final approval ${although}.`)
        : (still ? `The other checks stop holding it, but it still can't be published: ${still}.` : `It can be published ${although}.`),
  };
}

/** The gate's sentence under the failing checks. `failing` and `cant` as in `heldNotice`. */
export function gateLine(i: { failing: number; overridden: boolean; cant: Array<{ id: string; label: string }> }): { text: string; warn: boolean } {
  if (!i.failing) return { text: "Every required check passes — it can move on.", warn: false };
  if (i.overridden) {
    return {
      text: i.cant.length
        ? `${i.failing} failing — overridden by an admin for this text, but it won't publish yet: ${failReason(i.cant[0])}.`
        : `${i.failing} failing — overridden by an admin for this text, so it moves on and publishes anyway.`,
      warn: true,
    };
  }
  return { text: `${i.failing} required check${i.failing === 1 ? "" : "s"} hold${i.failing === 1 ? "s" : ""} it: moving on to approval or publishing waits for ${i.failing === 1 ? "it" : "them"}.`, warn: true };
}

/** What the override on record still does: `holds` = it covers the text as it is now. */
export function overrideCovers(i: { holds: boolean; failing: number; cant: Array<{ id: string; label: string }> }): string {
  if (!i.holds) return "It no longer applies: the text changed after it, so the checks decide again.";
  if (!i.failing) return "Every check passes now anyway.";
  const covered = i.failing - i.cant.length;
  const won = covered > 0 ? `It covers this text, so ${covered} failing check${covered === 1 ? "" : "s"} won't hold it.` : "";
  return [won, cantOverrideLine(i.cant)].filter(Boolean).join(" ");
}

export type EditorButtons = {
  back: string | null;
  forward: { label: string; publish: boolean } | null;
  byHand: boolean;
  needsAdmin: boolean;
};
/**
 * The header's buttons, under the old header's conditions exactly: Back (an editor, past drafting, not published);
 * the by-hand publish (an admin, next step publish, no website or a refresh of an article published by hand);
 * forward (an editor, not last, and when the next step is publishing only an admin with a website and not a hand
 * refresh); "Publishing needs an admin" for an editor at the step before publishing.
 */
export function editorButtons(i: { status: string; editor: boolean; admin: boolean; site: boolean; handRefresh: boolean }): EditorButtons {
  const idx = STEPS.indexOf(i.status as Step);
  const next = idx >= 0 && idx < STEPS.length - 1 ? STEPS[idx + 1] : null;
  const nextIsPublish = next === "published";
  const back = i.editor && idx > 0 && i.status !== "published" ? (STEPS[idx - 1] === "drafting" ? "Back to drafting" : "Back to review") : null;
  const forwardOk = i.editor && next !== null && (!nextIsPublish || (i.admin && i.site && !i.handRefresh));
  const forward = forwardOk
    ? { label: nextIsPublish ? "Approve & publish" : next === "draft_review" ? "Send to review" : "Send to final approval", publish: nextIsPublish }
    : null;
  return {
    back,
    forward,
    byHand: i.admin && nextIsPublish && (!i.site || i.handRefresh),
    needsAdmin: i.editor && nextIsPublish && !i.admin,
  };
}

/** The four steps as a trail, the article's own lit. */
export function trail(status: string): Array<{ step: Step; label: string; on: boolean }> {
  return STEPS.map((step) => ({ step, label: STEP_LABEL[step], on: step === status }));
}

/** The checks' head line: "10 of 11 pass". Required checks only, as the gate counts. */
export function passLine<C extends Check>(checks: C[]): string {
  const req = checks.filter((c) => c.required);
  return `${req.filter((c) => c.pass).length} of ${req.length} required pass`;
}

export type GroupState = { summary: string; state: string; warn: boolean };
const fix = (n: number) => `${n} to fix`;

export function searchGroup(i: { slug: string | null; metaTitle: string | null; failing: number; /** Its search description stops mid-sentence. */ brokenOff?: boolean }): GroupState {
  return {
    summary: `${i.slug || "no slug yet"} · meta title ${(i.metaTitle ?? "").length} of 60${i.brokenOff ? " · the description breaks off" : ""}`,
    state: i.failing ? fix(i.failing) : i.brokenOff ? "Look at it" : "In place", warn: i.failing > 0 || !!i.brokenOff,
  };
}

export function shareGroup(i: { ogTitle: string | null; ogDescription: string | null }): GroupState {
  const t = !!i.ogTitle?.trim();
  const d = !!i.ogDescription?.trim();
  return {
    summary: !t && !d ? "OG title and description: the meta ones" : t && d ? "Their own OG title and description" : t ? "Its own OG title; the meta description" : "The meta title; its own OG description",
    state: "In place", warn: false,
  };
}

export type PictureState = "approved" | "pending" | "missing";
export function picturesGroup(i: { featured: PictureState; og: PictureState; featuredSize: string; ogSize: string; failing: number }): GroupState {
  const word = (s: PictureState, size: string) => (s === "approved" ? size : s === "pending" ? "waiting for approval" : "missing");
  const waiting = i.featured === "pending" || i.og === "pending";
  return {
    summary: `Featured ${word(i.featured, i.featuredSize)} · share card ${word(i.og, i.ogSize)}`,
    state: i.failing ? fix(i.failing) : waiting ? "Waiting" : i.featured === "approved" && i.og === "approved" ? "In place" : "Optional",
    warn: i.failing > 0 || waiting,
  };
}

export function writingGroup(i: { topic: string | null; template: string | null; model: string | null }): GroupState {
  const set = !!(i.topic || i.template || i.model);
  return {
    summary: `${i.topic ?? "No Topic"} · ${i.template ?? "no template"} · ${i.model ?? "the workspace model"}`,
    state: set ? "Set" : "Defaults", warn: false,
  };
}

export function voiceGroup(i: { own: string | null; inherited: string | null }): GroupState {
  return i.own
    ? { summary: i.own, state: "Its own", warn: false }
    : { summary: `The workspace default: ${i.inherited ?? "none set"}`, state: "Defaults", warn: false };
}

export function goingGroup(i: {
  status: string; mode: string; day: string | null; site: boolean; scheduled: string | null;
  sharing: boolean; liveUrl: string | null;
  /** At final approval, something stops it publishing (`publishStops`): no date here may read as a promise. */
  held?: boolean;
  /** The publishing hours in words ("08:00 to 17:00", roadmap step 3a); absent or null = any time of day. */
  hours?: string | null;
  /** A person puts it on the site (`byHand`, lib/web-handoff.ts): its day is a reminder, nothing publishes then. */
  hand?: boolean;
  /** The day a change to its words took off (`lostDay`, lib/blog-gates.ts). */
  lost?: string | null;
}): GroupState {
  if (i.status === "published") {
    if (!i.liveUrl) return { summary: "Published, but Publisher has no live link for it", state: "Link missing", warn: true };
    let where = i.liveUrl;
    try { const u = new URL(i.liveUrl); where = `${u.host}${u.pathname === "/" ? "" : u.pathname}`; } catch { /* shown as stored */ }
    return { summary: `Live at ${where}`, state: "Live", warn: false };
  }
  const share = i.sharing ? " · shared on social" : " · not shared on social";
  if (i.held && i.scheduled) return { summary: `Set for ${i.scheduled}, but a check holds it${share}`, state: "Held", warn: true };
  if (i.scheduled && i.hand) return { summary: `A person puts it on the website on ${i.scheduled}${share}`, state: "By hand", warn: false };
  if (i.scheduled) return { summary: `Set for ${i.scheduled}${share}`, state: "Scheduled", warn: false };
  if (i.lost) return { summary: `Was set for ${i.lost} until its text changed${share}`, state: i.status === "final_approval" ? "Set its day" : "No day", warn: i.status === "final_approval" };
  if (i.hand && i.site) return { summary: `Was put on the website by hand: replace the page there${share}`, state: "By hand", warn: false };
  if (!i.site) return { summary: `No website connected: Download HTML and add it by hand${share}`, state: "By hand", warn: false };
  if (i.mode === "auto") {
    const when = i.day ? `${i.day}s${i.hours ? `, ${i.hours}` : ""}` : i.hours ? `Any day, ${i.hours}` : "The next cycle";
    return { summary: `${when}, once every check passes${share}`, state: "Automatic", warn: false };
  }
  return { summary: `A person sets the date or presses Publish${share}`, state: "By a person", warn: false };
}

export function reviewGroup(i: { reviewer: string | null; openComments: number; citations: number; unverified: number; failing: number }): GroupState {
  const parts = [i.reviewer ?? "No reviewer", i.openComments ? plural(i.openComments, "open comment") : "no comments"];
  if (i.citations) parts.push(`${i.citations - i.unverified} of ${i.citations} citations verified`);
  return { summary: parts.join(" · "), state: i.failing ? fix(i.failing) : "Optional", warn: i.failing > 0 };
}

/** Is there a live page to have results? One being revised still has it (`url`), whatever step the revision is in. */
export const hasLivePage = (i: { status: string; url: string | null }) => i.status === "published" || !!i.url;

export function resultsGroup(i: { status: string; url: string | null; publishedAt: Date | null; tz: string }): GroupState {
  return hasLivePage(i) && i.publishedAt
    ? { summary: `Live since ${shortDay(i.publishedAt, i.tz)}`, state: "Live", warn: false }
    : { summary: "Once it is published", state: "Later", warn: false };
}

/** A group's chip colour: amber when it needs a person, green when in place or live, else neutral. */
export function stateHue(g: GroupState): string {
  return g.warn ? "amber" : g.state === "In place" || g.state === "Live" ? "green" : "zebra";
}

/** How many failing required checks a group owns. */
export function failingIn<C extends Check>(checks: C[], group: OpenKey): number {
  return failingRequired(checks).filter((c) => groupForCheck(c.id) === group).length;
}
