import type { InboxArticle, InboxCitation, InboxData, InboxImage, InboxInvitation, InboxStory, InboxQuestion, InboxSocialPost, InboxWebsite } from "@/lib/inbox";

/**
 * The Inbox's queue (2026-12-06, the owner's "Build Inbox" after the mock-up):
 * everything waiting on a person as ONE list, oldest first, with one item open.
 * Pure — the page (app/(app)/inbox), the actions that may come back to it and
 * scripts/inbox-queue-eval.mts read it.
 *
 * The queue owns no data: it is lib/inbox.ts `getInboxData`'s lists put in one
 * order. What the screen remembers is the address — `at` (the item shown),
 * `did` (the one just decided or set aside), `only` (one kind) and `view`
 * (the other tabs: "How things are", and "All workspaces" for someone in several).
 */

export const INBOX_PATH = "/inbox";

/** An item's key — lib/inbox.ts `inboxKey`; the article's card and its questions share one. */
const KEY = /^(post|article|image|citation|invite|story):[A-Za-z0-9_-]{6,64}$/;
export const isInboxKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);

/** The kinds the chips narrow to, in the order they are listed. */
export const INBOX_GROUPS = ["posts", "questions", "claims", "images", "articles", "website", "stories", "invitations"] as const;
export type InboxGroup = (typeof INBOX_GROUPS)[number];
export const isInboxGroup = (v: unknown): v is InboxGroup => typeof v === "string" && (INBOX_GROUPS as readonly string[]).includes(v);
export const GROUP_LABEL: Record<InboxGroup, string> = {
  posts: "Posts", questions: "Questions", claims: "Claims", images: "Images", articles: "Articles held", website: "For your website", stories: "Customer stories", invitations: "Invitations",
};

/**
 * Who an item waits on, for the person looking:
 *  · you    — they can decide it;
 *  · others — someone with a higher role decides it (a post, for anyone but an admin; everything, for a viewer);
 *  · engine — an article that passes every check while full autonomy is on: the next cycle moves it, nobody has to.
 */
export type Lane = "you" | "others" | "engine";
const LANE_ORDER: Record<Lane, number> = { you: 0, others: 1, engine: 2 };

type Base = { key: string; group: InboxGroup; since: number; lane: Lane };
export type QueueItem = Base & (
  | { kind: "post"; post: InboxSocialPost }
  | { kind: "questions"; postId: string; postTitle: string; findings: InboxQuestion[] }
  | { kind: "claim"; citation: InboxCitation }
  | { kind: "image"; image: InboxImage }
  | { kind: "article"; article: InboxArticle; findings: InboxQuestion[] }
  /** Finished, for a person to put on the site; its open questions, if any, ride with it. */
  | { kind: "website"; article: InboxWebsite; findings: InboxQuestion[] }
  | { kind: "story"; story: InboxStory }
  | { kind: "invite"; invitation: InboxInvitation }
);

/** Does a chip show this item? Questions ride on a held or finished article's own item, and are found under Questions all the same. */
export const inKind = (i: QueueItem, g: InboxGroup): boolean => i.group === g || (g === "questions" && "findings" in i && i.findings.length > 0);

type Lists = Pick<InboxData, "socialPosts" | "articles" | "questions" | "images" | "citations" | "invitations" | "stories" | "website" | "autonomous">;

/**
 * The lists as one queue: what this person can decide first, oldest first;
 * then what waits on someone else; then what moves on by itself.
 *
 * One item per article — a held article carries its open questions, and the
 * questions of an article that isn't held are one item of their own (audit D6).
 */
