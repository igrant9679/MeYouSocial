/**
 * The Calendar as ONE screen (2026-12-08, the owner's "Build Calendar" after the Social posts mock-up): one line of
 * controls (the period, Month · Week · Agenda, All · Posts · Articles, a Filters fold), the drafts with no time in one
 * line above the grid, and a post pressed on the grid or the agenda opens in a panel beside it with Move to, Edit and
 * Post now. A redesign moves functions; it adds and removes none — `panelActions` offers what the old page's post card
 * offered for that post, under the same conditions (scripts/calendar-eval.mts checks it against the old rules), and
 * the panel's Move to is the date box each chip carried.
 *
 * Pure: no database, no React, no clock. Dates the viewer reads (the grid, Move to) are LOCAL Dates, as the grid
 * always placed them; the agenda reads the posting time zone, as it always did.
 */
import { DELETABLE_POST_STATUSES } from "@/lib/social/post-list-view";

export const CALENDAR_PATH = "/social/calendar";

export type CalendarView = "month" | "week" | "agenda";
export type CalendarShow = "all" | "posts" | "articles";
/** The calendar's filters, in the address as `net`, `cat`, `camp` and `ghosts=0`, so a filtered view is a link. */
export type CalendarFilter = { net: string; cat: string; camp: string; ghosts: boolean };
/** Everything the address holds. `at` is the day the view is anchored on (YYYY-MM-DD, the viewer's); `open` a post. */
export type CalendarState = { view: CalendarView; show: CalendarShow; at: string | null; open: string | null; filter: CalendarFilter };

export const NO_FILTER: CalendarFilter = { net: "", cat: "", camp: "", ghosts: true };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A post id: a cuid, the same shape lib/social/list-back.ts accepts. */
const POST_ID = /^c[a-z0-9]{20,32}$/;

/** A real calendar day as YYYY-MM-DD, else null ("2026-02-30" is not one). */
export function validDay(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = DAY.exec(raw);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(y, mo - 1, d);
  return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d && y >= 2000 && y <= 2100 ? raw : null;
}

const short = (v: unknown, max = 120): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * The address read back. `view=calendar` (the old Calendar button) reads as Month; anything unknown falls back to
 * the default rather than failing the page.
 */
export function readState(sp: Record<string, string | string[] | undefined>): CalendarState {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const view = one("view");
  const show = one("show");
  const open = one("open");
  return {
    view: view === "week" || view === "agenda" ? view : "month",
    show: show === "articles" || show === "posts" ? show : "all",
    at: validDay(one("at")),
    open: typeof open === "string" && POST_ID.test(open) ? open : null,
    filter: { net: short(one("net"), 40), cat: short(one("cat")), camp: short(one("camp"), 40), ghosts: one("ghosts") !== "0" },
  };
}

/**
 * A value in the address. encodeURIComponent leaves `! ' ( ) * ~` as they are, and the per-post actions take a
 * `back` only when every character of it is one lib/social/list-back.ts allows — so those are escaped too.
 */
