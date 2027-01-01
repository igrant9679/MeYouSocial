import { db } from "@/lib/db";
import { rejectedLine } from "@/lib/reject-reasons";
import { readJson } from "@/lib/db/json";
import { writeAudit, isGloballyPaused } from "@/lib/governance";
import { llm } from "@/lib/llm";
import { motifPromptFor, brandContextBlock } from "@/lib/motifs";
import { stripListMarker } from "@/lib/list-marker";
import { getPostingTimeZone } from "@/lib/social/slots";
import { ideaDateRule } from "@/lib/prompt-date";
import { inventedIn } from "@/lib/draft-claims";
import { keptIdea } from "@/lib/idea-claims";
import { feedMemory } from "@/lib/social/feed-memory-data";
import { aboutUs, ideasRule, keepShare } from "@/lib/social/about-us";
import { shareFor } from "@/lib/social/about-us-data";

/**
 * Social ideation — the idea stage a social post never had.
 *
 * Proposes social IDEAS for one Topic: a hook in one line and why it works.
 * They land on the Ideas board as `discovered`, take the per-format gate
 * (`ideas:social_gate`, lib/social/gate.ts) and are drafted into the queue by
 * social/drafting.ts — the same three steps an article takes. This replaces
 * the Topic-rotation generator that wrote posts straight into the queue with
 * no step a person could steer.
 *
 * Grounding is what autogen's prompt used: the company, the Topic and its
 * phrases, recently published article titles, the motif tone and the brand
 * guardrails — and, since growth part dc, what people are discussing about the
 * Topic right now (lib/idea-listening.ts: Reddit, public social posts, the web),
 * as numbered quotes; each idea keeps the ones it answers as its evidence. The
 * same truthfulness rules apply — the MOCK provider's output is never stored,
 * and the prompt forbids invented specifics.
 */

const MAX_HOOK = 240;

