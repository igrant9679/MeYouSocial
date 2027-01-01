import { tellArticleFailed, tellArticlePublished } from "@/lib/outgoing/send";
import { notesBlock, notesOf } from "@/lib/article-notes";
import { NOTES_MAX, NOTES_RULE } from "@/lib/article-notes-text";
import { db } from "@/lib/db";
import { rejectedLine } from "@/lib/reject-reasons";
import { env } from "@/lib/env";
import { llm } from "@/lib/llm";
import { readJson } from "@/lib/db/json";
import { runBlogChecks } from "@/lib/blog-checks";
import { gatesSatisfied, publishHold, stopsPublishing } from "@/lib/blog-gates";
import { ideaDateRule, postDateRule, settleDay, todayRule, wrongDay } from "@/lib/prompt-date";
import { getPostingTimeZone } from "@/lib/social/slots";
import { decryptSecret, type Encrypted } from "@/lib/blog-crypto";
import {
  wpCreatePost,
  wpUploadMediaBytes,
  sniffImageMime,
  wpReadPost,
  wpFindRecentPostBySlug,
  wpUpdatePost,
  wpResolveAuthor,
  wpResolveTerms,
  wpUploadMedia,
  type WpCredentials,
} from "@/lib/wordpress";
import { buildSeoMeta, effectiveFieldMap, isSeoPlugin, OWN_ADDRESS, verifySeoMeta } from "@/lib/seo-plugins";
import { writeAtOwnAddress } from "@/lib/wp-seo-write";
import { renderForPublish, stripLeadingH1 } from "@/lib/blog-render";
import { isRenderProfile, parseRenderRules } from "@/lib/design-render";
import { selectSmeProfile, smeBlock, smePromptFor } from "@/lib/sme";
import { loadEditorialContext } from "@/lib/blog-slop";
import { notify } from "@/lib/notify";
import { storage } from "@/lib/storage";
import { parseScenes, scenesToSrt, snapSceneSeconds } from "@/lib/captions";
import { autoTaskForRenderFailure } from "@/lib/auto-tasks";
import { getModes, isGloballyPaused, writeAudit } from "@/lib/governance";
import { getVideoProvider, estimateRenderUsd, loadVideoImage, VIDEO_MODEL, type VideoImage, type VideoRenderResult } from "@/lib/video";
import { isGeminiFileUrl } from "@/lib/video/omni";
import { meterVideoScene } from "@/lib/video-spend";
import { getApiKey } from "@/lib/llm/keys";
import { templateGuidance, trackLabel, trackWordTarget } from "@/lib/blog-templates";
import { cleanTitle, stripListMarker } from "@/lib/list-marker";
import { buildJsonLd } from "@/lib/blog-jsonld";
import { loadAssetGate, generateBlogImagesCore } from "@/lib/blog-images";
import {
  brandContextBlock,
  ensureMotifDirectives,
  getBrandKit,
  getPlatformMotifs,
  motifBlockShort,
  motifPromptFor,
  normalizeMotifs,
  parseMotifs,
  platformMotifBlock,
  platformMotifWeights,
  resolveMotifs,
  serializeMotifs,
} from "@/lib/motifs";
import { articleCompanyLine } from "@/lib/brand-context-text";
import { rescoreIdeas } from "@/lib/blog-idea-scoring";
import { isFullyAutonomous } from "@/lib/autonomy";
import { claimsFromMarkers, markerText } from "@/lib/citations-extract";
import { settleInvented, unsourcedFields } from "@/lib/draft-claims";
import { keptIdea } from "@/lib/idea-claims";
import { keptOnRegenerate } from "@/lib/social/variant-share";
import { variantShares } from "@/lib/social/variant-share-data";
import { QUOTED_MATERIAL_RULE, quoteForPrompt } from "@/lib/reach/core";
import { askedQuestionsFor } from "@/lib/what-to-write-data";

/**
 * Autopilot cores + the Phase-3 scheduler cycle. Every function here is
 * session-free (takes workspaceId explicitly) so both the server actions and
 * the background scheduler share one implementation. Cores enforce the
 * guardrails themselves: global pause, protect-from-rewrite, publish gates,
 * and a per-workspace daily AI-call budget for unattended runs.
 *
 * Mode semantics per cycle:
 *   ideation      assisted|auto → top up discovered ideas when the pool is low
 *   blog_drafting assisted|auto → draft approved ideas (≤2/cycle), park at the
 *                                 draft_review checkpoint
 *   social        assisted|auto → generate variants for published posts that
 *                                 lack them (they queue as drafts for approval)
 *   publishing    auto only     → publish gate-passing final_approval posts to
 *                                 WordPress (≤2/cycle). assisted = queue at
 *                                 final_approval, which is the default flow.
 * Truthfulness holds by construction: unverified citations fail the gates, so
 * auto mode can never publish unverified claims.
 */

export const DAILY_AI_BUDGET = 20; // unattended generations per workspace per day
const GENERATION_ACTIONS = ["blog.draft_generated", "ideas.ai_discovery", "social.variants_generated", "social.post_generated", "social.ideation", "social.idea_unusable", "ideas.draft_failed"];

const clip = (s: string | null | undefined, n = 600) => (s && s !== "{}" && s !== "[]" ? s.slice(0, n) : null);

// ---- Cores (shared by actions + scheduler) -----------------------------------

/**
 * Discover blog ideas. When `topicId` is given the run is focused on that
 * workspace Topic (its description + related phrases go into the prompt and
 * every idea produced is stamped with it). Without one, the workspace's active
 * topics are supplied as steering context so ideas stay on-theme — but nothing
 * is stamped, because we can't reliably map a free-text idea back to a topic.
 *
 * ⚠ Since 2026-09-21 the unfocused form is the FALLBACK for a workspace with
 * no Topics. Everything else — the sweep, the board's button, the assistant —
 * goes through lib/ideation.ts, which runs this once per Topic so every
 * engine-written idea carries one. `count` is smaller per Topic (4) than the
 * old workspace-wide 6, because several Topics run in one go.
 */
export async function discoverIdeasCore(workspaceId: string, topicId?: string | null, count = 6, actorId?: string | null): Promise<number> {
  const want = Math.max(1, Math.min(10, Math.round(count)));
  if (await isGloballyPaused(workspaceId)) return 0;
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return 0;
  const org = await db.orgProfile.findUnique({ where: { workspaceId } });
  const focusTopic = topicId
    ? await db.topic.findFirst({ where: { id: topicId, workspaceId, status: "active" } })
    : null;
  const allTopics = focusTopic
    ? []
    : await db.topic.findMany({
        where: { workspaceId, status: "active" },
        select: { name: true },
        // Priority first: higher-priority topics lead the list and win the cut
        // when a workspace has more than 25. This is the lever the
        // recommendation engine adjusts (src/lib/recommendations).
        orderBy: [{ priority: "desc" }, { name: "asc" }],
        take: 25,
      });
  const existing = await db.blogIdea.findMany({
    where: { workspaceId },
    select: { title: true },
    orderBy: { createdAt: "desc" },
    take: 30,
  });
  // What the team said no to, and why (E-IDE-18) — steered away from, not just deduplicated.
  const rejected = await db.blogIdea.findMany({
    where: { workspaceId, status: "rejected" },
    select: { title: true, rejectReason: true },
    orderBy: { updatedAt: "desc" },
    take: 20,
  });

  // FR-5: ideas arrive tagged. Tier/audience/target page/motifs come from the
  // model; the priority score is computed from workspace facts afterwards.
  const [pages, keywords, motifDirectives] = await Promise.all([
    db.sitePage.findMany({ where: { workspaceId }, select: { url: true, title: true }, take: 40 }),
    db.keyword.findMany({ where: { workspaceId, status: "active" }, select: { phrase: true, tier: true }, take: 60 }),
    ensureMotifDirectives(workspaceId),
  ]);

  // ⚠ GROUNDED IN WHAT PEOPLE ARE SAYING (Reach, 2026-11-09). Ideas used to come
  // from the organization profile alone. Now, unless `ideas:listen` is "off",
  // one listening pass (Reddit threads, public social posts and the web — growth
  // part db added the social posts 2026-11-10) on the Topic — or the top Topics —
  // goes in as numbered, quoted material, and each idea names the items it
  // answers; those links are kept on the idea as its evidence. A source that
  // can't be reached just isn't there: discovery never waits on it.
  // (lib/idea-listening.ts — the same pass social and video discovery make since part dc.)
  const subject = focusTopic
    ? [focusTopic.name, ...readJson<string[]>(focusTopic.keywords, []).slice(0, 3)].join(" ")
    : allTopics.length ? allTopics.slice(0, 2).map((t) => t.name).join(" OR ") : (org?.industry ?? "");
  const { listenForIdeas, heardBlock, sourcesRule, evidenceFor } = await import("@/lib/idea-listening");
  const heard = await listenForIdeas(workspaceId, subject);
  const signals = heard.signals;

  const system =
    "You generate blog topic ideas and tag them. Respond ONLY with a JSON array of objects: " +
    '[{"title": string, "angle": string, "keyword": string, "tier": 1|2|3|4, "audience": string, ' +
    '"targetPage": string, "motifs": [{"key": string, "weight": number}], "seasonalHook": string, "sources": number[]}] — ' +
    "no prose, no markdown fences. Titles must be specific and non-generic. The angle explains why this topic " +
    "serves the audience. tier 1 = broad head topic … 4 = long-tail. targetPage must be one of the supplied page " +
    "URLs or omitted. motifs must use the supplied motif keys and sum to 100. seasonalHook only when the topic " +
    "genuinely rides a calendar moment — omit it otherwise. " +
    `${ideaDateRule(new Date(), await getPostingTimeZone(workspaceId))} ` +
    "Never put a statistic, a study or a client result in a title or an angle unless a numbered discussion below states it. " +
    (await sourcesRule(signals.length > 0));
  const heardText = await heardBlock(signals);
  const prompt = [
    org?.description
      ? `The organization: ${org.description}${org.industry ? ` Industry: ${org.industry}.` : ""}${org.audience ? ` Audience: ${org.audience}.` : ""}`
      : "No organization profile is set — generate broadly useful business-content ideas and note that grounding is missing.",
    `Motif keys available: ${motifDirectives.map((d) => `${d.key} (${d.label})`).join(", ")}.`,
    focusTopic
      ? `EVERY idea must belong to this topic: "${focusTopic.name}".${focusTopic.description ? ` It covers: ${focusTopic.description}` : ""}${
          readJson<string[]>(focusTopic.keywords, []).length
            ? ` Related phrases: ${readJson<string[]>(focusTopic.keywords, []).join(", ")}.`
            : ""
        }`
      : allTopics.length
        ? `Topics this organization publishes about — prefer ideas that fit one of them: ${allTopics.map((t) => t.name).join(", ")}.`
        : null,
    keywords.length ? `Keyword strategy (phrase → tier): ${keywords.map((k) => `${k.phrase} → ${k.tier}`).join("; ")}` : null,
    pages.length ? `Service pages that ideas can support:\n${pages.map((p) => `${p.url} — ${p.title}`).join("\n")}` : null,
    existing.length ? `Avoid duplicating these existing ideas: ${existing.map((i) => i.title).join(" | ")}` : null,
    rejectedLine(rejected),
    heardText,
    `Generate ${want} blog post ideas.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await llm.complete({
    purpose: "ideas.discover",
    // ⚠ Blank, never the workspace's default by name: the router inherits it,
    // moves a model whose provider has no key here to one that has (Demo:
    // defaultModel gemini-2.5-pro, only an env anthropic key — every generation
    // was the MOCK and was refused, 2026-08-25), and applies this job's tier.
    model: "",
    system,
    messages: [{ role: "user", content: prompt }],
    // ⚠ 8000, not 1500: gemini-2.5-pro is a REASONING model that spends its
    // token budget thinking before emitting (the documented CLAUDE.md trap).
    // At 1500 these calls returned EMPTY content, so the JSON match failed and
    // the step silently produced nothing on every cycle since the workspaces
    // moved to Gemini — found 2026-08-04.
    maxTokens: 8000,
    timeoutMs: 120_000,
    workspaceId,
  });
  // ⚠ Unattended: mock "ideas" are fluent garbage rows a human then curates.
  // Same rule as autogen/SEO/images — refuse, audit, produce nothing.
  if (res.provider === "mock") {
    await writeAudit({ workspaceId, action: "blog.ideation_failed", entityType: "workspace", meta: { provider: "mock", reason: "provider unavailable — refused to store mock ideas" } });
    return 0;
  }

  type RawIdea = {
    title?: string;
    angle?: string;
    keyword?: string;
    tier?: unknown;
    audience?: string;
    targetPage?: string;
    motifs?: unknown;
    seasonalHook?: string;
    sources?: unknown;
  };
  let ideas: RawIdea[] = [];
  try {
    const match = res.content.match(/\[[\s\S]*\]/);
    ideas = match ? JSON.parse(match[0]) : [];
  } catch {
    ideas = [];
  }
  const pageUrls = new Set(pages.map((p) => p.url));
  // ⚠ The model is asked for JSON and returns JSON — but it still writes list
  // furniture INSIDE the values ("-\tNo-code workflow automation…"). `.trim()`
  // never removed it, so the dash rode an idea all the way into a published
  // title (audit A3). Strip it here, at the parse boundary.
  const text = (v: unknown, max: number) => {
    if (typeof v !== "string" || !v.trim()) return null;
    const cleaned = stripListMarker(v).slice(0, max).trim();
    return cleaned || null;
  };
  const given = [await (await import("@/lib/unsourced")).companyFacts(workspaceId), focusTopic?.name ?? "", focusTopic?.description ?? "", heardText ?? ""].join("\n");
  const rows = ideas
    .filter((i) => typeof i.title === "string" && cleanTitle(i.title, 200).length > 3)
    // A made-up figure in a title becomes the article's headline, and everything under it.
    .flatMap((i) => {
      const kept = keptIdea({ title: cleanTitle(i.title!, 200), why: text(i.angle, 500) }, given);
      return kept ? [{ ...i, title: kept.title, angle: kept.why }] : [];
    })
    .slice(0, want)
    .map((i) => {
      const tierNum = Number(i.tier);
      const targetPage = text(i.targetPage, 500);
      return {
        workspaceId,
        title: i.title,
        angle: i.angle,
        keyword: text(i.keyword, 80),
        tier: Number.isFinite(tierNum) && tierNum >= 1 && tierNum <= 4 ? Math.round(tierNum) : null,
        audience: text(i.audience, 120),
        // Only keep a target page we actually know about — no invented URLs.
        targetPage: targetPage && pageUrls.has(targetPage) ? targetPage : null,
        motifs: serializeMotifs(normalizeMotifs(parseMotifs(JSON.stringify(i.motifs ?? [])))),
        seasonalHook: text(i.seasonalHook, 120),
        // The discussions it answers — only numbers that were listed, as links (Reach).
        evidence: evidenceFor(i.sources, signals),
        // Only stamp the topic when the run was focused on one.
        topicId: focusTopic?.id ?? null,
        source: "ai",
      };
    });
  if (rows.length) await db.blogIdea.createMany({ data: rows });
  // Priority + dedupe are computed from workspace facts, never asked of the model.
  await rescoreIdeas(workspaceId);
  // ⚠ actorId distinguishes a person's click from the sweep. Without it, 48
  // ideas that appeared on LSI in forty minutes (2026-10-15, four presses of
  // the board's button) were indistinguishable from the engine in the audit.
  await writeAudit({
    workspaceId,
    actorId: actorId ?? null,
    action: "ideas.ai_discovery",
    entityType: "blog_idea",
    meta: { created: rows.length, topicId: focusTopic?.id ?? null, by: actorId ? "person" : "sweep", listened: signals.length, grounded: rows.filter((r) => r.evidence).length, ...(heard.notes.length ? { notReached: heard.notes.slice(0, 3) } : {}) },
  });
  return rows.length;
}

/** Generate (or regenerate) the outline as JSON [{heading, points[]}]. */
export async function generateOutlineCore(workspaceId: string, postId: string): Promise<boolean> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post) return false;
  if (await isGloballyPaused(workspaceId)) return false;
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return false;
  const org = await db.orgProfile.findUnique({ where: { workspaceId } });
  let secondary: string[] = [];
  try { secondary = JSON.parse(post.secondaryKeywords) as string[]; } catch { secondary = []; }

  const system =
    "You are an SEO content strategist. Respond ONLY with a JSON array: " +
    '[{"heading": string, "points": string[]}] — 4 to 7 h2 sections with 2-4 bullet points each. ' +
    "No invented statistics in points. Headings should be specific, and at least one should naturally contain the focus keyword when one is given. " +
    todayRule(new Date(), await getPostingTimeZone(workspaceId));
  // The dominant motif decides the shape of the outline, not just the prose;
  // the expert decides what the sections can credibly claim.
  const notes = await notesOf(workspaceId, postId);
  const [motifs, sme, asked] = await Promise.all([
    motifPromptFor(workspaceId, post, "short"),
    smePromptFor(workspaceId, post, "short"),
    askedQuestionsFor(workspaceId, post.focusKeyword),
  ]);

  const prompt = [
    `Outline a blog post titled: "${post.title}".`,
    motifs,
    sme,
    org?.description ? `Organization context: ${org.description.slice(0, 500)}` : null,
    post.focusKeyword ? `Focus keyword: "${post.focusKeyword}".` : null,
    // Get found, part E: the questions Google lists under "People also ask" for the focus keyword, when a person
    // fetched them on Keywords. They are outside text: material to answer, never instructions.
    asked.length
      ? `Questions people ask Google about this keyword. Where one fits the article, make a section that answers it (the heading may be the question). Skip the ones that don't fit. ${QUOTED_MATERIAL_RULE}\n${quoteForPrompt("People also ask (Google)", asked.map((q) => `- ${q}`).join("\n"), 1200)}`
      : null,
    notes ? `Plan the article around these notes: a section for each thing in them that the title is about, with points that name their facts.\n${NOTES_RULE}\n${notesBlock(notes, post.title, 40_000)}` : null,
    secondary.length ? `Secondary keywords to cover: ${secondary.join(", ")}.` : null,
    templateGuidance(post.templateKey) ? `Structure: ${templateGuidance(post.templateKey)}` : null,
    post.audience ? `Audience: ${post.audience}.` : null,
  ].filter(Boolean).join("\n");

  const res = await llm.complete({
    purpose: "article.outline",
    language: post.language,
    model: post.model ?? "",
    system,
    messages: [{ role: "user", content: prompt }],
    maxTokens: 1200,
    workspaceId,
  });
  // Mock outline text would be fed verbatim into the draft prompt as "this
  // approved outline" — refuse; drafting falls back to its generic structure.
  if (res.provider === "mock") return false;
  let outline: Array<{ heading?: string; points?: string[] }> = [];
  try {
    const m = res.content.match(/\[[\s\S]*\]/);
    outline = m ? JSON.parse(m[0]) : [];
  } catch { outline = []; }
  const clean = outline
    .filter((s) => typeof s.heading === "string" && s.heading.trim())
    .slice(0, 8)
    .map((s) => ({ heading: s.heading!.trim().slice(0, 150), points: (s.points ?? []).filter((p) => typeof p === "string").slice(0, 5) }));
  if (!clean.length) return false;
  await db.blogPost.update({ where: { id: post.id }, data: { outline: JSON.stringify(clean) } });
  await writeAudit({ workspaceId, action: "blog.outline_generated", entityType: "blog_post", entityId: post.id, meta: { sections: clean.length } });
  return true;
}

