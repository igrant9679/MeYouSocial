/**
 * Settings as one list (2026-12-06, the "Settings" mock-up, the owner's "Build Settings").
 *
 * `/setup` lists every setting a workspace has, in five groups, each row with what it is set to
 * now. A small setting changes in place: Change opens the row, a sentence says what the new value
 * will do, Save writes it through the action that already owns that setting, and the page comes
 * back with "<Name> is now: <value>." and an Undo. A larger setting (People, Connections, Keys…)
 * stays a page, opened from its row.
 *
 * This file is pure — no database, no actions — so `scripts/settings-list-eval.mts` checks it
 * without a server. It owns:
 *   - the rows (`SETTINGS`) and their groups;
 *   - which action and form field each in-place row posts (`form`), resolved to real server
 *     actions on the page (a `Record<SettingAction, …>`, so a missing one fails to compile);
 *   - the words a row shows (`valueLabel`) and what a new value will do (`effectFor`);
 *   - search (`matchesSetting`), the summary lines, the Needs attention items;
 *   - the way back: an action told `back=/setup` returns to this list (`settingsDoneUrl`), with
 *     the row it changed and the value it had, which is what Undo submits.
 *
 * ⚠ The list owns no data and writes nothing itself. Every write stays with the action that
 * owns it (approval with People, the steps with Automation, the time zone with Schedule…), so
 * the audit rows, the checks and the side effects are the same from either page.
 * ⚠ For New ideas, Drafts and Social posts the engine treats "assisted" and "auto" alike
 * (blog-autopilot `unattended`), so those rows offer Off / On, never three choices that would
 * promise a difference. On keeps whichever of the two is stored (`ON_MODE`).
 */

import { ANY_TIME, HOUR_PRESETS } from "@/lib/publish-hours";
import { MADE_WITH_AI_MODES } from "@/lib/social/platform-options";

export type SettingGroupId = "who" | "runs" | "when" | "keys" | "workspace";
export type SettingKind = "page" | "choice" | "number" | "text";
/** The actions an in-place row posts to; the page maps each to its server action. */
export type SettingAction = "approval" | "autonomy" | "mode" | "weekly" | "socialWeekly" | "timezone" | "videoBudget" | "rename" | "studio" | "madeWithAi" | "brandCheck";

export type SettingOption = { value: string; label: string; means: string; effect: string };

export type SettingDef = {
  id: string;
  group: SettingGroupId;
  kind: SettingKind;
  name: string;
  note: string;
  /** The page that holds the setting: a page row's Open, an in-place row's "more" link. */
  href: string;
  /** The words of an in-place row's link to its page ("All of Automation"). */
  more?: string;
  /** Who may change it in place. Pages decide their own access (`canFollow`). */
  who: "admin" | "anyone";
  options?: SettingOption[];
  unit?: { one: string; many: string };
  /** What a blank number means ("No limit"); without it a blank is refused by the form. */
  blank?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  /** The effect sentence of a number or text row (a choice's live on its options). */
  effect?: string;
  form?: { action: SettingAction; field: string; hidden?: Record<string, string> };
  /** Extra words search finds the row by. */
  words?: string;
};

export const SETTING_GROUPS: ReadonlyArray<{ id: SettingGroupId; title: string; note: string }> = [
  { id: "who", title: "Who can do what", note: "People, roles and approvals" },
  { id: "runs", title: "What runs by itself", note: "What the engine does with nobody clicking" },
  { id: "when", title: "When things go out", note: "Days, slots and the clock they run on" },
  { id: "keys", title: "Keys and connections", note: "What the workspace is connected to, and what it costs" },
  { id: "workspace", title: "This workspace", note: "Its name, mail, numbers and plumbing" },
];

/** Stands for "keep the stored assisted/auto, else assisted" on an On option; see `resolveOptions`. */
export const ON_MODE = "@on";

const onOff = (off: string, on: string, offMeans: string, onMeans: string): SettingOption[] => [
  { value: "manual", label: "Off", means: offMeans, effect: off },
  { value: ON_MODE, label: "On", means: onMeans, effect: on },
];

// Monday first, as people read a week; the stored value is Date#getDay.
const DAYS: ReadonlyArray<[string, string]> = [["1", "Monday"], ["2", "Tuesday"], ["3", "Wednesday"], ["4", "Thursday"], ["5", "Friday"], ["6", "Saturday"], ["0", "Sunday"]];

