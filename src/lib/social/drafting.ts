import { approvalsHref } from "@/lib/social/approvals-view";
import { holdNew, withinRules } from "@/lib/social/brand-hold";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { getSetting } from "@/lib/settings";
import { readJson } from "@/lib/db/json";
import { writeAudit, isGloballyPaused } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { llm, resolveUsableModel } from "@/lib/llm";
import { motifPromptFor, brandContextBlock } from "@/lib/motifs";
import { fullerFor } from "@/lib/social/fuller-run";
import { leadFor } from "@/lib/social/lead-to-data";
import { engineTargets, pictureWillCome } from "@/lib/social/picture-networks";
import { claimNextFreeSlot, getPostingTimeZone, likelySendTime } from "@/lib/social/slots";
import { howManyTags, tagInstruction } from "@/lib/social/hashtag-text";
import { fitPost, shortenRequest } from "@/lib/social/fit-post";
import { titledOptions } from "@/lib/social/platform-options";
import { houseTags } from "@/lib/social/house-tags";
import { aboutUs, readerRule, settleReader } from "@/lib/social/about-us";
import { shareFor } from "@/lib/social/about-us-data";
import type { PostChoices } from "@/lib/social/post-choices";
import { settleRepeats } from "@/lib/social/feed-memory";
import { feedMemory } from "@/lib/social/feed-memory-data";
import { inventedIn, linesOf, settleInvented } from "@/lib/draft-claims";
import { ideaVouches } from "@/lib/idea-claims";
import { recordTry } from "@/lib/idea-tries-run";
import { pageLabel } from "@/lib/find-answers";
import { quoteForPrompt, QUOTED_MATERIAL_RULE } from "@/lib/reach/core";
import { FROM_SITE, PAGE_CHARS } from "@/lib/site-posts";
import { pageForPost } from "@/lib/site-posts-run";
import { inLine, LINE_PICK } from "@/lib/social/idea-line";
import { SOCIAL_LINE, SOCIAL_ORDER } from "@/lib/social/idea-order";
import { postDateRule, saidDayLine, settleDay, wrongDay, type PostDates } from "@/lib/prompt-date";

/**
 * Social drafting — an approved social idea becomes a post in the queue.
 *
 * This is the second half of what social/autogen.ts used to do in one step.
 * The WRITING of the post is kept exactly as autogen did it: the 240-character
 * text in the company's voice, the connected non-media accounts as targets,
 * the auto-image job, a claimed slot or a pending hold under
 * `social:require_approval`, the optional campaign, the `social.post_generated`
 * audit row the weekly quota counts. What changed is where the subject comes
 * from: the idea a person (or the gate) approved, with its Topic and source,
 * instead of a Topic picked by rotation.
 *
 * One post per sweep at most, up to `social:autogen_weekly` in any rolling
 * seven days — the same quota and cadence as before, so the feed's volume
 * does not change when this ships. Oldest approved idea first.
 *
 * Truthfulness rules, unchanged: the MOCK provider's output is never stored,
 * the prompt forbids invented specifics, media-required networks are excluded.
 */

const WEEK_MS = 7 * 86_400_000;
const MAX_CHARS = 240;
/** Ideas one sweep may try: one whose text can't be used must not keep every idea behind it waiting. */
const TRIES_PER_SWEEP = 3;

export async function draftSocialIdeasForWorkspace(workspaceId: string): Promise<boolean> {
  if (await isGloballyPaused(workspaceId)) return false;
  const enabled = (await getSetting("social:autogen", workspaceId).catch(() => "")) === "true";
  if (!enabled) return false;

  const target = Math.min(50, Math.max(1, parseInt(await getSetting("social:autogen_weekly", workspaceId).catch(() => ""), 10) || 5));
  const thisWeek = await db.auditLog.count({
    where: { workspaceId, action: "social.post_generated", createdAt: { gte: new Date(Date.now() - WEEK_MS) } },
  });
  if (thisWeek >= target) return false;

  const waiting = await db.socialIdea.findMany({
    where: { workspaceId, ...SOCIAL_LINE },
    orderBy: SOCIAL_ORDER,
    select: LINE_PICK,
  });
  for (const { id } of (await inLine(workspaceId, waiting)).slice(0, TRIES_PER_SWEEP)) {
    // Rejected or written while an idea before it was tried: the next one goes.
    const idea = await db.socialIdea.findFirst({ where: { id, workspaceId, ...SOCIAL_LINE }, include: IDEA_INCLUDE });
    if (!idea) continue;
    const r = await writePostFromIdea(workspaceId, idea, { actorId: null, role: null });
    if (r.ok) return true;
    // Only a text that couldn't be used is this idea's own problem; no account or no provider stops them all.
    if (!r.unusable) return false;
    await recordTry(workspaceId, "social", tryOf(idea), r.unusable, null);
  }
  return false;
}

