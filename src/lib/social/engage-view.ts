/**
 * Engage as one screen (2026-12-08, the "Engage" mock-up, the owner's "Build Engage"): ONE list of everything that can
 * be answered — direct messages, the comments on our posts, reviews — on the left, and the one opened beside it with
 * its reply box. The page's decisions live here, pure, so `scripts/engage-eval.mts` checks the page's own rules.
 *
 * ⚠ A redesign moves functions; it never adds or removes one. Every control the old page had is on this screen under
 *   the same condition — `replyMode`, `deleteMode`, `canAssign`, `stateButtons` — checked over every combination.
 * ⚠ The honesty rules stay (`listNotes`): a network that exposes no inbox is never drawn as an empty one, and an empty
 *   list says whether the network is silent or simply can't be read.
 * ⚠ Nothing here opens a thread by itself: a thread is read live from Zernio when a person opens it, and only then.
 */

export const ENGAGE_PATH = "/social/engage";

/** The list's chips: everything, or one kind. */
export const SHOWS = ["all", "dm", "comment", "review"] as const;
export type Show = (typeof SHOWS)[number];

/** The open item. A message thread and a post's comments need their account (Zernio refuses without it); a review doesn't. */
export type OpenRef = { kind: "dm" | "post"; id: string; acct: string } | { kind: "review"; id: string };

export type EngageState = { show: Show; net: string | null; mine: boolean; open: OpenRef | null };
export const NO_STATE: EngageState = { show: "all", net: null, mine: false, open: null };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
/** An id from Zernio is any non-empty string; it is only ever put in a query (encoded) or sent back to Zernio. */
const clean = (v: string | undefined): string | null => {
  const s = (v ?? "").trim();
  return s && s.length <= 300 ? s : null;
};
const NET = /^[a-z][a-z0-9_-]{0,30}$/;

/**
 * The view, read from the address. The old links still open what they opened: `?dm=…&acct=…` and `?post=…&acct=…`
 * (notifications, the Inbox, the actions' landings) — and `?net=`, `?mine=1`. New: `show` and `review`.
 * One item is open at a time; an address naming two opens the message, then the post, then the review.
 */
export function readState(sp: SP): EngageState {
  const s = one(sp.show);
  const show: Show = (SHOWS as readonly string[]).includes(s ?? "") ? (s as Show) : "all";
  const n = (one(sp.net) ?? "").trim().toLowerCase();
  const acct = clean(one(sp.acct));
  const dm = clean(one(sp.dm));
  const post = clean(one(sp.post));
  const review = clean(one(sp.review));
  const open: OpenRef | null =
    dm && acct ? { kind: "dm", id: dm, acct }
      : post && acct ? { kind: "post", id: post, acct }
        : review ? { kind: "review", id: review }
          : null;
  return { show, net: NET.test(n) ? n : null, mine: one(sp.mine) === "1", open };
}

/** The address of a view: the one way every link, chip and action's `back` on this screen is written. */
export function engageHref(state: EngageState, patch: Partial<EngageState> = {}): string {
  const s = { ...state, ...patch };
  const q = new URLSearchParams();
  if (s.show !== "all") q.set("show", s.show);
  if (s.net) q.set("net", s.net);
  if (s.mine) q.set("mine", "1");
  if (s.open) {
    if (s.open.kind === "review") q.set("review", s.open.id);
    else {
      q.set(s.open.kind, s.open.id);
      q.set("acct", s.open.acct);
    }
  }
  const qs = q.toString();
  return qs ? `${ENGAGE_PATH}?${qs}` : ENGAGE_PATH;
}

/** The same view, with the lists read from Zernio again (SOC-26's Refresh now). */
export function freshHref(state: EngageState): string {
  const h = engageHref(state);
  return `${h}${h.includes("?") ? "&" : "?"}fresh=1`;
}

/**
 * Where an Engage action comes back to: the view it was pressed on, with what happened. Only ever this page — any
 * other value (another path, another origin, `/social/engage-x`) is refused and the action lands where it always did.
 * An old answer and a refresh are left behind, so a reload neither repeats one nor reads Zernio again.
 */