export const SETTINGS: readonly SettingDef[] = [
  // ── Who can do what ────────────────────────────────────────────────────────
  { id: "people", group: "who", kind: "page", name: "People", note: "Invite, remove, or change a role", href: "/setup/people", who: "admin", words: "members invite team users invitations" },
  {
    id: "approval", group: "who", kind: "choice", name: "Social post approval", note: "Publishing an article is always an admin's act",
    href: "/setup/people", more: "All of People", who: "admin", words: "approve approvals review admin pending",
    form: { action: "approval", field: "enabled" },
    options: [
      { value: "true", label: "An admin approves each post", means: "Nothing is scheduled until an admin says yes", effect: "Each new post waits in the Inbox for an admin." },
      { value: "false", label: "Posts go out without approval", means: "An editor's post takes its slot as it is written", effect: "From now on a post no longer waits for an admin. Posts already waiting still wait for an answer." },
    ],
  },
  { id: "signin", group: "who", kind: "page", name: "Your sign-in", note: "For your own account, not the workspace", href: "/account/two-factor", who: "anyone", words: "two-factor 2fa code password security phone authenticator" },
  { id: "roles", group: "who", kind: "page", name: "Roles", note: "What an admin, an editor and a viewer can each do", href: "/setup/roles", who: "anyone", words: "admin editor viewer permissions access" },
  { id: "tokens", group: "who", kind: "page", name: "API tokens", note: "The AI apps signed in to this workspace, like ChatGPT or Claude, and tokens for other programs", href: "/admin/api-tokens", who: "admin", words: "api tokens programs integrations ai app claude chatgpt mcp connect connector" },

  // ── What runs by itself ────────────────────────────────────────────────────
  {
    id: "autonomy", group: "runs", kind: "choice", name: "Full autonomy", note: "One switch over every step below",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "autopilot autonomous engine unattended",
    form: { action: "autonomy", field: "intent" },
    options: [
      { value: "off", label: "Off", means: "Each step follows its own setting below", effect: "Each step goes back to the setting it had before full autonomy was turned on." },
      { value: "on", label: "On", means: "Every step runs by itself, with nobody clicking", effect: "Every step below runs by itself: drafts are reviewed and moved on by the engine, and posts are queued. A claim no source backs, or an image that keeps failing, still stops an article." },
    ],
  },
  {
    id: "ideas", group: "runs", kind: "choice", name: "New ideas", note: "Finding ideas for each Topic",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "ideation discover discovery topics",
    form: { action: "mode", field: "mode", hidden: { function: "ideation" } },
    options: onOff(
      "The engine finds no ideas by itself. Discover on Ideas still finds them when a person asks.",
      "When a Topic runs low on ideas, the engine finds more, within the day's AI budget.",
      "Only when a person asks", "The engine tops up each Topic",
    ),
  },
  {
    id: "drafts", group: "runs", kind: "choice", name: "Drafts of approved ideas", note: "Writing an article from an approved idea",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "drafting articles write blog",
    form: { action: "mode", field: "mode", hidden: { function: "blog_drafting" } },
    options: onOff(
      "An approved idea waits until a person presses Draft now.",
      "The engine drafts approved ideas, at most two each time it runs. Each draft goes to review.",
      "A person presses Draft now", "The engine drafts approved ideas",
    ),
  },
  {
    id: "social", group: "runs", kind: "choice", name: "Social posts", note: "Writing posts from articles and ideas",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "social distribution posts queue",
    form: { action: "mode", field: "mode", hidden: { function: "social" } },
    options: onOff(
      "The engine writes no social posts and finds no social ideas by itself.",
      "The engine turns each new article into social ideas, and writes posts from approved ideas up to Social posts a week.",
      "Only when a person writes one", "The engine writes them",
    ),
  },
  {
    id: "publishing", group: "runs", kind: "choice", name: "Publishing articles", note: "Putting an article on the website",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "publish wordpress live website go live",
    form: { action: "mode", field: "mode", hidden: { function: "publishing" } },
    options: [
      { value: "manual", label: "Off", means: "A person presses Publish", effect: "The engine publishes nothing. An article goes live when a person presses Publish." },
      { value: "assisted", label: "At the time set", means: "Only articles a person gave a time", effect: "An article goes live at the time a person set on it. One with no time waits at final approval." },
      { value: "auto", label: "By itself", means: "Every article that passes its checks", effect: "An article that passes every check goes live by itself, on the publish day if one is set. One given a time goes at that time." },
    ],
  },
  {
    id: "perWeekArticles", group: "runs", kind: "number", name: "Articles a week", note: "The most the engine drafts in seven days",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "weekly cap limit articles cadence",
    unit: { one: "article a week", many: "articles a week" }, blank: "No limit", min: 0, max: 50,
    effect: "The engine drafts no more than this many articles in any seven days. Blank means no limit beyond the day's AI budget.",
    form: { action: "weekly", field: "weeklyArticles" },
  },
  {
    id: "perWeekSocial", group: "runs", kind: "number", name: "Social posts a week", note: "The most the engine writes of its own in a week",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "weekly social autogen posts cadence longer linkedin length text",
    unit: { one: "social post a week", many: "social posts a week" }, min: 0, max: 50,
    effect: "The engine writes no more than this many posts of its own in a week. 0 means it writes none of its own.",
    form: { action: "socialWeekly", field: "perWeek" },
  },
  { id: "leadTo", group: "runs", kind: "page", name: "Where posts lead", note: "The page of your website the engine's posts link to", href: "/setup/automation/posts#posts-lead-to", who: "admin", words: "link website page topic first comment traffic visits url landing example preview longer about us automatic posts" },
  {
    // Roadmap step 3c (2026-12-18): each network's own AI label, where Zernio passes one (lib/social/platform-options.ts).
    id: "madeWithAi", group: "runs", kind: "choice", name: "Made with AI label", note: "Which posts carry the networks' AI label",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "ai label disclosure synthetic generated made with ai tiktok youtube instagram",
    form: { action: "madeWithAi", field: "madeWithAi" },
    options: MADE_WITH_AI_MODES.map((m) => ({
      value: m.value, label: m.label, means: m.means,
      effect: m.value === "off"
        ? "No post carries a network's AI label. A tick on a post's TikTok card still labels that video."
        : `${m.value === "all" ? "Every post" : "Every post an AI wrote (the engine, Elsie, Caption Studio, an AI app)"} carries the AI label on TikTok (videos), YouTube, Instagram, Facebook (videos), Pinterest and X (with a picture or video). LinkedIn and Threads have none to set.`,
    })),
  },

  {
    // 2026-12-26: posts read against Tone & motifs → Tone guardrails before they go out (lib/social/brand-hold.ts).
    id: "brandCheck", group: "runs", kind: "choice", name: "Brand check", note: "Whether a post or an article that breaks one of your written rules is held",
    href: "/blog/brand?show=kit", more: "Your rules, on Tone & motifs", who: "admin", words: "brand check posts articles rules guardrails tone voice hold compliance banned words",
    form: { action: "brandCheck", field: "brandCheck" },
    options: [
      { value: "on", label: "On", means: "What breaks a rule waits for a person", effect: "Every social post and article is read against your Tone guardrails before it goes out. A post that breaks a rule waits on Approvals; an article fails its checks and isn't published. Both say which rule and which words. With no rules written there is nothing to check." },
      { value: "off", label: "Off", means: "Posts and articles go out without the check", effect: "Posts and articles are no longer read against your rules. The writers are still given them. A post held already keeps waiting for an admin; an article is no longer held." },
    ],
  },

  // ── When things go out ─────────────────────────────────────────────────────
  {
    id: "publishDay", group: "when", kind: "choice", name: "Publish day for articles", note: "The day publishing by itself waits for",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "weekday day publish wednesday",
    form: { action: "weekly", field: "publishDay" },
    options: [
      ...DAYS.map(([value, day]) => ({
        value, label: day, means: `Waits for ${day}`,
        effect: `When publishing runs by itself, an article that passes every check goes live on ${day}. One given a time by a person goes at that time.`,
      })),
      { value: "", label: "Any day", means: "As soon as it passes", effect: "When publishing runs by itself, an article goes live as soon as it passes every check." },
    ],
  },
  {
    // Roadmap step 3a (2026-12-18): the publish day has hours. The presets are lib/publish-hours HOUR_PRESETS; each holds 09:00.
    id: "publishHours", group: "when", kind: "choice", name: "Publishing hours for articles", note: "When in the day articles publish by themselves",
    href: "/setup/automation", more: "All of Automation", who: "admin", words: "hours time clock morning publish window",
    form: { action: "weekly", field: "publishHours" },
    options: [
      ...HOUR_PRESETS.filter((p) => p.value !== ANY_TIME).map((p) => ({
        value: p.value, label: p.label, means: p.means,
        effect: `When publishing runs by itself, an article goes live between ${p.label.replace(" to ", " and ")} in the posting time zone; outside them it waits, and Articles says until when. One given a time by a person goes at that time.`,
      })),
      { value: ANY_TIME, label: "Any time of day", means: "As soon as it passes", effect: "When publishing runs by itself, an article goes live at any hour of the publish day." },
    ],
  },
  { id: "slots", group: "when", kind: "page", name: "Posting slots", note: "The times social posts can go out", href: "/setup/schedule", who: "anyone", words: "slots schedule times queue calendar" },
  {
    id: "tz", group: "when", kind: "text", name: "Time zone", note: "Every slot and date in the app uses it",
    href: "/setup/schedule", more: "All of Schedule", who: "admin", words: "timezone zone clock time", maxLength: 64,
    effect: "Slots keep their clock time and move with the zone. Posts the queue placed move with them; posts scheduled by hand keep their moment.",
    form: { action: "timezone", field: "timezone", hidden: { reanchor: "on" } },
  },

  // ── Keys and connections ───────────────────────────────────────────────────
  { id: "connections", group: "keys", kind: "page", name: "Connections", note: "Social accounts, website, mail and the AI the work needs", href: "/setup/connections", who: "anyone", words: "zernio wordpress instagram mailbox connect reconnect" },
  // Roadmap step 3b: the second writer, on Settings → Workspace beside the model tiers.
  { id: "secondWriter", group: "keys", kind: "page", name: "Second writer", note: "The model that writes when the first is refused", href: "/admin/settings#second-writer", who: "admin", words: "backup fallback model refused credits quota second writer ai" },
  { id: "aikeys", group: "keys", kind: "page", name: "AI keys", note: "Whose keys the writing runs on", href: "/admin/api-keys", who: "admin", words: "api key keys claude gemini openrouter anthropic google llm" },
  { id: "usage", group: "keys", kind: "page", name: "Usage and limits", note: "This month's AI use against its budget", href: "/admin/usage", who: "admin", words: "budget spend tokens cost limits" },
  {
    id: "videoBudget", group: "keys", kind: "number", name: "Video budget", note: "The most seconds of video a month; the price is the operator's",
    href: "/admin/usage#video-budget", more: "All of Usage", who: "admin", words: "video seconds price cost render",
    unit: { one: "second a month", many: "seconds a month" }, blank: "No budget", min: 0, max: 10_000_000,
    effect: "Past this many seconds in a month the engine renders no video by itself, and Render now asks first. Blank means no budget.",
    form: { action: "videoBudget", field: "budget" },
  },

  // ── This workspace ─────────────────────────────────────────────────────────
  {
    id: "name", group: "workspace", kind: "text", name: "Workspace name", note: "Shown in the header and in emails",
    href: "/admin/settings", more: "All of Workspace", who: "admin", words: "name rename company", maxLength: 120,
    effect: "The new name shows everywhere at once. Web addresses do not change.",
    form: { action: "rename", field: "name" },
  },
  { id: "shared", group: "workspace", kind: "page", name: "Settings shared between workspaces", note: "One set of choices for several products or subsidiaries", href: "/admin/settings#shared-settings", who: "admin", words: "share shared same company subsidiary product brand workspaces reuse" },
  { id: "language", group: "workspace", kind: "page", name: "Writing language", note: "Articles, ideas, posts and captions are written in it", href: "/admin/settings", who: "admin", words: "language spanish french german translate locale" },
  { id: "email", group: "workspace", kind: "page", name: "Notification email", note: "Where digests and alerts are sent from", href: "/admin/email", who: "admin", words: "mail notifications digest sender mailbox" },
  { id: "analytics", group: "workspace", kind: "page", name: "Analytics", note: "Where Measure gets its numbers", href: "/admin/analytics", who: "admin", words: "search console ga4 google analytics measure" },
  {
    id: "studio", group: "workspace", kind: "choice", name: "Video studio", note: "Scripts, thumbnails and renders on the rail",
    href: "/channels", who: "admin", words: "video scripts thumbnails renders production studio",
    form: { action: "studio", field: "enabled" },
    options: [
      { value: "true", label: "Shown", means: "Video is on the rail", effect: "Video shows on the rail, with Scripts, Thumbnails, Renders and Production." },
      { value: "false", label: "Hidden", means: "The tabs and controls are hidden", effect: "Video leaves the rail. Nothing is deleted." },
    ],
  },
  { id: "jobs", group: "workspace", kind: "page", name: "Background jobs", note: "What is queued, retried or gave up", href: "/admin/jobs", who: "admin", words: "jobs queue background failed retry" },
];

