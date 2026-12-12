/**
 * Queue · Sent · Drafts as ONE list (2026-12-08, the owner's "Build Queue, Sent, Drafts" after the Social posts
 * mock-up): a one-line head, a search box, the types as buttons with counts, one Filters fold, the posts grouped by
 * week, each row's actions in one menu, and a bar for ticked posts only once something is ticked. A redesign moves
 * functions; it adds and removes none — `rowMenu` offers every action the row's icons offered, under the same
 * conditions (scripts/post-list-eval.mts checks that against the old rules).
 *
 * Pure: no database, no React. The constants below were in post-lists.ts, which re-exports them, so every import
 * still works.
 */

export type ListTab = "queue" | "sent" | "drafts";

/**
 * The only statuses a post can be deleted in. Posted and partly-posted posts are the record of what reached people;
 * one that is publishing may be landing right now. Failed ones never reached anyone, so they may go (SOC-20).
 */
export const DELETABLE_POST_STATUSES = ["draft", "scheduled", "failed"];

export const SOURCES = [
  { value: "manual", label: "Composed" },
  { value: "engine", label: "Engine" },
  { value: "evergreen", label: "Evergreen repost" },
  { value: "import", label: "CSV import" },
  { value: "assistant", label: "Elsie" },
  { value: "captions", label: "Caption Studio" },
  { value: "rss", label: "RSS" },
  { value: "producer", label: "Producer Studio" },
  { value: "agent", label: "AI app" },
] as const;
export type SourceValue = (typeof SOURCES)[number]["value"];

/** Older rows have no `source`: derive it the only honest way the data allows. */
export function sourceOf(p: { source: string | null; recycledFromId: string | null; createdById: string | null }): SourceValue {
  if (p.source && SOURCES.some((s) => s.value === p.source)) return p.source as SourceValue;
  if (p.recycledFromId) return "evergreen";
  if (!p.createdById) return "engine";
  return "manual";
}

export const TYPES: Record<ListTab, Array<{ value: string; label: string }>> = {
  queue: [
    { value: "queued", label: "Queued (took a slot)" },
    { value: "scheduled", label: "Scheduled (chosen time)" },
  ],
  sent: [
    { value: "posted", label: "Posted" },
    { value: "partial", label: "Partly posted" },
    { value: "failed", label: "Failed" },
    // E-SOC-14: the best-engaged tenth of the last 90 days (lib/social/post-results.ts).
    { value: "top", label: "Top performers (90 days)" },
  ],
  drafts: [
    { value: "draft", label: "Draft" },
    { value: "pending", label: "Awaiting approval" },
    { value: "changes", label: "Changes requested" },
  ],
};

/** `sort` flips each tab's natural order (tracker #21): Queue soonest-first, Sent and Drafts newest-first. */
export type ListFilter = { q?: string; category?: string; type?: string; profile?: string; source?: string; page?: number; sort?: "asc" | "desc" };

/** Each tab's natural order, which `sort` overrides. */
export const NATURAL_SORT: Record<ListTab, "asc" | "desc"> = { queue: "asc", sent: "desc", drafts: "desc" };

export const PAGE_SIZE = 40;

/** The order the list is in is the other way round from the tab's natural one. */
export function isReversed(tab: ListTab, f: ListFilter): boolean {
  return Boolean(f.sort && f.sort !== NATURAL_SORT[tab]);
}

/** The two choices of the Order box: the natural order first (its value is empty, so the address leaves it out). */
export function orderChoices(tab: ListTab): Array<{ value: string; label: string }> {
  return [
    { value: "", label: tab === "queue" ? "Soonest first" : "Newest first" },
    { value: NATURAL_SORT[tab] === "asc" ? "desc" : "asc", label: tab === "queue" ? "Latest first" : "Oldest first" },
  ];
}

/**
 * The page buttons' words, which follow the order the list is in. Queue runs soonest first, so its next page is
 * LATER — the old buttons said Newer and Older on every tab. Drafts run by when they were last changed.
 */
export function pagerWords(tab: ListTab, reversed: boolean): { back: string; next: string } {
  const [first, then] = tab === "queue" ? ["Sooner", "Later"] : ["Newer", "Older"];
  return reversed ? { back: `← ${then}`, next: `${first} →` } : { back: `← ${first}`, next: `${then} →` };
}

