/**
 * Compose and the post editor keep what you were writing (2026-12-18, the owner's "when you go back to Compose, the
 * post you were working on is gone"). Leaving the screen unmounted the composer and everything in it went; now its
 * state is saved in this browser as it changes — one key per person, workspace and post ("new" for Compose) — and
 * brought back when the screen opens again. Pure: the decisions live here; components/SocialComposer.tsx reads and
 * writes localStorage. `npm run eval:composer-keep`.
 *
 * - Compose: a kept post comes back by itself, unless the page was opened to start from something (a template, a
 *   picture from Media) — then it is offered instead, and replaced once the new one is changed. A post sent from
 *   here is marked; the mark means it went through, unless the page came back with an error — then it comes back.
 * - The editor: kept changes come back only onto the post as it was when they were made (its `updatedAt`). A post
 *   changed since — saved, sent, or edited by someone else — never gets older words put over it; they are let go,
 *   and the editor says so.
 * - A file picked from the computer can't be kept by a browser: only how many there were, so the notice can say so.
 *   Pictures already stored (Media, AI) come back.
 * - Kept for 7 days.
 */
import type { PinterestBoard, TargetOptions, TikTokOptions, TrialEnd } from "@/lib/social/platform-options";
import type { ThreadOptions } from "@/lib/social/thread";
import { documentTitle, readPeople, readPoll } from "@/lib/social/post-extras";

export const KEEP_PREFIX = "mys:keep:";
export const KEEP_DAYS = 7;
const KEEP_MS = KEEP_DAYS * 24 * 60 * 60 * 1000;

/** A picture or video already stored (Media, AI), as the composer holds it. */
export type KeptImage = {
  key: string; url: string; provider: string; video?: boolean;
  baseKey?: string; frame?: string; headline?: string | null; style?: string;
};

/** The networks' own fields (roadmap step 4). Boards by the composer's account id, threads by UPPERCASED network. */
export type ComposerFields = {
  youtubeTitle: string;
  facebookTitle: string;
  pinterestTitle: string;
  pinterestLink: string;
  boards: Record<string, PinterestBoard | null>;
  threads: Record<string, ThreadOptions>;
  /** Instagram: the video goes out as a Trial reel. Absent = a normal Reel. */
  instagramTrial?: TrialEnd;
  /** Instagram: usernames as typed (lib/social/post-extras.ts reads them). */
  instagramCollaborators?: string;
  instagramTags?: string;
  /** LinkedIn, X: a poll by UPPERCASED network, its four boxes as typed. */
  polls?: Record<string, PollDraft>;
  /** LinkedIn: the PDF already on the post, the one just picked (a browser can't keep the file itself), and its title. */
  document?: { key: string; name: string };
  documentPicked?: { name: string; bytes: number };
  documentTitle?: string;
};
export type PollDraft = { question: string; choices: string[]; days: number };
export const NEW_POLL: PollDraft = { question: "", choices: ["", "", "", ""], days: 7 };

/** What these fields make of one network's poll, PDF and people: for the card's warning and the preview. */
export function extrasFromFields(f: ComposerFields, providerUpper: string): Pick<TargetOptions, "poll" | "document" | "instagram"> {
  const draft = f.polls?.[providerUpper];
  const poll = draft ? readPoll(providerUpper, draft) : null;
  const file = providerUpper === "LINKEDIN" ? f.documentPicked ? { key: "picked", name: f.documentPicked.name } : f.document : undefined;
  const collaborators = providerUpper === "INSTAGRAM" ? readPeople(f.instagramCollaborators ?? "") : [];
  const tags = providerUpper === "INSTAGRAM" ? readPeople(f.instagramTags ?? "") : [];
  return {
    ...(poll ? { poll } : {}),
    ...(file && !poll ? { document: { ...file, title: documentTitle(f.documentTitle, file.name) } } : {}),
    ...(collaborators.length || tags.length ? { instagram: { collaborators, tags } } : {}),
  };
}
export const NO_FIELDS: ComposerFields = { youtubeTitle: "", facebookTitle: "", pinterestTitle: "", pinterestLink: "", boards: {}, threads: {} };

