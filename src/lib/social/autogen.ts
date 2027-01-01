import { approvalsHref } from "@/lib/social/approvals-view";
import { holdNew, withinRules } from "@/lib/social/brand-hold";
import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { getSetting } from "@/lib/settings";
import { readJson } from "@/lib/db/json";
import { writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { llm, resolveUsableModel } from "@/lib/llm";
import { motifPromptFor, brandContextBlock } from "@/lib/motifs";
import { fullerFor } from "@/lib/social/fuller-run";
import { leadFor } from "@/lib/social/lead-to-data";
import { engineTargets, pictureWillCome } from "@/lib/social/picture-networks";
import { claimNextFreeSlot, getPostingTimeZone, likelySendTime } from "@/lib/social/slots";
import { howManyTags, tagInstruction } from "@/lib/social/hashtag-text";
import { fitPost, shortenRequest } from "@/lib/social/fit-post";
import { houseTags } from "@/lib/social/house-tags";
import { aboutUs, readerRule, settleReader } from "@/lib/social/about-us";
import { shareFor } from "@/lib/social/about-us-data";
import { settleRepeats } from "@/lib/social/feed-memory";
import { feedMemory } from "@/lib/social/feed-memory-data";
import { inventedIn, settleInvented } from "@/lib/draft-claims";
import { postDateRule, settleDay, wrongDay, type PostDates } from "@/lib/prompt-date";

/**
 * Autonomous social post generation — "N fresh posts a week, on schedule".
 *
 * Runs from the autopilot cycle (inside its lock, gated on the SOCIAL mode
 * dial being assisted/auto, counted against the daily AI budget), and is
 * additionally OPT-IN per workspace via `social:autogen`. One post per cycle
 * at most; the 30-minute cadence spreads a week's quota across days instead
 * of dumping it in one burst.
 *
 * Truthfulness rules, non-negotiable for unattended generation:
 *   - The MOCK provider's output is never stored. An unattended pipeline
 *     queueing fluent placeholder prose into a real company's feed is the
 *     exact failure this codebase exists to prevent — no key, no post.
 *   - The prompt forbids invented specifics; grounding is the workspace's own
 *     topics, profile and published titles.
 *   - The approval workflow applies: when `social:require_approval` is on,
 *     generated posts land as PENDING drafts and notify the admins — full
 *     autonomy only happens where the workspace chose not to gate it.
 *   - Media-required networks are excluded from targets; auto-image usually
 *     attaches a picture within a minute, but "usually" is not a guarantee
 *     and an unattended send must not depend on one.
 */

const WEEK_MS = 7 * 86_400_000;
const MAX_CHARS = 240; // fits every network's limit with room for a variant

export async function generateSocialPostForWorkspace(workspaceId: string): Promise<boolean> {
  const enabled = (await getSetting("social:autogen", workspaceId).catch(() => "")) === "true";
  if (!enabled) return false;

  const target = Math.min(
    50, Math.max(1, parseInt(await getSetting("social:autogen_weekly", workspaceId).catch(() => ""), 10) || 5),
  );
  const since = new Date(Date.now() - WEEK_MS);
  const thisWeek = await db.auditLog.count({
    where: { workspaceId, action: "social.post_generated", createdAt: { gte: since } },
  });
  if (thisWeek >= target) return false;

  const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE } });
  // Text-capable accounts, plus Instagram and Pinterest when a picture is coming (lib/social/picture-networks.ts).
  const targets = engineTargets(accounts, await pictureWillCome(workspaceId));
  if (targets.length === 0) return false;

  const topics = await db.topic.findMany({
    where: { workspaceId, status: "active" },
    orderBy: [{ priority: "desc" }, { name: "asc" }],
  });
  if (topics.length === 0) return false; // topics are the grounding — nothing to say without them
  const topic = topics[thisWeek % topics.length]; // rotate through the week's quota

  const [org, recentPosts, motifs, guardrails, workspace, house, feed, share] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, industry: true, audience: true } }),
    db.blogPost.findMany({
      where: { workspaceId, status: "published" },
      orderBy: { updatedAt: "desc" }, take: 3, select: { title: true },
    }),
    motifPromptFor(workspaceId, {}, "short").catch(() => null),
    brandContextBlock(workspaceId).catch(() => null),
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, defaultModel: true } }),
    houseTags(workspaceId).catch(() => [] as string[]),
    feedMemory(workspaceId, topic.id),
    shareFor(workspaceId),
  ]);
  // A post for the reader between the ones about us (lib/social/about-us.ts). A Topic named after a product can't be one.
  const reader = share?.readersTurn && !aboutUs(topic.name, share.own) ? share.own : null;
  if (!workspace) return false;
  // Hashtags the way the composer suggests them (2026-11-21): the brand's saved ones first, the Topic's next, as many
  // as the networks it goes to read well (the tightest wins), on one closing line.
  const tagCount = howManyTags(targets.map((a) => a.platform)).count;

  const dates: PostDates = { now: new Date(), timeZone: await getPostingTimeZone(workspaceId), goesOut: await likelySendTime(workspaceId).catch(() => null) };

  const keywords = readJson<string[]>(topic.keywords, []);
  const facts = [
    `Company: ${workspace.name}`,
    org?.industry ? `Industry: ${org.industry}` : "",
    org?.description ? `What it does: ${org.description}` : "",
    org?.audience ? `Audience: ${org.audience}` : "",
    `Topic for this post: ${topic.name}${keywords.length ? ` (related phrases: ${keywords.slice(0, 5).join(", ")})` : ""}`,
    recentPosts.length ? `Recently published articles: ${recentPosts.map((p) => p.title).join(" · ")}` : "",
  ].filter(Boolean);

  const model = await resolveUsableModel("", workspaceId, "social.draft");
  const system =
    "You write ONE social media post for a real company's feed. " +
    "Return ONLY the post text — no preamble, no quotation marks around it, no markdown. " +
    `Hard limits: at most ${MAX_CHARS} characters, hashtags included; no links; no emojis unless the tone calls for one. ` +
    `${tagInstruction(tagCount, house)} ` +
    "⚠ Never invent facts, numbers, statistics, customer names or claims — if a specific isn't in the context, don't use one. " +
    `${postDateRule(dates)} ` +
    "Write something genuinely useful or thought-provoking about the topic, in the company's voice.";
  const grounds = [`Context:\n${facts.join("\n")}`, motifs ? `Tone:\n${motifs}` : "", guardrails ?? "", reader ? readerRule(reader) : ""];
  const ask = [
    ...grounds,
    feed.block,
    "Write the post.",
  ].filter(Boolean).join("\n\n");
  const res = await llm.complete({
    purpose: "social.draft",
    model,
    system,
    messages: [{ role: "user", content: ask }],
    workspaceId,
    temperature: 0.8,
  });

  // ⚠ The mock is fluent. Unattended, it must never be stored — skip loudly.
  if (res.provider === "mock" || !res.content?.trim()) {
    console.warn(`[social-autogen] ${workspaceId}: no real provider resolved (got ${res.provider}) — skipped`);
    return false;
  }
  const again = async (post: string, request: string): Promise<string | null> => {
    const r = await llm.complete({
      purpose: "social.draft",
      model,
      system,
      messages: [{ role: "user", content: ask }, { role: "assistant", content: post }, { role: "user", content: request }],
      workspaceId,
      temperature: 0.4,
    });
    return r.provider === "mock" || !r.content?.trim() ? null : r.content;
  };
  // A post that says it is a day it isn't is rewritten once, else not stored (lib/prompt-date.ts).
  const fresh = await settleRepeats(reader ? await settleReader(res.content, reader, again) : res.content, feed.recent, topic.name, again);
  if (fresh === null) {
    console.warn(`[social-autogen] ${workspaceId}: the post for "${topic.name}" came back as nearly a recent post, twice — skipped`);
    return false;
  }
  const dated = await settleDay(fresh, dates, again);
  if (dated === null) {
    console.warn(`[social-autogen] ${workspaceId}: the post for "${topic.name}" kept naming the wrong day — skipped`);
    return false;
  }
  // Nor one that states a figure, a study or a customer's result nobody gave the writer (lib/draft-claims.ts).
  const given = [...facts, guardrails ?? ""].join("\n");
  const raw = await settleInvented(dated, given, again);
  const unfit = (text: string) => !!wrongDay(text, dates) || inventedIn(text, given).length > 0;
  if (raw === null) {
    console.warn(`[social-autogen] ${workspaceId}: the post for "${topic.name}" kept stating something nobody gave it — skipped`);
    return false;
  }
  // The closing hashtag line settled and the whole kept within MAX_CHARS — rewritten once if it came back long, else
  // closing sentences dropped; never a sentence or a tag cut in half (lib/social/fit-post.ts). No fit, no post.
  const fitted = await fitPost({
    raw,
    count: tagCount,
    house,
    limit: MAX_CHARS,
    rewrite: (long, length) => again(long, shortenRequest(length, MAX_CHARS, false)),
  });
  if (!fitted || unfit(fitted.text)) {
    console.warn(`[social-autogen] ${workspaceId}: the post for "${topic.name}" came back too long to fit without cutting a sentence, or naming the wrong day or a made-up figure, twice — skipped`);
    return false;
  }
  const targetRows = targets.map((a) => ({ provider: a.platform, accountId: a.accountId, accountName: a.displayName ?? a.username ?? a.platform }));
  // Optional campaign; validated so a stale id degrades to none.
  const campaignRaw = (await getSetting("social:autogen_campaign", workspaceId).catch(() => "")).trim();
  const campaign = campaignRaw
    ? await db.campaign.findFirst({ where: { id: campaignRaw, workspaceId, status: "active" }, select: { id: true, utmCampaign: true } })
    : null;
  // The page of the website this Topic leads to (lib/social/lead-to.ts).
  const lead = await leadFor(workspaceId, topic.id, campaign?.utmCampaign);
  // A longer text for the networks an admin ticked (lib/social/fuller.ts).
  const fuller = await fullerFor({ workspaceId, model, context: grounds.filter(Boolean).join("\n\n"), short: fitted.text, providers: targets.map((a) => a.platform), dates, given, tags: { count: tagCount, house } });
  if (reader && !aboutUs(fitted.text, reader) && fuller.legs(fitted.text, targetRows).some((l) => "text" in l && typeof l.text === "string" && aboutUs(l.text, reader))) fuller.drop();
  const legs = (t: string) => lead(t, fuller.legs(t, targetRows));
  // Read against the company's own rules before it is stored: rewritten once if it breaks one, else held below.
  const branded = await withinRules({
    workspaceId,
    text: fitted.text,
    targets: legs,
    drop: fuller.drop,
    rewrite: async (post, request) => {
      const next = await again(post, request);
      const fit = next ? await fitPost({ raw: next, count: tagCount, house, limit: MAX_CHARS, rewrite: async () => null }) : null;
      return fit && !unfit(fit.text) ? fit.text : null;
    },
  });
  const text = branded.text;

  const requireApproval = (await getSetting("social:require_approval", workspaceId).catch(() => "")) === "true";
  let scheduledAt: Date | null = null;
  let status = "draft";
  if (!requireApproval) {
    const claim = await claimNextFreeSlot(workspaceId, undefined, null, targets.map((a) => a.accountId));
    if (!("error" in claim)) { scheduledAt = claim.at; status = "scheduled"; }
  }

  const post = await db.socialPost.create({
    data: {
      workspaceId,
      createdById: null, // system-authored
      source: "engine",
      topicId: topic.id,
      campaignId: campaign?.id ?? null,
      text,
      mediaKeys: "[]",
      scheduledAt,
      status,
      approval: requireApproval ? "pending" : null,
      brandCheck: branded.check ? JSON.stringify(branded.check) : null,
      targets: {
        create: legs(text),
      },
    },
  });
  // Still breaks a rule: it waits on Approvals, keeping the slot it was given.
  const brandHeld = await holdNew(post.id);
  const { jobs } = await import("@/lib/jobs");
  await jobs.enqueue("social.autoimage", { postId: post.id }, { refId: post.id, workspaceId });

  await writeAudit({
    workspaceId,
    action: "social.post_generated",
    entityType: "social_post",
    entityId: post.id,
    meta: { topic: topic.name, provider: res.provider, scheduled: Boolean(scheduledAt) && !brandHeld, ...(branded.rewritten ? { rewrittenForRules: true } : {}), ...(feed.examples ? { examples: feed.examples } : {}), ...(fresh !== res.content ? { rewrittenForRepeats: true } : {}), ...(brandHeld ? { brandHeld: true } : {}), ...(fuller.written() && !branded.rewritten ? { fuller: true } : {}), ...(fitted.fit !== "whole" || fitted.rewritten ? { fit: fitted.fit, rewritten: fitted.rewritten } : {}) },
  });
  if (requireApproval) {
    await notify({
      workspaceId,
      kind: "approval_needed",
      title: "Autopilot drafted a social post — it needs approval",
      body: text.slice(0, 140),
      path: approvalsHref(post.id),
      entityType: "social_post",
      entityId: post.id,
    });
  }
  return true;
}