export async function discoverSocialIdeasCore(workspaceId: string, topicId: string, count = 4, actorId?: string | null): Promise<number> {
  if (await isGloballyPaused(workspaceId)) return 0;
  const want = Math.max(1, Math.min(8, Math.round(count)));
  const topic = await db.topic.findFirst({ where: { id: topicId, workspaceId, status: "active" } });
  if (!topic) return 0;

  const [workspace, org, recentPosts, recentIdeas, motifs, guardrails, feed, share] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, defaultModel: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, industry: true, audience: true } }),
    db.blogPost.findMany({ where: { workspaceId, status: "published" }, orderBy: { updatedAt: "desc" }, take: 5, select: { title: true } }),
    db.socialIdea.findMany({ where: { workspaceId, topicId }, orderBy: { createdAt: "desc" }, take: 20, select: { hook: true } }),
    motifPromptFor(workspaceId, {}, "short").catch(() => null),
    brandContextBlock(workspaceId).catch(() => null),
    feedMemory(workspaceId, topicId),
    shareFor(workspaceId),
  ]);
  if (!workspace) return 0;

  // What the team said no to, and why (E-IDE-18).
  const rejectedIdeas = await db.socialIdea.findMany({ where: { workspaceId, status: "rejected" }, select: { hook: true, rejectReason: true }, orderBy: { updatedAt: "desc" }, take: 20 });
  const phrases = readJson<string[]>(topic.keywords, []);
  const facts = [
    `Company: ${workspace.name}`,
    org?.industry ? `Industry: ${org.industry}` : "",
    org?.description ? `What it does: ${org.description}` : "",
    org?.audience ? `Audience: ${org.audience}` : "",
    `Topic: ${topic.name}${topic.description ? ` — ${topic.description}` : ""}${phrases.length ? ` (related phrases: ${phrases.slice(0, 8).join(", ")})` : ""}`,
    recentPosts.length ? `Recently published articles: ${recentPosts.map((p) => p.title).join(" · ")}` : "",
    recentIdeas.length ? `Avoid repeating these existing post ideas: ${recentIdeas.map((i) => i.hook).join(" | ")}` : "",
    rejectedLine(rejectedIdeas.map((i) => ({ title: i.hook, rejectReason: i.rejectReason }))) ?? "",
  ].filter(Boolean);

  // What people are saying about the Topic now — the questions a post can answer.
  const { listenForIdeas, heardBlock, sourcesRule, evidenceFor } = await import("@/lib/idea-listening");
  const heard = await listenForIdeas(workspaceId, [topic.name, ...phrases.slice(0, 3)].join(" "));
  const heardText = await heardBlock(heard.signals);

  const res = await llm.complete({
    purpose: "ideas.discover",
    model: "",
    system:
      "You propose social media post IDEAS for a real company's feed — not finished posts. " +
      'Respond ONLY with a JSON array: [{"hook": string, "angle": string, "sources": number[]}] — no prose, no markdown fences. ' +
      `hook = the post's core in one line, at most ${MAX_HOOK} characters, specific to this company and topic. ` +
      "angle = one sentence on why it would land with the audience. " +
      "⚠ Never invent facts, numbers, statistics, customer names or claims — if a specific isn't in the context, don't use one. " +
      "Each idea must be a different angle on the topic, in the company's voice. " +
      `${share ? ideasRule(want, share.every, share.own) : ""}` +
      `${ideaDateRule(new Date(), await getPostingTimeZone(workspaceId))} ` +
      (await sourcesRule(heard.signals.length > 0)),
    messages: [{
      role: "user",
      content: [
        `Context:\n${facts.join("\n")}`,
        motifs ? `Tone:\n${motifs}` : "",
        guardrails ?? "",
        heardText ?? "",
        feed.block,
        `Propose ${want} post ideas.`,
      ].filter(Boolean).join("\n\n"),
    }],
    maxTokens: 4000,
    timeoutMs: 90_000,
    workspaceId,
    temperature: 0.8,
  });
  // ⚠ Unattended: the mock is fluent. Refuse, audit, store nothing.
  if (res.provider === "mock" || !res.content?.trim()) {
    await writeAudit({ workspaceId, action: "social.ideation_failed", entityType: "workspace", meta: { provider: res.provider, topic: topic.name, reason: "provider unavailable — refused to store mock ideas" } });
    return 0;
  }

  type Raw = { hook?: unknown; angle?: unknown; sources?: unknown };
  let raw: Raw[] = [];
  try {
    const match = res.content.match(/\[[\s\S]*\]/);
    raw = match ? JSON.parse(match[0]) : [];
  } catch {
    raw = [];
  }
  const text = (v: unknown, max: number) => {
    if (typeof v !== "string" || !v.trim()) return null;
    const cleaned = stripListMarker(v).replace(/^["“]|["”]$/g, "").slice(0, max).trim();
    return cleaned || null;
  };
  const given = [await (await import("@/lib/unsourced")).companyFacts(workspaceId), topic.name, topic.description ?? "", guardrails ?? "", heardText ?? ""].join("\n");
  const kept = raw
    .map((r) => ({ hook: text(r.hook, MAX_HOOK), angle: text(r.angle, 300), sources: r.sources }))
    .filter((r): r is { hook: string; angle: string | null; sources: unknown } => Boolean(r.hook && r.hook.length > 8))
    // The prompt forbids an invented figure; until 31 December 2026 nothing checked.
    .flatMap((r) => { const k = keptIdea({ title: r.hook, why: r.angle }, given); return k ? [{ ...r, hook: k.title, angle: k.why }] : []; });
  // Told the share or not, count it: a list that is all about us would fill the line with them.
  const rows = (share ? keepShare(kept, (r) => aboutUs(`${r.hook}\n${r.angle ?? ""}`, share.own), want, share.every) : kept)
    .slice(0, want)
    .map((r) => ({
      workspaceId,
      topicId: topic.id,
      hook: r.hook,
      angle: r.angle,
      status: "discovered",
      source: "discovered",
      // The discussions it answers — only numbers that were listed (Reach).
      evidence: evidenceFor(r.sources, heard.signals),
    }));
  if (rows.length) await db.socialIdea.createMany({ data: rows });
  await writeAudit({
    workspaceId,
    actorId: actorId ?? null,
    action: "social.ideation",
    entityType: "social_idea",
    meta: { topic: topic.name, topicId: topic.id, created: rows.length, provider: res.provider, by: actorId ? "person" : "sweep", listened: heard.signals.length, grounded: rows.filter((r) => r.evidence).length, ...(share && rows.length < Math.min(kept.length, want) ? { leftOutAboutUs: Math.min(kept.length, want) - rows.length } : {}), ...(heard.notes.length ? { notReached: heard.notes.slice(0, 3) } : {}) },
  });
  return rows.length;
}

