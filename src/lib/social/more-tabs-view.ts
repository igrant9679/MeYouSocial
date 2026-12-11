// Social posts' last four tabs: Overview (/distribute), Captions (/social/captions), Evergreen
// (/social/evergreen) and RSS (/social/rss) — 2026-12-11, the owner's "Social posts' last four", after the
// mock-ups on the third canvas. Pure: no db, no React. A redesign moves functions; it adds and removes none, so
// every control below carries the OLD page's condition (`*Controls`), and `npm run eval:social-more` checks it.

import type { EvergreenState } from "./evergreen-rules";

// ── Overview ────────────────────────────────────────────────────────────────

/** How many of the next sends the Overview lists; the rest are one link away on Queue. */
export const OVERVIEW_QUEUE_ROWS = 5;

/** The head's one sentence. */
export function overviewSentence(connected: number, next: { when: string; tz: string } | null, scheduled: number): string {
  if (connected === 0) return "No social account is connected yet. Connect one under Settings → Connections and the queue comes alive.";
  if (next) return `Next send ${next.when} (${next.tz}). ${scheduled} in the queue.`;
  return "Nothing in the queue. Approved drafts take the next free slot; write a post or queue a draft.";
}

export type OverviewFigure = { key: string; n: string; label: string; href: string; warn: boolean };

/**
 * The five figures, each linking to the list it counts. A figure with no base (`freeSlots` null: no posting slots
 * set) is a dash, never a zero. The free-slot figure warns at 0: nothing new can claim a time in the next week.
 */
export function overviewFigures(c: { scheduled: number; drafts: number; unread: number; posted30: number; freeSlots: number | null }): OverviewFigure[] {
  const s = (n: number, one: string, many: string) => (n === 1 ? one : many);
  return [
    { key: "scheduled", n: String(c.scheduled), label: "scheduled", href: "/social/queue", warn: false },
    { key: "drafts", n: String(c.drafts), label: s(c.drafts, "draft", "drafts"), href: "/social/drafts", warn: false },
    { key: "replies", n: String(c.unread), label: s(c.unread, "reply waiting", "replies waiting"), href: "/social/engage", warn: false },
    { key: "published", n: String(c.posted30), label: "published in 30 days", href: "/social/performance", warn: false },
    c.freeSlots == null
      ? { key: "slots", n: "—", label: "free slots: no posting slots set", href: "/setup/schedule", warn: true }
      : { key: "slots", n: String(c.freeSlots), label: s(c.freeSlots, "free slot in the next 7 days", "free slots in the next 7 days"), href: "/setup/schedule", warn: c.freeSlots === 0 },
  ];
}

const ATTENTION_TAGS: Record<string, string> = {
  "zernio-missing": "Can't publish",
  "no-accounts": "No accounts",
  "accounts-broken": "Account",
  "accounts-grumbling": "Account",
  "health-unknown": "Account",
  "awaiting-approval": "Approval",
  "changes-requested": "Changes asked",
  "failed-legs": "Failed",
  "over-limit": "Too long",
  "needs-image": "No picture",
  "no-slots": "Slots",
  "no-timezone": "Time zone",
  "drafts-idle": "Drafts",
};

/** A short tag before an attention item's title; null for a kind this list doesn't know (the title stands alone). */
export function attentionTag(kind: string): string | null {
  return ATTENTION_TAGS[kind] ?? null;
}

/**
 * Which item's button is the page's ONE filled button: the first warning this role can act on. Null when there is
 * none, and then New post is filled (when the role may write one).
 */
export function primaryFix<T extends { severity: string; href: string }>(items: T[], canGo: (href: string) => boolean): T | null {
  return items.find((a) => a.severity === "warn" && canGo(a.href)) ?? null;
}

/** The replies line beside the lists. */
export function repliesLine(unread: number): string {
  return unread === 0
    ? "None waiting. Facebook and Instagram messages can be answered only within 24 hours."
    : `${unread} ${unread === 1 ? "reply is" : "replies are"} waiting. Facebook and Instagram messages can be answered only within 24 hours of the person's message.`;
}

// ── Captions ────────────────────────────────────────────────────────────────

const CUID = /^c[a-z0-9]{20,32}$/;

export const SCENARIO_KEYS = ["special_days", "campaign", "images", "countdown"] as const;
export type ScenarioKey = (typeof SCENARIO_KEYS)[number];
export const ADD_WAYS = ["one", "paste", "library"] as const;
export type AddWay = (typeof ADD_WAYS)[number];