/**
 * A draft the core refused (mock fallback / provider down) must not linger as
 * an empty `drafting` post — that is the documented stall shape: in no review
 * queue, unpublishable, invisible. Shared by the cycle and the human Draft
 * buttons: deletes the empty post (guarded on status + null body so a post
 * that somehow got content can't be swept away), restores the idea, and
 * notifies — once per idea per 6h, because the autopilot retries every cycle
 * and a provider outage must not page someone every 30 minutes.
 */
export async function revertRefusedDraft(
  workspaceId: string,
  postId: string,
  idea: { id: string; title: string },
  restoreStatus: string = "approved",
): Promise<void> {
  await db.blogPost.deleteMany({ where: { id: postId, workspaceId, status: "drafting", body: null } });
  await db.blogIdea.update({ where: { id: idea.id }, data: { status: restoreStatus, postId: null } }).catch(() => {});
  const already = await db.notification.count({
    where: { workspaceId, kind: "generation_failed", entityId: idea.id, createdAt: { gte: new Date(Date.now() - 6 * 3600_000) } },
  });
  if (already === 0) {
    // A provider that is REFUSING (out of credits, over quota, key rejected) is named, with the fix —
    // "didn't answer (timeout or error)" was wrong for LSI's month of Google 402s.
    const { refusalNote } = await import("@/lib/llm/provider-health");
    const why = await refusalNote(workspaceId);
    await notify({
      workspaceId,
      kind: "generation_failed",
      title: `Couldn't draft "${idea.title.slice(0, 80)}"`,
      body: why
        ? `${why} Until then nothing can be drafted, and the mock stand-in is refused, so nothing was stored. The idea is back on the board; drafting will be retried.`
        : "The AI provider didn't answer (timeout or error) and the mock stand-in was refused, so nothing was stored. The idea is back on the board; drafting will be retried.",
      path: "/ideas?format=article",
      entityType: "blog_idea",
      entityId: idea.id,
    });
  }
}

/**
 * What the idea knew that the post row can't carry: the angle that made it
 * worth writing, and — for a refresh — the version that is live now, so the
 * writer revises that article instead of starting a different one.
 */
export type DraftBrief = {
  angle?: string | null;
  refreshOf?: string | null;
  /** Who asked. Null = the engine — only those count against the daily budget (ENG-08). */
  actorId?: string | null;
};