/** The fields as a saved post holds them, for the editor. */
export function fieldsFromLegs(legs: Array<{ provider: string; accountRow: string | null; options: TargetOptions }>): ComposerFields {
  const f: ComposerFields = { ...NO_FIELDS, boards: {}, threads: {} };
  for (const { provider, accountRow, options: o } of legs) {
    if (o.youtube) f.youtubeTitle = o.youtube.title;
    if (o.instagram?.trial) f.instagramTrial = o.instagram.trial;
    if (o.instagram?.collaborators) f.instagramCollaborators = o.instagram.collaborators.map((h) => `@${h}`).join(", ");
    if (o.instagram?.tags) f.instagramTags = o.instagram.tags.map((h) => `@${h}`).join(", ");
    if (o.poll) f.polls = { ...f.polls, [provider.toUpperCase()]: { ...o.poll, choices: [...o.poll.choices, "", "", "", ""].slice(0, 4) } };
    if (o.document) {
      f.document = { key: o.document.key, name: o.document.name };
      f.documentTitle = o.document.title;
    }
    if (o.facebook) f.facebookTitle = o.facebook.title;
    if (o.pinterest) {
      f.pinterestTitle = o.pinterest.title;
      f.pinterestLink = o.pinterest.link;
      if (accountRow && o.pinterest.board) f.boards[accountRow] = o.pinterest.board;
    }
    if (o.thread) f.threads[provider.toUpperCase()] = o.thread;
  }
  return f;
}

/** Everything a person can change in the composer, as plain values. */
export type KeptState = {
  selected: string[];
  text: string;
  topicId: string;
  campaignId: string;
  evergreen: boolean;
  recycleEveryDays: string;
  variants: Record<string, string>;
  customizing: string[];
  when: string;
  scheduledAt: string;
  category: string;
  categoryNew: string;
  firstComment: string;
  linkToComment: boolean;
  ownComments: Record<string, string>;
  subFormats: Record<string, string>;
  tiktok: TikTokOptions;
  /** Absent on a post kept before 2026-12-25. */
  fields?: ComposerFields;
  watermark: string;
  clearMedia: boolean;
  images: KeptImage[];
  /** What each picture shows, as typed: by storage key, or `fileId` for one still on the device. Absent = nothing typed. */
  words?: Record<string, string>;
  /** Files picked from the computer: only their number survives. */
  deviceFiles: number;
};

export type KeptEntry = {
  v: 1;
  savedAt: number;
  /** Set when the form was sent: the next visit decides whether it went through. */
  sentAt?: number;
  /** The editor only: the post's updatedAt when these changes were made. */
  version?: string;
  state: KeptState;
};

export function keepStorageKey(key: string): string {
  return KEEP_PREFIX + key;
}

/** JSON with object keys sorted, so two states that hold the same things compare equal. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** The same post as far as a person could tell: the ticked accounts and the customized networks in any order. */
export function sameState(a: KeptState, b: KeptState): boolean {
  const norm = (s: KeptState) => ({ ...s, selected: [...s.selected].sort(), customizing: [...s.customizing].sort() });
  return stableJson(norm(a)) === stableJson(norm(b));
}

/** A stored value read back: a kept entry still within its 7 days, else null (unreadable, another shape, too old). */
export function parseKept(raw: string | null | undefined, now: number): KeptEntry | null {
  if (!raw) return null;
  let e: unknown;
  try { e = JSON.parse(raw); } catch { return null; }
  if (!e || typeof e !== "object") return null;
  const x = e as Partial<KeptEntry>;
  if (x.v !== 1 || typeof x.savedAt !== "number" || !x.state || typeof x.state !== "object") return null;
  const s = x.state as Partial<KeptState>;
  if (typeof s.text !== "string" || !Array.isArray(s.selected) || !Array.isArray(s.customizing) || !Array.isArray(s.images)) return null;
  if (now - x.savedAt > KEEP_MS) return null;
  return x as KeptEntry;
}

/** The stored keys to remove: kept posts past their 7 days, or no longer readable. */
export function expiredKeys(stored: Array<[string, string | null]>, now: number): string[] {
  return stored.filter(([k, raw]) => k.startsWith(KEEP_PREFIX) && !parseKept(raw, now)).map(([k]) => k);
}

/** What to keep now: null when there is nothing a person would miss (the screen as it opened, and nothing sent). */
export function entryToKeep(state: KeptState, start: KeptState, o: { now: number; version?: string; sentAt?: number | null }): KeptEntry | null {
  if (!o.sentAt && sameState(state, start)) return null;
  return {
    v: 1,
    savedAt: o.now,
    ...(o.sentAt ? { sentAt: o.sentAt } : {}),
    ...(o.version !== undefined ? { version: o.version } : {}),
    state,
  };
}