export const SETTING_IDS: ReadonlySet<string> = new Set(SETTINGS.map((s) => s.id));
export const settingDef = (id: string): SettingDef | undefined => SETTINGS.find((s) => s.id === id);

// ── Values in words ───────────────────────────────────────────────────────────

/** A choice's options with On resolved against what is stored: assisted/auto stay as they are. */
export function resolveOptions(def: SettingDef, stored: string): SettingOption[] {
  const on = stored === "assisted" || stored === "auto" ? stored : "assisted";
  return (def.options ?? []).map((o) => (o.value === ON_MODE ? { ...o, value: on } : o));
}

/** What a stored value says on its row. */
export function valueLabel(def: SettingDef, stored: string): string {
  if (def.kind === "choice") return resolveOptions(def, stored).find((o) => o.value === stored)?.label ?? (stored || "Not set");
  if (def.kind === "number") {
    const n = stored.trim() === "" ? null : Number(stored);
    if (n == null || !Number.isFinite(n) || (def.blank && n <= 0)) return def.blank ?? "Not set";
    if (n === 0 && def.id === "perWeekSocial") return "None of its own";
    return `${n.toLocaleString("en-GB")} ${n === 1 ? def.unit?.one ?? "" : def.unit?.many ?? ""}`.trim();
  }
  if (def.kind === "text") return stored.trim() || "Not set";
  return stored;
}

