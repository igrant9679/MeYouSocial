// Video's tabs (2026-12-10, the owner's "Mock up the Video tabs and keep going", after the "Video's tabs" mock-ups):
// Scripts (every script of a channel, found and filtered), a script in builder mode (ten steps across the top, one at a
// time), Thumbnails (make, and everything made beside it), Renders (one list, one button a row, the rest under ⋯) and
// Production (the board; its pages are the stage strip's second row). Pure decisions only — the pages read the rows
// and draw; nothing here touches the database.
// ⚠ A redesign moves functions: `renderControls` and `cardControls` are the old pages' buttons under the old pages'
// conditions, and scripts/video-tabs-eval.mts holds them to it.

export type Q = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "").trim();

// ── Scripts ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** A script's stored status, in words. `draft` is the default; the agent sets `ready`. */
export function statusName(status: string): string {
  if (status === "draft") return "In draft";
  if (status === "ready") return "Ready";
  if (status === "published") return "Published";
  const s = status.replace(/[_-]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : "No status";
}

/** The chip a status wears: draft amber, ready green, published blue, anything else indigo. */
export function statusHue(status: string): "amber" | "green" | "blue" | "indigo" {
  return status === "draft" ? "amber" : status === "ready" ? "green" : status === "published" ? "blue" : "indigo";
}

export type ScriptsQuery = { q: string; only: string; order: "edited" | "title" };

/** The Scripts tab's view, read from the address: `q` searches titles, `only` is a status, `order` edited or title. */
export function readScriptsQuery(sp: Q): ScriptsQuery {
  const only = one(sp.only).toLowerCase();
  return {
    q: one(sp.q).slice(0, 120),
    only: /^[a-z][a-z_-]{0,30}$/.test(only) ? only : "all",
    order: one(sp.order) === "title" ? "title" : "edited",
  };
}

/** The address of a view of a channel's scripts; the defaults are left out. */
export function scriptsHref(channelId: string, q: Partial<ScriptsQuery>): string {
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.only && q.only !== "all") p.set("only", q.only);
  if (q.order === "title") p.set("order", "title");
  const s = p.toString();
  return `/channels/${channelId}/scripts${s ? `?${s}` : ""}`;
}

const STATUS_ORDER = ["draft", "ready", "published"];

/** The status chips: All, then each status the channel has — draft, ready, published first, any other after, by name. */
export function statusChips(counts: Record<string, number>, only: string): { key: string; label: string; n: number; on: boolean }[] {
  const keys = Object.keys(counts).filter((k) => counts[k] > 0);
  keys.sort((a, b) => {
    const ia = STATUS_ORDER.indexOf(a), ib = STATUS_ORDER.indexOf(b);
    if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return a.localeCompare(b);
  });
  const total = keys.reduce((n, k) => n + counts[k], 0);
  const on = only === "all" || !keys.includes(only) ? "all" : only;
  return [{ key: "all", label: "All", n: total, on: on === "all" }, ...keys.map((k) => ({ key: k, label: statusName(k), n: counts[k], on: on === k }))];
}

/** The status the list is narrowed to: one the channel has, else all (a stale `only` never empties the page). */
export function shownStatus(counts: Record<string, number>, only: string): string | null {
  return only !== "all" && (counts[only] ?? 0) > 0 ? only : null;
}

/** "Northwind Studio has 9 scripts: 4 in draft, 3 ready, 2 published." */
export function scriptsSentence(channelName: string, counts: Record<string, number>): string {
  const chips = statusChips(counts, "all").slice(1);
  const total = chips.reduce((n, c) => n + c.n, 0);
  if (total === 0) return `${channelName} has no scripts yet.`;
  const parts = chips.map((c) => `${c.n} ${c.label.toLowerCase()}`);
  return `${channelName} has ${total} script${total === 1 ? "" : "s"}: ${parts.join(", ")}.`;
}

/** Under the list: it holds the newest 50 that match, and says so only when there are more. */
export function scriptsFoot(shown: number, matching: number, searching: boolean): string | null {
  if (matching <= shown) return null;
  return searching
    ? `The newest ${shown} of the ${matching} that match are listed.`
    : `The newest ${shown} of ${matching} are listed; a search finds any of them.`;
}

/** Why the list is empty. */
export function scriptsEmpty(q: string, status: string | null, total: number): string {
  if (q) return `No script of this channel has “${q}” in its title.`;
  if (status) return `No script is ${statusName(status).toLowerCase()}.`;
  return total === 0 ? "No scripts in this channel yet." : "No script in this group.";
}

// ── The builder ────────────────────────────────────────────────────────────────────────────────────────────────────

export const BUILDER_STEPS = ["Research", "Frame", "Title", "Thumbnail", "Hook", "Payoffs", "Draft", "Edit", "Export", "Publish"] as const;

export type BuilderFacts = {
  researchItems: number;
  framed: boolean;
  title: boolean;
  thumbnail: boolean;
  hook: boolean;
  payoffs: number;
  sections: number;
  body: boolean;
};