function enc(v: string): string {
  return encodeURIComponent(v).replace(/[!'()*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * The calendar's address for a state (with `patch` over it): defaults left out, always the same order, and never
 * a flash (`ok`, `err`), so it is also the `back` every action from the screen returns to. The articles' month
 * keeps none of the posts' state: it has its own month stepper.
 */
export function calendarHref(state: CalendarState, patch: Partial<CalendarState> = {}): string {
  const s = { ...state, ...patch, filter: patch.filter ?? state.filter };
  if (s.show === "articles") return `${CALENDAR_PATH}?show=articles`;
  const q: string[] = [];
  if (s.show === "posts") q.push("show=posts");
  if (s.view !== "month") q.push(`view=${s.view}`);
  if (s.at && validDay(s.at)) q.push(`at=${s.at}`);
  if (s.open && POST_ID.test(s.open)) q.push(`open=${s.open}`);
  if (s.filter.net) q.push(`net=${enc(s.filter.net)}`);
  if (s.filter.cat) q.push(`cat=${enc(s.filter.cat)}`);
  if (s.filter.camp) q.push(`camp=${enc(s.filter.camp)}`);
  if (!s.filter.ghosts) q.push("ghosts=0");
  return q.length ? `${CALENDAR_PATH}?${q.join("&")}` : CALENDAR_PATH;
}

/** What a chip is (E-SOC-12): scheduled; proposed = a draft carrying a time; held = waiting on review; draft = no time. */
export type ChipKind = "scheduled" | "proposed" | "held" | "draft";

/** The kind the page has always given a post. */
export function chipKind(p: { status: string; approval: string | null; scheduledAt: unknown }): ChipKind {
  if (p.status === "scheduled") return "scheduled";
  if (p.approval === "pending" || p.approval === "changes") return "held";
  return p.scheduledAt ? "proposed" : "draft";
}

/** The panel's type line. "Queued" when the post sits on one of the schedule's slots, else "Scheduled". */
export function typeLabel(kind: ChipKind, held: "pending" | "changes" | undefined, onSlot: boolean): string {
  switch (kind) {
    case "scheduled": return onSlot ? "Queued" : "Scheduled";
    case "proposed": return "Proposed, not scheduled yet";
    case "held": return held === "changes" ? "Changes requested" : "Awaiting approval";
    default: return "Draft, no time yet";
  }
}

/** The small line under a ghost chip, as the chips always said it; nothing for a plain post. */
export function chipNote(kind: ChipKind, held: "pending" | "changes" | undefined): string | null {
  if (kind === "proposed") return "proposed, not scheduled yet";
  if (kind === "held") return held === "changes" ? "changes requested" : "awaiting approval";
  return null;
}

/** Shown under the filters: proposed and held posts are the ghosts the checkbox hides. */
export function matchesFilter(p: { kind: ChipKind; providers: string[]; category: string | null; campaignId: string | null }, f: CalendarFilter): boolean {
  return (f.ghosts || p.kind === "scheduled" || p.kind === "draft")
    && (!f.net || p.providers.includes(f.net))
    && (!f.cat || (f.cat === "__none__" ? !p.category : p.category === f.cat))
    && (!f.camp || p.campaignId === f.camp);
}

/** How many filters are on: the Filters button's number. */
export function filtersOn(f: CalendarFilter): number {
  return [f.net, f.cat, f.camp].filter(Boolean).length + (f.ghosts ? 0 : 1);
}

/** Which selects the Filters fold holds — the same conditions the filters row always had. */
export function filterFields(counts: { networks: number; categories: number; campaigns: number }): { net: boolean; cat: boolean; camp: boolean } {
  return { net: counts.networks > 1, cat: counts.categories > 0, camp: counts.campaigns > 0 };
}

export function hiddenLine(n: number): string | null {
  return n > 0 ? `${n} hidden by these filters` : null;
}

/** The bar for ticked posts, once one is ticked. */
export function tickedLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "1 ticked: tick another to move them together."
    : `${n} ticked: drag one and the others move with it, keeping their spacing.`;
}

/**
 * The one line above the grid for the drafts with no time: how many, how to give one a time, and Queue all — which
 * was in the old controls row under the same condition (drafts that aren't held, and a posting schedule to fill).
 * Shown while either has something to say.
 */
export function draftLine(c: { undated: number; queueable: number; heldDrafts: number; hasSlots: boolean; view: CalendarView; filtered?: boolean }): {
  head: string;
  hint: string | null;
  queue: { label: string; title: string } | null;
} | null {
  const queue = c.queueable > 0 && c.hasSlots
    ? {
        label: `Queue all ${c.queueable} draft${c.queueable === 1 ? "" : "s"}`,
        title: `Fill the free slots with drafts, oldest first. A draft that already has a date is scheduled at that date instead${c.heldDrafts ? `; ${c.heldDrafts} held draft${c.heldDrafts === 1 ? " stays" : "s stay"} in Drafts` : ""}.`,
      }
    : null;
  if (c.undated <= 0 && !queue) return null;
  // `undated` counts the drafts the filters let through: with filters on, none shown is not "every draft has a time".
  const head = c.undated > 0
    ? `${c.undated} draft${c.undated === 1 ? " has" : "s have"} no time yet${c.filtered ? " among these filters" : ""}.`
    : c.filtered ? "No draft with no time matches these filters." : "Every draft has a time.";
  const hint = c.undated <= 0
    ? null
    : c.view === "week"
      ? "Drag one onto an hour (it snaps to the half hour) or onto a free slot for its exact time, or press it for Move to"
      : "Drag one onto a free slot for that time or onto a day (09:00), or press it for Move to";
  return { head, hint, queue };
}

/**
 * The drafts Queue all takes — ONE rule for its button's count and for `queueAllDraftsAction`: not parked by a person
 * (SOC-04), not on review (waiting, or sent back), and not waiting for a first review when this person's posts need
 * one. Until 2026-12-08 the button counted every draft that wasn't parked, so a sent-back draft made "Queue all 9" queue
 * eight.
 */
export function queueAllTakes(d: { heldAt: unknown; approval: string | null }, needsReview: boolean): boolean {
  return !d.heldAt && d.approval !== "pending" && d.approval !== "changes" && !(needsReview && d.approval === null);
}

/** Every action the panel can hold. */
export type PanelKey =
  | "approvals" | "edit" | "publish" | "submit" | "retry"
  | "queue" | "unschedule" | "duplicate" | "open" | "delete";

export type PanelContext = { admin: boolean; approvalOn: boolean; canQueue: boolean };

/**
 * The panel's buttons and its ⋯ menu, in the order they are drawn. Each is what the page's post card (the agenda and
 * the Drafts list under the grid, before 2026-12-08) offered, under its condition:
 * - a held post (waiting, or sent back) is decided on Approvals — the chip's own link said so, and an admin's
 *   Approve / For a time… / Request changes live there for that post;
 * - Edit while it hasn't gone (draft, scheduled), Edit and resubmit when it is held;
 * - Post now for an unsent post that isn't held, unless the workspace needs approval and this is not an admin;
 * - Submit for approval for a draft or scheduled post nobody reviewed, from a non-admin, when approval is on;
 * - Retry for a failed or partly posted post;
 * - Queue for an unsent post that isn't held, when there is a schedule, unless it still needs submitting;
 * - Cancel (back to drafts) for a scheduled post; Duplicate always; the post's page once it has gone;
 * - Delete in the statuses a post may be deleted in.
 */
export function panelActions(p: { status: string; approval: string | null }, ctx: PanelContext): { buttons: PanelKey[]; menu: PanelKey[] } {
  const editable = p.status === "draft" || p.status === "scheduled";
  const held = p.approval === "pending" || p.approval === "changes";
  const unsent = editable && !held;
  const needsSubmit = ctx.approvalOn && !ctx.admin && p.approval === null;
  const buttons: PanelKey[] = [];
  const menu: PanelKey[] = [];
  if (held) buttons.push("approvals");
  if (editable) buttons.push("edit");
  if (unsent && !(ctx.approvalOn && !ctx.admin)) buttons.push("publish");
  if (needsSubmit && editable) buttons.push("submit");
  if (p.status === "failed" || p.status === "partial") buttons.push("retry");
  if (unsent && ctx.canQueue && !needsSubmit) menu.push("queue");
  if (p.status === "scheduled") menu.push("unschedule");
  menu.push("duplicate");
  if (!editable) menu.push("open");
  if (DELETABLE_POST_STATUSES.includes(p.status)) menu.push("delete");
  return { buttons, menu };
}

/** Each action's words: its label, and a short line for a menu entry. */
export const PANEL_TEXT: Record<PanelKey, { label: string; hint: string }> = {
  approvals: { label: "Open on Approvals", hint: "It is decided there" },
  edit: { label: "Edit", hint: "Opens the editor; saving brings you back here" },
  publish: { label: "Post now", hint: "Sends it to its accounts at once" },
  submit: { label: "Submit for approval", hint: "An admin approves it before it can go out" },
  retry: { label: "Retry the networks that failed", hint: "Only the networks that failed are sent again" },
  queue: { label: "Queue", hint: "Moves it to the next free slot on the posting schedule" },
  unschedule: { label: "Cancel", hint: "Back to Drafts, off the calendar, and held there" },
  duplicate: { label: "Duplicate", hint: "A copy goes to Drafts" },
  open: { label: "Open the post’s page", hint: "Each network’s result, link and error" },
  delete: { label: "Delete", hint: "Asks first" },
};

/** Move to is the date box each chip carried: any post with a time or none, unless it is held (its path is review). */
export function canMove(p: { status: string; approval: string | null }): boolean {
  return (p.status === "draft" || p.status === "scheduled") && p.approval !== "pending" && p.approval !== "changes";
}

/** Only a post with a time that isn't held can be ticked (and so moved with others). */
export function canTick(p: { scheduledAt: string | null; kind: ChipKind }): boolean {
  return !!p.scheduledAt && p.kind !== "held";
}

const TIME = /^(\d{2}):(\d{2})$/;

/** A local Date from Move to's day and time, else null. */
export function localAt(day: string, time: string): Date | null {
  const d = validDay(day);
  const t = TIME.exec(time);
  if (!d || !t) return null;
  const [h, m] = [Number(t[1]), Number(t[2])];
  if (h > 23 || m > 59) return null;
  const [y, mo, dd] = d.split("-").map(Number);
  return new Date(y, mo - 1, dd, h, m, 0, 0);
}

/**
 * Where Move to sends the open post — and, when it is ticked with others, where they go: by the same number of days,
 * each keeping its own time of day shifted by the same minutes (wall clock, so a clock-change day still counts as
 * one day). Moving only the day is the old month date box's move; moving the time too is the week box's.
 */
export function moveTargets(
  open: { id: string; scheduledAt: string | null },
  ticked: Array<{ id: string; scheduledAt: string }>,
  day: string,
  time: string,
): Array<{ id: string; target: Date }> | null {
  const target = localAt(day, time);
  if (!target) return null;
  // Alone unless it has a time and is ticked: moving the only ticked post by its own shift lands it on `target` too.
  if (!open.scheduledAt || !ticked.some((t) => t.id === open.id)) return [{ id: open.id, target }];
  const was = new Date(open.scheduledAt);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(target) - midnight(was)) / 86_400_000);
  const minutes = (target.getHours() * 60 + target.getMinutes()) - (was.getHours() * 60 + was.getMinutes());
  return ticked.map((t) => {
    const at = new Date(t.scheduledAt);
    return { id: t.id, target: new Date(at.getFullYear(), at.getMonth(), at.getDate() + days, at.getHours(), at.getMinutes() + minutes, 0, 0) };
  });
}