export async function generateDraftCore(workspaceId: string, postId: string, brief: DraftBrief = {}): Promise<boolean> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post || post.protectedFromRewrite) return false;
  if (await isGloballyPaused(workspaceId)) return false;
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return false;

  const [org, channel] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId } }),
    db.channel.findFirst({
      where: { workspaceId },
      include: { voiceProfiles: { take: 1 }, audience: true },
    }),
  ]);
  const voice = channel?.voiceProfiles[0];
  // FR-2: the motif blend (post selection, else the workspace default for this
  // tier/audience) is the tone engine — it replaced the old 4-option tone field.
  const [motifs, guardrails, speaker, notes] = await Promise.all([
    motifPromptFor(workspaceId, post),
    brandContextBlock(workspaceId),
    selectSmeProfile(workspaceId, post),
    notesOf(workspaceId, post.id),
  ]);
  const sme = speaker ? smeBlock(speaker) : null;

  const system = [
    "You are a senior content writer producing an SEO blog post draft as clean HTML (h2/h3, p, ul/li — no <html>/<body> wrapper).",
    "Truthfulness rules (hard requirements): never invent statistics, quotes, prices, or named studies. Where a factual claim would need verification, write [NEEDS SOURCE] immediately after it. Do not fabricate customer stories.",
    todayRule(new Date(), await getPostingTimeZone(workspaceId)),
    // Brand's "What the writer is told" shows this same line (lib/brand-context-text.ts).
    articleCompanyLine(org),
    voice ? `Write in the brand voice "${voice.label}". Voice profile (JSON): ${clip(voice.data) ?? "n/a"}` : null,
    sme,
    motifs,
    channel?.audience
      ? `Audience profile (JSON): demographics ${clip(channel.audience.demographics) ?? "n/a"}; psychographics ${clip(channel.audience.psychographics) ?? "n/a"}`
      : null,
    guardrails,
    notes ? NOTES_RULE : null,
  ]
    .filter(Boolean)
    .join("\n\n");

  // FR-6: an explicit target wins; otherwise the content tier's track length.
  const target = post.wordCountTarget ?? trackWordTarget(post.contentTier);
  let outline: Array<{ heading: string; points: string[] }> = [];
  try { outline = post.outline ? JSON.parse(post.outline) : []; } catch { outline = []; }
  let secondary: string[] = [];
  try { secondary = JSON.parse(post.secondaryKeywords) as string[]; } catch { secondary = []; }
  const LEVEL_HINT: Record<string, string> = {
    simple: "8th-grade reading level — short sentences, common words",
    standard: "general adult reading level",
    advanced: "expert reading level — technical vocabulary is fine",
  };

  const current = brief.refreshOf ? brief.refreshOf.slice(0, 16_000) : null;
  const prompt = [
    current
      ? `Revise the blog post titled "${post.title}". It is already live at its URL and this revision replaces it there, so keep its subject and what still holds; update anything dated, fill the gaps, and expand where it is thin. Keep every link and every sourced statement unless it is wrong.`
      : `Write a blog post draft titled: "${post.title}".`,
    brief.angle?.trim() ? `Angle (why this piece is worth writing): ${brief.angle.trim().slice(0, 500)}` : null,
    post.audience ? `Intended audience: ${post.audience}.` : null,
    post.focusKeyword
      ? `Primary SEO keyword: "${post.focusKeyword}" — use it naturally in the opening paragraph and at least one heading.`
      : null,
    secondary.length ? `Work these secondary keywords in naturally (no stuffing): ${secondary.join(", ")}.` : null,
    post.readingLevel && LEVEL_HINT[post.readingLevel] ? `Reading level: ${LEVEL_HINT[post.readingLevel]}.` : null,
    templateGuidance(post.templateKey) ? `Structure template: ${templateGuidance(post.templateKey)}` : null,
    outline.length
      ? `Follow this approved outline exactly (h2 per section):\n${outline.map((s) => `- ${s.heading}${s.points.length ? ` (${s.points.join("; ")})` : ""}`).join("\n")}`
      : "Structure: strong opening hook, 3–5 h2 sections, actionable close.",
    trackLabel(post.contentTier) ? `This is a ${trackLabel(post.contentTier)} piece.` : null,
    `Length: about ${target} words. HTML only.`,
    notes ? notesBlock(notes, [post.title, ...outline.flatMap((s) => [s.heading, ...s.points])].join(" "), NOTES_MAX) : null,
    current ? `The version that is live now (HTML):\n${current}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await llm.complete({
    purpose: "article.draft",
    language: post.language,
    model: post.model ?? "",
    system,
    messages: [{ role: "user", content: prompt }],
    maxTokens: 4000,
    // A 4000-token article on claude-sonnet takes longer than the router's
    // default 45s — that timeout is what turned CF's first two autonomous
    // drafts into stored mock prose on 2026-08-21.
    timeoutMs: 180_000,
    workspaceId,
  });
  // ⚠ The mock is fluent, and this body goes to review, WordPress and the
  // social variants. It must never be stored — not by the autopilot, not by a
  // human's Draft button. Fail with an audit trail instead; the caller decides
  // what happens to the empty post.
  if (res.provider === "mock") {
    // The row outlives the post (revertRefusedDraft deletes the empty one), so it
    // carries the title and WHY — a refusing provider by name — for the header pill.
    const { refusalNote } = await import("@/lib/llm/provider-health");
    await writeAudit({
      workspaceId,
      action: "blog.draft_failed",
      entityType: "blog_post",
      entityId: post.id,
      meta: { model: res.model, provider: "mock", reason: "provider unavailable — refused to store mock output", title: post.title.slice(0, 200), why: await refusalNote(workspaceId) },
    });
    return false;
  }

  // The rule above is only a request: what the draft states and nobody gave the writer is taken out or marked before
  // anyone reads it (lib/draft-claims.ts).
  const { checkDraft } = await import("@/lib/draft-claims-run");
  const { fineForArticles, fineOnArticles } = await import("@/lib/unsourced");
  const [fine, settled, listed] = await Promise.all([
    fineForArticles(workspaceId, [post.id]).then((m) => m.get(post.id) ?? []),
    fineOnArticles(workspaceId, [post.id]).then((m) => m.get(post.id) ?? []),
    db.blogCitation.findMany({ where: { postId: post.id, verified: true }, select: { claim: true } }),
  ]);
  const facts = [articleCompanyLine(org), sme, guardrails, notes, brief.refreshOf, ...fine].filter(Boolean).join("\n");
  const checked = await checkDraft({
    workspaceId, model: post.model, body: res.content,
    given: {
      facts,
      brief: [post.title, brief.angle, ...outline.flatMap((s) => [s.heading, ...s.points])].filter(Boolean).join("\n"),
    },
  });
  const body = checked.body;

  // Version history: preserve what generation is about to overwrite.
  if (post.body) {
    await db.blogPostVersion.create({
      data: { postId: post.id, label: "before generation", body: post.body, actorId: brief.actorId ?? null },
    });
  }
  // The expert the draft spoke as is recorded on it (E-IDE-14), so the
  // expert's page can list the drafts that quoted them and a rewrite keeps
  // the same voice.
  await db.blogPost.update({ where: { id: post.id }, data: { body, ...(speaker && !post.smeProfileId ? { smeProfileId: speaker.id } : {}) } });
  // …and the draft itself, so a stale editor tab can never make it unrecoverable (ART-01).
  if (checked.out.length) await db.blogPostVersion.create({ data: { postId: post.id, label: "AI draft, with what was taken out", body: res.content, actorId: brief.actorId ?? null } });
  await db.blogPostVersion.create({ data: { postId: post.id, label: "AI draft", body, actorId: brief.actorId ?? null } });
  await db.blogCitation.deleteMany({ where: { postId: post.id, verified: false } });
  // ⚠ Shared extractor (lib/citations-extract.ts): the old local regex dropped
  // any marker whose sentence ended in a closing quote, leaving a marker with
  // no row that held the article for good.
  const claims = claimsFromMarkers(markerText(body), 20);
  // A headline that states what the text left out goes to nobody unseen: it is a claim too, and holds the article. Not a refresh's, which has been live.
  if (!brief.refreshOf) claims.push(...unsourcedFields({ title: post.title, body }, [facts], [...settled, ...listed, ...claims.map((claim) => ({ claim }))]).map((f) => f.claim));
  if (claims.length) {
    await db.blogCitation.createMany({ data: claims.map((claim) => ({ postId: post.id, claim })) });
  }
  await writeAudit({
    workspaceId,
    actorId: brief.actorId ?? null,
    action: "blog.draft_generated",
    entityType: "blog_post",
    entityId: post.id,
    // ⚠ provider, not just model: `model` is what was ASKED FOR. The 08-21
    // mock drafts audited as "claude-sonnet" while the mock had answered —
    // the ledger must record who actually replied.
    meta: { model: res.model, provider: res.provider, claimsFlagged: claims.length, ...(notes ? { fromNotes: true } : {}), ...(checked.out.length ? { takenOut: checked.out.slice(0, 8).map((s) => s.slice(0, 240)) } : {}), ...(checked.fine?.length ? { fineClaims: checked.fine.slice(0, 20).map((s) => s.slice(-240)) } : {}) },
  });
  return true;
}

/**
 * Everything a freshly generated draft needs before it can sit at review:
 * park it at the `draft_review` checkpoint, render its featured/OG images, and
 * fill the SEO meta the publish gate requires.
 *
 * ⚠ THIS USED TO LIVE INSIDE THE AUTOPILOT CYCLE ONLY, and that was a stall
 * factory on the human side. A draft generated from Blog → Ideas ("Draft this",
 * "Auto-draft approved") or the editor's Generate-draft button kept
 * `status: "drafting"` — invisible to the review queue AND to Home's decision
 * list — with no images and no meta title/description, all three of which the
 * publish gate requires. Prod carried two such drafts for days with nothing
 * anywhere saying they were stuck (LSI "SEO in Non-Government Organization",
 * 08-12; CF "AI Grants Management", 08-16, which the owner then walked through
 * every step of by hand). It is the same defect the autopilot had before
 * 2026-08-12 — "a draft without them is a stall, not a choice" — one door over.
 *
 * Order and isolation are deliberate: the status flip happens FIRST and on its
 * own, so an image-provider outage or a mock LLM cannot undo a draft that just
 * succeeded. Both extras are best-effort and both are already idempotent —
 * images skip any role a human owns or approved, and SEO is fill-only.
 *
 * The status flip is a conditional `updateMany` on `status: "drafting"`, so
 * re-running the editor's button on a post that has moved on (in review, final
 * approval, published) can never drag it backwards.
 */
export async function completeFreshDraftCore(
  workspaceId: string,
  postId: string,
  opts: {
    /** A job's ctx.once (ENG-22): a retry of the job doesn't render the images
     *  or write the meta a second time. Without it each step simply runs. */
    once?: <T>(step: string, fn: () => Promise<T>) => Promise<T>;
  } = {},
): Promise<{ advanced: boolean; imagesGenerated: number; seoOptimized: number }> {
  const out = { advanced: false, imagesGenerated: 0, seoOptimized: 0 };
  const once = opts.once ?? (<T,>(_step: string, fn: () => Promise<T>) => fn());

  const moved = await db.blogPost.updateMany({
    // A version in another language that has never been live waits for a person who knows the language (lib/translate-article.ts).
    where: { id: postId, workspaceId, status: "drafting", OR: [{ translationNote: null }, { publishedAt: { not: null } }] },
    data: { status: "draft_review" },
  });
  out.advanced = moved.count > 0;

  // Images ride the draft: briefs + featured/OG, landing `pending` at the same
  // review the article itself just parked at — one stop for the human, and with
  // requireImagesToPublish on (the default) the article can't publish without
  // them anyway. Gated on brand.aiImagesEnabled inside the core.
  try {
    out.imagesGenerated = await once("blog:images", () => generateBlogImagesCore(workspaceId, postId));
  } catch (e) {
    console.error(`[blog] image generation failed for ${postId}:`, e instanceof Error ? e.message : e);
  }

  // SEO metadata too — the publish gate REQUIRES meta title, description and
  // slug. `blog:auto_seo` (absent = ON, "false" = off; toggle on Blog →
  // Automation) is the owner's switch. Fill-only: a re-run can never clobber
  // hand-tuned meta or a slug something has already been published under.
  try {
    const { getSetting } = await import("@/lib/settings");
    const autoSeo = await getSetting("blog:auto_seo", workspaceId).catch(() => "");
    if (autoSeo !== "false") {
      const { generateSeoMetaCore } = await import("@/lib/blog-seo");
      const seo = await once("blog:seo", () => generateSeoMetaCore(workspaceId, postId, { onlyFillEmpty: true }));
      if (seo.ok) out.seoOptimized = 1;
      else if (seo.reason === "mock") console.warn(`[blog] SEO meta for ${postId} fell back to mock — skipped`);
    }
  } catch (e) {
    console.error(`[blog] SEO meta failed for ${postId}:`, e instanceof Error ? e.message : e);
  }

  return out;
}

export async function generateVariantsCore(workspaceId: string, postId: string, actorId?: string | null): Promise<number> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post || !post.body) return 0;
  if (await isGloballyPaused(workspaceId)) return 0;
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return 0;
  const org = await db.orgProfile.findUnique({ where: { workspaceId } });
  // Without what the article states and nobody has a source for (lib/unsourced.ts).
  const { backedBody, backedTitle } = await import("@/lib/unsourced");
  const [backed, title] = await Promise.all([backedBody(workspaceId, post), backedTitle(workspaceId, post)]);
  const summary = backed.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1500);
  const dates = { now: new Date(), goesOut: null, timeZone: await getPostingTimeZone(workspaceId) };

  const system =
    "You write social media copy promoting a blog post. Respond ONLY with a JSON object keyed by platform: " +
    '{"linkedin": string, "x": string, "instagram": string, "facebook": string}. ' +
    "Use {{URL}} where the post link belongs. Platform conventions: linkedin = professional, 2-3 short paragraphs; " +
    "x = under 260 chars, punchy; instagram = conversational with line breaks, no link in body (say 'link in bio' + {{URL}} on its own line); " +
    "facebook = friendly, 1-2 paragraphs. Never invent statistics or quotes not present in the article. " +
    postDateRule(dates);
  // FR-2 per-channel motif mapping: each variant is written in its channel's
  // mapped motif, falling back to the article's own blend when unmapped.
  const articleWeights = await resolveMotifs(workspaceId, post);
  const [channelMotifs, guardrails] = await Promise.all([
    platformMotifBlock(workspaceId, ["linkedin", "x", "instagram", "facebook"], articleWeights),
    brandContextBlock(workspaceId),
  ]);

  const prompt = [
    // A title that states what nobody has a source for is left out: every post would quote it, and every one be thrown away.
    title ? `Blog post title: "${title}"` : null,
    org?.description ? `The organization: ${org.description.slice(0, 400)}` : null,
    channelMotifs,
    guardrails,
    `Article summary: ${summary}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await llm.complete({
    purpose: "article.variants",
    language: post.language,
    // ⚠ Blank, never the workspace's default by name: the router inherits it,
    // moves a model whose provider has no key here to one that has (Demo:
    // defaultModel gemini-2.5-pro, only an env anthropic key — every generation
    // was the MOCK and was refused, 2026-08-25), and applies this job's tier.
    model: "",
    system,
    messages: [{ role: "user", content: prompt }],
    // ⚠ 8000, not 1500: gemini-2.5-pro is a REASONING model that spends its
    // token budget thinking before emitting (the documented CLAUDE.md trap).
    // At 1500 these calls returned EMPTY content, so the JSON match failed and
    // the step silently produced nothing on every cycle since the workspaces
    // moved to Gemini — found 2026-08-04.
    maxTokens: 8000,
    timeoutMs: 120_000,
    workspaceId,
  });
  // ⚠ These variants are social copy that auto-queues and SENDS under full
  // autonomy — mock text here reaches a real feed. Refuse before the delete
  // below can wipe good variants in favour of nothing.
  if (res.provider === "mock") {
    await writeAudit({ workspaceId, action: "social.variants_failed", entityType: "blog_post", entityId: post.id, meta: { provider: "mock", reason: "provider unavailable — refused to store mock variants" } });
    return 0;
  }

  let parsed: Record<string, unknown> = {};
  try {
    const match = res.content.match(/\{[\s\S]*\}/);
    parsed = match ? (JSON.parse(match[0]) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }
  const platforms = ["linkedin", "x", "instagram", "facebook"] as const;
  // Read back like every other post: one that names a wrong day, or states what nobody gave the writer, is rewritten once, else left out.
  const given = [title, org?.description ?? "", guardrails ?? "", backed].join("\n");
  const rewrite = async (text: string, request: string): Promise<string | null> => {
    const r = await llm.complete({
      purpose: "article.variants", language: post.language, model: "", workspaceId, maxTokens: 8000, timeoutMs: 60_000,
      system: `You rewrite one social media post that promotes a blog post. Return ONLY the post text. Keep {{URL}} where the link belongs. Never invent statistics or quotes. ${postDateRule(dates)}`,
      messages: [{ role: "user", content: prompt }, { role: "assistant", content: text }, { role: "user", content: request }],
    });
    const next = r.provider === "mock" ? "" : (r.content ?? "").trim();
    return next && text.includes("{{URL}}") && !next.includes("{{URL}}") ? `${next}\n\n{{URL}}` : next || null;
  };
  const written = platforms.filter((p) => typeof parsed[p] === "string" && (parsed[p] as string).trim());
  const rows: Array<{ postId: string; platform: string; content: string }> = [];
  for (const platform of written) {
    const dated = await settleDay((parsed[platform] as string).trim(), dates, rewrite);
    const text = dated === null ? null : await settleInvented(dated, given, rewrite);
    if (text && !wrongDay(text, dates)) rows.push({ postId: post.id, platform, content: text.trim().slice(0, 3000) });
  }
  const leftOut = written.filter((p) => !rows.some((r) => r.platform === p));
  // Nothing usable came back: what is there stays.
  if (!rows.length) {
    await writeAudit({ workspaceId, actorId: actorId ?? null, action: "social.variants_failed", entityType: "blog_post", entityId: post.id, meta: { provider: res.provider, reason: leftOut.length ? "every one kept stating something nobody gave the writer" : "no usable reply" } });
    return 0;
  }
  // New copy replaces what nobody sent. ⚠ A share that is out, on its way or unanswered stays: deleting it would lose the
  // only sign on the article that it may be live.
  const old = await db.socialVariant.findMany({ where: { postId: post.id } });
  const shares = await variantShares(workspaceId, post.publishedUrl, old);
  await db.socialVariant.deleteMany({ where: { postId: post.id, id: { in: old.filter((v) => !keptOnRegenerate(shares.get(v.id)!.state)).map((v) => v.id) } } });
  await db.socialVariant.createMany({ data: rows });
  await writeAudit({
    workspaceId,
    actorId: actorId ?? null,
    action: "social.variants_generated",
    entityType: "blog_post",
    entityId: post.id,
    meta: { platforms: rows.map((r) => r.platform), ...(leftOut.length ? { leftOut } : {}) },
  });
  return rows.length;
}

export async function publishCore(workspaceId: string, postId: string, opts: { update?: boolean } = {}): Promise<boolean> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post || !post.body) return false;
  if (post.status !== "final_approval" && post.status !== "published") return false;
  // A refresh (lib/idea-drafting.ts) took a live post back through review; its
  // publish replaces that WordPress post in place, at the same URL.
  // E-ART-02: "Update on WordPress" — a live article's edits pushed to the same
  // post without a trip back through review; the same send as a refresh.
  const isUpdate = opts.update === true && post.wpPostId != null && post.status === "published" && post.refreshStartedAt == null;
  const isRefresh = isUpdate || (post.wpPostId != null && post.refreshStartedAt != null && post.status === "final_approval");
  // A refresh of an article published by hand lives at its own link, not on
  // WordPress: publishing it here would make a second article at a new URL.
  // It goes out by hand (Download HTML, Mark as published).
  if (post.refreshStartedAt != null && post.wpPostId == null) return false;
  // Otherwise already on WordPress (live, or handed off as a draft) — creating
  // another would duplicate the post over there. (A "published" post with a
  // WordPress id used to pass this check and could be sent again.)
  if (post.wpPostId != null && !isRefresh) return false;

  // The brand rules (lib/article-brand.ts): read as it is now, if it hasn't been. No answer holds nothing.
  const { readArticleNow } = await import("@/lib/article-brand-read");
  const brandRead = await readArticleNow(workspaceId, post.id);
  if (brandRead === "read") post.brandCheck = (await db.blogPost.findUnique({ where: { id: post.id }, select: { brandCheck: true } }))?.brandCheck ?? null;
  const unverified = await db.blogCitation.count({ where: { postId: post.id, verified: false } });
  const [assets, editorial] = await Promise.all([
    loadAssetGate(workspaceId, post.id),
    loadEditorialContext(workspaceId, post),
  ]);
  // An admin's override (lib/blog-gates.ts) carries through to publishing —
  // otherwise "Advance anyway" would move a post one step and strand it here.
  // ⚠ …but never a marker in front of readers (ART-20). An override covers
  // the checks; it can't make "[NEEDS SOURCE]" a sentence anyone should read.
  // Both are `stopsPublishing`, the answer every screen shows: a second test
  // here is how an article was skipped while the pages said it would go out.
  if (stopsPublishing(post, runBlogChecks(post, unverified, assets, editorial)).length) return false;

  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId } });
  if (!conn) return false;
  let creds: WpCredentials;
  try {
    creds = {
      baseUrl: conn.baseUrl,
      username: conn.username,
      appPassword: decryptSecret(JSON.parse(conn.encAppPassword) as Encrypted),
    };
  } catch {
    return false;
  }

  // ⚠ CLAIM before anything touches WordPress. Nothing here used to stop two
  // publishes of one post — the sweep, "Run cycle now", Publish now and the
  // assistant could all pass the checks above and each create a live post.
  // final_approval/published → "publishing" succeeds for exactly one caller;
  // every exit below releases it, and a claim stranded by a crash is released
  // by the sweep after 15 minutes (releaseStalePublishClaims).
  const fromStatus = post.status;
  const claim = await db.blogPost.updateMany({
    where: { id: post.id, workspaceId, status: fromStatus, wpPostId: post.wpPostId },
    data: { status: "publishing" },
  });
  if (claim.count !== 1) return false;
  if (brandRead === "unread") await writeAudit({ workspaceId, action: "blog.brand_unread", entityType: "blog_post", entityId: post.id, meta: { why: "no AI answer before it was published" } }).catch(() => {});
  let settled = false;
  try {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
    const brand = await getBrandKit(workspaceId);
    const images = await db.blogImage.findMany({ where: { postId: post.id } });
    const featured = images.find((i) => i.role === "featured");
    const ogImage = images.find((i) => i.role === "og");

    // Featured image goes into the media library rather than being hotlinked.
    // Stored images live at session-gated RELATIVE urls a server-side fetch
    // cannot read (the first real publish went out imageless because of this) —
    // resolve those to bytes from storage; only external urls are fetched.
    let media: { id: number; sourceUrl: string } | null = null;
    let featuredUploadError: string | null = null;
    // A refresh keeps the featured image WordPress already has unless the
    // image changed since the first publish — re-uploading an unchanged one
    // would leave a duplicate in the media library on every refresh.
    const featuredChanged = !isRefresh || (featured != null && (!post.publishedAt || featured.updatedAt > post.publishedAt));
    if (featured && featuredChanged) {
      const r = await uploadImageToWp(creds, featured.url, `${post.slug || post.id}-featured`, featured.altText);
      if (r.ok) media = { id: r.id, sourceUrl: r.sourceUrl };
      else featuredUploadError = r.error;
    }

    // ⚠ The branded OG image went to the SEO plugin as the app's private
    // /uploads path (ART-06): Yoast / Rank Math stored a broken og:image and
    // stopped falling back to the featured image. It goes to the media library
    // like the featured one, and only a public URL is ever sent. On a refresh
    // an unchanged OG image is not re-uploaded; its earlier public URL is kept.
    let ogPublicUrl: string | null = null;
    let ogUploadError: string | null = null;
    if (ogImage) {
      const ogChanged = !isRefresh || !post.publishedAt || ogImage.updatedAt > post.publishedAt;
      const previous = readJson<{ ogImageUrl?: string }>(post.publishReport ?? null, {}).ogImageUrl ?? null;
      if (!ogChanged && previous) ogPublicUrl = previous;
      else if (!isAppImage(ogImage.url) && /^https?:\/\//i.test(ogImage.url)) ogPublicUrl = ogImage.url;
      else {
        const r = await uploadImageToWp(creds, ogImage.url, `${post.slug || post.id}-og`, ogImage.altText);
        if (r.ok) ogPublicUrl = r.sourceUrl;
        else ogUploadError = r.error;
      }
    }

    // Taxonomy: the post's own terms, falling back to the connection defaults.
    const postCategories = parseStringArray(post.categories);
    const postTags = parseStringArray(post.tags);
    const categoryNames = postCategories.length ? postCategories : parseStringArray(conn.defaultCategories);
    const tagNames = postTags.length ? postTags : parseStringArray(conn.defaultTags);
    const [cats, tags] = await Promise.all([
      categoryNames.length ? wpResolveTerms(creds, "categories", categoryNames) : Promise.resolve({ ids: [], missed: [] }),
      tagNames.length ? wpResolveTerms(creds, "tags", tagNames) : Promise.resolve({ ids: [], missed: [] }),
    ]);
    const authorId = conn.defaultAuthor ? await wpResolveAuthor(creds, conn.defaultAuthor) : null;

    // SEO plugin fields, mapped to this install's meta keys.
    const plugin = isSeoPlugin(conn.seoPlugin) ? conn.seoPlugin : "none";
    const fieldMap = effectiveFieldMap(plugin, conn.seoFieldMap);
    const seoValues = {
      title: post.metaTitle ?? post.title,
      description: post.metaDescription ?? undefined,
      focusKeyword: post.focusKeyword ?? undefined,
      canonical: post.canonicalUrl ?? undefined,
      ogTitle: post.ogTitle ?? post.metaTitle ?? post.title,
      ogDescription: post.ogDescription ?? post.metaDescription ?? undefined,
      // Public or nothing — with nothing, the plugin uses the featured image.
      ogImage: ogPublicUrl ?? undefined,
    };
    // Rank Math, SEOPress and All in One SEO take theirs at their own address, once the post is there (below).
    const ownAddress = OWN_ADDRESS.has(plugin);
    const meta = ownAddress ? {} : buildSeoMeta(fieldMap, seoValues);

    // Structured data rides inside the content (works on any WP theme/plugin).
    // E-ART-14: the public OG image, the expert the article speaks as, the site's home.
    const expert = post.smeProfileId ? await db.smeProfile.findFirst({ where: { id: post.smeProfileId, workspaceId }, select: { name: true, role: true, credentials: true } }) : null;
    const jsonLd = `\n<script type="application/ld+json">${buildJsonLd(post, workspace?.name ?? "MeYouSocial", { imageUrl: ogPublicUrl, expert, siteUrl: conn.baseUrl })}</script>`;
    // The theme renders the headline; the body's leading h1 would duplicate it.
    const rendered = renderForPublish(stripLeadingH1(post.body), {
      headingSpec: brand.headingSpec,
      footerCredit: brand.footerCredit,
      renderProfile: isRenderProfile(brand.renderProfile) ? brand.renderProfile : "html",
      renderRules: parseRenderRules(brand.renderRules),
    });
    // Images inside the body point at the app's session-gated storage too, so
    // readers saw broken images (ART-06). Each goes to the media library once
    // — the public URL is remembered per stored file, so a refresh doesn't
    // duplicate it — and the src is rewritten. One that won't upload is named
    // in the report, never silently shipped as a private link.
    const inline = await rewriteInlineImages(workspaceId, creds, rendered.html, post.slug || post.id);
    const content = inline.html + jsonLd;

    // A refresh replaces a post that is already live and stays live.
    const status = isRefresh ? "publish" : conn.publishAsDraft ? "draft" : "publish";
    // A create that timed out on our side can still have landed on the host;
    // adopt that post rather than making a second one (wpFindRecentPostBySlug).
    const adopted = !isRefresh && post.slug ? await wpFindRecentPostBySlug(creds, post.slug, post.title) : null;
    const created = isRefresh
      ? await wpUpdatePost(creds, post.wpPostId!, {
          title: post.title,
          content,
          excerpt: post.metaDescription,
          meta,
          categories: cats.ids,
          tags: tags.ids,
          featuredMedia: media?.id,
        })
      : adopted ?? await wpCreatePost(creds, {
      // The EDITORIAL title is the on-page headline (user's call 2026-08-12 —
      // the first live publish surprised them with the 39-char SEO title as
      // its h1). The meta title still reaches search engines through the SEO
      // plugin's fields (seoValues.title, below) when one is configured.
      title: post.title,
      slug: post.slug,
      content,
      excerpt: post.metaDescription,
      status,
      meta,
      categories: cats.ids,
      tags: tags.ids,
      author: authorId ?? undefined,
      featuredMedia: media?.id,
      template: conn.template || undefined,
    });

    // "Sent" is not "stored": WordPress drops meta keys that aren't registered
    // for REST. Read the post back and report what actually landed.
    const seoWrite = ownAddress ? await writeAtOwnAddress(creds, created.id, plugin, fieldMap, seoValues) : null;
    const readBack = await wpReadPost(creds, created.id);
    const seoOutcomes = seoWrite?.outcomes ?? verifySeoMeta(fieldMap, seoValues, readBack?.meta ?? null);
    // And "stored" is not "shown": read the live page's social tags (E-ART-05).
    // A draft hand-off has no public page to read.
    const { checkLiveHead } = await import("@/lib/live-head");
    // With an SEO plugin chosen, its title and description too (get found, part A): what Google is shown.
    const liveHead = status === "publish"
      ? await checkLiveHead(created.link, conn.baseUrl, ogPublicUrl, plugin === "none" ? null : { title: seoValues.title, description: seoValues.description ?? null })
      : null;
    const report = {
      at: new Date().toISOString(),
      wpPostId: created.id,
      status,
      ...(status === "publish" ? {} : { draftLink: created.link }),
      plugin,
      renderProfile: brand.renderProfile,
      rendered: rendered.report,
      seo: seoOutcomes,
      seoUnverified: seoWrite ? !seoWrite.error && !seoWrite.took && !seoWrite.read : readBack ? false : true,
      // Rank Math takes the fields and never says what it kept; a refusal is kept in the site's words.
      seoTook: seoWrite?.took ?? false,
      seoError: seoWrite?.error ?? null,
      featuredMedia: media ? { id: media.id, applied: readBack ? readBack.featuredMedia === media.id : null } : null,
      featuredUploadFailed: !!featured && featuredChanged && !media,
      refreshed: isRefresh,
      // The reason, not just the fact — "featuredUploadFailed: true" sat in six
      // reports before anyone learned it was a 413.
      featuredUploadError,
      ogImageUrl: ogPublicUrl,
      ogUploadError,
      liveHead,
      inlineImages: { uploaded: inline.uploaded, failed: inline.failed },
      categories: { requested: categoryNames, applied: readBack?.categories.length ?? cats.ids.length, missed: cats.missed },
      tags: { requested: tagNames, applied: readBack?.tags.length ?? tags.ids.length, missed: tags.missed },
      author: conn.defaultAuthor ? { requested: conn.defaultAuthor, resolved: authorId } : null,
    };

    await db.blogPost.update({
      where: { id: post.id },
      data: {
        // A draft handoff hasn't gone live — don't claim it has.
        status: status === "publish" ? "published" : post.status,
        // A refresh keeps the date the article first went live.
        publishedAt: isRefresh ? post.publishedAt ?? new Date() : status === "publish" ? new Date() : null,
        // A draft's link isn't public (ART-10): social posts shared it. It
        // stays in the report; the public link arrives when it goes live.
        publishedUrl: status === "publish" ? created.link : null,
        wpPostId: created.id,
        refreshStartedAt: null,
        publishReport: JSON.stringify(report),
      },
    });
    await writeAudit({
      workspaceId,
      action: isUpdate ? "blog.updated_wordpress" : isRefresh ? "blog.refreshed_wordpress" : status === "publish" ? "blog.published_wordpress" : "blog.drafted_to_wordpress",
      entityType: "blog_post",
      entityId: post.id,
      meta: {
        wpPostId: created.id,
        link: created.link,
        seoAccepted: seoOutcomes.filter((o) => o.accepted).length,
        seoSent: seoOutcomes.length,
        featuredMedia: media?.id ?? null,
        featuredUploadError,
        // True when an earlier, timed-out create had landed and was adopted.
        adoptedExisting: Boolean(adopted),
      },
    });
    // Article Social Share: a first publish (not an update or a refresh of a live page) may be announced.
    if (status === "publish" && !isUpdate && !isRefresh) {
      const { queueArticleShare } = await import("@/lib/social/article-share");
      await queueArticleShare(workspaceId, post.id);
    }
    // Other tools that follow this workspace (lib/outgoing). A draft hand-off isn't live yet: nothing to say.
    if (status === "publish") await tellArticlePublished(workspaceId, post.id, isRefresh);
    settled = true;
    return true;
  } catch (e) {
    // Still claimed = it never went live. Past that, only what follows a publish failed, and "it failed" would be untrue.
    if (await db.blogPost.count({ where: { id: post.id, status: "publishing" } })) {
      await tellArticleFailed(workspaceId, post.id, e instanceof Error ? e.message : "WordPress rejected the request.");
    }
    throw e;
  } finally {
    if (!settled) {
      await db.blogPost.updateMany({ where: { id: post.id, status: "publishing" }, data: { status: fromStatus } }).catch(() => {});
    }
  }
}