/** The view in the address: which scenario, which way of adding days is unfolded, and the day being edited. */
export function readCaptionsState(sp: { s?: string; add?: string; edit?: string }): { s: ScenarioKey; add: AddWay | null; edit: string | null } {
  const s = (SCENARIO_KEYS as readonly string[]).includes(sp.s ?? "") ? (sp.s as ScenarioKey) : "special_days";
  const days = s === "special_days";
  const add = days && (ADD_WAYS as readonly string[]).includes(sp.add ?? "") ? (sp.add as AddWay) : null;
  const edit = days && typeof sp.edit === "string" && CUID.test(sp.edit) ? sp.edit : null;
  return { s, add, edit };
}

/** A link to the studio, keeping what matters to that scenario. */
export function captionsHref(v: { s: ScenarioKey; month?: string | null; lib?: string | null; add?: AddWay | null; edit?: string | null }): string {
  const q = new URLSearchParams({ s: v.s });
  if (v.s === "special_days") {
    if (v.month) q.set("month", v.month);
    if (v.lib) q.set("lib", v.lib);
    if (v.add) q.set("add", v.add);
    if (v.edit && CUID.test(v.edit)) q.set("edit", v.edit);
  }
  return `/social/captions?${q.toString()}`;
}

/** The holiday library is shown while the month's list is empty, or when it was asked for. */
export function libraryShown(daysOnList: number, add: AddWay | null): boolean {
  return daysOnList === 0 || add === "library";
}

/** The write button under the month's days: disabled, with a reason, until a day is picked. */
export function writeDaysButton(picked: number): { label: string; disabled: boolean; note: string | null } {
  return {
    label: `Write captions for ${picked} picked day${picked === 1 ? "" : "s"}`,
    disabled: picked === 0,
    note: picked === 0 ? "Pick at least one day above first." : null,
  };
}

/** The fields the Pick button posts: the row as it is, with `selected` flipped. */
export function pickToggleFields(d: { selected: boolean; verified: boolean; note: string | null; day: string }): Record<string, string> {
  const f: Record<string, string> = { day: d.day, note: d.note ?? "" };
  if (!d.selected) f.selected = "on";
  if (d.verified) f.verified = "on";
  return f;
}

/** One batch, as the side list says it: in review until a caption became a post. */
export function batchLine(items: Array<{ postId: string | null; flags?: unknown[] | null }>): { inReview: boolean; line: string } {
  const made = items.filter((i) => i.postId).length;
  const flagged = items.filter((i) => i.flags?.length).length;
  const n = `${items.length} caption${items.length === 1 ? "" : "s"}`;
  return {
    inReview: made === 0,
    line: made ? `${n} · ${made} posted to the queue or drafts` : `${n} · in review${flagged ? ` · ${flagged} flagged` : ""}`,
  };
}

/** What a person may do on the studio: an editor writes, everyone sees the batches. */
export function captionsControls(editor: boolean): { write: boolean; editDays: boolean; batches: boolean } {
  return { write: editor, editDays: editor, batches: true };
}

// ── Evergreen ───────────────────────────────────────────────────────────────

export const EVERGREEN_CHIPS = [
  ["all", "All"],
  ["due", "Due"],
  ["cooling", "Cooling down"],
  ["in_flight", "A copy queued"],
  ["not_sent", "Not sent yet"],
  ["done", "Done"],
] as const;
export type EvergreenChip = (typeof EVERGREEN_CHIPS)[number][0];

/** Which chip a post's state falls under: finished, ended and off are all Done. */
export function chipOf(kind: EvergreenState["kind"]): Exclude<EvergreenChip, "all"> {
  return kind === "finished" || kind === "ended" || kind === "off" ? "done" : kind;
}

/** The view in the address: the chip, and the post opened. */
export function readEvergreenState(sp: { only?: string; open?: string }): { only: EvergreenChip; open: string | null } {
  const only = EVERGREEN_CHIPS.some(([k]) => k === sp.only) ? (sp.only as EvergreenChip) : "all";
  return { only, open: typeof sp.open === "string" && CUID.test(sp.open) ? sp.open : null };
}

export function evergreenHref(v: { only: EvergreenChip; open?: string | null }): string {
  const q = new URLSearchParams();
  if (v.only !== "all") q.set("only", v.only);
  if (v.open) q.set("open", v.open);
  const s = q.toString();
  return `/social/evergreen${s ? `?${s}` : ""}`;
}