/** What the time column is headed on each tab. */
export const WHEN_HEAD: Record<ListTab, string> = { queue: "Goes out", sent: "Went out", drafts: "Status" };

/** Each tab's head line: its title, and the sentence that says what it holds (with no posts, that there are none). */
export const LIST_HEAD: Record<ListTab, { title: string; sentence: (n: number) => string }> = {
  queue: { title: "Queue", sentence: (n) => (n ? `${n} post${n === 1 ? "" : "s"} waiting to go out. When the time comes, each publishes on its own.` : "Nothing is waiting to go out.") },
  sent: { title: "Sent", sentence: (n) => (n ? `${n} post${n === 1 ? "" : "s"} published, partly published or failed: the record of what went out.` : "Nothing has been sent yet.") },
  drafts: { title: "Drafts", sentence: (n) => (n ? `${n} draft${n === 1 ? "" : "s"}. Nothing here goes anywhere until someone queues, schedules or approves it.` : "No drafts.") },
};

const EMPTY_WHY: Record<ListTab, string> = {
  queue: "A post added to the queue, by a person or by the engine, waits here until its time.",
  sent: "A post shows here once it has gone out, with its results once they are read.",
  drafts: "A post saved as a draft, held, or waiting for approval stays here until someone queues or schedules it.",
};

/**
 * What an empty list's card says: WHY it is empty, since the head line above already says that it is. It has no button:
 * the head line has the one New post (editors), and Clear sits beside the filters. Until 2026-12-08 the card repeated
 * the head ("No drafts." twice) and offered Compose a post beside New post, two red buttons to the same page.
 */
export function emptyList(tab: ListTab, filtered: boolean): { line: string; note: string | null } {
  if (filtered) return { line: "Nothing matches these filters.", note: "Clear, beside the filters, shows the whole list again." };
  return { line: EMPTY_WHY[tab], note: null };
}

/** Queue and Sent are grouped by week; Drafts run by when they were last changed, which a week heading wouldn't help. */
export const GROUPED: Record<ListTab, boolean> = { queue: true, sent: true, drafts: false };

/**
 * Month names as the rest of the app prints them. Every time on a row is en-GB (`formatInZone`, `lib/zoned-dates.ts`),
 * which says "Sept"; a hand-written list said "Sep", so a week headed "14–20 Sep" held a post at "Fri 18 Sept" (found
 * on production 2026-12-08). Read from the same formatter, the two can't differ.
 */
const MONTHS = Array.from({ length: 12 }, (_, m) =>
  new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m, 15))),
);
const WEEKDAY: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const DAY_MS = 86_400_000;

/** The calendar day an instant falls on in `timeZone`, as a whole-day number (days since 1970-01-01), and its weekday (Monday 0). */
function zonedDay(at: Date, timeZone: string): { day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", weekday: "short" }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const day = Math.floor(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))) / DAY_MS);
  return { day, weekday: WEEKDAY[get("weekday")] ?? 0 };
}

function dayParts(day: number): { y: number; m: number; d: number } {
  const t = new Date(day * DAY_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() };
}