/** How far the steps are done — the old sidebar's rule, unchanged: the furthest step whose fact is in place. */
export function completedThrough(f: BuilderFacts): number {
  let n = 0;
  if (f.researchItems > 0) n = 1;
  if (f.framed) n = Math.max(n, 2);
  if (f.title) n = Math.max(n, 3);
  if (f.thumbnail) n = Math.max(n, 4);
  if (f.hook) n = Math.max(n, 5);
  if (f.payoffs > 0) n = Math.max(n, 6);
  if (f.sections > 0) n = Math.max(n, 7);
  if (f.body) n = Math.max(n, 8);
  return n;
}

/** The step on screen: the stored one, kept within 1–10 (a stored 0 or 11 opened a missing step before). */
export function builderStep(stored: unknown): number {
  const n = Math.round(Number(stored));
  return Number.isFinite(n) ? Math.min(10, Math.max(1, n)) : 1;
}

/**
 * ONE filled button: the step's own until the step is done, then Next. Export (9) has no one action — its four ways out
 * are equal — so Next is filled there; the last step has no Next, so it keeps its own.
 */
export function builderPrimary(step: number, done: number): "step" | "next" {
  if (step >= 10) return "step";
  return step === 9 || done >= step ? "next" : "step";
}

/** "Step 3 of 10, Title. Research and Frame are done." */
export function builderSentence(step: number, done: number): string {
  const names = BUILDER_STEPS.slice(0, Math.max(0, Math.min(10, done)));
  const head = `Step ${step} of 10, ${BUILDER_STEPS[step - 1]}.`;
  if (names.length === 0) return `${head} No step is done yet.`;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return `${head} ${list} ${names.length === 1 ? "is" : "are"} done.`;
}

/** The foot's two buttons: the step before and the step after, by name. */
export function builderNeighbours(step: number): { prev: { n: number; label: string } | null; next: { n: number; label: string } | null } {
  return {
    prev: step > 1 ? { n: step - 1, label: BUILDER_STEPS[step - 2] } : null,
    next: step < 10 ? { n: step + 1, label: `Next: ${BUILDER_STEPS[step]}` } : null,
  };
}

// ── Thumbnails ─────────────────────────────────────────────────────────────────────────────────────────────────────

export type ThumbMode = "brainstorm" | "clone";

/** The making form's mode: copy a style only when asked; anything else is four ideas (the old page's rule). */
export function thumbMode(v: string | string[] | undefined): ThumbMode {
  return one(v) === "clone" ? "clone" : "brainstorm";
}

export function thumbHref(mode: ThumbMode): string {
  return mode === "clone" ? "/thumbnails?mode=clone" : "/thumbnails";
}

/** The line under a tile: how it was made, and whether a picture was drawn for it. */
export function tileLine(mode: string, rendered: boolean): string {
  const how = mode === "clone" ? "Copied style" : mode === "brainstorm" ? "Four ideas" : statusName(mode);
  return rendered ? `${how} · rendered` : how;
}

/** "12 made in this workspace. New ones are made for Northwind Studio, the channel in use." */
export function thumbSentence(count: number, channelName: string, more: boolean): string {
  const made = count === 0 ? "None made yet." : `${more ? "The newest " + count : count} made in this workspace.`;
  return `${made} New ones are made for ${channelName}, the channel in use.`;
}

// ── Renders ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const RENDER_LABEL: Record<string, string> = { queued: "Waiting", rendering: "Rendering", done: "Done", failed: "Failed" };
const RENDER_ORDER = ["rendering", "queued", "failed", "done"];

export function renderLabel(status: string): string {
  return RENDER_LABEL[status] ?? statusName(status);
}

export type RendersQuery = { only: string; watch: string | null };

export function readRendersQuery(sp: Q): RendersQuery {
  const only = one(sp.only).toLowerCase();
  const watch = one(sp.watch);
  return { only: /^[a-z_]{1,20}$/.test(only) ? only : "all", watch: /^[A-Za-z0-9_-]{1,40}$/.test(watch) ? watch : null };
}

/** The address of a view of the renders; `watch` opens one finished render's cut under its row. */
export function rendersHref(q: Partial<RendersQuery>): string {
  const p = new URLSearchParams();
  if (q.only && q.only !== "all") p.set("only", q.only);
  if (q.watch) p.set("watch", q.watch);
  const s = p.toString();
  return `/videos${s ? `?${s}` : ""}`;
}