export function engageReturn(raw: unknown, kind: "ok" | "err", msg: string, box?: string): string | null {
  if (typeof raw !== "string" || !(raw === ENGAGE_PATH || raw.startsWith(`${ENGAGE_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://engage.local"); } catch { return null; }
  if (u.origin !== "http://engage.local" || u.pathname !== ENGAGE_PATH) return null;
  for (const k of ["ok", "err", "fresh", "re"]) u.searchParams.delete(k);
  // Done answering that comment; refused, the next try is still an answer to it.
  if (kind === "ok") u.searchParams.delete("to");
  u.searchParams.set(kind, msg.slice(0, 300));
  // The reply box it is about, so that no other box's words are taken for sent.
  if (box) u.searchParams.set("re", box);
  return u.pathname + u.search;
}

// ── The one list ──────────────────────────────────────────────────────────────────────────────────────────────

export type RowKind = "dm" | "comment" | "review";
export type ItemState = "read" | "aside" | null;
/** What `SocialInboxItemState.kind` / `EngageAssignment.kind` call each row: a comment row's state is on its POST. */
export const STATE_KIND = { dm: "conversation", comment: "comment", review: "review" } as const;

export type EngageRow = {
  kind: RowKind;
  id: string;
  acct: string;
  net: string;
  /** The row's first line: who wrote, or which post. */
  who: string;
  /** Its second line. */
  last: string;
  at: string | null;
  unread: number;
  state: ItemState;
  assigneeId: string | null;
  pending: boolean;
  drafted: boolean;
  replied: boolean;
  rating: number | null;
  /** It was read or set aside, and something newer arrived. */
  again: boolean;
};

export type Sources = {
  conversations: Array<{ id: string; accountId: string; platform: string; participantName: string | null; lastMessage: string | null; updatedTime: string | null; unreadCount: number }>;
  posts: Array<{ id: string; accountId: string; platform: string; content: string; createdTime: string | null; commentCount: number; likeCount: number }>;
  reviews: Array<{ id: string; accountId: string; platform: string; reviewerName: string | null; text: string; created: string | null; rating: number | null; hasReply: boolean }>;
};
export type Facts = {
  stateOf: (kind: "conversation" | "comment" | "review", id: string) => ItemState;
  assigneeOf: (kind: "conversation" | "comment", id: string) => string | null;
  /** Posts with an editor's public reply waiting for an admin. */
  pendingPosts: ReadonlySet<string>;
  /** Comments nobody has looked at yet under this post, as they arrived, and the newest one's words. */
  arrivedUnder?: (postId: string) => { count: number; at: string; who: string | null; text: string | null } | null;
  /** The newest message nobody has looked at yet in this conversation, as it arrived. */
  wroteIn?: (conversationId: string) => { at: string; text: string | null } | null;
  /** Marked read or set aside, and written to since. */
  againOn?: (kind: "conversation" | "comment" | "review", id: string) => boolean;
  /** Reviews with a saved, unsent answer. */
  draftedReviews: ReadonlySet<string>;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
/** A network may hand over only the start of a post: one that stops at a comma or a small word shows that it goes on. */
export const wholeOrCut = (s: string) => {
  const t = s.trim();
  return t.length > 80 && /(?:\s(?:and|or|but|the|an?|of|to|for|with|in|on|at|by|from|our|your|their|that|is|are|as)|[,;–—-])$/i.test(t) ? `${t.replace(/[\s,;–—-]+$/, "")}…` : s;
};
const time = (iso: string | null) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? null : t;
};

/**
 * Every conversation, every post that has comments, and every review, as ONE list, newest first (an item with no
 * date last). A post with no comment isn't a row — it is counted in the note under the list, as before.
 */
export function buildRows(src: Sources, f: Facts): EngageRow[] {
  const rows: EngageRow[] = [
    // ⚠ The list may have been read before the message arrived: its row stood where it was, with the words of the message before.
    ...src.conversations.map((c) => ({ c, fresh: f.wroteIn?.(c.id) ?? null })).map(({ c, fresh }) => ({ c, fresh: fresh && (time(fresh.at) ?? 0) > (time(c.updatedTime) ?? 0) ? fresh : null })).map(({ c, fresh }): EngageRow => ({
      kind: "dm", id: c.id, acct: c.accountId, net: c.platform.toLowerCase(),
      who: c.participantName ?? "Unknown sender", last: fresh?.text || (c.lastMessage ?? "—"), at: fresh?.at ?? c.updatedTime,
      // Zernio goes on counting what a person has marked read here.
      unread: f.stateOf("conversation", c.id) === "read" ? 0 : Math.max(0, c.unreadCount || 0), again: f.againOn?.("conversation", c.id) ?? false, state: f.stateOf("conversation", c.id), assigneeId: f.assigneeOf("conversation", c.id),
      pending: false, drafted: false, replied: false, rating: null,
    })),
    // ⚠ A comment that came today under last month's post is today's: the row stood where the post was made, unmarked.
    ...src.posts.map((p) => ({ p, fresh: f.arrivedUnder?.(p.id) ?? null })).filter(({ p, fresh }) => p.commentCount > 0 || fresh).map(({ p, fresh }): EngageRow => ({
      kind: "comment", id: p.id, acct: p.accountId, net: p.platform.toLowerCase(),
      who: `Comments on “${clip(p.content || "a post", 70)}”`,
      last: fresh?.text ? `${fresh.who ?? "Someone"}: ${clip(fresh.text, 120)}`
        : plural(Math.max(p.commentCount, fresh?.count ?? 0), "comment") + (p.likeCount > 0 ? ` · ${plural(p.likeCount, "like")}` : ""),
      at: fresh && (time(fresh.at) ?? 0) > (time(p.createdTime) ?? 0) ? fresh.at : p.createdTime, unread: fresh?.count ?? 0, again: f.againOn?.("comment", p.id) ?? false, state: f.stateOf("comment", p.id), assigneeId: f.assigneeOf("comment", p.id),
      pending: f.pendingPosts.has(p.id), drafted: false, replied: false, rating: null,
    })),
    ...src.reviews.map((r): EngageRow => ({
      kind: "review", id: r.id, acct: r.accountId, net: r.platform.toLowerCase(),
      who: r.reviewerName ?? "Anonymous", last: r.text.trim() ? r.text : "(no written review)", at: r.created,
      unread: 0, again: f.againOn?.("review", r.id) ?? false, state: f.stateOf("review", r.id), assigneeId: null,
      pending: false, drafted: f.draftedReviews.has(r.id), replied: r.hasReply, rating: r.rating,
    })),
  ];
  const order: Record<RowKind, number> = { dm: 0, comment: 1, review: 2 };
  return rows.sort((a, b) => {
    const ta = time(a.at), tb = time(b.at);
    if (ta !== tb) return ta === null ? 1 : tb === null ? -1 : tb - ta;
    return order[a.kind] - order[b.kind] || a.id.localeCompare(b.id);
  });
}

const onNet = (r: EngageRow, net: string | null) => !net || r.net === net;
const ofShow = (r: EngageRow, show: Show) => show === "all" || r.kind === show;

/**
 * The rows the list shows, and the ones set aside (folded at its foot). "Assigned to me" keeps the threads given to
 * this person — a review can't be given to anyone, so it leaves the list while that is on. Set-aside rows follow the
 * chip and the network, never "Assigned to me": they are no one's work.
 */
export function visibleRows(rows: EngageRow[], state: EngageState, me: string): { shown: EngageRow[]; aside: EngageRow[] } {
  const here = rows.filter((r) => onNet(r, state.net) && ofShow(r, state.show));
  return {
    shown: here.filter((r) => r.state !== "aside" && (!state.mine || r.assigneeId === me)),
    aside: here.filter((r) => r.state === "aside"),
  };
}

/** Each chip's number: the rows of its kind still asking, with the network and "Assigned to me" applied — never the chip itself. */
export function chipCounts(rows: EngageRow[], state: EngageState, me: string): Record<Show, number> {
  const asking = visibleRows(rows, { ...state, show: "all" }, me).shown;
  return {
    all: asking.length,
    dm: asking.filter((r) => r.kind === "dm").length,
    comment: asking.filter((r) => r.kind === "comment").length,
    review: asking.filter((r) => r.kind === "review").length,
  };
}

export const CHIP_LABEL: Record<Show, string> = { all: "All", dm: "Messages", comment: "Comments on posts", review: "Reviews" };
export const KIND_LABEL: Record<RowKind, string> = { dm: "Message", comment: "Comments", review: "Review" };

/** Does this row stand for the open item? */
export function isOpen(r: EngageRow, open: OpenRef | null): boolean {
  if (!open) return false;
  if (open.kind === "review") return r.kind === "review" && r.id === open.id;
  return (open.kind === "dm" ? r.kind === "dm" : r.kind === "comment") && r.id === open.id && r.acct === open.acct;
}

/** The address that opens a row, keeping the chip, the network and "Assigned to me". */
export function openRef(r: EngageRow): OpenRef {
  return r.kind === "review" ? { kind: "review", id: r.id } : { kind: r.kind === "dm" ? "dm" : "post", id: r.id, acct: r.acct };
}

// ── Networks: the picker and what each one exposes ────────────────────────────────────────────────────────────

export type NetInfo = { slug: string; label: string; dms: boolean; comments: boolean; note?: string };

/**
 * The Network picker: every connected network, the ones that can be read first (as the old chips were ordered), each
 * saying what it lacks. None is disabled — picking one that exposes nothing shows why there is nothing, which the
 * old chip did too. A network in the address that isn't connected stays in the picker, so it shows what is applied.
 */
export function netOptions(nets: NetInfo[], current: string | null): Array<{ value: string; label: string }> {
  const rank = (n: NetInfo) => (n.dms ? 0 : 1) + (n.comments ? 0 : 1);
  const sorted = [...nets].sort((a, b) => rank(a) - rank(b) || a.slug.localeCompare(b.slug));
  const out = [{ value: "", label: "All networks" }, ...sorted.map((n) => ({ value: n.slug, label: `${n.label}${lacks(n)}` }))];
  if (current && !nets.some((n) => n.slug === current)) out.push({ value: current, label: `${current} (not connected)` });
  return out;
}
function lacks(n: NetInfo): string {
  if (!n.dms && !n.comments) return " (no inbox)";
  if (!n.dms) return " (comments only)";
  if (!n.comments) return " (messages only)";
  return "";
}

/**
 * Which lists to read from Zernio for the network picked (null: every network, asked once for all of them). A network is
 * asked only for what it has: Zernio answers 400 to "YouTube's direct messages", and that read as a failure on a list
 * that was fine. What it lacks is said by `listNotes`, never as an error.
 */
export function listsToRead(picked: { dms: boolean; comments: boolean } | null): { conversations: boolean; posts: boolean } {
  return { conversations: picked?.dms ?? true, posts: picked?.comments ?? true };
}

/** "What each network exposes": the networks shown that have a limit, each named — an unattributed limit is unactionable. */
export function coverage(nets: NetInfo[], net: string | null): Array<{ label: string; note: string }> {
  const shown = net ? nets.filter((n) => n.slug === net) : nets;
  return shown.filter((n) => n.note).map((n) => ({ label: n.label, note: n.note as string }));
}

/** `explains`: the note says why the list is empty, so no "Nothing here" line is added under it. */
export type Note = { tone: "warn" | "plain"; text: string; explains: boolean };
const list = (names: string[]) => names.join(", ");

/**
 * What the foot of the list says — the old page's empty states, kept word for word where they still fit. For messages
 * (no conversation came back) and comments (no post has one): is the network silent, or can it not be read at all?
 * Then how many published posts have no comment. `empty` is the line for a list with nothing in it, and is left out
 * when a note already says why.
 */
export function listNotes(c: {
  show: Show; net: string | null; mine: boolean; nets: NetInfo[];
  conversations: number; withComments: number; quiet: number; shown: number; aside: number;
}): { notes: Note[]; empty: string | null } {
  const notes: Note[] = [];
  const honest = (kind: "dms" | "comments") => {
    const words = kind === "dms" ? "direct messages" : "comments";
    const shown = c.net ? c.nets.filter((n) => n.slug === c.net) : c.nets.filter((n) => kind === "comments" || DM_NETWORKS.includes(n.slug));
    const can = shown.filter((n) => (kind === "dms" ? n.dms : n.comments));
    const cannot = shown.filter((n) => !(kind === "dms" ? n.dms : n.comments));
    if (shown.length === 0) {
      notes.push({ tone: "warn", explains: true, text: `Not available, rather than empty. No connected account exposes ${words} through Zernio, so there is nothing to show — this is not a report that nobody wrote.` });
    } else if (can.length === 0) {
      notes.push({ tone: "warn", explains: true, text: `Not available, rather than empty. ${list(cannot.map((n) => n.label))} expose${cannot.length === 1 ? "s" : ""} no ${words} through Zernio, so there is nothing to show — this is not a report that nobody wrote.` });
    } else {
      notes.push({
        tone: "plain",
        explains: true,
        text: `No ${words} yet on ${list(can.map((n) => n.label))}.` +
          (cannot.length > 0 ? ` ${list(cannot.map((n) => n.label))} can’t be read at all, so ${cannot.length === 1 ? "it isn’t" : "they aren’t"} counted here.` : ""),
      });
    }
  };
  if ((c.show === "all" || c.show === "dm") && c.conversations === 0) honest("dms");
  if (c.show === "all" || c.show === "comment") {
    if (c.withComments === 0) honest("comments");
    if (c.quiet > 0) {
      notes.push({
        tone: "plain",
        explains: false,
        text: c.withComments === 0
          ? `${plural(c.quiet, "published post")} checked — none has a comment on it yet.`
          : `${plural(c.quiet, "more published post")} ${c.quiet === 1 ? "has" : "have"} no comments yet.`,
      });
    }
  }
  const empty = c.shown > 0 ? null
    : c.mine ? "Nothing here is assigned to you."
      : c.aside > 0 ? "Everything here has been set aside."
        : notes.some((n) => n.explains) ? null
          : "Nothing here with these filters.";
  return { notes, empty };
}
/** The networks whose message inbox the old page counted when no network was picked. */
const DM_NETWORKS = ["facebook", "instagram", "linkedin", "twitter"];

// ── Lines ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** "Lists read from Zernio 3 min ago." — the lists are a copy kept between visits (SOC-26); the open thread is always live. */
export function readLine(oldest: number | null, refreshing: boolean, now: number): string {
  const head = oldest === null ? "Lists not read from Zernio yet" : `Lists read from Zernio ${ago(oldest, now)}`;
  return refreshing ? `${head} — reading them again now; reload in a moment for the newest.` : `${head}.`;
}
function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} days ago`;
}

export const waitingLine = (n: number) => `${n === 1 ? "1 reply is" : `${n} replies are`} waiting for your approval.`;
export const unseenLine = (n: number) => `${n} not marked seen yet`;

/** What an arrival in "Not marked seen yet" says after the person's name. */
export function eventVerb(kind: string): string {
  return kind === "comment" ? "commented" : kind === "review" ? "left a review" : kind === "conversation" ? "started a conversation" : "sent a message";
}

/** "3 unanswered · 1 drafted", for the Reviews chip's list. A drafted reply is still unanswered until someone sends it. */
export function reviewLine(rows: EngageRow[]): string {
  const asking = rows.filter((r) => r.kind === "review");
  const unanswered = asking.filter((r) => !r.replied).length;
  const drafted = asking.filter((r) => r.drafted).length;
  return `${unanswered} unanswered${drafted > 0 ? ` · ${drafted} drafted` : ""}`;
}

/**
 * A row's time, short: 09:12 today, Yesterday, Mon within the week, 08 Dec this year, else 08 Dec 25 — in the posting
 * time zone. A missing or unreadable date is a dash, never "now".
 */
export function shortWhen(iso: string | null, now: Date, tz: string): string {
  const t = time(iso);
  if (t === null) return "—";
  const at = new Date(t);
  const day = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
    return { n: Date.UTC(+p.year, +p.month - 1, +p.day) / 86_400_000, year: +p.year };
  };
  const a = day(at), b = day(now);
  const diff = b.n - a.n;
  if (diff === 0) return at.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return at.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short" });
  return at.toLocaleDateString("en-GB", { timeZone: tz, day: "2-digit", month: "short", ...(a.year === b.year ? {} : { year: "2-digit" }) });
}

// ── The open item's controls: the old page's, under its conditions ───────────────────────────────────────────

export type ReplyMode = "send" | "send-or-draft" | "draft-only" | "replied" | "approve" | "submit";

/**
 * The reply box the open item gets — the SAME box under the SAME condition as the old page:
 *   a message: Send (a direct reply is any editor's, approval or not);
 *   a review: its reply when it has one; else, while posts are reviewed, an editor saves a draft for an admin
 *     (no Send); else Send and Save draft;
 *   a post's comments: an admin approves an editor's waiting reply; while posts are reviewed an editor submits one for
 *     approval; else anyone comments.
 * `locked` (an editor, while `social:require_approval` is on) is what the old page called commentsLocked.
 */
export function replyMode(o: { kind: RowKind; admin: boolean; requireApproval: boolean; pending: boolean; replied: boolean }): ReplyMode {
  const locked = !o.admin && o.requireApproval;
  if (o.kind === "dm") return "send";
  if (o.kind === "review") return o.replied ? "replied" : locked ? "draft-only" : "send-or-draft";
  if (o.pending && o.admin) return "approve";
  return locked ? "submit" : "send";
}

/** A thread can be given to someone; a review is the business's, not a thread, and never could be. */
export const canAssign = (kind: RowKind) => kind !== "review";

/**
 * Mark read and Set aside on the open item. A review that has its reply had neither on the old page (only an
 * unanswered one asked for a decision); a review's Set aside takes a reason, a thread's doesn't (its row was compact).
 */
export function stateButtons(kind: RowKind, replied: boolean): { shown: boolean; reason: boolean } {
  return { shown: !(kind === "review" && replied), reason: kind === "review" };
}

/**
 * Deleting one comment on our post: only where the NETWORK allows it (`canDelete`), and only an admin — the deletion
 * registry refuses an editor, so an editor sees who can instead of a button that throws them off the page.
 */
export function deleteMode(c: { canDelete: boolean; admin: boolean }): "delete" | "admin-removes" | null {
  if (!c.canDelete) return null;
  return c.admin ? "delete" : "admin-removes";
}

/** One comment's own Mark read / Set aside: on other people's comments, never on our own. */
export const commentState = (authorIsOwner: boolean) => !authorIsOwner;
