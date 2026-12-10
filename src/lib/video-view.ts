// Video as two screens (2026-12-09, the owner's "Build Video" after the "Video" mock-ups): the overview, /studio, is
// ONE list of the scripts in draft with one next step a row; one script, /scripts/[id], opens on its words with the
// outline, the chat and the versions beside them. Pure decisions only — the pages read the rows and draw; nothing
// here touches the database. ⚠ A redesign moves functions: `headButtons` is the old header's buttons under the old
// header's conditions, and the eval holds it to them.

export type Only = "all" | "empty" | "written";

/** One script in draft, as the overview reads it. */
export type ScriptRowInput = {
  id: string;
  title: string;
  workflow: string;
  wordCount: number;
  durationSeconds: number;
  updatedAt: Date;
  channelName: string;
  /** The plan's outline has been written (the canvas's `outline.markdown`). */
  hasOutline: boolean;
  /** An agent run on it is queued or running. */
  agentRunning: boolean;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"];

/** "12 Aug" in the posting zone — the app's short date ("Sept", "June", "July"). */
export function shortDay(d: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, day: "numeric", month: "numeric" }).formatToParts(d);
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1");
  return `${day} ${MONTHS[month - 1]}`;
}

/** Minutes and seconds of a spoken read: 33 → "0:33", 754 → "12:34". */
export function mmss(seconds: number): string {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The editor a script opens in. */
export function workflowName(workflow: string): string {
  return workflow === "builder" ? "Builder" : "Canvas";
}

/** Where a script opens: the builder's steps for a builder script, else the canvas. */
export function scriptHref(s: { id: string; workflow: string }): string {
  return s.workflow === "builder" ? `/scripts/${s.id}/builder` : `/scripts/${s.id}`;
}

/** The chip a row wears. An agent run outranks the words: what it writes replaces them. */
export function rowState(s: Pick<ScriptRowInput, "wordCount" | "agentRunning">): { label: string; hue: "blue" | "green" | "amber" } {
  if (s.agentRunning) return { label: "Agent writing", hue: "blue" };
  return s.wordCount > 0 ? { label: "Written", hue: "green" } : { label: "No words yet", hue: "amber" };
}

/** The line under a row's title: the editor, the channel when there are several, where the words are, when it changed. */
export function rowLine(s: ScriptRowInput, timeZone: string, manyChannels: boolean): string {
  const where = s.agentRunning
    ? "the agent is writing it"
    : s.wordCount > 0
      ? `${s.wordCount.toLocaleString("en-US")} word${s.wordCount === 1 ? "" : "s"} · about ${mmss(s.durationSeconds)} spoken`
      : s.workflow === "builder"
        ? "no words yet: go on with its steps"
        : s.hasOutline
          ? "outline ready: write the script from it"
          : "no words yet: run the agent on it, or answer its plan first";
  return [workflowName(s.workflow), manyChannels ? s.channelName : null, where, `updated ${shortDay(s.updatedAt, timeZone)}`].filter(Boolean).join(" · ");
}

/** A row's one button. A viewer only reads, so for them it is always Open. */
export function rowNext(s: Pick<ScriptRowInput, "wordCount" | "agentRunning">, editor: boolean): string {
  if (!editor || s.agentRunning || s.wordCount > 0) return "Open";
  return "Write it";
}

export function readOnly(v: unknown): Only {
  return v === "empty" || v === "written" ? v : "all";
}

/** Which rows a chip keeps. */
export function keepRow(only: Only, wordCount: number): boolean {
  if (only === "empty") return wordCount === 0;
  if (only === "written") return wordCount > 0;
  return true;
}

export type StudioQuery = { only: Only; ch: string | null };

/** The overview's address: the chip and the channel, nothing else. */
export function readStudioQuery(sp: Record<string, string | string[] | undefined>, channelIds: readonly string[]): StudioQuery {
  const one = (k: string) => (Array.isArray(sp[k]) ? (sp[k] as string[])[0] : (sp[k] as string | undefined));
  const ch = one("ch");
  return { only: readOnly(one("only")), ch: ch && channelIds.includes(ch) ? ch : null };
}

export function studioHref(q: Partial<StudioQuery>): string {
  const p = new URLSearchParams();
  if (q.only && q.only !== "all") p.set("only", q.only);
  if (q.ch) p.set("ch", q.ch);
  const s = p.toString();
  return s ? `/studio?${s}` : "/studio";
}

/** The three chips, each with its count and whether it is the one picked. */
export function chips(counts: { empty: number; written: number }, only: Only): { key: Only; label: string; n: number; on: boolean }[] {
  return [
    { key: "all", label: "All", n: counts.empty + counts.written, on: only === "all" },
    { key: "empty", label: "No words yet", n: counts.empty, on: only === "empty" },
    { key: "written", label: "Written", n: counts.written, on: only === "written" },
  ];
}

/** The overview's one sentence. */
export function videoSentence(drafts: number, rendering: number): string {
  if (drafts === 0 && rendering === 0) return "No script is in draft, and nothing is rendering.";
  const a = `${drafts} script${drafts === 1 ? "" : "s"} in draft.`;
  const b = rendering ? `${rendering} render${rendering === 1 ? "" : "s"} running.` : "Nothing is rendering.";
  return `${a} ${b}`;
}

/** Said under the list when it shows fewer than the chip counts. */
export function shownLine(shown: number, total: number): string | null {
  if (total <= shown) return null;
  return `The ${shown} most recently changed of ${total}. Every script is under Scripts.`;
}

/** What an empty list says: nothing in draft at all, or nothing under this chip. */
export function emptyLine(only: Only, total: number): string {
  if (total === 0 || only === "all") return "No script is in draft. A new script, or one drafted from an approved video idea, shows here.";
  return only === "empty" ? "Every script in draft has words." : "No script in draft has words yet.";
}

/** "Every script of the channel": the picked channel's list, else the channel in use's, else the Scripts tab. */
export function everyScriptHref(ch: string | null, activeId: string | null): string {
  const id = ch ?? activeId;
  return id ? `/channels/${id}/scripts` : "/scripts";
}

// ── One script ──────────────────────────────────────────────────────────────────────────────────────────────────

export type View = "plan" | "script" | "shots";
export type Fold = "settings" | "chat" | "versions";

/**
 * Which part of the script shows. An address that names one gets it; otherwise a script with words opens on them and
 * one without on its plan (where the words start). The old `?tab=chat` and `?tab=history` name folds now, not parts.
 */
export function viewFromAddress(tab: string | undefined, hasBody: boolean): View {
  if (tab === "plan" || tab === "script" || tab === "shots") return tab;
  return hasBody ? "script" : "plan";
}

/** Which fold beside the words is open: `open=` names one; the old chat and history tabs open the chat and versions. */
export function foldFromAddress(tab: string | undefined, open: string | undefined): Fold | null {
  if (open === "settings" || open === "chat" || open === "versions") return open;
  if (tab === "chat") return "chat";
  if (tab === "history") return "versions";
  return null;
}

export function viewHref(id: string, view: View): string {
  return `/scripts/${id}?tab=${view}`;
}

export type HeadInput = { editor: boolean; hasBody: boolean; agentInFlight: boolean; isShort: boolean };
export type MoreItem = "cutShort" | "track" | "builder" | "startOver";

/**
 * The head line's buttons, under the old header's conditions (2026-12-09): Run Agent for an editor while no run is
 * in flight; Cut a Short for an editor once there are words, never on a Short; Publish once there are words, for
 * everyone; Track in production, Builder mode and Start over for an editor. ONE is filled: Publish when there are
 * words, else the agent. Cut a Short, Track, Builder and Start over fold under More.
 */
export function headButtons(h: HeadInput): { run: false | "Run the agent" | "Re-run the agent"; publish: boolean; primary: "publish" | "run" | null; more: MoreItem[] } {
  const run = h.editor && !h.agentInFlight ? (h.hasBody ? "Re-run the agent" : "Run the agent") : false;
  const publish = h.hasBody;
  const more: MoreItem[] = [];
  if (h.editor && h.hasBody && !h.isShort) more.push("cutShort");
  if (h.editor) more.push("track", "builder", "startOver");
  return { run, publish, primary: publish ? "publish" : run ? "run" : null, more };
}

/** The folded settings line, worded as the pickers word them. */
export function settingsLine(model: string, template: string, voice: string): string {
  return `Model: ${model} · template: ${template} · voice: ${voice}`;
}

/** Beside the part picker: how long the words read, or that there are none. */
export function wordsLine(words: number, seconds: number): string {
  if (words <= 0) return "No words yet";
  return `${words.toLocaleString("en-US")} word${words === 1 ? "" : "s"} · about ${mmss(seconds)} spoken`;
}

/** The chat fold's summary. */
export function chatSummary(linked: boolean, messages: number): string {
  if (!linked) return "No chat linked to this script";
  if (messages === 0) return "No messages yet";
  return `${messages.toLocaleString("en-US")} message${messages === 1 ? "" : "s"}`;
}

/** The versions fold's summary: how many are kept; comparing needs two. */
export function versionsSummary(kept: number): string {
  if (kept <= 0) return "None yet: each run and rewrite keeps the words before it";
  return kept === 1 ? "1 kept" : `${kept.toLocaleString("en-US")} kept · compare any two`;
}