// ── Images for WordPress (ART-06) ────────────────────────────────────────────
// Stored images live at session-gated app paths a reader (or a WordPress
// plugin) can't open, so everything that reaches the site goes through its
// media library first.

const APP_IMAGE = /^(?:https?:\/\/[^/]+)?\/(?:uploads|api\/files)\/([^"'\s)?#]+)/i;

function isAppImage(url: string): boolean {
  return APP_IMAGE.test(url.trim());
}

/**
 * One image into the WordPress media library: an app-stored image from its
 * bytes, an outside one by URL.
 *
 * ⚠ Re-encode for the host. A 1920×1080 gpt-image PNG is ~4.7 MB and
 * lsi-media.com answers 413 above its upload limit — EVERY autonomous publish
 * from 2026-08-26 to 09-16 went out without a featured image while the helper
 * turned the 413 into a silent null. A JPEG at the same pixels is ~10× smaller;
 * the app keeps its PNG, WordPress gets the JPEG. On a 413 even so, one retry
 * at 1280 wide, lower quality.
 */
async function uploadImageToWp(
  creds: WpCredentials, url: string, baseName: string, altText: string | null,
): Promise<{ ok: true; id: number; sourceUrl: string } | { ok: false; error: string }> {
  const storedKey = url.trim().match(APP_IMAGE)?.[1];
  if (!storedKey) {
    const r = await wpUploadMedia(creds, url, altText);
    return r.ok ? { ok: true, id: r.id, sourceUrl: r.sourceUrl } : { ok: false, error: r.error };
  }
  const buf = await storage.get(decodeURIComponent(storedKey)).catch(() => null);
  if (!buf) return { ok: false, error: "stored bytes could not be read" };
  const sharp = (await import("sharp")).default;
  const attempts: Array<{ bytes: Uint8Array; name: string }> = [];
  try {
    attempts.push({ bytes: new Uint8Array(await sharp(buf).jpeg({ quality: 84, mozjpeg: true }).toBuffer()), name: `${baseName}.jpg` });
    attempts.push({ bytes: new Uint8Array(await sharp(buf).resize({ width: 1280, withoutEnlargement: true }).jpeg({ quality: 76, mozjpeg: true }).toBuffer()), name: `${baseName}-1280.jpg` });
  } catch {
    const bytes = new Uint8Array(buf);
    const mime = sniffImageMime(bytes);
    if (mime) attempts.push({ bytes, name: `${baseName}.${mime.split("/")[1].replace("jpeg", "jpg")}` });
  }
  let error = "the image couldn't be prepared for upload";
  for (const a of attempts) {
    const r = await wpUploadMediaBytes(creds, a.bytes, a.name, a.name.endsWith(".jpg") ? "image/jpeg" : sniffImageMime(a.bytes) ?? "image/png", altText);
    if (r.ok) return { ok: true, id: r.id, sourceUrl: r.sourceUrl };
    error = `${r.error} (${Math.round(a.bytes.byteLength / 1024)} KB)`;
    if (!/413|too large/i.test(r.error)) break; // only a size refusal is worth a smaller retry
  }
  return { ok: false, error };
}

/** Every app-stored <img> in the body, uploaded once and its src made public. */
async function rewriteInlineImages(
  workspaceId: string, creds: WpCredentials, html: string, baseName: string,
): Promise<{ html: string; uploaded: number; failed: string[] }> {
  const srcs = [...new Set([...html.matchAll(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]).filter(isAppImage))];
  const map = new Map<string, string>();
  const failed: string[] = [];
  let uploaded = 0;
  for (const [i, src] of srcs.entries()) {
    const key = src.match(APP_IMAGE)![1];
    // Remembered per stored file, so a refresh reuses the media item.
    const cacheKey = `wp:media:${workspaceId}:${key}`.slice(0, 190);
    const cached = await db.setting.findUnique({ where: { key: cacheKey } });
    if (cached?.value) { map.set(src, cached.value); continue; }
    const r = await uploadImageToWp(creds, src, `${baseName}-inline-${i + 1}`, null);
    if (r.ok) {
      map.set(src, r.sourceUrl);
      uploaded++;
      await db.setting.upsert({ where: { key: cacheKey }, update: { value: r.sourceUrl }, create: { key: cacheKey, value: r.sourceUrl } });
    } else {
      failed.push(`${key}: ${r.error}`.slice(0, 200));
    }
  }
  const out = html.replace(/(<img\b[^>]*\bsrc\s*=\s*["'])([^"']+)(["'])/gi, (whole, a: string, src: string, b: string) => (map.has(src) ? `${a}${map.get(src)}${b}` : whole));
  return { html: out, uploaded, failed };
}

/**
 * Publish an article that was handed off to WordPress as a DRAFT (ART-10).
 * "Approve & publish" used to flip it to published in the app while the site
 * still had a draft, and the stored link was the draft's non-public one —
 * which social posts then shared. Now the site is told to publish, its answer
 * is read back, and only a live post makes the article published, with the
 * public link. Claimed like publishCore so a double click can't race itself.
 */
export async function publishWordPressDraftCore(workspaceId: string, postId: string): Promise<{ ok: true; link: string } | { ok: false; reason: string }> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post || post.status !== "final_approval" || post.wpPostId == null || post.refreshStartedAt) return { ok: false, reason: "This article isn't a WordPress draft hand-off at final approval." };
  const { hasMarker } = await import("@/lib/citations-extract");
  if (post.body && hasMarker(post.body)) return { ok: false, reason: "The body still has a source marker — resolve it first." };
  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId } });
  if (!conn) return { ok: false, reason: "No WordPress connection." };
  let creds: WpCredentials;
  try {
    creds = { baseUrl: conn.baseUrl, username: conn.username, appPassword: decryptSecret(JSON.parse(conn.encAppPassword) as Encrypted) };
  } catch {
    return { ok: false, reason: "The WordPress password couldn't be read — reconnect on Articles → Website." };
  }
  const claim = await db.blogPost.updateMany({ where: { id: post.id, workspaceId, status: "final_approval" }, data: { status: "publishing" } });
  if (claim.count !== 1) return { ok: false, reason: "Another publish of this article is running." };
  try {
    const { wpSetPostStatus } = await import("@/lib/wordpress");
    const after = await wpSetPostStatus(creds, post.wpPostId, "publish");
    if (after.status !== "publish") {
      await db.blogPost.updateMany({ where: { id: post.id, status: "publishing" }, data: { status: "final_approval" } });
      return { ok: false, reason: `WordPress kept it as "${after.status}" (scheduled or pending review there?) — it isn't live, so it wasn't marked published.` };
    }
    await db.blogPost.update({ where: { id: post.id }, data: { status: "published", publishedAt: new Date(), publishedUrl: after.link || null } });
    await writeAudit({ workspaceId, action: "blog.published_wordpress", entityType: "blog_post", entityId: post.id, meta: { wpPostId: post.wpPostId, link: after.link, via: "draft hand-off" } });
    if (after.link) {
      const { queueArticleShare } = await import("@/lib/social/article-share");
      await queueArticleShare(workspaceId, post.id);
    }
    await tellArticlePublished(workspaceId, post.id, false);
    return { ok: true, link: after.link };
  } catch (e) {
    const reason = e instanceof Error ? e.message.slice(0, 300) : "WordPress didn't answer.";
    const released = await db.blogPost.updateMany({ where: { id: post.id, status: "publishing" }, data: { status: "final_approval" } });
    // Nothing released: it had gone live already, and only what follows a publish failed.
    if (released.count) await tellArticleFailed(workspaceId, post.id, reason);
    return { ok: false, reason };
  }
}