/**
 * A published article's social angles, as IDEAS — one per angle, not one per
 * network, because per-network wording happens at compose time and the
 * article link is just the post's link. They take the same gate and the same
 * drafting as every other social idea, and the posts land in the queue with
 * the article's Topic, on the Calendar and on Distribute like every other
 * post — instead of in a private list inside the editor (SocialVariant, which
 * this supersedes for the engine; the editor's own button still works).
 */
export async function socialIdeasFromArticle(workspaceId: string, postId: string, count = 3): Promise<number> {
  if (await isGloballyPaused(workspaceId)) return 0;
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId, status: "published" }, select: { id: true, title: true, body: true, topicId: true, publishedUrl: true, metaDescription: true, language: true } });
  if (!post || !post.body) return 0;
  const already = await db.socialIdea.count({ where: { workspaceId, sourceBlogPostId: post.id } });
  if (already > 0) return 0;

  const [workspace, org, motifs, guardrails, feed] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, defaultModel: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, audience: true } }),
    motifPromptFor(workspaceId, {}, "short").catch(() => null),
    brandContextBlock(workspaceId).catch(() => null),
    feedMemory(workspaceId, post.topicId),
  ]);
  if (!workspace) return 0;
  // Without what the article states and nobody has a source for, in what it reads and in what it may say.
  const { backedBody, backedTitle } = await import("@/lib/unsourced");
  const [backed, title] = await Promise.all([backedBody(workspaceId, post), backedTitle(workspaceId, post)]);
  const given = [title, org?.description ?? "", guardrails ?? "", backed].join("\n");
  const summary = backed.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 1500);
  const want = Math.max(1, Math.min(5, Math.round(count)));

  const res = await llm.complete({
    purpose: "article.variants",
    language: post.language,
    model: "",
    system:
      "You propose social post IDEAS that promote one published article — each a different angle on it, not a summary. " +
      'Respond ONLY with a JSON array: [{"hook": string, "angle": string}] — no prose, no markdown fences. ' +
      `hook = the post's core in one line, at most ${MAX_HOOK} characters. angle = one sentence on why it would land. ` +
      "⚠ Never invent statistics, quotes or claims not present in the article. " +
      ideaDateRule(new Date(), await getPostingTimeZone(workspaceId)),
    messages: [{
      role: "user",
      content: [
        `Company: ${workspace.name}${org?.description ? ` — ${org.description.slice(0, 300)}` : ""}${org?.audience ? `\nAudience: ${org.audience}` : ""}`,
        `Article title: "${post.title}"${post.metaDescription ? `\nSummary: ${post.metaDescription}` : ""}`,
        `Article text: ${summary}`,
        motifs ? `Tone:\n${motifs}` : "",
        guardrails ?? "",
        feed.block,
        `Propose ${want} post ideas.`,
      ].filter(Boolean).join("\n\n"),
    }],
    maxTokens: 4000,
    timeoutMs: 90_000,
    workspaceId,
  });
  if (res.provider === "mock" || !res.content?.trim()) {
    await writeAudit({ workspaceId, action: "social.ideation_failed", entityType: "blog_post", entityId: post.id, meta: { provider: res.provider, reason: "provider unavailable — refused to store mock ideas" } });
    return 0;
  }
  type Raw = { hook?: unknown; angle?: unknown };
  let raw: Raw[] = [];
  try {
    const match = res.content.match(/\[[\s\S]*\]/);
    raw = match ? JSON.parse(match[0]) : [];
  } catch {
    raw = [];
  }
  const text = (v: unknown, max: number) => {
    if (typeof v !== "string" || !v.trim()) return null;
    const cleaned = stripListMarker(v).replace(/^["“]|["”]$/g, "").slice(0, max).trim();
    return cleaned || null;
  };
  const rows = raw
    .map((r) => ({ hook: text(r.hook, MAX_HOOK), angle: text(r.angle, 300) }))
    .filter((r): r is { hook: string; angle: string | null } => Boolean(r.hook && r.hook.length > 8))
    .filter((r) => !inventedIn(r.hook, given).length)
    .slice(0, want)
    .map((r) => ({ workspaceId, topicId: post.topicId, hook: r.hook, angle: r.angle && inventedIn(r.angle, given).length ? null : r.angle, status: "discovered", source: "article", sourceBlogPostId: post.id }));
  if (rows.length) await db.socialIdea.createMany({ data: rows });
  await writeAudit({
    workspaceId,
    action: "social.ideation",
    entityType: "blog_post",
    entityId: post.id,
    meta: { fromArticle: post.title, created: rows.length, provider: res.provider },
  });
  return rows.length;
}