/**
 * A person's "Draft now" on a social idea (IDE-05). Approved social ideas used
 * to wait for the sweep, which drafts only with social on, `social:autogen` on,
 * an account and quota left — while the board said the engine would make them.
 * Same writer as the sweep; it doesn't wait for the switch or the weekly quota
 * (a person asked), and it saves a draft for them to look at rather than
 * taking a slot.
 */
export async function draftSocialIdeaNow(
  workspaceId: string, ideaId: string, actor: { id: string; role: string },
): Promise<DraftResult> {
  const idea = await db.socialIdea.findFirst({
    where: { id: ideaId, workspaceId, status: { in: ["discovered", "approved"] }, socialPostId: null },
    include: IDEA_INCLUDE,
  });
  if (!idea) return { ok: false, message: "That idea has already been drafted, or was rejected." };
  try {
    const r = await writePostFromIdea(workspaceId, idea, { actorId: actor.id, role: actor.role });
    if (!r.ok && r.unusable) await recordTry(workspaceId, "social", tryOf(idea), r.unusable, actor.id);
    return r;
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Article Social Share (lib/social/article-share.ts): the share idea for a published article, written now and placed
 * as asked. Not held to `social:autogen` or the weekly quota — the share dial (or a person) asked for this one post.
 */
export async function writeArticleShare(
  workspaceId: string,
  ideaId: string,
  opts: { placement: "draft" | "queue" | "now"; actor: { id: string; role: string } | null; headline?: string | null },
): Promise<DraftResult> {
  const idea = await db.socialIdea.findFirst({
    where: { id: ideaId, workspaceId, status: "approved", socialPostId: null },
    include: IDEA_INCLUDE,
  });
  if (!idea) return { ok: false, message: "That share has already been written." };
  try {
    return await writePostFromIdea(workspaceId, idea, {
      actorId: opts.actor?.id ?? null, role: opts.actor?.role ?? null, placement: opts.placement, headline: opts.headline ?? null, share: true,
    });
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

export const IDEA_INCLUDE = {
  topic: { select: { id: true, name: true, description: true, keywords: true } },
  sourceBlogPost: { select: { id: true, title: true, publishedUrl: true, language: true, body: true } },
} satisfies Prisma.SocialIdeaInclude;

type DraftResult = { ok: true; postId: string } | { ok: false; message: string; /** The text came back but couldn't be stored: why, in one sentence. */ unusable?: string };
const tryOf = (i: { id: string; hook: string; angle: string | null }) => ({ id: i.id, title: i.hook, why: i.angle });
type Refused = Extract<DraftResult, { ok: false }>;
const unusable = (why: string, advice: string): Refused => ({ ok: false, unusable: why, message: `${why} Nothing was saved. ${advice}` });

export type IdeaToWrite = Prisma.SocialIdeaGetPayload<{ include: typeof IDEA_INCLUDE }>;
type Who = {
  actorId: string | null;
  role: string | null;
  /**
   * Article Social Share (lib/social/article-share.ts): where the post goes — a draft, the next free slot, or out in a
   * couple of minutes (time for its picture). Absent = the old rule: the engine queues, a person gets a draft.
   */
  placement?: "draft" | "queue" | "now";
  /** The frame's headline for the post's auto-image (a share's is the article's title). */
  headline?: string | null;
  /** A share: its own audit action, so it never counts against the weekly autogen quota, and no autogen campaign. */
  share?: boolean;
};
/** An example before anything is switched on (lib/social/example-post.ts): written with these choices instead of the saved ones. */
type Trial = { choices: PostChoices; /** The post this idea already became: the new text is not held to differ from it. */ insteadOf?: string | null };

/** The words of a post, checked and ready to store. ⚠ It stores nothing and claims nothing: an example is written by it too. */
export async function composePost(workspaceId: string, idea: IdeaToWrite, who: Who, trial?: Trial) {
  const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE } });
  // Text-capable accounts, plus Instagram and Pinterest when the auto-image job will attach a picture
  // (lib/social/picture-networks.ts) — the sweep holds the send until it has.
  const targets = engineTargets(accounts, await pictureWillCome(workspaceId));
  if (targets.length === 0) {
    return { ok: false as const, message: "No connected account can take this post: the others need a picture, and no picture will be made (auto-image is off or no image provider is set up). Connect another account, or set up images under Settings → Keys." };
  }

  const [org, motifs, guardrails, workspace, house, timeZone, feed, share] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, industry: true, audience: true } }),
    motifPromptFor(workspaceId, {}, "short").catch(() => null),
    brandContextBlock(workspaceId).catch(() => null),
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, defaultModel: true } }),
    houseTags(workspaceId).catch(() => [] as string[]),
    getPostingTimeZone(workspaceId),
    feedMemory(workspaceId, idea.topicId, trial?.insteadOf),
    who.share ? null : shareFor(workspaceId, trial?.choices.about),
  ]);
  // From a page of the company's own website (lib/site-posts.ts): the page is read again, and the post leads to it.
  const site = idea.source === FROM_SITE && idea.sourceUrl ? await pageForPost(workspaceId, idea.sourceUrl) : null;
  if (site?.gone) return unusable(`The page this idea came from is gone from your website (${pageLabel(idea.sourceUrl!)}).`, "Reject the idea, or make a new one from another page.");
  // An idea that is about us stays about us: somebody approved it, or nothing else was waiting.
  const reader = share?.readersTurn && !aboutUs(`${idea.hook}\n${idea.angle ?? ""}`, share.own) ? share.own : null;
  // Hashtags the way the composer suggests them (2026-11-21): the brand's saved ones first, the Topic's next, as many
  // as the networks it goes to read well (the tightest wins), on one closing line.
  const tagCount = howManyTags(targets.map((a) => a.platform)).count;
  if (!workspace) return { ok: false as const, message: "Workspace not found." };

  // The date, and the day it is likely to go out (lib/prompt-date.ts): the next free slot for a post the engine queues
  // or sends for approval, now for a share that goes straight out, none for a draft a person will place.
  const now = new Date();
  const dates: PostDates = {
    now, timeZone,
    goesOut: who.placement === "now" ? now
      : who.placement === "draft" || (who.actorId && !who.placement) ? null
      : await likelySendTime(workspaceId).catch(() => null),
  };

  const phrases = idea.topic ? readJson<string[]>(idea.topic.keywords, []) : [];
  // The post's one link: the promoted article's, else the RSS item's. ⚠ Not a page of our own website: that one is placed per network, below.
  const link = idea.sourceBlogPost?.publishedUrl ?? (site ? null : idea.sourceUrl) ?? null;
  const facts = [
    `Company: ${workspace.name}`,
    org?.industry ? `Industry: ${org.industry}` : "",
    org?.description ? `What it does: ${org.description}` : "",
    org?.audience ? `Audience: ${org.audience}` : "",
    idea.topic ? `Topic: ${idea.topic.name}${phrases.length ? ` (related phrases: ${phrases.slice(0, 5).join(", ")})` : ""}` : "",
    `The post's idea: ${idea.hook}${idea.angle ? ` — ${idea.angle}` : ""}`,
    idea.sourceBlogPost ? `It promotes the article "${idea.sourceBlogPost.title}"${idea.sourceBlogPost.publishedUrl ? ` at ${idea.sourceBlogPost.publishedUrl} — put that link at the end of the text, before the hashtags` : ""}.` : "",
    !idea.sourceBlogPost && link ? `It shares this link from a feed the company follows: ${link} — put that link at the end of the text, before the hashtags.` : "",
    site ? `It is made from a page of the company's own website${site.page.title ? `, "${site.page.title}"` : ""}. The link to that page is added for you: write no link and don't send readers to one.` : "",
  ].filter(Boolean);

  const model = await resolveUsableModel("", workspaceId, "social.draft");
  const system =
    "You write ONE social media post for a real company's feed, from the idea you are given. " +
    "Return ONLY the post text — no preamble, no quotation marks around it, no markdown. " +
    `Hard limits: at most ${MAX_CHARS} characters${link ? " plus the link" : ""}, hashtags included; ${link ? "that one link only" : "no links"}; no emojis unless the tone calls for one. ` +
    `${tagInstruction(tagCount, house)} ` +
    "⚠ Never invent facts, numbers, statistics, customer names or claims — if a specific isn't in the context, don't use one. " +
    `${postDateRule(dates)} ` +
    `Say the idea well, in the company's voice.${site?.text ? ` ${QUOTED_MATERIAL_RULE}` : ""}`;
  const pageText = site?.text ? quoteForPrompt("What that page says", site.text, PAGE_CHARS) : "";
  const grounds = [`Context:\n${facts.join("\n")}`, pageText, motifs ? `Tone:\n${motifs}` : "", guardrails ?? "", reader ? readerRule(reader) : ""];
  const ask = [...grounds, feed.block, "Write the post."].filter(Boolean).join("\n\n");
  const res = await llm.complete({
    purpose: "social.draft",
    language: idea.sourceBlogPost?.language,
    model,
    system,
    messages: [{ role: "user", content: ask }],
    workspaceId,
    temperature: 0.8,
  });
  // ⚠ The mock is fluent. Unattended, it must never be stored — skip loudly
  // and leave the idea approved for the next sweep.
  if (res.provider === "mock" || !res.content?.trim()) {
    console.warn(`[social-drafting] ${workspaceId}: no real provider resolved (got ${res.provider}) — skipped`);
    return { ok: false as const, message: "No AI provider could write it — it would have been placeholder text. Check the key under Settings → Keys." };
  }
  /** One more version from the same writer, or null when no real reply came. */
  const again = async (post: string, request: string): Promise<string | null> => {
    const r = await llm.complete({
      purpose: "social.draft",
      language: idea.sourceBlogPost?.language,
      model,
      system,
      messages: [{ role: "user", content: ask }, { role: "assistant", content: post }, { role: "user", content: request }],
      workspaceId,
      temperature: 0.4,
    });
    return r.provider === "mock" || !r.content?.trim() ? null : r.content;
  };
  // Told the date or not, read it back: a post that says it is a day it isn't is rewritten once, else not stored.
  // The same for a figure, a study or a customer's result nobody gave it (lib/draft-claims.ts). An idea a person wrote, a
  // feed's own words and the article it shares count as given; an idea the AI worded, or one made from another channel's video, doesn't vouch for its own figure.
  // ⚠ Not the article's own unsourced statements: a post would carry them further (lib/unsourced.ts).
  const backed = idea.sourceBlogPost ? await (await import("@/lib/unsourced")).backedBody(workspaceId, idea.sourceBlogPost) : "";
  // What a person called fine on the idea may be said, whoever found it.
  const { backedTitle, companyFacts, fineOnIdeas } = await import("@/lib/unsourced");
  const [company, fine, title] = await Promise.all([companyFacts(workspaceId), fineOnIdeas(workspaceId, [idea.id]), idea.sourceBlogPost ? backedTitle(workspaceId, idea.sourceBlogPost) : ""]);
  const given = [
    ...facts.filter((f) => (ideaVouches(idea.source) || !f.startsWith("The post's idea:")) && (title || !f.startsWith("It promotes the article"))),
    guardrails ?? "", company, site?.text ?? "", idea.topic?.description ?? "", ...(fine.get(idea.id) ?? []), backed,
  ].join("\n");
  const madeUp = (said: string): Refused => {
    console.warn(`[social-drafting] ${workspaceId}: idea ${idea.id} kept stating something nobody gave it — skipped`);
    return unusable(`The post kept stating something nobody gave the writer: "${said.slice(0, 140).replace(/[.\s]+$/, "")}".`, `Try again, ${idea.sourceBlogPost ? "give the article its source" : "say it's fine on the idea, or put the fact on Brand,"} if it is true, or write it in Compose.`);
  };
  const wrong = (text: string): Refused | null => {
    const day = wrongDay(text, dates);
    if (!day) { const [said] = inventedIn(text, given); return said ? madeUp(said) : null; }
    console.warn(`[social-drafting] ${workspaceId}: idea ${idea.id} kept saying it is ${day.name} — skipped`);
    return unusable(`The post kept saying it is ${saidDayLine(day, dates)}.`, "Try again, or change the idea.");
  };
  // First what the latest posts already say (lib/social/feed-memory.ts), so the checks after it read the final words.
  const brief = [idea.hook, idea.angle, idea.topic?.name, idea.sourceBlogPost?.title].filter(Boolean).join("\n");
  const fresh = await settleRepeats(reader ? await settleReader(res.content, reader, again) : res.content, feed.recent, brief, again);
  if (fresh === null) {
    console.warn(`[social-drafting] ${workspaceId}: idea ${idea.id} came back as nearly a recent post, twice — skipped`);
    return unusable("The post came out nearly the same as one you have just sent or planned, twice.", "Try again, or change the idea.");
  }
  const dated = await settleDay(fresh, dates, again);
  if (dated === null) return wrong(fresh) ?? unusable("The post named the wrong day.", "Try again.");
  const raw = await settleInvented(dated, given, again);
  if (raw === null) return madeUp(inventedIn(dated, given)[0] ?? "");
  const limit = MAX_CHARS + (link ? link.length + 1 : 0);
  // The closing hashtag line settled (valid, no repeats, at most tagCount, saved spellings) and the whole kept within
  // the limit — rewritten once if it came back long, else closing sentences dropped; never a sentence, a tag or the
  // link cut in half (lib/social/fit-post.ts). A post that can't fit is not stored: the idea stays approved.
  const fitted = await fitPost({
    raw,
    count: tagCount,
    house,
    limit,
    rewrite: (long, length) => again(long, shortenRequest(length, limit, Boolean(link))),
  });
  if (!fitted) {
    console.warn(`[social-drafting] ${workspaceId}: idea ${idea.id} came back too long to fit without cutting a sentence, twice — skipped`);
    return unusable("The post came out too long to fit without cutting a sentence in half, even after asking for a shorter one.", "Try again, or write it in Compose.");
  }
  const targetRows = targets.map((a) => ({
    provider: a.platform,
    accountId: a.accountId,
    accountName: a.displayName ?? a.username ?? a.platform,
    // An article's own title names the pin or the video (roadmap step 4); an idea's working title never does.
    options: titledOptions(a.platform, idea.sourceBlogPost?.title),
  }));
  const campaignRaw = (await getSetting("social:autogen_campaign", workspaceId).catch(() => "")).trim();
  const campaign = campaignRaw && !who.share
    ? await db.campaign.findFirst({ where: { id: campaignRaw, workspaceId, status: "active" }, select: { id: true, utmCampaign: true } })
    : null;
  // A post with no link of its own carries the page of the website its Topic leads to (lib/social/lead-to.ts).
  const lead = link ? null : await leadFor(workspaceId, idea.topicId, campaign?.utmCampaign, undefined, trial?.choices.lead, site?.page);
  // A longer text for the networks an admin ticked (lib/social/fuller.ts). Not for a feed's item: the writer knows only its title.
  const fuller = idea.sourceUrl && !idea.sourceBlogPost && !site ? null : await fullerFor({
    workspaceId, model, language: idea.sourceBlogPost?.language, context: grounds.filter(Boolean).join("\n\n"), short: fitted.text,
    article: backed ? linesOf(backed).replace(/\n{2,}/g, "\n").trim() : site?.text ?? null, link, providers: targets.map((a) => a.platform), dates, given, tags: { count: tagCount, house }, on: trial?.choices.fuller,
  });
  // A longer text that is about us after all isn't used: the short one goes there.
  if (reader && fuller && !aboutUs(fitted.text, reader) && fuller.legs(fitted.text, targetRows).some((l) => "text" in l && typeof l.text === "string" && aboutUs(l.text, reader))) fuller.drop();
  const legs = (t: string) => {
    const rows = fuller ? fuller.legs(t, targetRows) : targetRows;
    return lead ? lead(t, rows) : rows;
  };
  // Read against the company's own rules before it is stored: rewritten once if it breaks one, else held below.
  const branded = await withinRules({
    workspaceId,
    text: fitted.text,
    targets: legs,
    drop: fuller?.drop,
    rewrite: async (post, request) => {
      const next = await again(post, request);
      const fit = next ? await fitPost({ raw: next, count: tagCount, house, limit, rewrite: async () => null }) : null;
      return fit && !wrong(fit.text) ? fit.text : null;
    },
  });
  const text = branded.text;
  const stillWrong = wrong(text);
  if (stillWrong) return stillWrong;
  const fullerWritten = Boolean(fuller?.written() && !branded.rewritten);
  return { ok: true as const, text, legs: legs(text), targets, campaign, check: branded.check, fullerWritten, meta: {
    provider: res.provider, ...(fitted.fit !== "whole" || fitted.rewritten ? { fit: fitted.fit, rewritten: fitted.rewritten } : {}),
    ...(branded.rewritten ? { rewrittenForRules: true } : {}), ...(feed.examples ? { examples: feed.examples } : {}), ...(fresh !== res.content ? { rewrittenForRepeats: true } : {}),
  } };
}