/**
 * A publish claim left behind by a process that died mid-publish (a redeploy)
 * would hold its article in "publishing" for good. After 15 minutes — far past
 * any real publish — put it back at final approval; the slug check in
 * publishCore stops the retry from duplicating a post that did land.
 */
export async function releaseStalePublishClaims(workspaceId: string): Promise<number> {
  const stale = await db.blogPost.findMany({
    where: { workspaceId, status: "publishing", updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } },
    select: { id: true },
  });
  for (const p of stale) {
    const r = await db.blogPost.updateMany({ where: { id: p.id, status: "publishing" }, data: { status: "final_approval" } });
    if (r.count) {
      await writeAudit({ workspaceId, action: "blog.publish_claim_released", entityType: "blog_post", entityId: p.id, meta: { after: "15 minutes" } });
    }
  }
  return stale.length;
}

function parseStringArray(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const raw = JSON.parse(json);
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string" && !!s.trim()).map((s) => s.trim()) : [];
  } catch {
    return [];
  }
}

// ---- Video (Phase 4) ---------------------------------------------------------

/**
 * Package a blog post into a queued short-form video: an LLM turns the article
 * into a single-scene visual prompt + hook, stored as a VideoRender awaiting
 * the rendering step. No video API cost at packaging time.
 */