/** Move to's starting values: the post's own day and time, or blank and 09:00 for a draft with none. */
export function moveDefaults(scheduledAt: string | null): { day: string; time: string } {
  if (!scheduledAt) return { day: "", time: "09:00" };
  const d = new Date(scheduledAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  return { day: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

/**
 * The agenda: scheduled posts by day, soonest first, each day and time read in the POSTING time zone — the server is
 * UTC and the agenda always was a list in the workspace's zone, so an evening post doesn't sit under tomorrow.
 */
export function agendaDays<T extends { scheduledAt: string | null; status: string }>(
  posts: T[],
  timeZone: string,
): Array<{ key: string; label: string; posts: Array<{ post: T; time: string }> }> {
  const sorted = posts
    .filter((p) => p.status === "scheduled" && p.scheduledAt)
    .sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());
  const out: Array<{ key: string; label: string; posts: Array<{ post: T; time: string }> }> = [];
  for (const p of sorted) {
    const at = new Date(p.scheduledAt!);
    const label = at.toLocaleDateString("en-GB", { timeZone, weekday: "long", day: "2-digit", month: "short" });
    const time = at.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
    const last = out[out.length - 1];
    if (last && last.label === label) last.posts.push({ post: p, time });
    else out.push({ key: label, label, posts: [{ post: p, time }] });
  }
  return out;
}

/**
 * The panel's line under the post: who, when it was added, and what it is filed under — what the old card's chips
 * said (category, Topic, campaign, evergreen, recycled), in one line.
 */
export function panelMeta(p: { by: string; added: string; category: string | null; topic: string | null; campaign: string | null; evergreen: boolean; recycled: boolean }): string {
  const parts = [`By ${p.by}`, `added ${p.added}`];
  if (p.category) parts.push(p.category);
  if (p.topic) parts.push(`Topic: ${p.topic}`);
  if (p.campaign) parts.push(`Campaign: ${p.campaign}`);
  if (p.evergreen) parts.push("evergreen");
  if (p.recycled) parts.push("recycled from an evergreen post");
  return parts.join(" · ");
}

/** The post the address opens, if it is on the calendar (a post that went out, or was deleted, opens nothing). */
export function pickOpenPost<T extends { id: string }>(posts: T[], open: string | null): T | null {
  return open ? posts.find((p) => p.id === open) ?? null : null;
}