/** All, then each status present: rendering, waiting, failed, done. */
export function renderChips(counts: Record<string, number>, only: string): { key: string; label: string; n: number; on: boolean }[] {
  const keys = Object.keys(counts).filter((k) => counts[k] > 0);
  keys.sort((a, b) => {
    const ia = RENDER_ORDER.indexOf(a), ib = RENDER_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const total = keys.reduce((n, k) => n + counts[k], 0);
  const on = only !== "all" && keys.includes(only) ? only : "all";
  return [{ key: "all", label: "All", n: total, on: on === "all" }, ...keys.map((k) => ({ key: k, label: renderLabel(k), n: counts[k], on: on === k }))];
}

/** "7 renders. 1 rendering, 1 waiting to start, 1 failed." */
export function rendersSentence(counts: Record<string, number>): string {
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  if (total === 0) return "No renders yet.";
  const bits = [
    counts.rendering ? `${counts.rendering} rendering` : null,
    counts.queued ? `${counts.queued} waiting to start` : null,
    counts.failed ? `${counts.failed} failed` : null,
  ].filter(Boolean);
  return `${total} render${total === 1 ? "" : "s"}${total >= 50 ? " (the newest 50)" : ""}. ${bits.length ? bits.join(", ") + "." : "Nothing is running."}`;
}

export type RenderControl = "storyboard" | "retry" | "cancel" | "renderNow" | "delete" | "topic" | "watch" | "post";

/**
 * A render row's controls. The OLD row had, beside its title: Storyboard always; Retry (an editor, failed); Cancel (an
 * editor, waiting or rendering); Render now (an admin, waiting); Delete (an admin); a Topic picker (an editor, when
 * the workspace has topics); and the video itself when done. Now ONE of them is the row's button — the next step —
 * and the rest sit under ⋯, under the same conditions. `watch` opens the cut under the row, only when there is one.
 * `post` (2026-12-11, Use in a post — new, not from the old row): an editor, when `renderVideoForPost` says the
 * finished video is one stored file (`postable`); always under ⋯.
 */
export function renderControls(r: { status: string; hasVideo: boolean; postable?: boolean }, who: { admin: boolean; editor: boolean }, hasTopics: boolean): { button: RenderControl; menu: RenderControl[] } {
  const all: RenderControl[] = ["storyboard"];
  if (who.editor && r.status === "failed") all.push("retry");
  if (who.editor && (r.status === "queued" || r.status === "rendering")) all.push("cancel");
  if (who.admin && r.status === "queued") all.push("renderNow");
  if (r.status === "done" && r.hasVideo) all.push("watch");
  if (who.editor && r.status === "done" && r.postable) all.push("post");
  if (who.editor && hasTopics) all.push("topic");
  if (who.admin) all.push("delete");
  const button: RenderControl = all.includes("retry") ? "retry" : all.includes("renderNow") ? "renderNow" : all.includes("watch") ? "watch" : "storyboard";
  return { button, menu: all.filter((c) => c !== button && c !== "watch") };
}

// ── Production ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const PRODUCTION_STAGES = [
  { key: "idea", label: "Idea", hue: "amber" },
  { key: "research_writing", label: "Research and writing", hue: "blue" },
  { key: "recording", label: "Recording", hue: "violet" },
  { key: "editing", label: "Editing", hue: "indigo" },
  { key: "scheduled", label: "Scheduled", hue: "teal" },
  { key: "published", label: "Published", hue: "green" },
] as const;

/** The stage after this one, or null at the last (and for a status the board doesn't know). */
export function nextStage(status: string): (typeof PRODUCTION_STAGES)[number] | null {
  const i = PRODUCTION_STAGES.findIndex((s) => s.key === status);
  return i >= 0 ? PRODUCTION_STAGES[i + 1] ?? null : null;
}

export type CardControl = "move" | "topic" | "delete" | "project";

/**
 * A project card's controls. The OLD card had: the forward arrow (an editor, when there is a next stage), the upload
 * count linking the project page (always), a Topic picker (an editor, when the workspace has topics; else the topic's
 * name), Delete (an editor). The move is the card's one button; the rest are under ⋯.
 */
export function cardControls(p: { status: string }, editor: boolean, hasTopics: boolean): { button: "move" | null; menu: CardControl[] } {
  const menu: CardControl[] = ["project"];
  if (editor && hasTopics) menu.push("topic");
  if (editor) menu.push("delete");
  return { button: editor && nextStage(p.status) ? "move" : null, menu };
}

/** "8 videos tracked from idea to published. 2 being recorded, 1 scheduled." */
export function boardSentence(statuses: string[]): string {
  if (statuses.length === 0) return "Nothing is on the board yet.";
  const n = (k: string) => statuses.filter((s) => s === k).length;
  const bits = [
    n("recording") ? `${n("recording")} being recorded` : null,
    n("editing") ? `${n("editing")} in editing` : null,
    n("scheduled") ? `${n("scheduled")} scheduled` : null,
  ].filter(Boolean);
  const head = `${statuses.length} video${statuses.length === 1 ? "" : "s"} tracked from idea to published.`;
  return bits.length ? `${head} ${bits.join(", ")}.` : head;
}

/** The quick-add is folded behind New project; open when asked (`add=1`) or when the board is empty and it can be used. */
export function addOpen(sp: Q, projects: number, canAdd: boolean): boolean {
  return canAdd && (one(sp.add) === "1" || projects === 0);
}
