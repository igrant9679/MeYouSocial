import { readSaid } from "@/lib/customer-stories";
import { readSuggested, type Suggested } from "@/lib/ask-expert";
import { withPictures } from "@/lib/social/picture-words-data";
import { breaksToShow, heldFoot, heldHeading, type BrandBreak, type CheckablePost } from "@/lib/social/brand-check";
import { getSetting } from "@/lib/settings";
import { db } from "@/lib/db";
import { publishStops, runBlogChecks } from "@/lib/blog-checks";
import { publishHold } from "@/lib/blog-gates";
import { cantOverrideLine } from "@/lib/articles-view";
import { loadAssetGate } from "@/lib/blog-images";
import { loadEditorialContext } from "@/lib/blog-slop";
import { isFullyAutonomous } from "@/lib/autonomy";
import { getHomeData, type HomeData, type HomeDecision } from "@/lib/home";
import { pickQuestionArticles } from "@/lib/inbox-queue";
import type { FindingQuestion } from "@/lib/blog-findings";
import { waitingForClient } from "@/lib/client-article";
import { byHand, type Handoff } from "@/lib/web-handoff";
import { handoffsFor } from "@/lib/web-handoff-data";
import { type Seen } from "@/lib/seen-live";
import { seenFor } from "@/lib/seen-live-run";

/**
 * The Inbox (One-Loop redesign, step 2): every item waiting on a PERSON, as
 * one card each with its action inline — promoted from Home's category-level
 * "Needs you" queue.
 *
 * Home said "3 posts waiting for approval → Open approvals". The Inbox lists
 * the three posts, each with Approve / Request changes on the card. Same for
 * held articles (which required check is failing), open knowledge findings
 * (the questions themselves), images auto-review gave up on, claims no source
 * could be found for, and invitations (with their join link).
 *
 * Two rules carried over from home.ts and social/overview.ts, because they are
 * why those queues work:
 *   · only things a person can act on — under full autonomy the engine tries
 *     first, so an unverified citation shows up only once live search has
 *     failed it, and a pending image only once two renders were rejected;
 *   · every count is measured; nothing here calls an external API.
 */

export type InboxSocialPost = {
  id: string;
  text: string;
  submittedBy: string | null;
  createdAt: Date;
  scheduledAt: Date | null;
  providers: string[];
  approval: string;
  /** Pictures or videos attached — the Inbox shows the text and says how many there are to look at. */
  media: number;
  /** The brand rules it breaks, and what fixing it does (lib/social/brand-check.ts); null when that isn't why it waits. */
  brand: { heading: string; breaks: BrandBreak[]; foot: string } | null;
};

export type InboxArticle = {
  id: string;
  title: string;
  status: string;
  /** What holds it, by label: the failing required checks, or under an override what that can't cover. Empty = passing. */
  failing: string[];
  /** Of `failing`, what no override can set aside (a marker in the text): it stops the article publishing. */
  cantOverride: string[];
  /** …the same in a sentence that says what to do; "" when there is none. */
  cantOverrideLine: string;
  /** An admin's override covers the text as it is now. */
  overridden: boolean;
  /** Every required check with how it stands, for an article at review; empty where only the failing ones are known (final approval). */
  checks: { label: string; pass: boolean }[];
  openQuestions: number;
  unverifiedCitations: number;
  /** When the article last changed: its place in the Inbox's queue (lib/inbox-queue.ts). */
  updatedAt: Date;
};

/** A finished article that only a person can put on the website (lib/web-handoff.ts). */
export type InboxWebsite = {
  id: string;
  title: string;
  /** No website is connected; false = a new version of a page that was put there by hand. */
  noSite: boolean;
  /** The live page a new version replaces. */
  replaces: string | null;
  /** Who was sent a link to put it up, and what they said. */
  handoff: Handoff | null;
  /** The page Publisher found it on, on the company's own site. */
  seen: Seen | null;
  /** The day a person or a client's Approve gave it. */
  scheduledAt: Date | null;
  updatedAt: Date;
};

export type InboxQuestion = {
  findingId: string;
  postId: string;
  postTitle: string;
  title: string;
  detail: string | null;
  questions: FindingQuestion[];
  /** What a colleague sent through a link, one per question (lib/ask-expert.ts). */
  suggested: (Suggested | null)[];
  /** The last look through the company's own pages and documents (lib/find-answers.ts), as stored. */
  looked: string | null;
  /** What would come out if nobody can back it (lib/take-out.ts), as stored. */
  takeOut: string | null;
  createdAt: Date;
};