/** Write the post for one idea and claim the idea for it. `actorId` null = the engine. */
async function writePostFromIdea(workspaceId: string, idea: IdeaToWrite, who: Who): Promise<DraftResult> {
  const made = await composePost(workspaceId, idea, who);
  if (!made.ok) return made;
  const { text, legs, targets, campaign } = made;

  const requireApproval = (await getSetting("social:require_approval", workspaceId).catch(() => "")) === "true";
  // An admin's own Draft now is their approval; anyone else's (and the
  // engine's) waits for one under the workflow.
  const approval = requireApproval ? (who.role === "ADMIN" ? "approved" : "pending") : null;
  let scheduledAt: Date | null = null;
  let status = "draft";
  let timeChosen = false;
  // A post waiting for approval can't be queued or sent, whatever asked for it.
  const mayGo = approval !== "pending";
  // The engine queues what it writes; a person's Draft now stays a draft for
  // them to read first. A share says where it goes (draft · queue · now).
  const queueIt = who.placement ? who.placement === "queue" && mayGo : !requireApproval && !who.actorId;
  if (queueIt) {
    const claim = await claimNextFreeSlot(workspaceId, undefined, null, targets.map((a) => a.accountId));
    if (!("error" in claim)) { scheduledAt = claim.at; status = "scheduled"; }
  }
  if (who.placement === "now" && mayGo) {
    // Two minutes: the auto-image job lands the picture first; the minute sweep sends it.
    scheduledAt = new Date(Date.now() + 2 * 60_000);
    status = "scheduled";
    timeChosen = true;
  }

  const post = await db.socialPost.create({
    data: {
      workspaceId,
      createdById: who.actorId, // null = system-authored
      source: "engine",
      topicId: idea.topicId,
      campaignId: campaign?.id ?? null,
      text,
      mediaKeys: "[]",
      scheduledAt,
      timeChosen,
      status,
      approval,
      brandCheck: made.check ? JSON.stringify(made.check) : null,
      targets: {
        create: legs,
      },
    },
  });
  // Claimed in the write: the sweep and a Draft now (or two people) reading the
  // same idea used to both draft it. The loser's post is removed.
  const claimed = await db.socialIdea.updateMany({
    where: { id: idea.id, socialPostId: null, status: { in: ["discovered", "approved"] } },
    data: { status: "drafted", socialPostId: post.id },
  });
  if (!claimed.count) {
    await db.socialPost.delete({ where: { id: post.id } });
    return { ok: false, message: "That idea was drafted a moment ago by someone else." };
  }
  // Still breaks a rule: it waits on Approvals, keeping the time it was given.
  const brandHeld = await holdNew(post.id);
  const { jobs } = await import("@/lib/jobs");
  await jobs.enqueue("social.autoimage", { postId: post.id, ...(who.headline ? { headline: who.headline } : {}) }, { refId: post.id, workspaceId });

  await writeAudit({
    workspaceId,
    actorId: who.actorId,
    action: who.share ? "social.article_shared" : "social.post_generated",
    entityType: "social_post",
    entityId: post.id,
    meta: { topic: idea.topic?.name ?? null, ideaId: idea.id, source: idea.source, ...made.meta, scheduled: Boolean(scheduledAt), via: who.share ? (who.actorId ? "share now" : "article share") : who.actorId ? "draft now" : "sweep", ...(who.placement ? { placement: who.placement, status } : {}), ...(brandHeld ? { brandHeld: true } : {}), ...(made.fullerWritten ? { fuller: true } : {}), ...(idea.sourceBlogPost ? { article: idea.sourceBlogPost.id } : {}) },
  });
  if (approval === "pending") {
    await notify({
      workspaceId,
      kind: "approval_needed",
      title: who.share
        ? "A post sharing a new article needs approval"
        : who.actorId ? "A social post was drafted from an idea — it needs approval" : "Autopilot drafted a social post — it needs approval",
      body: text.slice(0, 140),
      path: approvalsHref(post.id),
      entityType: "social_post",
      entityId: post.id,
      ...(who.actorId ? { excludeUserId: who.actorId } : {}),
    });
  }
  return { ok: true, postId: post.id };
}
