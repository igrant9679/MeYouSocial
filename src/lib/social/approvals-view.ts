import { ANSWER_TEAM, isAnswer } from "@/lib/client-pages";
import { DELETABLE_POST_STATUSES, previewText, splitTitle, type SourceValue } from "@/lib/social/post-list-view";

/**
 * Approvals as one review screen (2026-12-08, the owner's "Build Approvals" from the mock-up): the held posts listed on
 * the left, ONE open beside them with its decisions, shown as each network will draw it, and its comments. These are
 * the screen's decisions, pure, so `npm run eval:approvals` can check them; the page (app/(app)/social/approvals) only
 * draws them. It owns no data: every button posts to the action that already decides it (lib/social/review.ts), with
 * `back` naming the post to open next.
 */

export const APPROVALS_PATH = "/social/approvals";

/** What the screen needs to know about a held post. */
export type HeldFacts = {
  id: string;
  text: string;
  approval: string | null;
  status: string;
  scheduledAt: Date | null;
  createdAt: Date;
};

const ahead = (p: { scheduledAt: Date | null }, now: Date) => !!p.scheduledAt && p.scheduledAt.getTime() > now.getTime();

/**
 * The list's order: the soonest asked-for time first, because a post that should go out tomorrow is reviewed before one
 * for next month; then the posts with no time ahead (none asked, or the asked time has passed), the oldest added first.
 * Ties fall to the id, so the order never shuffles between two loads.
 */