export type InboxImage = {
  id: string;
  postId: string;
  postTitle: string;
  role: string;
  url: string;
  altText: string | null;
  rejections: number;
  createdAt: Date;
};

export type InboxCitation = {
  id: string;
  postId: string;
  postTitle: string;
  claim: string;
  unsourceable: boolean;
  /** What Find a source last found for it, as stored (lib/find-source.ts). */
  found: string | null;
  takeOut: string | null;
  createdAt: Date;
};

/** What a customer wrote through a link, for an admin to read (lib/customer-stories.ts). */
export type InboxStory = { id: string; name: string; about: string | null; words: string; createdAt: Date };

export type InboxInvitation = { id: string; email: string; role: string; token: string; expiresAt: Date; createdAt: Date };

export type InboxData = {
  home: HomeData;
  socialPosts: InboxSocialPost[];
  articles: InboxArticle[];
  questions: InboxQuestion[];
  images: InboxImage[];
  citations: InboxCitation[];
  invitations: InboxInvitation[];
  stories: InboxStory[];
  /** Finished articles for a person to put on the website. */
  website: InboxWebsite[];
  /** Category-level conditions the item cards don't replace (connections, slots, analytics…). */
  conditions: HomeDecision[];
  /**
   * True counts per group — the lists hold the first few (SHL-05). `questions`
   * counts every open question; `questionArticles` the articles that carry them
   * and are neither held nor in `website` — the Inbox's items of that kind (lib/inbox-queue.ts).
   */
  counts: { socialPosts: number; articles: number; questions: number; questionArticles: number; images: number; citations: number; invitations: number; stories: number; website: number };
  /** Items a person can act on right now, across every group. */
  total: number;
  /** Full autonomy is on: articles that pass every check move on by themselves. */
  autonomous: boolean;
  /** What this person has set aside, and until when (E-SHL-03). Already out of the lists and counts. */
  snoozed: Array<{ key: string; label: string; until: Date }>;
  /** Who has taken which item, by item key — everyone sees these. */
  assignees: Record<string, { userId: string; name: string }>;
};

/** An Inbox item's key (E-SHL-03): the article's card and its questions share one. */
export const inboxKey = {
  post: (id: string) => `post:${id}`,
  article: (postId: string) => `article:${postId}`,
  image: (id: string) => `image:${id}`,
  citation: (id: string) => `citation:${id}`,
  invite: (id: string) => `invite:${id}`,
  story: (id: string) => `story:${id}`,
};

const WEEK = 7 * 24 * 3600_000;

/** How many files a post's `mediaKeys` (a JSON array of storage keys) names; 0 when it can't be read. */
function mediaCount(raw: string): number {
  try { const v: unknown = JSON.parse(raw); return Array.isArray(v) ? v.length : 0; } catch { return 0; }
}

/** Category decisions that the item cards above now render one-by-one. */
const REPLACED_KINDS = new Set(["awaiting-approval", "blog-review"]);

export async function getInboxData(workspaceId: string, opts: { admin: boolean; editor?: boolean; userId?: string }): Promise<InboxData> {
  const [home, lists] = await Promise.all([getHomeData(workspaceId), getInboxLists(workspaceId, opts)]);
  return { home, conditions: home.decisions.filter((d) => !REPLACED_KINDS.has(d.kind)), ...lists };
}

/** What waits on people, without the rest of the page: the lists, their true counts, what is set aside and who took what. */
export type InboxLists = Omit<InboxData, "home" | "conditions">;

/**
 * The Inbox's lists alone (2026-12-14). The page adds Home's content to them;
 * the workspace menu and the operator console only count them
 * (`inboxNumber`, lib/inbox-queue.ts), so "4 need you" there is the number the
 * Inbox shows: the same reading, never a second count kept in step by hand.
 */