export function evergreenCounts(kinds: EvergreenState["kind"][]): Record<EvergreenChip, number> {
  const c: Record<EvergreenChip, number> = { all: kinds.length, due: 0, cooling: 0, in_flight: 0, not_sent: 0, done: 0 };
  for (const k of kinds) c[chipOf(k)]++;
  return c;
}

/** The row opened: the one asked for when it is in the list, else the first. */
export function pickOpen<T extends { id: string }>(rows: T[], open: string | null): T | null {
  return rows.find((r) => r.id === open) ?? rows[0] ?? null;
}

/**
 * Why due posts don't go out, when they can't: the recycler (lib/social/evergreen.ts) only fills free slots in the
 * next 7 days, and skips a workspace whose social queue (or everything) is paused. Null when nothing holds them.
 */
export function slotWait(v: { fill: boolean; due: number; paused: boolean; slotsSet: boolean; free7: number }): string | null {
  if (!v.fill || v.due === 0) return null;
  const all = v.due === 1 ? "The 1 due post" : `All ${v.due} due posts`;
  if (v.paused) return `${all} wait: posting is paused, and nothing recycles until it resumes.`;
  if (!v.slotsSet) return `${all} wait: no posting slots are set, so there is no time to put a copy in.`;
  if (v.free7 === 0) return `${all} wait: the next 7 days have no free posting slot. A copy only takes a free slot in the coming week.`;
  return null;
}

/** A state as its chip says it. `waiting`: due, but `slotWait` says nothing can go out. */
export function evergreenStateLabel(state: EvergreenState, fmt: (d: Date) => string, waiting: boolean): { label: string; hue: string } {
  switch (state.kind) {
    case "due": return waiting ? { label: "Due — waiting for a free slot", hue: "amber" } : { label: "Due — next free slot", hue: "green" };
    case "cooling": return { label: `Next out after ${fmt(state.until)}`, hue: "blue" };
    case "in_flight": return { label: "A copy is queued", hue: "violet" };
    case "finished": return { label: `Done — recycled ${state.max}×`, hue: "slate" };
    case "ended": return { label: `Ended ${fmt(state.until)}`, hue: "slate" };
    case "not_sent": return { label: "Recycles once it has gone out", hue: "amber" };
    default: return { label: "Off", hue: "slate" };
  }
}

/** What a person may do with an evergreen post: the old row gave Settings, Stop recycling and Open to editors only. */
export function evergreenControls(editor: boolean): Array<"settings" | "stop" | "open"> {
  return editor ? ["settings", "stop", "open"] : [];
}

// ── RSS ─────────────────────────────────────────────────────────────────────

export function readRssState(sp: { open?: string; add?: string }): { open: string | null; add: boolean } {
  return { open: typeof sp.open === "string" && CUID.test(sp.open) ? sp.open : null, add: sp.add === "1" };
}

export function rssHref(v: { open?: string | null; add?: boolean }): string {
  const q = new URLSearchParams();
  if (v.open) q.set("open", v.open);
  if (v.add) q.set("add", "1");
  const s = q.toString();
  return `/social/rss${s ? `?${s}` : ""}`;
}

/** The follow form is unfolded while nothing is followed, or when asked for. Viewers never see it. */
export function rssFormOpen(feeds: number, add: boolean, editor: boolean): boolean {
  return editor && (feeds === 0 || add);
}

/**
 * Where an RSS action returns: the page, with the feed it acted on still open (or the follow form unfolded again
 * after a refused follow), and what the action said. An open id that isn't a cuid is dropped.
 */
export function rssBack(v: { open?: string | null; add?: boolean }, msg: { ok?: string; err?: string }): string {
  const q = new URLSearchParams();
  if (v.open && CUID.test(v.open)) q.set("open", v.open);
  if (v.add) q.set("add", "1");
  if (msg.ok) q.set("ok", msg.ok);
  else q.set("err", msg.err ?? "");
  return `/social/rss?${q.toString()}`;
}

export function feedState(f: { active: boolean; lastError: string | null }): { label: string; hue: string } {
  if (!f.active) return { label: "Paused", hue: "slate" };
  if (f.lastError) return { label: "Last read failed", hue: "rose" };
  return { label: "Following", hue: "green" };
}

/** What a person may do with a feed: the old card gave Check now, Pause or Resume, Delete and its settings to editors only. */
export function rssControls(editor: boolean): Array<"check" | "pause" | "delete" | "settings"> {
  return editor ? ["check", "pause", "delete", "settings"] : [];
}