export function buildQueue(inbox: Lists, who: { admin: boolean; editor: boolean }): QueueItem[] {
  const mine = (can: boolean): Lane => (can ? "you" : "others");
  const out: QueueItem[] = [];

  for (const post of inbox.socialPosts) {
    out.push({ kind: "post", key: `post:${post.id}`, group: "posts", since: post.createdAt.getTime(), lane: mine(who.admin), post });
  }

  const held = new Set(inbox.articles.map((a) => a.id));
  for (const article of inbox.articles) {
    const findings = inbox.questions.filter((q) => q.postId === article.id);
    // Passing, with nothing to answer, under full autonomy: the engine's, not a person's.
    const engine = inbox.autonomous && article.failing.length === 0 && findings.length === 0;
    out.push({ kind: "article", key: `article:${article.id}`, group: "articles", since: article.updatedAt.getTime(), lane: engine ? "engine" : mine(who.editor), article, findings });
  }

  // Finished articles nothing but a person can put on the site: publishing is an admin's, answering an editor's.
  for (const article of inbox.website) {
    const findings = inbox.questions.filter((q) => q.postId === article.id);
    held.add(article.id);
    out.push({ kind: "website", key: `article:${article.id}`, group: "website", since: article.updatedAt.getTime(), lane: mine(who.admin || (who.editor && findings.length > 0)), article, findings });
  }

  const loose = new Map<string, InboxQuestion[]>();
  for (const q of inbox.questions) {
    if (held.has(q.postId)) continue;
    const list = loose.get(q.postId);
    if (list) list.push(q); else loose.set(q.postId, [q]);
  }
  for (const [postId, findings] of loose) {
    out.push({
      kind: "questions", key: `article:${postId}`, group: "questions", lane: mine(who.editor),
      since: Math.min(...findings.map((f) => f.createdAt.getTime())), postId, postTitle: findings[0].postTitle, findings,
    });
  }

  for (const citation of inbox.citations) {
    out.push({ kind: "claim", key: `citation:${citation.id}`, group: "claims", since: citation.createdAt.getTime(), lane: mine(who.editor), citation });
  }
  for (const image of inbox.images) {
    out.push({ kind: "image", key: `image:${image.id}`, group: "images", since: image.createdAt.getTime(), lane: mine(who.editor), image });
  }
  for (const story of inbox.stories) {
    out.push({ kind: "story", key: `story:${story.id}`, group: "stories", since: story.createdAt.getTime(), lane: mine(who.admin), story });
  }
  for (const invitation of inbox.invitations) {
    out.push({ kind: "invite", key: `invite:${invitation.id}`, group: "invitations", since: invitation.createdAt.getTime(), lane: mine(who.admin), invitation });
  }

  return out.sort((a, b) => LANE_ORDER[a.lane] - LANE_ORDER[b.lane] || a.since - b.since || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** How many articles' questions the list holds before the rest are "behind these". */
export const QUESTION_ARTICLES = 12;

/**
 * Which articles' questions the Inbox loads (2026-12-06, seen on production:
 * the list was cut after eight QUESTIONS, so one article's questions could fall
 * either side of the cut, and what was left out was counted in questions while
 * the list counts articles — a tab that said 7 over a list of 3).
 *
 * The cut is by ARTICLE: every held article brings all its questions, and of
 * the rest, the `limit` asked longest ago. `loose` is the true number of those
 * others — the questions kind's count, in the list's own unit.
 */
export function pickQuestionArticles(rows: ReadonlyArray<{ postId: string; oldest: number }>, held: ReadonlySet<string>, limit: number = QUESTION_ARTICLES): { load: string[]; loose: number } {
  const loose = rows.filter((r) => !held.has(r.postId)).sort((a, b) => a.oldest - b.oldest || (a.postId < b.postId ? -1 : a.postId > b.postId ? 1 : 0));
  return {
    load: [...rows.filter((r) => held.has(r.postId)).map((r) => r.postId), ...loose.slice(0, limit).map((r) => r.postId)],
    loose: loose.length,
  };
}

/**
 * What the lists left out, by kind, in ITEMS: the counts are true totals and
 * the lists the first few (SHL-05). Articles are never cut, so they are never
 * here; a held or finished article's questions ride on its own item, so the questions row
 * counts only the others.
 */
export function behindLists(inbox: Pick<InboxData, "counts" | "socialPosts" | "articles" | "questions" | "citations" | "images" | "invitations" | "website">): [InboxGroup, number][] {
  const held = new Set([...inbox.articles, ...inbox.website].map((a) => a.id));
  const listed = new Set(inbox.questions.filter((q) => !held.has(q.postId)).map((q) => q.postId));
  const rows: [InboxGroup, number][] = [
    ["posts", inbox.counts.socialPosts - inbox.socialPosts.length],
    ["questions", inbox.counts.questionArticles - listed.size],
    ["claims", inbox.counts.citations - inbox.citations.length],
    ["images", inbox.counts.images - inbox.images.length],
    ["invitations", inbox.counts.invitations - inbox.invitations.length],
  ];
  return rows.filter(([, n]) => n > 0);
}

/** One more of a kind, as the list's foot says it. An item of the questions kind is an article. */
const BEHIND_NOUN: Record<InboxGroup, [string, string]> = {
  posts: ["post", "posts"], questions: ["article with questions", "articles with questions"], claims: ["claim", "claims"],
  images: ["image", "images"], articles: ["article", "articles"], website: ["article for your website", "articles for your website"], stories: ["customer story", "customer stories"], invitations: ["invitation", "invitations"],
};
export const behindWords = (g: InboxGroup, n: number): string => `${n} more ${BEHIND_NOUN[g][n === 1 ? 0 : 1]}`;

/**
 * The page's one number: the items waiting on this person — their stretch of
 * the queue, plus what the lists left out of the kinds they decide. An article
 * is one item however many questions it carries, and `behind` is in items too,
 * so this is the list plus the foot under it (lib/inbox.ts `total` counts
 * every question).
 */
export function waitingOnYou(queue: QueueItem[], behind: [InboxGroup, number][], who: { admin: boolean; editor: boolean }): number {
  const mine = (g: InboxGroup) => (g === "posts" || g === "invitations" || g === "stories" ? who.admin : who.editor);
  return queue.filter((i) => i.lane === "you").length + behind.reduce((sum, [g, n]) => sum + (mine(g) ? n : 0), 0);
}

/**
 * The same number from the lists alone: what the workspace menu says of each
 * other workspace ("LSI Media — 4 need you") and the operator console of every
 * one. ⚠ Never count these kinds anywhere else: the menu added up the stage
 * strip's red badges until 2026-12-14 and said 31 where the Inbox said 4.
 */
export function inboxNumber(inbox: Lists & Pick<InboxData, "counts">, who: { admin: boolean; editor: boolean }): number {
  return waitingOnYou(buildQueue(inbox, who), behindLists(inbox), who);
}

/**
 * The item the screen shows.
 *  1. `did` still in the list — its press failed, changed nothing, or was undone: stay on it.
 *  2. `at`, when it is in the list.
 *  3. The first item. Null when the list is empty.
 */
export function currentKey(keys: string[], o: { at?: string | null; did?: string | null }): string | null {
  if (o.did && keys.includes(o.did)) return o.did;
  if (o.at && keys.includes(o.at)) return o.at;
  return keys[0] ?? null;
}

/**
 * Where a press moves on to: the item after `key`, else the first one of the
 * list (the oldest still waiting); null when `key` was the only one. `key`
 * itself never counts, whether or not it is in the list.
 */
export function nextKey(keys: string[], key: string): string | null {
  const i = keys.indexOf(key);
  return keys.slice(i + 1).find((k) => k !== key) ?? keys.slice(0, Math.max(i, 0)).find((k) => k !== key) ?? null;
}

/** The lengths "Not now" offers — the values actions/inbox.ts takes — with the day each brings the item back. */
const SNOOZE = [["1d", "For a day", 1], ["3d", "For 3 days", 3], ["1w", "For a week", 7]] as const;
export function snoozeChoices(now: number = Date.now()): { value: string; label: string; back: Date }[] {
  return SNOOZE.map(([value, label, days]) => ({ value, label, back: new Date(now + days * 86_400_000) }));
}

export type InboxView = "queue" | "status" | "all";

/** An address on the Inbox. Empty and null values are left out; the queue is the bare path. */
export function inboxHref(o: { view?: InboxView; only?: InboxGroup | null; at?: string | null; did?: string | null } = {}): string {
  const q = new URLSearchParams();
  if (o.view && o.view !== "queue") q.set("view", o.view);
  if (o.only) q.set("only", o.only);
  if (o.at) q.set("at", o.at);
  if (o.did) q.set("did", o.did);
  const s = q.toString();
  return s ? `${INBOX_PATH}?${s}` : INBOX_PATH;
}

/**
 * A form's `back` when — and only when — it is the Inbox's own address, with
 * a sentence put on it for the app's banner (`flash` / `flashErr`,
 * components/FlashBanner.tsx); null for anything else, so an action that takes
 * `back` keeps its own destination by default. Held to this one path: no other
 * site, no other page, no path tricks.
 */
export function inboxReturn(raw: unknown, kind?: "ok" | "err", msg?: string): string | null {
  if (typeof raw !== "string" || !(raw === INBOX_PATH || raw.startsWith(`${INBOX_PATH}?`))) return null;
  let u: URL;
  try { u = new URL(raw, "http://inbox.local"); } catch { return null; }
  if (u.origin !== "http://inbox.local" || u.pathname !== INBOX_PATH) return null;
  u.searchParams.delete("flash");
  u.searchParams.delete("flashErr");
  if (msg) u.searchParams.set(kind === "err" ? "flashErr" : "flash", msg.slice(0, 300));
  return u.pathname + u.search;
}