export async function getInboxLists(workspaceId: string, opts: { admin: boolean; editor?: boolean; userId?: string }): Promise<InboxLists> {
  const autonomous = await isFullyAutonomous(workspaceId);

  // ── Social posts awaiting approval — each one, with its targets ─────────
  const pendingPosts = await withPictures(workspaceId, await db.socialPost.findMany({
    where: { workspaceId, approval: "pending" },
    orderBy: { createdAt: "asc" },
    take: 12,
    include: { targets: { select: { provider: true, text: true, firstComment: true, options: true, mediaKeys: true } } },
  }));
  const workflowOn = (await getSetting("social:require_approval", workspaceId).catch(() => "")) === "true";
  const authorIds = [...new Set(pendingPosts.map((p) => p.createdById).filter((x): x is string => !!x))];
  const authors = authorIds.length
    ? await db.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true, email: true } })
    : [];
  const authorName = new Map(authors.map((u) => [u.id, u.name ?? u.email]));
  const socialPosts: InboxSocialPost[] = pendingPosts.map((p) => ({
    id: p.id,
    text: p.text,
    submittedBy: p.createdById ? authorName.get(p.createdById) ?? null : null,
    createdAt: p.createdAt,
    scheduledAt: p.scheduledAt,
    providers: [...new Set(p.targets.map((t) => t.provider))],
    approval: p.approval ?? "pending",
    media: mediaCount(p.mediaKeys),
    brand: brandWhy(p, workflowOn),
  }));

  // ── Articles held at review — with the check that holds them ────────────
  const held = await db.blogPost.findMany({
    where: { workspaceId, status: "draft_review" },
    orderBy: { updatedAt: "asc" },
    take: 10,
  });
  const articles: InboxArticle[] = [];
  for (const post of held) {
    const [unverified, assets, editorial, openQuestions] = await Promise.all([
      db.blogCitation.count({ where: { postId: post.id, verified: false } }),
      loadAssetGate(workspaceId, post.id),
      loadEditorialContext(workspaceId, post),
      db.blogFinding.count({ where: { postId: post.id, kind: "knowledge", status: "open" } }),
    ]);
    const all = runBlogChecks(post, unverified, assets, editorial);
    const checks = all.filter((c) => c.required).map((c) => ({ label: c.label, pass: c.pass }));
    const failing = checks.filter((c) => !c.pass).map((c) => c.label);
    const cant = publishStops(all, true, post.body);
    articles.push({ id: post.id, title: post.title, status: post.status, failing, cantOverride: cant.map((c) => c.label), cantOverrideLine: cantOverrideLine(cant), overridden: false, checks, openQuestions, unverifiedCitations: unverified, updatedAt: post.updatedAt });
  }
  // …and articles at final approval that no longer pass (an edit, a new
  // marker): publishing re-checks and won't send them, so a person has to
  // know which check (audit ART-08). An override that covers the text counts,
  // except for what it can't cover: that article won't publish either.
  const finals = await db.blogPost.findMany({
    where: { workspaceId, status: "final_approval" },
    orderBy: { updatedAt: "asc" },
    take: 20,
    select: { id: true, title: true, body: true, status: true, updatedAt: true, refreshStartedAt: true, wpPostId: true, publishedUrl: true, scheduledAt: true },
  });
  const [site, withClient] = finals.length
    ? await Promise.all([db.wordPressConnection.count({ where: { workspaceId } }).then((n) => n > 0), waitingForClient(workspaceId)])
    : [true, []];
  // Finished, and nothing can put it on the site but a person: until 2026-12-31 only the Articles page said so.
  const byHands: typeof finals = [];
  /** At final approval with a marker in the text, or a claim nobody has sourced yet: its claims are listed below, where a person can source or drop each. */
  const heldByMarker: string[] = [];
  for (const post of finals) {
    const hold = await publishHold(workspaceId, post.id);
    if (!hold?.stops.length) {
      if (hold && byHand({ site, refreshStartedAt: post.refreshStartedAt, wpPostId: post.wpPostId }) && !withClient.includes(post.id)) byHands.push(post);
      continue;
    }
    const failing = hold.stops.map((c) => c.label);
    if (hold.stops.some((c) => c.id === "needs-source" || c.id === "citations")) heldByMarker.push(post.id);
    const [unverified, openQuestions] = await Promise.all([
      db.blogCitation.count({ where: { postId: post.id, verified: false } }),
      db.blogFinding.count({ where: { postId: post.id, kind: "knowledge", status: "open" } }),
    ]);
    articles.push({ id: post.id, title: post.title, status: post.status, failing, cantOverride: hold.cantOverride.map((c) => c.label), cantOverrideLine: cantOverrideLine(hold.cantOverride), overridden: hold.overridden, checks: [], openQuestions, unverifiedCitations: unverified, updatedAt: post.updatedAt });
  }

  const [handoffs, seen] = byHands.length ? await Promise.all([handoffsFor(workspaceId, byHands.map((p) => p.id)), seenFor(workspaceId, byHands)]) : [new Map<string, Handoff>(), new Map<string, Seen>()];
  const website: InboxWebsite[] = byHands.map((p) => ({
    id: p.id, title: p.title, noSite: !site, replaces: p.refreshStartedAt ? p.publishedUrl : null, handoff: handoffs.get(p.id) ?? null, seen: handoffs.get(p.id)?.live ? null : seen.get(p.id) ?? null, scheduledAt: p.scheduledAt, updatedAt: p.updatedAt,
  }));

  // ── Snoozed and taken (E-SHL-03) ─────────────────────────────────────────
  // A person can set an item aside until later — their own Inbox only — and
  // take one, which everyone sees. A snoozed item leaves the lists AND the
  // counts (so "N things need you" stops nagging), and is listed at the bottom.
  // Read here, before the questions: they are cut by article, and an article
  // set aside must not take a place in that cut.
  const [snoozeRows, assignRows] = await Promise.all([
    opts.userId
      ? db.inboxSnooze.findMany({ where: { workspaceId, userId: opts.userId, until: { gt: new Date() } }, orderBy: { until: "asc" }, select: { itemKey: true, until: true } })
      : Promise.resolve([] as { itemKey: string; until: Date }[]),
    db.inboxAssignment.findMany({ where: { workspaceId }, select: { itemKey: true, userId: true } }),
  ]);
  const asleep = new Set(snoozeRows.map((r) => r.itemKey));
  const idsOf = (prefix: string) => [...asleep].filter((k) => k.startsWith(`${prefix}:`)).map((k) => k.slice(prefix.length + 1));

  // ── Questions only the author can answer (knowledge findings) ───────────
  // ⚠ Cut by ARTICLE, never by question (2026-12-06, seen on production): the
  // queue's item is the article, so its questions arrive whole and what the
  // list leaves out is counted in articles (lib/inbox-queue.ts
  // `pickQuestionArticles`). A held article always brings its questions.
  const openQuestions = { workspaceId, kind: "knowledge", status: "open", post: { status: { in: ["draft_review", "final_approval", "drafting"] } } };
  const asked = await db.blogFinding.groupBy({
    by: ["postId"],
    where: { ...openQuestions, postId: { notIn: idsOf("article") } },
    _min: { createdAt: true },
  });
  const picked = pickQuestionArticles(
    asked.map((r) => ({ postId: r.postId, oldest: r._min.createdAt?.getTime() ?? 0 })),
    new Set([...articles, ...website].map((a) => a.id)),
  );
  const openFindings = picked.load.length
    ? await db.blogFinding.findMany({
        where: { ...openQuestions, postId: { in: picked.load } },
        orderBy: { createdAt: "asc" },
        include: { post: { select: { id: true, title: true } } },
      })
    : [];
  const questions: InboxQuestion[] = openFindings.map((f) => {
    let qs: FindingQuestion[] = [];
    try { qs = JSON.parse(f.questions) as FindingQuestion[]; } catch { qs = []; }
    return { findingId: f.id, postId: f.post.id, postTitle: f.post.title, title: f.title, detail: f.detail, questions: qs, suggested: readSuggested(f.suggested, qs.length), looked: f.looked, takeOut: f.takeOut, createdAt: f.createdAt };
  });

  // ── Images a person has to look at ──────────────────────────────────────
  // Under full autonomy the vision review approves clean renders itself; only
  // a render it has rejected twice (and stopped paying for) reaches here.
  // ⚠ SHL-05: filtered BEFORE the list is cut — `take: 12` came first, so
  // images that genuinely need a person could be dropped, and the headline
  // count summed the cut lists. One query for the week's rejections.
  const pendingImages = await db.blogImage.findMany({
    where: { status: "pending", source: "ai", post: { workspaceId, status: { in: ["draft_review", "final_approval"] } } },
    include: { post: { select: { id: true, title: true } } },
    // Oldest first, so the few the Inbox lists are the ones that have waited longest.
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const rejectedRows = pendingImages.length
    ? await db.auditLog.groupBy({
        by: ["entityId"],
        where: { workspaceId, action: "blog.image_auto_rejected", entityId: { in: pendingImages.map((i) => i.id) }, createdAt: { gte: new Date(Date.now() - WEEK) } },
        _count: { _all: true },
      })
    : [];
  const rejectedBy = new Map(rejectedRows.map((r) => [r.entityId, r._count._all]));
  const allImages: InboxImage[] = [];
  for (const img of pendingImages) {
    const rejections = rejectedBy.get(img.id) ?? 0;
    if (!autonomous || rejections >= 2) {
      allImages.push({ id: img.id, postId: img.post.id, postTitle: img.post.title, role: img.role, url: img.url, altText: img.altText, rejections, createdAt: img.createdAt });
    }
  }

  // ── Claims without a source ─────────────────────────────────────────────
  // Under autonomy, live search gets the first try; a claim shows up here once
  // it has been searched and nothing supports it.
  // ⚠ Auto-review works on articles at review only, so nothing will search for
  // a claim that holds one at final approval: those are always a person's.
  const unverifiedCits = await db.blogCitation.findMany({
    where: { verified: false, post: { workspaceId, OR: [{ status: "draft_review" }, { id: { in: heldByMarker } }] } },
    include: { post: { select: { id: true, title: true } } },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  // The week's "searched, nothing supports it" records, read once.
  const unsourceableRows = unverifiedCits.length
    ? await db.auditLog.findMany({
        where: { workspaceId, action: "blog.citation_unsourceable", entityId: { in: [...new Set(unverifiedCits.map((c) => c.postId))] }, createdAt: { gte: new Date(Date.now() - WEEK) } },
        select: { meta: true },
      })
    : [];
  const allCitations: InboxCitation[] = [];
  for (const c of unverifiedCits) {
    const unsourceable = unsourceableRows.some((r) => (r.meta ?? "").includes(c.id));
    if (!autonomous || unsourceable || heldByMarker.includes(c.postId)) allCitations.push({ id: c.id, postId: c.post.id, postTitle: c.post.title, claim: c.claim, unsourceable, found: c.found, takeOut: c.takeOut, createdAt: c.createdAt });
  }

  // ── Invitations (admins), with the join link that email may never carry ──
  const invitations: InboxInvitation[] = opts.admin
    ? (await db.invitation.findMany({
        where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: "desc" },
        take: 6,
      })).map((i) => ({ id: i.id, email: i.email, role: i.role, token: i.token, expiresAt: i.expiresAt, createdAt: i.createdAt }))
    : [];

  // ── What customers wrote, for an admin to read ──
  const stories: InboxStory[] = opts.admin
    ? (await db.customerStory.findMany({ where: { workspaceId, status: "waiting" }, orderBy: { agreedAt: "asc" }, take: 50, select: { id: true, name: true, about: true, answers: true, agreedAt: true, createdAt: true } }))
        .map((s) => ({ id: s.id, name: s.name, about: s.about, words: readSaid(s.answers).map((x) => x.a).join("\n\n"), createdAt: s.agreedAt ?? s.createdAt }))
    : [];

  // ── What was set aside, by name (the rows were read above) ───────────────
  // An article set aside is left out of the questions that are loaded, so its
  // title is read here for the Set aside list.
  const asleepArticles = idsOf("article");
  const sleepers = asleepArticles.length
    ? await db.blogPost.findMany({ where: { workspaceId, id: { in: asleepArticles } }, select: { id: true, title: true } })
    : [];
  const labels = new Map<string, string>();
  for (const x of sleepers) labels.set(inboxKey.article(x.id), `Article: ${x.title}`);
  for (const x of socialPosts) labels.set(inboxKey.post(x.id), `Post: ${x.text.replace(/\s+/g, " ").slice(0, 70)}`);
  for (const x of articles) labels.set(inboxKey.article(x.id), `Article: ${x.title}`);
  for (const x of website) labels.set(inboxKey.article(x.id), `Article: ${x.title}`);
  for (const x of questions) labels.set(inboxKey.article(x.postId), `Article: ${x.postTitle}`);
  for (const x of allImages) labels.set(inboxKey.image(x.id), `Image for ${x.postTitle}`);
  for (const x of allCitations) labels.set(inboxKey.citation(x.id), `Claim: ${x.claim.slice(0, 70)}`);
  for (const x of invitations) labels.set(inboxKey.invite(x.id), `Invitation: ${x.email}`);
  for (const x of stories) labels.set(inboxKey.story(x.id), `Customer story: ${x.name}`);
  const snoozed = snoozeRows.map((r) => ({ key: r.itemKey, until: r.until, label: labels.get(r.itemKey) ?? "Something further down the list" }));
  const assignUsers = assignRows.length
    ? await db.user.findMany({ where: { id: { in: [...new Set(assignRows.map((a) => a.userId))] } }, select: { id: true, name: true, email: true } })
    : [];
  const nameOf = new Map(assignUsers.map((u) => [u.id, u.name ?? u.email]));
  const assignees: InboxData["assignees"] = Object.fromEntries(assignRows.map((a) => [a.itemKey, { userId: a.userId, name: nameOf.get(a.userId) ?? "someone who left" }]));
  const awakePosts = socialPosts.filter((x) => !asleep.has(inboxKey.post(x.id)));
  const awakeArticles = articles.filter((x) => !asleep.has(inboxKey.article(x.id)));
  const awakeWebsite = website.filter((x) => !asleep.has(inboxKey.article(x.id)));
  const awakeQuestions = questions.filter((x) => !asleep.has(inboxKey.article(x.postId)));
  const awakeImages = allImages.filter((x) => !asleep.has(inboxKey.image(x.id)));
  const awakeCitations = allCitations.filter((x) => !asleep.has(inboxKey.citation(x.id)));
  const awakeInvitations = invitations.filter((x) => !asleep.has(inboxKey.invite(x.id)));

  const awakeStories = stories.filter((x) => !asleep.has(inboxKey.story(x.id)));

  // An article that passes every check needs nobody under full autonomy —
  // the next cycle moves it. Without autonomy it needs a click (SHL-06).
  const articlesNeedingYou = awakeArticles.filter((a) => a.failing.length > 0 || !autonomous).length;
  // Counted only where this person can act (SHL-07): approving a post is an
  // admin's, the article work an editor's; a viewer's count used to never
  // reach zero. The groups still show — read-only — for everyone.
  const editor = opts.editor ?? opts.admin;
  // Snoozed ones are left out of the true totals too (ids are never null, so notIn is safe here).
  const [postCount, questionCount, inviteCount] = await Promise.all([
    db.socialPost.count({ where: { workspaceId, approval: "pending", id: { notIn: idsOf("post") } } }),
    db.blogFinding.count({ where: { workspaceId, kind: "knowledge", status: "open", postId: { notIn: idsOf("article") }, post: { status: { in: ["draft_review", "final_approval", "drafting"] } } } }),
    opts.admin ? db.invitation.count({ where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() }, id: { notIn: idsOf("invite") } } }) : Promise.resolve(0),
  ]);
  const counts = {
    socialPosts: postCount,
    articles: awakeArticles.length,
    questions: questionCount,
    questionArticles: picked.loose,
    images: awakeImages.length,
    citations: awakeCitations.length,
    invitations: inviteCount,
    stories: awakeStories.length,
    website: awakeWebsite.length,
  };
  const total = (opts.admin ? counts.socialPosts + counts.invitations + counts.stories + counts.website : 0)
    + (editor ? articlesNeedingYou + counts.questions + counts.images + counts.citations : 0);

  return {
    socialPosts: awakePosts, articles: awakeArticles, questions: awakeQuestions, images: awakeImages.slice(0, 12),
    citations: awakeCitations.slice(0, 12), invitations: awakeInvitations, stories: awakeStories, website: awakeWebsite, counts, total, autonomous, snoozed, assignees,
  };
}

/** The brand rules a waiting post breaks, for its card. */
function brandWhy(p: CheckablePost & { brandCheck: string | null }, workflowOn: boolean): InboxSocialPost["brand"] {
  const breaks = breaksToShow(p);
  return breaks.length ? { heading: heldHeading(breaks.length), breaks, foot: heldFoot(p.brandCheck, workflowOn) } : null;
}