export type RestoreCase =
  /** Nothing kept. */
  | "none"
  /** Kept, but it went through or holds nothing new: let it go quietly. */
  | "drop"
  /** The editor: the post changed since — let it go, and say so. */
  | "stale"
  /** Bring it back now. */
  | "restore"
  /** Compose opened to start from something: offer it instead. */
  | "offer";

/**
 * What happens to a kept entry when the screen opens. `version` is the post's updatedAt (the editor only); `failed`
 * says Compose came back with an error; `seeded` that it opened to start from a template or a picture.
 */
export function restoreCase(
  entry: KeptEntry | null,
  o: { start: KeptState; version?: string; failed?: boolean; seeded?: boolean },
): RestoreCase {
  if (!entry) return "none";
  if (o.version !== undefined) {
    if (entry.version !== o.version) return entry.sentAt ? "drop" : "stale";
    return sameState(entry.state, o.start) ? "drop" : "restore";
  }
  if (entry.sentAt && !o.failed) return "drop";
  if (sameState(entry.state, o.start)) return "drop";
  if (entry.sentAt) return "restore";
  return o.seeded ? "offer" : "restore";
}

/** The ways a post can be sent, and when each is on offer — the send button's menu and a kept choice both ask here. */
export type WhenContext = { editing: boolean; hasAccounts: boolean; hasFreeSlot: boolean; hasOptimal: boolean };
export const WHEN_ORDER = ["queue", "now", "schedule", "optimal", "draft"] as const;
export type When = (typeof WHEN_ORDER)[number];

export function whenAllowed(when: string, c: WhenContext): when is When {
  switch (when) {
    case "queue": return c.hasFreeSlot;
    case "now": return !c.editing && c.hasAccounts;
    case "schedule": return c.editing || c.hasAccounts;
    case "optimal": return c.hasAccounts && c.hasOptimal;
    case "draft": return true;
    default: return false;
  }
}

/**
 * A kept state fitted to the screen as it is now: accounts, Topics and campaigns that are gone are dropped, and a
 * way of sending no longer on offer (the queue filled up) falls back to the one the screen starts on.
 */
export function fitKept(
  s: KeptState,
  now: { accountIds: string[]; topicIds: string[]; campaignIds: string[]; when: WhenContext; startWhen: string },
): KeptState {
  const accounts = new Set(now.accountIds);
  return {
    ...s,
    selected: s.selected.filter((id) => accounts.has(id)),
    topicId: s.topicId && now.topicIds.includes(s.topicId) ? s.topicId : "",
    campaignId: s.campaignId && now.campaignIds.includes(s.campaignId) ? s.campaignId : "",
    when: whenAllowed(s.when, now.when) ? s.when : now.startWhen,
    // Files never come back; the notice says how many to add again.
    deviceFiles: 0,
    ...(s.fields?.documentPicked ? { fields: { ...s.fields, documentPicked: undefined } } : {}),
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:02" today, "17 Dec, 14:02" before — in this browser's own time. */
export function keptTime(savedAt: number, now: number): string {
  const d = new Date(savedAt);
  const n = new Date(now);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const today = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return today ? hm : `${d.getDate()} ${MONTHS[d.getMonth()]}, ${hm}`;
}

/** The line over a post brought back. */
export function restoredLine(entry: KeptEntry, o: { editing: boolean; now: number }): string {
  const at = keptTime(entry.savedAt, o.now);
  if (entry.sentAt && !o.editing) return `The post you sent at ${at} didn't go out, so here it is as you left it.`;
  if (entry.sentAt) return `Your changes from ${at} weren't saved, so here they are as you left them.`;
  return o.editing
    ? `We kept the changes you hadn't saved, as you left them at ${at}.`
    : `We kept the post you were writing, as you left it at ${at}.`;
}

/** Files that couldn't come back, or null. */
export function filesLine(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "The file you'd added from your computer needs adding again: a browser can't keep it."
    : `The ${n} files you'd added from your computer need adding again: a browser can't keep them.`;
}

/** Compose opened to start from something, with another post kept. */
export function offerLine(entry: KeptEntry, now: number): string {
  return `You also have a post you were writing, from ${keptTime(entry.savedAt, now)}. It's kept until you change this one.`;
}

export const STALE_LINE =
  "Changes you hadn't saved were made before this post was changed again, so they weren't brought back.";