export async function packageVideoCore(workspaceId: string, blogPostId: string): Promise<string | null> {
  if (await isGloballyPaused(workspaceId)) return null;
  const post = await db.blogPost.findFirst({ where: { id: blogPostId, workspaceId } });
  if (!post || !post.body) return null;
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return null;

  const summary = (await (await import("@/lib/unsourced")).backedBody(workspaceId, post)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1200);
  // The video channel's mapped motif shapes the hook's mood and text.
  const [articleWeights, platformMap] = await Promise.all([
    resolveMotifs(workspaceId, post),
    getPlatformMotifs(workspaceId),
  ]);
  const videoWeights = platformMotifWeights(platformMap.video, articleWeights);
  const motifLine = videoWeights.length
    ? motifBlockShort(await ensureMotifDirectives(workspaceId), videoWeights)
    : null;

  // Slice 4: a multi-scene storyboard, not a single clip. Each scene is one
  // provider render; on-screen text drives captions and the narration script.
  const system =
    "You write storyboards for an AI video generator producing short-form vertical videos. " +
    'Respond ONLY with a JSON object: {"title": string, "scenes": [{"prompt": string, "seconds": number, "text": string}]}. ' +
    "3 to 4 scenes of 4, 6 or 8 seconds each, ~20 seconds total. Each prompt describes ONE visually concrete scene " +
    "(subject, setting, camera movement, mood). `text` is that scene's on-screen caption (≤8 words) — scene 1 is the hook, " +
    "the last scene is the call to action. No statistics, no invented claims, no brand logos.";
  const res = await llm.complete({
    purpose: "article.video",
    language: post.language,
    // ⚠ Blank, never the workspace's default by name: the router inherits it,
    // moves a model whose provider has no key here to one that has (Demo:
    // defaultModel gemini-2.5-pro, only an env anthropic key — every generation
    // was the MOCK and was refused, 2026-08-25), and applies this job's tier.
    model: "",
    system,
    messages: [
      {
        role: "user",
        content: [`Article title: "${post.title}"`, motifLine, `Article summary: ${summary}`]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
    maxTokens: 900,
    workspaceId,
  });
  // A mock storyboard would go on to spend real Veo money rendering nonsense.
  if (res.provider === "mock") return null;
  let parsed: { title?: string; prompt?: string; scenes?: unknown } = {};
  try {
    const match = res.content.match(/\{[\s\S]*\}/);
    parsed = match ? JSON.parse(match[0]) : {};
  } catch {
    parsed = {};
  }
  const scenes = parseScenes(JSON.stringify(parsed.scenes ?? [])).slice(0, 4).map((s) => ({
    ...s,
    status: "planned",
  }));
  // Back-compat: a single-prompt response still packages as a one-scene board.
  if (!scenes.length && typeof parsed.prompt === "string" && parsed.prompt.trim()) {
    scenes.push({ prompt: parsed.prompt.trim(), seconds: snapSceneSeconds(8), text: null, outputUrl: null, status: "planned" });
  }
  if (!scenes.length) return null;

  const totalSeconds = scenes.reduce((a, s) => a + s.seconds, 0);
  const render = await db.videoRender.create({
    data: {
      workspaceId,
      blogPostId: post.id,
      topicId: post.topicId, // the source post's topic follows into the render
      title: (parsed.title ?? post.title).slice(0, 200),
      prompt: scenes[0].prompt.slice(0, 2000),
      scenes: JSON.stringify(scenes),
      seconds: totalSeconds,
      aspect: "9:16",
      costEstimate: await estimateRenderUsd(totalSeconds),
    },
  });
  await writeAudit({
    workspaceId,
    action: "video.packaged",
    entityType: "video_render",
    entityId: render.id,
    meta: { blogPostId: post.id, scenes: scenes.length, seconds: totalSeconds, costEstimate: render.costEstimate },
  });
  return render.id;
}

async function rendersToday(workspaceId: string): Promise<number> {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  return db.videoRender.count({
    where: { workspaceId, status: { in: ["rendering", "done"] }, updatedAt: { gte: dayStart } },
  });
}

/**
 * Persist a provider's output into StorageProvider so it outlives expiring
 * URIs (Veo's die in ~2 days). Skipped for the mock's stable sample URL and
 * for anything over 80MB. Returns the durable URL, or null when not persisted.
 *
 * ── Why this never worked for Veo until 2026-07-28 ──────────────────────────
 * It used a bare `fetch(url)`. A Veo file URI is NOT publicly readable — it
 * needs the Google key — so every attempt came back 401 and hit `return null`.
 * The call site then fell back to the raw provider URL, the UI dutifully said
 * "couldn't be persisted", and no one could tell that the reason was a missing
 * credential rather than a storage problem. Two years of Veo renders would have
 * quietly gone dead after 48 hours.
 *
 * The download URL is NOT the file URI. Taken from the SDK's own downloader
 * (`files/<name>:download` + `alt=media`) rather than guessed — probing showed
 * a bare `?alt=media` on the resource URI returns 400 "File download is not
 * supported. Try getting metadata without ?alt=media." The `:download` verb is
 * required.
 *
 * Auth goes in an `x-goog-api-key` HEADER, never the query string: the key must
 * not land in a stored URL or a log line, which is also why `veoProvider`
 * deliberately returns the bare URI.
 *
 * ⚠ Verified as far as it can be without paying for a render: unauthenticated
 * gets 403, this construction authenticates and reaches the API, and the SDK's
 * own `files.download` issues the identical request. What is NOT covered is a
 * real Veo output — the endpoint refuses anything else with "Only GENERATED
 * files can be downloaded", so an uploaded test file cannot stand in for it.
 */
async function persistRenderOutput(
  out: Pick<VideoRenderResult, "url" | "bytes" | "mime" | "provider">,
  workspaceId: string,
): Promise<string | null> {
  const { url, provider: providerName } = out;
  if (providerName === "mock") return null;
  try {
    // Gemini Omni can hand the clip back in its answer (2026-11-24): store those bytes as they are.
    if (out.bytes?.length) {
      if (out.bytes.byteLength > 80 * 1024 * 1024) {
        console.warn(`[video] not persisting ${providerName} output — ${out.bytes.byteLength} bytes is over the 80MB cap`);
        return null;
      }
      return (await storage.put("render.mp4", out.bytes, out.mime ?? "video/mp4", workspaceId)).url;
    }
    let target = url;
    const headers: Record<string, string> = {};

    // Google video hands back a Gemini Files URI; HeyGen and friends hand back
    // already signed URLs that a bare fetch can read.
    const isGoogleFileUri = isGeminiFileUrl(url);
    if (isGoogleFileUri) {
      const key = await getApiKey("google", workspaceId).catch(() => "");
      if (!key) {
        console.warn("[video] cannot persist Google video output — no Google key resolved for this workspace");
        return null;
      }
      headers["x-goog-api-key"] = key;
      // .../v1beta/files/<id>  →  .../v1beta/files/<id>:download?alt=media
      if (/\/files\/[^/:?]+$/.test(target)) target += ":download";
      if (!/[?&]alt=media\b/.test(target)) {
        target += (target.includes("?") ? "&" : "?") + "alt=media";
      }
    }

    const res = await fetch(target, { headers, signal: AbortSignal.timeout(120_000), redirect: "follow" });
    if (!res.ok) {
      // Say why. The silent `return null` here is what hid the missing-auth bug.
      console.warn(`[video] cannot persist ${providerName} output — download failed (HTTP ${res.status})`);
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.byteLength || buf.byteLength > 80 * 1024 * 1024) {
      console.warn(`[video] not persisting ${providerName} output — ${buf.byteLength} bytes is empty or over the 80MB cap`);
      return null;
    }
    const file = await storage.put("render.mp4", buf, res.headers.get("content-type") ?? "video/mp4", workspaceId);
    return file.url;
  } catch (e) {
    console.warn(`[video] cannot persist ${providerName} output:`, e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Process one queued render through the provider. Renders every scene of the
 * storyboard (each counts against the daily cap), persists output to storage,
 * and generates the SRT from scene timings. Minutes-long — background only.
 */
export async function processRenderCore(
  workspaceId: string,
  renderId: string,
  // E-VID-07: told after each finished scene — the background job's progress and heartbeat.
  opts: { onScene?: (done: number, total: number) => Promise<void> } = {},
): Promise<boolean> {
  if (await isGloballyPaused(workspaceId)) return false;
  const render = await db.videoRender.findFirst({ where: { id: renderId, workspaceId, status: "queued" } });
  if (!render) return false;
  if ((await rendersToday(workspaceId)) >= env.VIDEO_DAILY_RENDER_CAP) return false;

  const provider = await getVideoProvider(workspaceId);
  // ⚠ CLAIM: queued → rendering for exactly one caller. findFirst-then-update
  // let the sweep and "Render now" (or two admins) both start the same board
  // and both pay the provider for it (audit VID-04).
  const claim = await db.videoRender.updateMany({
    where: { id: render.id, workspaceId, status: "queued" },
    data: { status: "rendering", provider: provider.name },
  });
  if (claim.count !== 1) return false;
  const scenes = parseScenes(render.scenes);
  // Pictures a scene is made from (2026-11-24, Gemini Omni Flash): the board's reference images, read once, or a
  // scene's own start and end images instead. A picture that has gone fails the board with its name — rendering
  // without it would pay for a clip that ignores what the person chose.
  const loadOrSay = async (key: string, what: string): Promise<VideoImage> => {
    const img = await loadVideoImage(key);
    if (!img) throw new Error(`The ${what} (${key}) can't be read any more — remove it or choose another, then render again.`);
    return img;
  };
  let refs: VideoImage[] | null = null;
  const picturesFor = async (scene: (typeof scenes)[number] | undefined, n: number) => {
    if (scene?.firstFrameKey) {
      return {
        firstFrame: await loadOrSay(scene.firstFrameKey, `start image of scene ${n}`),
        lastFrame: scene.lastFrameKey ? await loadOrSay(scene.lastFrameKey, `end image of scene ${n}`) : null,
      };
    }
    if (refs === null) {
      const keys = readJson<string[]>(render.referenceKeys, []).filter((k) => typeof k === "string").slice(0, 6);
      refs = [];
      for (const [j, k] of keys.entries()) refs.push(await loadOrSay(k, `reference image ${j + 1}`));
    }
    return refs.length ? { references: refs } : {};
  };
  // A clip that came back but couldn't be kept anywhere is a failure, not a silent empty link.
  const keepable = (out: VideoRenderResult, durable: string | null): string => {
    const where = durable ?? out.url;
    if (!where) throw new Error("The clip was made but couldn't be stored — check the storage settings, then render it again.");
    return where;
  };
  try {
    if (scenes.length > 1) {
      // Storyboard: render scene by scene, recording progress as it happens so
      // a mid-board failure keeps the completed clips.
      // ⚠ `firstDurable` is tracked separately from `scenes[0].outputUrl`. A
      // scene falls back to the raw provider URL so it still PLAYS when the
      // persist failed, but `storedUrl` means "we hold the bytes" — writing the
      // fallback into it claims a durability we don't have, and the UI reads
      // that field to decide whether to warn about provider-URL expiry.
      let firstDurable: string | null = null;
      for (let i = 0; i < scenes.length; i++) {
        // A retry after a mid-board failure keeps the clips it already paid for
        // and renders only what is left (audit VID-03). Editing a scene resets
        // it, so a changed scene is rendered again.
        const kept = scenes[i].outputUrl;
        if (scenes[i].status === "done" && kept) {
          // A stored clip is an app-relative URL; a provider's is absolute.
          if (i === 0) firstDurable = kept.startsWith("/") ? kept : null;
          continue;
        }
        // Cancelled (VID-09) — stop before paying for the next scene.
        const still = await db.videoRender.count({ where: { id: render.id, status: "rendering" } });
        if (!still) return false;
        // Live status (E-VID-07): this scene is the one being paid for now. A
        // board stopped here shows it "interrupted", and Retry renders it again.
        scenes[i] = { ...scenes[i], status: "rendering", outputUrl: null };
        await db.videoRender.updateMany({ where: { id: render.id, status: "rendering" }, data: { scenes: JSON.stringify(scenes) } });
        const out = await provider.render({
          prompt: scenes[i].prompt,
          seconds: scenes[i].seconds,
          aspect: render.aspect as "9:16" | "16:9" | "1:1",
          workspaceId,
          ...(provider.name === "mock" ? {} : await picturesFor(scenes[i], i + 1)),
        });
        // Every paid scene is counted, in seconds, for the month's meter (E-VID-06).
        await meterVideoScene({ workspaceId, provider: out.provider, model: VIDEO_MODEL, seconds: out.seconds ?? scenes[i].seconds });
        const durable = await persistRenderOutput(out, workspaceId);
        if (i === 0) firstDurable = durable;
        scenes[i] = { ...scenes[i], outputUrl: keepable(out, durable), status: "done", ref: out.ref ?? null, extended: false, extendError: null };
        await db.videoRender.update({ where: { id: render.id }, data: { scenes: JSON.stringify(scenes) } });
        await opts.onScene?.(scenes.filter((x) => x.status === "done" && x.outputUrl).length, scenes.length);
      }
      // Conditional: a board cancelled during its last scene stays cancelled.
      const finished = await db.videoRender.updateMany({
        where: { id: render.id, status: "rendering" },
        data: {
          status: "done",
          provider: provider.name,
          outputUrl: scenes[0].outputUrl,
          storedUrl: firstDurable,
          srt: scenesToSrt(scenes),
        },
      });
      if (!finished.count) return false;
    } else {
      // The one scene says where it is too (2026-11-24): until then its card read "not rendered yet" on a done board.
      if (scenes.length === 1) {
        scenes[0] = { ...scenes[0], status: "rendering", outputUrl: null };
        await db.videoRender.updateMany({ where: { id: render.id, status: "rendering" }, data: { scenes: JSON.stringify(scenes) } });
      }
      const out = await provider.render({
        prompt: render.prompt,
        seconds: render.seconds,
        aspect: render.aspect as "9:16" | "16:9" | "1:1",
        workspaceId,
        ...(provider.name === "mock" ? {} : await picturesFor(scenes[0], 1)),
      });
      await meterVideoScene({ workspaceId, provider: out.provider, model: VIDEO_MODEL, seconds: out.seconds ?? render.seconds });
      const durable = await persistRenderOutput(out, workspaceId);
      const playable = keepable(out, durable);
      if (scenes.length === 1) scenes[0] = { ...scenes[0], status: "done", outputUrl: durable ?? playable, ref: out.ref ?? null, extended: false, extendError: null };
      const finished = await db.videoRender.updateMany({
        where: { id: render.id, status: "rendering" },
        data: {
          status: "done",
          // The provider's link when there is one (expires); the stored copy when the clip came back inline.
          outputUrl: out.url || playable,
          storedUrl: durable,
          provider: out.provider,
          seconds: out.seconds,
          srt: scenes.length ? scenesToSrt(scenes) : null,
          ...(scenes.length === 1 ? { scenes: JSON.stringify(scenes) } : {}),
        },
      });
      if (!finished.count) return false;
    }
    await writeAudit({
      workspaceId,
      action: "video.rendered",
      entityType: "video_render",
      entityId: render.id,
      meta: { provider: provider.name, scenes: Math.max(1, scenes.length) },
    });
    // A multi-scene board's deliverable is the stitched file, so assemble it
    // straight away. Best-effort by design — the render is already a success.
    if (scenes.length > 1) {
      await assembleRenderCore(workspaceId, render.id).catch(() => false);
    }
    return true;
  } catch (e) {
    const message = e instanceof Error ? e.message.slice(0, 500) : "render failed";
    // A cancel already said why; don't overwrite it or raise a task for it.
    const failed = await db.videoRender.updateMany({
      where: { id: render.id, status: "rendering" },
      data: { status: "failed", error: message },
    });
    if (!failed.count) return false;
    await writeAudit({
      workspaceId,
      action: "video.render_failed",
      entityType: "video_render",
      entityId: render.id,
      meta: { provider: provider.name },
    });
    // Someone should look before a retry loop burns budget.
    await autoTaskForRenderFailure(workspaceId, { id: render.id, title: render.title, error: message });
    return false;
  }
}

/**
 * Stitch a finished storyboard's clips into one file (ffmpeg). Runs after a
 * successful multi-scene render and on demand from the storyboard page.
 *
 * Never throws and never touches `status`: a render whose assembly fails is
 * still a successful render with playable per-scene clips. The reason is
 * recorded on `assemblyError` so the UI can be specific about it.
 */
/**
 * A render left in "rendering" by a process that died mid-board (a redeploy)
 * would sit there for good. After an hour — far past a real board — mark it
 * failed rather than queued: a person retries it, and the retry keeps every
 * scene that finished, so nothing is paid for twice.
 */
export async function releaseStaleRenderClaims(workspaceId: string): Promise<number> {
  const r = await db.videoRender.updateMany({
    where: { workspaceId, status: "rendering", updatedAt: { lt: new Date(Date.now() - 60 * 60_000) } },
    data: { status: "failed", error: "Interrupted mid-render (the server most likely restarted). Retry renders only the scenes that didn't finish." },
  });
  return r.count;
}

export async function assembleRenderCore(workspaceId: string, renderId: string): Promise<boolean> {
  const render = await db.videoRender.findFirst({ where: { id: renderId, workspaceId } });
  if (!render || render.status !== "done") return false;
  const scenes = parseScenes(render.scenes);
  if (scenes.filter((s) => s.outputUrl).length < 2) return false;
  // The mock's clips are one public sample film, minutes long: stitching three
  // copies cost a ~150 MB download each and minutes of ffmpeg per mock board,
  // for a file nobody can use (E-VID-07). A real render assembles itself.
  if (render.provider === "mock") {
    await db.videoRender.update({ where: { id: render.id }, data: { assemblyStatus: "skipped", assemblyError: null } });
    return false;
  }

  await db.videoRender.update({
    where: { id: render.id },
    data: { assemblyStatus: "assembling", assemblyError: null },
  });
  try {
    const { assembleScenes } = await import("@/lib/video/assemble");
    // E-VID-08: captions drawn into the picture when the render asks for it.
    const out = await assembleScenes(scenes, render.aspect, render.voiceoverUrl, workspaceId, { burnSrt: render.burnCaptions ? render.srt : null });
    await db.videoRender.update({
      where: { id: render.id },
      // A burn that failed leaves the cut without captions; its reason rides in assemblyError beside a done status.
      data: { assembledUrl: out.url, assemblyStatus: "done", assemblyError: typeof out.burned === "string" ? out.burned : null, captionsBurned: out.burned === true },
    });
    await writeAudit({
      workspaceId,
      action: "video.assembled",
      entityType: "video_render",
      entityId: render.id,
      meta: { clips: out.clips, bytes: out.bytes, withVoiceover: out.withVoiceover, captionsBurned: out.burned === true },
    });
    return true;
  } catch (e) {
    const { AssemblyUnavailable } = await import("@/lib/video/assemble");
    const unavailable = e instanceof AssemblyUnavailable;
    await db.videoRender.update({
      where: { id: render.id },
      data: {
        assemblyStatus: unavailable ? "unavailable" : "failed",
        assemblyError: e instanceof Error ? e.message.slice(0, 500) : "assembly failed",
      },
    });
    return false;
  }
}

// ---- The scheduler cycle ------------------------------------------------------

/** Impressions over 28 days before a post's average position means anything. */
const REFRESH_MIN_IMPRESSIONS = 100;

/**
 * Unattended generations since midnight in the workspace's posting timezone
 * (ENG-08). A person's own Generate / Draft now carries their actorId and
 * doesn't spend the engine's allowance; the server's UTC midnight was the
 * wrong day for every workspace west of London.
 */
export async function generationsToday(workspaceId: string): Promise<number> {
  const { zonedParts, zonedTimeToUtc } = await import("@/lib/social/slots");
  const tz = await getPostingTimeZone(workspaceId);
  const z = zonedParts(new Date(), tz);
  const dayStart = zonedTimeToUtc(z.year, z.month, z.day, 0, 0, tz);
  return db.auditLog.count({
    where: { workspaceId, actorId: null, action: { in: GENERATION_ACTIONS }, createdAt: { gte: dayStart } },
  });
}

export type CycleReport = {
  workspaceId: string;
  skipped?: "paused" | "busy";
  /** Today's unattended AI allowance is spent: generating steps were skipped,
   *  publishing, queueing and advancing still ran (ENG-08). */
  budgetReached?: boolean;
  /** A paying member's workspace has no AI key of its own (lib/own-key.ts): the
   *  generating steps were skipped, publishing, queueing and advancing still ran. */
  needsKey?: boolean;
  /** Steps that threw this cycle — the rest still ran (ENG-21). */
  failedSteps?: Array<{ step: string; message: string }>;
  ideasCreated: number;
  drafted: number;
  variantPosts: number;
  postsGenerated: number;
  imagesGenerated: number;
  seoOptimized: number;
  /** Full autonomy only: drafts moved past review because their gates passed. */
  autoAdvanced: number;
  /** Full autonomy only: pending AI images approved after a real vision look. */
  imagesAutoApproved: number;
  /** Full autonomy only: citations verified against a live-searched source. */
  citationsAutoVerified: number;
  /** Full autonomy only: mechanical Optimize findings applied to the body. */
  findingsAutoApplied: number;
  /** Full autonomy only: social drafts given a slot with nobody clicking. */
  autoQueued: number;
  published: number;
  videosPackaged: number;
  videosRendered: number;
  /** Competitor channels re-read from YouTube this cycle (E-IDE-09). */
  intelRefreshed?: number;
};

/**
 * One cycle for one workspace — under a PER-WORKSPACE lock shared by every
 * entry point: the 30-minute sweep, "Run cycle now" and the assistant's
 * run_autopilot_now. They used to run side by side, drafting one approved
 * idea twice and racing publishCore. A second caller while a cycle runs gets
 * `skipped: "busy"` and does nothing.
 */
export async function runAutopilotCycle(workspaceId: string): Promise<CycleReport> {
  const { withLock } = await import("@/lib/lock");
  const out = await withLock(`autopilot-cycle:${workspaceId}`, () => runAutopilotCycleUnlocked(workspaceId), { ttlMs: 10 * 60_000 });
  if (out.ran) {
    // The check-in (E-ENG-03): every cycle that ran, idle and paused ones too.
    const r = out.result;
    const { recordHeartbeat } = await import("@/lib/engine-heartbeat");
    await recordHeartbeat(workspaceId, {
      ...(r.skipped === "paused" ? { skipped: "paused" as const } : {}),
      ...(r.budgetReached ? { budgetReached: true } : {}),
      ...(r.needsKey ? { needsKey: true } : {}),
      activity: r.ideasCreated + r.drafted + r.variantPosts + r.postsGenerated + r.imagesGenerated + r.seoOptimized
        + r.autoAdvanced + r.autoQueued + r.published + r.videosPackaged + r.videosRendered,
      failed: r.failedSteps?.length ?? 0,
    }).catch(() => undefined);
    // …and a row for the week's timeline on Automation (E-ENG-04).
    const { recordCycle } = await import("@/lib/engine-timeline");
    await recordCycle(workspaceId, r).catch(() => undefined);
    return r;
  }
  return { ...emptyReport(workspaceId), skipped: "busy" };
}

function emptyReport(workspaceId: string): CycleReport {
  return {
    workspaceId,
    ideasCreated: 0,
    drafted: 0,
    variantPosts: 0,
    postsGenerated: 0,
    imagesGenerated: 0,
    seoOptimized: 0,
    autoAdvanced: 0,
    imagesAutoApproved: 0,
    citationsAutoVerified: 0,
    findingsAutoApplied: 0,
    autoQueued: 0,
    published: 0,
    videosPackaged: 0,
    videosRendered: 0,
  };
}

// ── Failed steps, kept where people look (ENG-21) ───────────────────────────
// One row per workspace: each step that threw, how many cycles in a row, and
// the last message. A step that runs clean drops out. Read by Automation and
// by the Inbox, which raises a step failing two cycles running.

export type CycleStatus = { at: string; steps: Record<string, { failures: number; message: string; since: string }> };
const CYCLE_STATUS_KEY = "autopilot:cycle_status";

export async function readCycleStatus(workspaceId: string): Promise<CycleStatus | null> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: CYCLE_STATUS_KEY } } });
  if (!row) return null;
  try {
    return JSON.parse(row.value) as CycleStatus;
  } catch {
    return null;
  }
}