export function orderHeld<T extends { id: string; scheduledAt: Date | null; createdAt: Date }>(posts: T[], now: Date): T[] {
  return [...posts].sort((a, b) => {
    const A = ahead(a, now);
    const B = ahead(b, now);
    if (A !== B) return A ? -1 : 1;
    const byTime = A ? a.scheduledAt!.getTime() - b.scheduledAt!.getTime() : 0;
    return byTime || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
}

/** A row's title: the post's own first line when it has one (as the lists draw it), else its first words. */
export function heldTitle(text: string): string {
  const { title, body } = splitTitle(text);
  if (title) return title;
  const run = previewText(body);
  if (!run) return "(image only)";
  if (run.length <= 90) return run;
  // Cut between words, unless that would leave little of it (a long address, a language without spaces).
  const cut = run.slice(0, 90);
  const space = cut.lastIndexOf(" ");
  return `${(space > 60 ? cut.slice(0, space) : cut.slice(0, 89)).trimEnd()}…`;
}

/** Who a post is by: the person's name when one is known, else what made it. An AI app's post says so either way: the
 *  person whose token it used didn't write it. */
export function byWho(source: SourceValue, name: string | null): string {
  if (source === "agent") return name ? `an AI app, for ${name}` : "an AI app";
  if (name) return name;
  switch (source) {
    case "engine": return "the engine";
    case "evergreen": return "an evergreen repost";
    case "rss": return "an RSS feed";
    case "producer": return "Producer Studio";
    case "captions": return "Caption Studio";
    case "assistant": return "Elsie";
    case "import": return "a CSV import";
    default: return "a former member";
  }
}

/**
 * The time the author asked for, said plainly. Approving keeps a time that is still ahead; a passed one is not sent at
 * once (approval means "may go", lib/social/review.ts), so the row says it has passed.
 */
export function askedFor(scheduledAt: Date | null, now: Date, fmt: (d: Date) => string): string {
  if (!scheduledAt) return "no time asked";
  return scheduledAt.getTime() > now.getTime() ? `for ${fmt(scheduledAt)}` : `asked for ${fmt(scheduledAt)}, now passed`;
}

/** A list row's second line: "By Kira Sahara · for Tue 15 Dec, 08:00". */
export function rowLine(by: string, scheduledAt: Date | null, now: Date, fmt: (d: Date) => string): string {
  return `By ${by} · ${askedFor(scheduledAt, now, fmt)}`;
}

/** The open post's line under its title: who, when it was added, the time asked for, and what it is filed under. */
export function metaLine(
  p: { by: string; createdAt: Date; scheduledAt: Date | null; category: string | null; topic: string | null; campaign: string | null; evergreen: boolean; recycled: boolean },
  now: Date,
  fmt: (d: Date) => string,
): string {
  const parts = [`By ${p.by}`, `added ${fmt(p.createdAt)}`, askedFor(p.scheduledAt, now, fmt)];
  if (p.category) parts.push(p.category);
  if (p.topic) parts.push(`Topic: ${p.topic}`);
  if (p.campaign) parts.push(`Campaign: ${p.campaign}`);
  if (p.evergreen) parts.push("evergreen");
  if (p.recycled) parts.push("recycled from an evergreen post");
  return parts.join(" · ");
}

/** The head's count: "2 waiting · 1 sent back". */
export function countLine(pending: number, changes: number): string {
  if (!pending && !changes) return "Nothing is waiting.";
  const first = pending ? `${pending} waiting` : "Nothing waiting";
  return changes ? `${first} · ${changes} sent back` : first;
}

export const GROUP_HEAD = {
  pending: (n: number) => `Waiting for approval (${n})`,
  changes: (n: number) => `Sent back for changes (${n})`,
};

/** The post that is open: the one the address names if it is still held, else the first waiting, else the first sent back. */
export function pickOpen<T extends { id: string }>(pending: T[], changes: T[], open: string | null | undefined): T | null {
  if (open) {
    const named = pending.find((p) => p.id === open) ?? changes.find((p) => p.id === open);
    if (named) return named;
  }
  return pending[0] ?? changes[0] ?? null;
}

/**
 * The post to open once this one is decided: the next one waiting below it; at the foot of the list, the one above;
 * none when it was the last. A post not in the list (decided elsewhere meanwhile) hands over to the first waiting.
 */
export function nextAfter(pending: Array<{ id: string }>, id: string): string | null {
  const i = pending.findIndex((p) => p.id === id);
  if (i < 0) return pending[0]?.id ?? null;
  return pending[i + 1]?.id ?? pending[i - 1]?.id ?? null;
}

/** The screen's address with one post open — the view is the address, so a reload or a shared link opens the same post. */
export function approvalsHref(open: string | null | undefined): string {
  return open ? `${APPROVALS_PATH}?open=${encodeURIComponent(open)}` : APPROVALS_PATH;
}

/**
 * Where an action pressed on this screen comes back to: the `back` the form carried, ONLY when it is this screen's own
 * address, with the action's sentence as `ok` or `err` (any older one dropped). Anything else is null and the action
 * goes where it always went — so a forged `back` can't send anyone off the app.
 */
export function approvalsReturn(raw: unknown, kind: "ok" | "err", msg: string): string | null {
  if (typeof raw !== "string" || !(raw === APPROVALS_PATH || raw.startsWith(`${APPROVALS_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://approvals.local"); } catch { return null; }
  if (u.origin !== "http://approvals.local" || u.pathname !== APPROVALS_PATH) return null;
  u.searchParams.delete("ok");
  u.searchParams.delete("err");
  u.searchParams.set(kind, msg.slice(0, 300));
  return u.pathname + u.search;
}

/** The open post's buttons and the entries of its ⋯ menu. */
export type DecisionKey = "approve" | "time" | "changes" | "client";
export type HeldMenuKey = "edit" | "duplicate" | "delete";

/**
 * Which of them a person sees on the open post. The SAME functions under the SAME conditions as the post card this
 * screen replaced (SocialPostCard's PostCard on a held post) — a redesign moves functions, it never adds or removes one;
 * `scripts/approvals-eval.mts` checks it over every combination. The decisions are an admin's, on a post waiting (a post
 * sent back is answered by editing it); Ask a client was the page's card, for the same posts and people.
 */
export function openActions(p: { approval: string | null; status: string }, admin: boolean): { buttons: DecisionKey[]; menu: HeldMenuKey[] } {
  const buttons: DecisionKey[] = admin && p.approval === "pending" ? ["approve", "time", "changes", "client"] : [];
  const menu: HeldMenuKey[] = [];
  if (p.status === "draft" || p.status === "scheduled") menu.push("edit");
  menu.push("duplicate");
  if (DELETABLE_POST_STATUSES.includes(p.status)) menu.push("delete");
  return { buttons, menu };
}

export const HELD_MENU_TEXT: Record<HeldMenuKey, { label: string; hint: string }> = {
  edit: { label: "Edit and resubmit", hint: "It waits for approval again" },
  duplicate: { label: "Duplicate to drafts", hint: "A copy waits in Drafts" },
  delete: { label: "Delete", hint: "Asks first" },
};

/** Who may tick a row for the bar: an admin, on a waiting post, when more than one waits. */
export function canTick(p: { approval: string | null }, admin: boolean, pendingCount: number): boolean {
  return admin && p.approval === "pending" && pendingCount > 1;
}

/** One client link, in a line: who it is for and where it stands. */
export function linkLine(
  l: { label: string | null; expiresAt: Date; revokedAt: Date | null; views: number; answer?: string | null },
  now: Date,
  fmt: (d: Date) => string,
): { live: boolean; line: string } {
  const who = `For ${l.label ?? "a client"}`;
  const live = !l.revokedAt && l.expiresAt.getTime() > now.getTime();
  const opened = `opened ${l.views} ${l.views === 1 ? "time" : "times"}`;
  if (live) return { live, line: `${who} · open until ${fmt(l.expiresAt)} · ${opened}` };
  return { live, line: `${who} · ${isAnswer(l.answer) ? ANSWER_TEAM[l.answer] : l.revokedAt ? "answered or turned off" : "expired"} · ${opened}` };
}