/** "7–13 Dec", "30 Nov – 6 Dec", with the year when it isn't this one: "7–13 Dec 2025", "29 Dec 2025 – 4 Jan 2026". */
function weekRange(monday: number, thisYear: number): string {
  const a = dayParts(monday);
  const b = dayParts(monday + 6);
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m]} ${a.y} – ${b.d} ${MONTHS[b.m]} ${b.y}`;
  const year = b.y !== thisYear ? ` ${b.y}` : "";
  return a.m === b.m ? `${a.d}–${b.d} ${MONTHS[b.m]}${year}` : `${a.d} ${MONTHS[a.m]} – ${b.d} ${MONTHS[b.m]}${year}`;
}

/**
 * The week (Monday to Sunday, in the posting zone) a post goes out or went out in, as its heading: "This week · 7–13
 * Dec", "Next week · 14–20 Dec", "Last week · 30 Nov – 6 Dec", otherwise just the dates. `key` is the same for every
 * post in that week, so a heading is drawn where the key changes — in either order.
 */
export function weekGroup(at: Date | null, now: Date, timeZone: string): { key: string; label: string } {
  if (!at) return { key: "none", label: "No time yet" };
  const t = zonedDay(at, timeZone);
  const n = zonedDay(now, timeZone);
  const monday = t.day - t.weekday;
  const weeks = Math.round((monday - (n.day - n.weekday)) / 7);
  const range = weekRange(monday, dayParts(n.day).y);
  const label = weeks === 0 ? `This week · ${range}` : weeks === 1 ? `Next week · ${range}` : weeks === -1 ? `Last week · ${range}` : range;
  return { key: String(monday), label };
}

/**
 * A post whose first line is short and has more text under it shows that line as its title (the team writes them
 * that way: "A Sweet Reason to Celebrate 🍫", then the post). Nothing is changed in the post — this is only how the
 * row draws it.
 */
export function splitTitle(text: string): { title: string | null; body: string } {
  const t = text.replace(/\r\n/g, "\n").trim();
  const nl = t.indexOf("\n");
  if (nl < 0) return { title: null, body: t };
  const first = t.slice(0, nl).trim();
  const rest = t.slice(nl + 1).trim();
  // After the trim a line break always has words on both sides, so neither part can be empty here.
  if (first.length > 100) return { title: null, body: t };
  return { title: first, body: rest };
}

/**
 * The text a row shows in its two lines, as one run of words. A line break spent a whole line of the two on the end of
 * a short line, and an empty line on nothing: "…dignity, respect, and fairness." then a lone "…" (found on production
 * 2026-12-08, once the rows showed two lines where they had shown four). Only how the row draws it; the post is
 * unchanged.
 */
export function previewText(body: string): string {
  return body.replace(/\s*\n\s*/g, " ").trim();
}

/** The row's type label on Queue and Drafts (Sent shows the post's status). */
export function rowType(tab: ListTab, p: { status: string; approval: string | null }, onSlot: boolean): string | null {
  if (tab === "queue") return p.status === "publishing" ? "Publishing now" : onSlot ? "Queued" : "Scheduled";
  if (tab === "drafts") return p.approval === "pending" ? "Awaiting approval" : p.approval === "changes" ? "Changes requested" : "Draft";
  return null;
}

/** Every action a row's menu can hold. */
export type MenuKey =
  | "edit" | "open" | "earlier" | "later" | "hold" | "release" | "retry" | "publish"
  | "unschedule" | "duplicate" | "repost" | "evergreen-on" | "evergreen-off" | "delete";

export type RowFacts = {
  status: string;
  approval: string | null;
  hasTargets: boolean;
  held: boolean;
  evergreen: boolean;
  recycled: boolean;
  /** Earlier: the post above is scheduled too, the list is in its natural order, and this is the Queue. */
  swapUp: boolean;
  /** Later: the same, for the post below. */
  swapDown: boolean;
};

/**
 * The row's one menu, in the order it is drawn. Each entry is an action the row's icons offered before
 * 2026-12-08, under the same condition: Edit for a post that hasn't gone (draft, scheduled), else the post's page;
 * Earlier / Later on the Queue in its natural order between two scheduled posts; Hold or Let go on a draft; Retry
 * on a failed or partly-posted post; Publish now for an unsent post with accounts that isn't waiting on approval;
 * Move back to drafts for a scheduled post; Duplicate (Repost on Sent); Make evergreen / Stop recycling on a post
 * that went out and isn't a recycled copy; Delete in the statuses a post may be deleted in.
 */
export function rowMenu(tab: ListTab, p: RowFacts): MenuKey[] {
  const unsent = p.status === "draft" || p.status === "scheduled";
  const out: MenuKey[] = [unsent ? "edit" : "open"];
  if (tab === "queue" && p.swapUp) out.push("earlier");
  if (tab === "queue" && p.swapDown) out.push("later");
  if (tab === "drafts" && p.status === "draft") out.push(p.held ? "release" : "hold");
  if (tab === "sent" && (p.status === "failed" || p.status === "partial")) out.push("retry");
  if (unsent && p.hasTargets && p.approval !== "pending" && p.approval !== "changes") out.push("publish");
  if (tab === "queue" && p.status === "scheduled") out.push("unschedule");
  out.push(tab === "sent" ? "repost" : "duplicate");
  if (tab === "sent" && (p.status === "posted" || p.status === "partial") && !p.recycled) out.push(p.evergreen ? "evergreen-off" : "evergreen-on");
  if (DELETABLE_POST_STATUSES.includes(p.status)) out.push("delete");
  return out;
}

/** Each menu entry's words: what it is, and one short line on what it does. */
export const MENU_TEXT: Record<MenuKey, { label: string; hint: string }> = {
  edit: { label: "Edit", hint: "Opens the editor; saving brings you back here" },
  open: { label: "Open the post’s page", hint: "Each network’s result, link and error" },
  earlier: { label: "Earlier", hint: "Swaps times with the post above" },
  later: { label: "Later", hint: "Swaps times with the post below" },
  hold: { label: "Hold", hint: "Keeps it here: the engine never queues it, and Queue all leaves it" },
  release: { label: "Let go", hint: "Queue all includes it again; under full autonomy the engine may queue it" },
  retry: { label: "Retry the networks that failed", hint: "Only the networks that failed are sent again" },
  publish: { label: "Publish now", hint: "Sends it to its accounts at once" },
  unschedule: { label: "Move back to drafts", hint: "Takes it out of the queue; it waits in Drafts, held" },
  duplicate: { label: "Duplicate to drafts", hint: "A copy waits in Drafts" },
  repost: { label: "Repost", hint: "A copy goes to drafts, to edit and queue" },
  "evergreen-on": { label: "Make evergreen", hint: "Recycles it into a free slot after its cooldown" },
  "evergreen-off": { label: "Stop recycling", hint: "No more copies of it are queued" },
  delete: { label: "Delete", hint: "Asks first" },
};

/** "X", "X and Instagram", "X, Pinterest and Instagram". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * What stops a draft going out, from the network rules every path that schedules asks (lib/social/validate.ts —
 * the same reasons, never a second set). One problem is said whole; several are named in one line, each reason
 * kept for a fold under it.
 */
export function problemLine(problems: Array<{ label: string; reason: string }>): { line: string; reasons: string[] } | null {
  // Two accounts on one network (a company page and a person) give the same reason twice: say it once.
  const seen = new Set<string>();
  const uniq = problems.filter((p) => (seen.has(p.reason) ? false : (seen.add(p.reason), true)));
  if (!uniq.length) return null;
  if (uniq.length === 1) return { line: uniq[0].reason, reasons: [] };
  const names = [...new Set(uniq.map((p) => p.label))];
  const line = names.length === 1
    ? `${names[0]} would refuse it as it is, for ${uniq.length} reasons.`
    : `${names.length} networks would refuse it as it is: ${joinNames(names)}.`;
  return { line, reasons: uniq.map((p) => p.reason) };
}

/** Category, social profile and source: the three folded under Filters. */
export function filtersOn(f: ListFilter): number {
  return [f.category, f.profile, f.source].filter(Boolean).length;
}

/** Anything narrows the list (the order doesn't). */
export function isFiltered(f: ListFilter): boolean {
  return Boolean(f.q || f.category || f.type || f.profile || f.source);
}

/**
 * The list's own address with its filters, with `patch` applied (undefined drops a value). A change of filter goes
 * back to the first page, so `page` is kept only when the patch leaves the filters alone.
 */
export function listHref(tab: ListTab, f: ListFilter, patch: Partial<ListFilter> = {}): string {
  const next: ListFilter = { ...f, ...patch };
  const touchesFilter = (["q", "category", "type", "profile", "source", "sort"] as const).some((k) => k in patch);
  const qs = new URLSearchParams();
  for (const k of ["q", "category", "type", "profile", "source", "sort"] as const) {
    const v = next[k];
    if (v) qs.set(k, String(v));
  }
  const page = touchesFilter && !("page" in patch) ? 1 : next.page ?? 1;
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return `/social/${tab}${s ? `?${s}` : ""}`;
}

export type TypeChip = { value: string; label: string; count: number; on: boolean; href: string };

/** All, then each of the tab's types, with how many posts each would show under the other filters. */
export function typeChips(tab: ListTab, f: ListFilter, counts: { all: number; byType: Record<string, number> }): TypeChip[] {
  return [
    { value: "", label: "All", count: counts.all, on: !f.type, href: listHref(tab, f, { type: undefined }) },
    ...TYPES[tab].map((t) => ({
      value: t.value,
      label: t.value === "top" ? `★ ${t.label}` : t.label,
      count: counts.byType[t.value] ?? 0,
      on: f.type === t.value,
      href: listHref(tab, f, { type: t.value }),
    })),
  ];
}