/** What saving `draft` will do, said before Save is pressed. */
export function effectFor(def: SettingDef, stored: string, draft: string): string {
  if (def.kind === "choice") return resolveOptions(def, stored).find((o) => o.value === draft)?.effect ?? "";
  return def.effect ?? "";
}

/** The notice after a save. */
export const changedNotice = (name: string, label: string) => `${name} is now: ${label}.`;

/** The action's own sentence under the notice — or null when it only says the new value again
 *  ("The workspace is now called X." under "Workspace name is now: X."). */
export function noticeDetail(msg: string, label: string): string | null {
  const said = msg.trim().replace(/[.!]+$/, "").toLowerCase();
  const value = label.trim().replace(/[.!]+$/, "").toLowerCase();
  if (!said) return null;
  if (value && said.endsWith(value) && said.split(/\s+/).length <= value.split(/\s+/).length + 6) return null;
  return msg;
}

// ── Search and the lines above the list ───────────────────────────────────────

export type Searchable = { name: string; note: string; valueLabel: string; words?: string; group?: string };

/** Every word typed has to appear somewhere in the row: its name, note, value, group or extra words. */
export function matchesSetting(row: Searchable, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [row.name, row.note, row.valueLabel, row.words ?? "", row.group ?? ""].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

export function settingsSummary(total: number, attention: number, workspaceName: string): string {
  const head = `${total} setting${total === 1 ? "" : "s"} for ${workspaceName}, each with what it is set to now.`;
  return `${head} ${attention ? `${attention} ${attention === 1 ? "needs" : "need"} attention.` : "Nothing needs attention."}`;
}

export const searchSummary = (n: number, q: string) =>
  n === 0 ? `Nothing matches "${q.trim()}".` : `${n} ${n === 1 ? "setting matches" : "settings match"} "${q.trim()}".`;

export const NO_MATCH = 'No setting matches that. Try a plainer word, such as "approval", "day" or "key".';

// ── Needs attention ───────────────────────────────────────────────────────────

export type AttentionFacts = {
  /** This person signs in with a password and no code. */
  passwordOnly: boolean;
  /** Connections the daily work needs that are not working: label and what is wrong. */
  connections: ReadonlyArray<{ label: string; detail: string }>;
  /** Background jobs of this workspace that gave up in the last seven days. */
  jobsGaveUp: number;
  /** This month's tokens against the budget, in percent; null with no budget. */
  tokenBudgetPct: number | null;
  /** The studio is shown and the operator has no price a second for the video model. */
  videoPriceMissing: boolean;
};

export type AttentionItem = { row: string; title: string; why: string; label: string; href: string };

/**
 * What needs someone, from real rows only — and only what this person can act on: a person's
 * own sign-in for anyone, the read-only Connections list for anyone, jobs and the budget for an
 * admin, the video price for the operator (only they set it).
 */
export function attentionItems(f: AttentionFacts, who: { admin: boolean; operator: boolean }): AttentionItem[] {
  const out: AttentionItem[] = [];
  if (f.passwordOnly) {
    out.push({ row: "signin", title: "Your account signs in with a password alone", why: "Anyone who learns the password can sign in as you. A code from your phone stops that.", label: "Turn on a code", href: "/account/two-factor" });
  }
  if (f.connections.length) {
    const n = f.connections.length;
    out.push({
      row: "connections",
      title: n === 1 ? `${f.connections[0].label} is not working` : `${n} connections the daily work needs are not working`,
      why: f.connections.map((c) => `${c.label}: ${c.detail}`).join("; ") + ".",
      label: "Open Connections", href: "/setup/connections",
    });
  }
  if (who.admin && f.jobsGaveUp > 0) {
    out.push({ row: "jobs", title: `${f.jobsGaveUp} background job${f.jobsGaveUp === 1 ? "" : "s"} gave up in the last 7 days`, why: "Each one says why, and can be tried again.", label: "Open Jobs", href: "/admin/jobs" });
  }
  if (who.admin && f.tokenBudgetPct != null && f.tokenBudgetPct >= 100) {
    out.push({ row: "usage", title: "This month's AI budget is used up", why: "The budget warns; it does not stop the work. Raise it, or look at what used it.", label: "Open Usage", href: "/admin/usage#ai-budget" });
  }
  if (who.operator && f.videoPriceMissing) {
    out.push({ row: "videoBudget", title: "No price is set for video", why: "Until there is a price a second, video spend shows seconds only.", label: "Open Usage", href: "/admin/usage#video-budget" });
  }
  return out;
}

// ── The way back from an action ───────────────────────────────────────────────

export const SETTINGS_HOME = "/setup";

/** Only the list itself may be named as `back`; anything else keeps the action's own page. */
export const settingsReturn = (back: unknown): typeof SETTINGS_HOME | null => (back === SETTINGS_HOME ? SETTINGS_HOME : null);

type FormLike = { get(name: string): unknown };

/**
 * Where an action that was given `back=/setup` sends the person: the list, with the row it
 * changed and the value the row had (`was`, what Undo submits) on success, or with the row open
 * again and the reason on a refusal. Null when the form did not come from the list — the action
 * then goes where it always went.
 */
export function settingsDoneUrl(form: FormLike, msg: string, kind: "ok" | "err"): string | null {
  if (!settingsReturn(form.get("back"))) return null;
  const rowRaw = form.get("row");
  const row = typeof rowRaw === "string" && SETTING_IDS.has(rowRaw) ? rowRaw : null;
  const wasRaw = form.get("was");
  const was = typeof wasRaw === "string" ? wasRaw.slice(0, 200) : null;
  const p = new URLSearchParams();
  p.set(kind, msg.slice(0, 600));
  if (row && kind === "ok") {
    p.set("changed", row);
    if (was != null) p.set("was", was);
  }
  if (row && kind === "err") p.set("open", row);
  return `${SETTINGS_HOME}?${p.toString()}`;
}

/** The address's `changed` / `open` / `was`, cleaned: only a known row, `was` bounded. */
export function readSettingsAddress(sp: { changed?: string; open?: string; was?: string }): { changed: string | null; open: string | null; was: string | null } {
  const ok = (v: string | undefined) => (v && SETTING_IDS.has(v) ? v : null);
  return { changed: ok(sp.changed), open: ok(sp.open), was: typeof sp.was === "string" ? sp.was.slice(0, 200) : null };
}