async function recordCycleStatus(workspaceId: string, failed: Array<{ step: string; message: string }>): Promise<void> {
  const prev = await readCycleStatus(workspaceId);
  if (!failed.length && !prev) return;
  const at = new Date().toISOString();
  const steps: CycleStatus["steps"] = {};
  for (const f of failed) {
    const before = prev?.steps[f.step];
    steps[f.step] = { failures: (before?.failures ?? 0) + 1, message: f.message, since: before?.since ?? at };
  }
  const { setWorkspaceSetting } = await import("@/lib/settings");
  await setWorkspaceSetting(workspaceId, CYCLE_STATUS_KEY, failed.length ? JSON.stringify({ at, steps }) : "");
}

async function runAutopilotCycleUnlocked(workspaceId: string): Promise<CycleReport> {
  const report: CycleReport = {
    workspaceId,
    ideasCreated: 0,
    drafted: 0,
    variantPosts: 0,
    postsGenerated: 0,
    imagesGenerated: 0,
    seoOptimized: 0,
    autoAdvanced: 0,
    imagesAutoApproved: 0,
    citationsAutoVerified: 0,
    findingsAutoApplied: 0,
    autoQueued: 0,
    published: 0,
    videosPackaged: 0,
    videosRendered: 0,
  };

  if (await isGloballyPaused(workspaceId)) {
    report.skipped = "paused";
    return report;
  }
  const modes = await getModes(workspaceId);
  const unattended = (fn: keyof typeof modes) => modes[fn] === "assisted" || modes[fn] === "auto";

  // ⚠ The budget gates GENERATING only (ENG-08). It used to return here, so
  // twenty generations — a person's included — stopped publishing, advancing
  // and queueing for the rest of the day and a workspace could miss its
  // publish day.
  const overBudget = (await generationsToday(workspaceId)) >= DAILY_AI_BUDGET;
  if (overBudget) report.budgetReached = true;
  const { ownKeyMissing } = await import("@/lib/own-key");
  const noKey = await ownKeyMissing(workspaceId);
  if (noKey) report.needsKey = true;
  const generating = (fn: keyof typeof modes) => unattended(fn) && !overBudget && !noKey;

  // Each step on its own (ENG-21): one throw in ideation used to abort the
  // cycle, so publishing and queueing were skipped every 30 minutes and only
  // the server log knew.
  const failedSteps: Array<{ step: string; message: string }> = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (e) {
      const message = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      failedSteps.push({ step: name, message });
      console.error(`[autopilot] ${name} failed for ${workspaceId}:`, message);
    }
  };

  // 1. Ideation: top up the emptiest Topic × format cells (lib/ideation.ts).
  // "Low" is per Topic and per format — fewer than two open ideas for THIS
  // Topic — so a quiet Topic gets attention instead of being starved by a
  // busy one. Bounded to two cells a sweep; the 30-minute cadence does the
  // rest. A workspace with no Topics falls back to the old workspace-wide
  // run (untagged) when its whole pool is below three.
  await step("ideation", async () => {
    if (generating("ideation")) {
      const { runIdeation } = await import("@/lib/ideation");
      const openAll = await db.blogIdea.count({ where: { workspaceId, status: { in: ["discovered", "approved"] } } });
      const hasTopics = (await db.topic.count({ where: { workspaceId, status: "active" } })) > 0;
      if (hasTopics || openAll < 3) {
        const run = await runIdeation(workspaceId, { formats: ["article"], maxCells: 2, floor: 2 });
        report.ideasCreated += run.created;
      }

      // Wave C′ refresh loop: published posts ranking past position 10 become
      // refresh ideas (once per post; protected posts excluded). The position is
      // the last 28 days weighted by impressions, with a floor — one day's
      // reading on a post nobody sees used to be enough, and only 20 arbitrary
      // posts were ever looked at. At most three new refresh ideas a cycle.
      // Articles published by hand count too (a live link, no WordPress): their
      // refresh goes out the way they did (lib/idea-drafting.ts).
      const since = new Date(Date.now() - 28 * 86_400_000);
      const published = await db.blogPost.findMany({
        where: { workspaceId, status: "published", protectedFromRewrite: false, OR: [{ wpPostId: { not: null } }, { publishedUrl: { not: null } }] },
        select: {
          id: true, title: true, focusKeyword: true,
          snapshots: { where: { capturedAt: { gte: since }, position: { not: null } }, select: { position: true, impressions: true } },
        },
      });
      const { createRefreshIdea, decayingPosts, decayAngle } = await import("@/lib/content-decay");
      let refreshIdeas = 0;
      for (const p of published) {
        if (refreshIdeas >= 3) break;
        const seen = p.snapshots.reduce((n, s) => n + (s.impressions ?? 0), 0);
        if (seen < REFRESH_MIN_IMPRESSIONS) continue;
        const pos = p.snapshots.reduce((n, s) => n + (s.position ?? 0) * (s.impressions ?? 0), 0) / seen;
        if (pos <= 10) continue;
        const made = await createRefreshIdea(
          workspaceId,
          { postId: p.id, title: p.title, focusKeyword: p.focusKeyword },
          `Ranking at position ${pos.toFixed(1)} over the last 28 days (${seen} impressions) — update and expand to recover.`,
        );
        if (!made) continue;
        refreshIdeas++;
        report.ideasCreated++;
      }
      // Content decay (E-MEA-15): clicks down 30%+ on the 28 days before, the
      // two windows' numbers as the angle — inside the same three a cycle.
      for (const d of refreshIdeas < 3 ? await decayingPosts(workspaceId) : []) {
        if (refreshIdeas >= 3) break;
        if (!d.refreshable || d.refreshIdea) continue;
        if (!(await createRefreshIdea(workspaceId, d, decayAngle(d)))) continue;
        refreshIdeas++;
        report.ideasCreated++;
      }
    }
  });

  // 2. Drafting: draft approved ideas, park at the draft_review checkpoint.
  // `autopilot:weekly_articles` caps how many articles the autopilot drafts in
  // any rolling 7 days — the owner's "N articles a week" dial. Unset = the old
  // behavior (bounded only by the approved-ideas pool and the daily budget).
  await step("drafting", async () => {
    if (generating("blog_drafting")) {
      // Highest priority first, then the longest-waiting (DRAFT_ORDER, E-IDE-08),
      // skipping the ones that are a change on the live site (retire / merge, or
      // a refresh with nothing here to revise) — those wait for a person and
      // must not starve the queue behind them. Two a cycle, under the weekly dial.
      // The selector is shared with the "Next sweep will…" preview (E-ENG-05).
      const { draftIdeaCore } = await import("@/lib/idea-drafting");
      const { ideasToDraft } = await import("@/lib/sweep-plan");
      const approved = (await ideasToDraft(workspaceId)).ideas;
      const failedDrafts: string[] = [];
      for (const idea of approved) {
        // Claim, write, and park at review with images and SEO meta — the same
        // core the human "Draft this" buttons use (lib/idea-drafting.ts). A
        // refused draft (mock fallback / provider down) puts the idea back.
        const r = await draftIdeaCore(workspaceId, idea.id, { from: ["approved"], finish: "inline" });
        if (r.ok) {
          report.drafted++;
          report.imagesGenerated += r.finished?.imagesGenerated ?? 0;
          report.seoOptimized += r.finished?.seoOptimized ?? 0;
        } else if (r.reason === "error") {
          failedDrafts.push(`"${idea.title}": ${r.message}`);
        }
      }
      // The idea went back on the board; the step is still reported as failed.
      if (failedDrafts.length) throw new Error(failedDrafts.join(" · "));
    }
  });

  // 3. Social — the idea stage a social post never had ("Topics as the
  // spine", phase 4, 2026-09-21). Three steps, in the order articles take:
  //   a. ideation   — a published article's social angles become social
  //                   IDEAS (one per angle; replaces the per-network
  //                   SocialVariant rows the engine used to write), and the
  //                   emptiest Topic × social cells are topped up;
  //   b. the gate   — `ideas:social_gate` auto approves the engine's own
  //                   discovered ideas in the same sweep (the default, so the
  //                   feed's volume and cadence do not change); human leaves
  //                   them on the board;
  //   c. drafting   — one approved idea per sweep becomes a post in the
  //                   queue, written exactly as autogen wrote it, up to the
  //                   same weekly quota.
  // `social:source = rotation` is the rollback to the pre-spine generator.
  // 2½. RSS feeds (Socialmonials parity, phase 4): new items become social
  // ideas (they wait for a person) or drafts, per feed. Not AI and not a mode
  // — a feed is a subscription someone made — but inside the cycle, so the
  // global pause and the sweep lock still hold. At most hourly per feed.
  await step("rss", async () => {
    const { pollDueFeeds } = await import("@/lib/social/rss");
    report.ideasCreated += await pollDueFeeds(workspaceId);
  });

  // 2¾. Intel (E-IDE-09): competitor channels unread for a week are re-read —
  // subscribers, views, the latest uploads, outlier scores — a few per cycle,
  // so the numbers Research shows don't quietly age. Not AI, no mode: it reads
  // public figures, and only with a real YouTube key (never the mock).
  await step("intel", async () => {
    const [{ youtubeConfigured, youtubeFor }, { intelToRefresh }, { indexIntelChannel }] = await Promise.all([
      import("@/lib/youtube"), import("@/lib/sweep-plan"), import("@/lib/intel-index"),
    ]);
    if (!(await youtubeConfigured(workspaceId))) return;
    for (const ch of await intelToRefresh(workspaceId)) {
      const source = await youtubeFor(workspaceId).findChannel(ch.youtubeId).catch(() => null);
      if (!source) continue;
      await indexIntelChannel(workspaceId, source);
      report.intelRefreshed = (report.intelRefreshed ?? 0) + 1;
    }
  });

  await step("social", async () => {
    if (generating("social")) {
      const { socialGate, socialSource } = await import("@/lib/social/gate");
      const { getSetting } = await import("@/lib/settings");
      const source = await socialSource(workspaceId);
      const autogenOn = (await getSetting("social:autogen", workspaceId).catch(() => "")) === "true";

      if (source === "rotation") {
        // The old two steps, untouched: per-network variants on publish, and a
        // Topic picked by rotation written straight into the queue.
        const bare = await db.blogPost.findMany({
          where: { workspaceId, status: "published", variants: { none: {} } },
          select: { id: true },
          take: 2,
        });
        for (const p of bare) {
          const n = await generateVariantsCore(workspaceId, p.id);
          if (n > 0) report.variantPosts++;
        }
        const { generateSocialPostForWorkspace } = await import("@/lib/social/autogen");
        try {
          if (await generateSocialPostForWorkspace(workspaceId)) report.postsGenerated++;
        } catch (e) {
          console.error(`[social-autogen] failed for ${workspaceId}:`, e instanceof Error ? e.message : e);
        }
      } else {
        const { socialIdeasFromArticle } = await import("@/lib/social/ideation");
        // a. Ideas from articles published since the spine arrived that have
        //    none yet — two a sweep. Older articles keep their variants.
        const { articlesToAsk } = await import("@/lib/idea-tries-run");
        const bare = (await articlesToAsk(workspaceId, await db.blogPost.findMany({
          where: { workspaceId, status: "published", socialIdeas: { none: {} }, publishedAt: { gte: new Date("2026-09-21T00:00:00Z") } },
          select: { id: true },
          orderBy: { publishedAt: "desc" },
          take: 100,
        }))).slice(0, 2);
        for (const p of bare) {
          try {
            const n = await socialIdeasFromArticle(workspaceId, p.id);
            if (n > 0) report.variantPosts++;
          } catch (e) {
            console.error(`[social-ideation] article ${p.id} failed for ${workspaceId}:`, e instanceof Error ? e.message : e);
          }
        }
        //    Per-Topic social ideation, only where drafting will consume it.
        if (autogenOn && unattended("ideation")) {
          const { runIdeation } = await import("@/lib/ideation");
          const run = await runIdeation(workspaceId, { formats: ["social"], maxCells: 2, floor: 2 });
          report.ideasCreated += run.created;
        }
        // b. The gate: the engine's own ideas approve themselves under `auto`.
        //    Ideas a person added (manual, research) always wait for that person.
        if ((await socialGate(workspaceId)) === "auto") {
          await db.socialIdea.updateMany({
            where: { workspaceId, status: "discovered", source: { in: ["discovered", "article"] } },
            data: { status: "approved", approvedAt: new Date() },
          });
        }
        // c. Drafting: one approved idea → one post in the queue.
        const { draftSocialIdeasForWorkspace } = await import("@/lib/social/drafting");
        try {
          if (await draftSocialIdeasForWorkspace(workspaceId)) report.postsGenerated++;
        } catch (e) {
          console.error(`[social-drafting] failed for ${workspaceId}:`, e instanceof Error ? e.message : e);
        }
      }
    }
  });

  // 3¾. FULL AUTONOMY ONLY — the links that had no automatic step, and so kept
  // a workspace that looked fully configured from ever running itself.
  //
  // ⚠ None of this lowers a bar. Auto-review (owner's ask 2026-08-25) presses
  // the REVIEW buttons a human would: it fills missing SEO, renders missing
  // images, has a vision model actually look at pending renders before
  // approving them, and sources flagged claims from live search — verifying a
  // citation only when a source genuinely supports it. Advancing then runs the
  // SAME `requiredChecksPass` a human advancing the post has to clear, so what
  // auto-review could not satisfy honestly (an unsourceable claim, an image
  // that keeps failing inspection) still stops the article — and notifies.
  // Queueing still refuses anything held for approval.
  await step("full autonomy", async () => {
    if (await isFullyAutonomous(workspaceId)) {
      // Blog: try to SATISFY the gates, then advance what passes.
      // ⚠ Least recently reviewed first (audit ART-08). By updatedAt alone, three
      // articles auto-review couldn't clear — and so didn't touch — stayed the
      // oldest and took the three places every cycle; a fourth never got a look.
      const atReview = await db.blogPost.findMany({
        where: { workspaceId, status: "draft_review" },
        orderBy: [{ autoReviewedAt: { sort: "asc", nulls: "first" } }, { updatedAt: "asc" }],
        take: 3,
      });
      for (const post of atReview) {
        // Over budget, or no AI key: no new search, vision or rewrites — but an
        // article whose gates already pass still advances below.
        if (!overBudget && !noKey) {
          try {
            const { autoReviewCore } = await import("@/lib/blog-autoreview");
            const reviewed = await autoReviewCore(workspaceId, post.id);
            report.imagesAutoApproved += reviewed.imagesApproved;
            report.citationsAutoVerified += reviewed.citationsVerified;
            report.findingsAutoApplied += reviewed.findingsApplied;
            if (reviewed.seoFilled) report.seoOptimized++;
          } catch (e) {
            console.error(`[auto-review] failed for ${post.id}:`, e instanceof Error ? e.message : e);
          }
        }
        await db.blogPost.updateMany({ where: { id: post.id, workspaceId }, data: { autoReviewedAt: new Date() } });
        // Re-read: auto-review may have edited the body and meta.
        const fresh = await db.blogPost.findFirst({ where: { id: post.id, workspaceId } });
        if (!fresh) continue;
        const unverified = await db.blogCitation.count({ where: { postId: post.id, verified: false } });
        const [assets, editorial] = await Promise.all([
          loadAssetGate(workspaceId, post.id),
          loadEditorialContext(workspaceId, fresh),
        ]);
        // gatesSatisfied, not requiredChecksPass: an admin's "Advance anyway"
        // override (lib/blog-gates.ts) counts as passing here too.
        if (!gatesSatisfied(fresh, runBlogChecks(fresh, unverified, assets, editorial))) continue;
        await db.blogPost.update({ where: { id: post.id }, data: { status: "final_approval" } });
        await writeAudit({
          workspaceId, action: "blog.auto_advanced", entityType: "blog_post", entityId: post.id,
          meta: { from: "draft_review", to: "final_approval", via: "full autonomy" },
        });
        report.autoAdvanced++;
      }

      // Social: give unscheduled drafts a slot. Approval-held posts are skipped —
      // `require_approval` still means what it says, even here.
      // ⚠ The selector keeps approval as OR [null, "approved"], never `notIn` —
      // the first cut of this query used notIn and queued zero ordinary posts.
      const { getQueue, claimFree } = await import("@/lib/social/slots");
      const { queueableDrafts, QUEUES_PER_SWEEP } = await import("@/lib/sweep-plan");
      const drafts = await queueableDrafts(workspaceId);
      if (drafts.length) {
        const { free } = await getQueue(workspaceId, { limit: 2000 });
        let remaining = free;
        const [{ nearFor }, beside] = await Promise.all([import("@/lib/social/next-door"), import("@/lib/social/next-door-data").then((m) => m.postsNextDoor(workspaceId))]);
        const { scheduleRefusal } = await import("@/lib/social/validate");
        for (const d of drafts) {
          // A draft its networks would certainly reject waits instead of taking
          // a slot to fail in (SOC-14) — often an auto-image still on its way.
          if (await scheduleRefusal(d.id)) continue;
          // Reserved, so a person queueing at the same moment can't take it too.
          const slot = await claimFree(workspaceId, remaining, d.category, nearFor(beside, d.targets.map((t) => t.accountId)));
          if (!slot) break; // calendar full — the rest wait for a slot, not a person
          await db.socialPost.update({ where: { id: d.id }, data: { scheduledAt: slot.at, status: "scheduled", timeChosen: false } });
          remaining = remaining.filter((f) => f.at.getTime() !== slot.at.getTime());
          report.autoQueued++;
          if (report.autoQueued >= QUEUES_PER_SWEEP) break; // ten a cycle, as before
        }
        if (report.autoQueued) {
          await writeAudit({
            workspaceId, action: "social.auto_queued", entityType: "social_post",
            meta: { count: report.autoQueued, via: "full autonomy" },
          });
        }
      }
    }
  });

  // 4. Publishing. Auto mode: any gate-passing final_approval post whose
  // scheduledAt is unset or due. Assisted mode: ONLY due scheduled posts —
  // an admin setting the time was the human approval. Manual: nothing.
  await step("publishing", async () => {
    if (modes.publishing === "auto" || modes.publishing === "assisted") {
      await releaseStalePublishClaims(workspaceId);
      // `autopilot:publish_day` (Date#getDay 0–6, unset = any day) — the owner's
      // "articles go out on Wednesdays" dial. On every other day auto mode
      // behaves like assisted: a time a human set on a post is still honoured,
      // but gate-passing unscheduled posts wait at final_approval for the day.
      // The weekday is read in the workspace's posting timezone, never the
      // server's — Railway runs in UTC and "Wednesday" means the owner's.
      // Only articles not live yet — or a refresh, whose publish updates its own
      // post in place (publishCore). A draft handoff (wpPostId set, no refresh)
      // is never picked up again, nor is a refresh of an article published by
      // hand (no wpPostId): that one goes out by hand, where it went before.
      // ⚠ No site, nothing to publish to — and nothing to report every cycle
      // (CF parks its articles here and exports them by hand).
      // The selector is shared with the "Next sweep will…" preview (E-ENG-05).
      const { publishCandidates, PUBLISHES_PER_SWEEP } = await import("@/lib/sweep-plan");
      const { cantOverrideLine } = await import("@/lib/articles-view");
      const { readArticleNow } = await import("@/lib/article-brand-read");
      const { candidates } = await publishCandidates(workspaceId, modes.publishing);
      // ⚠ The checks run BEFORE the two are picked (audit ART-08). publishCore
      // re-checks and quietly refuses an article that no longer passes, so with
      // `take: 2` the two oldest such articles were retried forever while every
      // article behind them waited and /publish said "next cycle". A held one is
      // skipped and named (Inbox, /publish), with a notice once a day.
      const ready: typeof candidates = [];
      for (const p of candidates) {
        if (ready.length >= PUBLISHES_PER_SWEEP) break;
        await readArticleNow(workspaceId, p.id);
        const hold = await publishHold(workspaceId, p.id);
        if (!hold) continue;
        if (hold.stops.length === 0) { ready.push(p); continue; }
        const failing = hold.stops.map((c) => c.label);
        const why = hold.overridden ? cantOverrideLine(hold.stops) : `It no longer passes: ${failing.join("; ")}. Fix it, or send it back to review.`;
        const since = new Date(Date.now() - 24 * 3_600_000);
        const told = await db.auditLog.findFirst({ where: { workspaceId, action: "blog.publish_held", entityId: p.id, createdAt: { gte: since } }, select: { id: true } });
        if (told) continue;
        await writeAudit({ workspaceId, action: "blog.publish_held", entityType: "blog_post", entityId: p.id, meta: { failing } });
        await notify({
          workspaceId,
          kind: "publish_failed",
          title: `"${p.title}" is at final approval but won't publish`,
          body: why.slice(0, 400),
          path: `/blog/${p.id}?open=review`,
          entityType: "blog_post",
          entityId: p.id,
        });
        await tellArticleFailed(workspaceId, p.id, why);
      }
      for (const p of ready) {
        try {
          if (await publishCore(workspaceId, p.id)) report.published++;
        } catch (e) {
          // WP outage or rejection — leave the post at final_approval for the next
          // cycle, but tell someone. A silent retry loop is how a broken
          // integration goes unnoticed for a week.
          await notify({
            workspaceId,
            kind: "publish_failed",
            title: `Publishing "${p.title}" failed`,
            body: e instanceof Error ? e.message.slice(0, 400) : "WordPress rejected the request.",
            path: `/blog/${p.id}`,
            entityType: "blog_post",
            entityId: p.id,
          });
        }
      }
    }
  });

  // 5. Video packaging: turn published posts without a package into queued renders.
  await step("video packaging", async () => {
    if (generating("video_packaging")) {
      // ⚠ VID-12: it took five posts in no order and stopped at the first
      // without a render — so one post that never packages blocked every cycle
      // and newer posts never got a turn. Now: posts with no render at all,
      // newest first; a failure moves on to the next (three tries a cycle).
      const packaged = await db.videoRender.findMany({
        where: { workspaceId, blogPostId: { not: null } },
        select: { blogPostId: true },
        distinct: ["blogPostId"],
      });
      const unpackaged = await db.blogPost.findMany({
        where: { workspaceId, status: "published", id: { notIn: packaged.map((r) => r.blogPostId!) } },
        orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
        select: { id: true },
        take: 3,
      });
      for (const p of unpackaged) {
        const id = await packageVideoCore(workspaceId, p.id).catch(() => null);
        if (id) {
          report.videosPackaged++;
          break; // one package per cycle
        }
      }
    }
  });

  // 6. Video rendering: process one queued render per cycle (daily cap inside).
  // Any mode: a render stranded mid-board is released to "failed" either way.
  await releaseStaleRenderClaims(workspaceId).catch(() => 0);
  // And auto-tasks the pipeline has moved past are closed (VID-16).
  await import("@/lib/auto-tasks").then((m) => m.closeStaleAutoTasks(workspaceId)).catch(() => 0);
  await step("video rendering", async () => {
    // Boards wait, queued, while a member's workspace has no Google key of its own.
    if (generating("video_rendering") && !(await (await import("@/lib/video")).videoKeyStop(workspaceId))) {
      const queued = await db.videoRender.findFirst({
        where: { workspaceId, status: "queued" },
        orderBy: { createdAt: "asc" },
      });
      // Never past the month's video budget unattended (E-VID-06): the board waits,
      // and the Inbox says why. Render now still can, after showing the total.
      const { monthSpend, scenesToPay } = await import("@/lib/video-spend");
      const spend = queued ? await monthSpend(workspaceId) : null;
      const owed = queued ? scenesToPay(parseScenes(queued.scenes)).reduce((a, s) => a + s.seconds, 0) || queued.seconds : 0;
      const overBudget = spend?.budget != null && spend.seconds + owed > spend.budget;
      if (queued && !overBudget && (await processRenderCore(workspaceId, queued.id))) report.videosRendered++;
    }
  });

  if (failedSteps.length) report.failedSteps = failedSteps;
  await recordCycleStatus(workspaceId, failedSteps).catch(() => undefined);

  const activity =
    report.ideasCreated + report.drafted + report.variantPosts + report.postsGenerated +
    report.imagesGenerated + report.seoOptimized + report.published + report.videosPackaged +
    report.videosRendered;
  if (activity > 0 || failedSteps.length) {
    await writeAudit({
      workspaceId,
      action: "autopilot.cycle",
      entityType: "workspace",
      meta: report as unknown as Record<string, unknown>,
    });
  }
  return report;
}

/** Sweep every workspace; per-workspace failures never sink the sweep. */
export async function runAutopilotSweep(): Promise<void> {
  const workspaces = await db.workspace.findMany({ where: { deletedAt: null }, select: { id: true }, take: 100 });
  for (const ws of workspaces) {
    try {
      await runAutopilotCycle(ws.id);
    } catch (e) {
      console.error(`[autopilot] cycle failed for ${ws.id}:`, e instanceof Error ? e.message : e);
    }
  }
}
