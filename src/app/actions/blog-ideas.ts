"use server";

import { isRejectReason } from "@/lib/reject-reasons";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { rescoreIdeas } from "@/lib/blog-idea-scoring";
import { readMotifWeights, serializeMotifs } from "@/lib/motifs";
import { cleanTitle } from "@/lib/list-marker";
import { reviewReturn } from "@/lib/ideas-review";

/**
 * Blog idea engine (Spark FR-5 port): AI discovery grounded in the org profile,
 * approve/reject curation, draft-from-idea, and auto-draft of approved ideas
 * (capped 2/run like Spark's pipeline). AI ideas carry no invented metrics —
 * angle text explains why the topic works, nothing more.
 */

export async function addBlogIdeaAction(formData: FormData) {
  // cleanTitle also covers the paste-from-a-list case: someone copying a bullet
  // out of a doc lands the same "- " the model used to (A3).
  const title = cleanTitle(String(formData.get("title") ?? ""), 200);
  if (!title) return;
  const { workspace } = await requireRole("EDITOR");
  const rawTopic = String(formData.get("topicId") ?? "").trim();
  const topicId = rawTopic
    ? (await db.topic.findFirst({ where: { id: rawTopic, workspaceId: workspace.id }, select: { id: true } }))?.id ?? null
    : null;
  await db.blogIdea.create({
    data: {
      workspaceId: workspace.id,
      title,
      keyword: String(formData.get("keyword") ?? "").trim() || null,
      topicId,
      source: "manual",
    },
  });
  revalidatePath("/blog");
  revalidatePath("/ideas");
}

/**
 * Articles' "Discover" buttons. One path for every discover button (IDE-03):
 * this used to call the core directly — six untagged ideas a press, no open-idea
 * ceiling, recorded as if the sweep had done it (the 15 Oct pile-up). It is now
 * the Ideas board's action: per Topic, the manual ceiling, the person recorded,
 * and a message saying what happened.
 */
export async function discoverBlogIdeasAction(formData?: FormData) {
  const fd = new FormData();
  const topicId = String(formData?.get("topicId") ?? "").trim();
  if (topicId) fd.set("topicId", topicId);
  fd.set("formats", "article");
  fd.set("back", "/blog");
  const { discoverIdeasAction } = await import("@/app/actions/ideas");
  return discoverIdeasAction(fd);
}

export async function setBlogIdeaStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (!["discovered", "approved", "rejected"].includes(status)) return;
  const { user, workspace } = await requireRole("EDITOR");
  const idea = await db.blogIdea.findFirst({ where: { id, workspaceId: workspace.id }, select: { status: true, title: true } });
  if (!idea) return;
  // Only between the open states: a drafted or merged idea can't be
  // re-approved into a second article (IDE-06).
  // A reason rides a reject (E-IDE-18); any other move clears it.
  const reason = String(formData.get("reason") ?? "");
  const rejectReason = status === "rejected" && isRejectReason(reason) ? reason : null;
  const r = await db.blogIdea.updateMany({ where: { id, workspaceId: workspace.id, status: { in: ["discovered", "approved", "rejected"] } }, data: { status, rejectReason } });
  if (!r.count) return;
  // Approval is the article side's one human gate, so who opened or closed it
  // is recorded — the row social ideas have always written.
  if (idea.status !== status) {
    await writeAudit({
      workspaceId: workspace.id,
      actorId: user.id,
      // Approved → discovered is a "not yet" (E-IDE-25), not a restore.
      action: status === "approved" ? "ideas.approved" : status === "rejected" ? "ideas.rejected" : idea.status === "approved" ? "ideas.snoozed" : "ideas.restored",
      entityType: "blog_idea",
      entityId: id,
      meta: { from: idea.status, title: idea.title },
    });
  }
  revalidatePath("/blog");
  revalidatePath("/ideas");
}

/** FR-5: edit an idea's tags in place from the board. */
export async function updateBlogIdeaAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const idea = await db.blogIdea.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!idea) return;
  const text = (k: string, max: number) => {
    const v = String(formData.get(k) ?? "").trim();
    return v ? v.slice(0, max) : null;
  };
  const tierRaw = parseInt(String(formData.get("tier") ?? ""), 10);
  await db.blogIdea.update({
    where: { id },
    data: {
      title: cleanTitle(String(formData.get("title") ?? ""), 200) || idea.title,
      angle: text("angle", 500),
      keyword: text("keyword", 80),
      audience: text("audience", 120),
      targetPage: text("targetPage", 500),
      seasonalHook: text("seasonalHook", 120),
      tier: Number.isFinite(tierRaw) && tierRaw >= 1 && tierRaw <= 4 ? tierRaw : null,
      motifs: serializeMotifs(readMotifWeights(formData)),
    },
  });
  await rescoreIdeas(workspace.id);
  revalidatePath("/ideas");
  if (formData.get("back") === "edit") redirect(`/ideas/article/${id}?ok=${encodeURIComponent("Tags saved.")}`);
}

/** Recompute every open idea's priority and dedupe note from workspace facts. */
export async function rescoreBlogIdeasAction() {
  const { workspace } = await requireRole("EDITOR");
  const changed = await rescoreIdeas(workspace.id);
  await writeAudit({
    workspaceId: workspace.id,
    action: "ideas.rescored",
    entityType: "blog_idea",
    meta: { changed },
  });
  revalidatePath("/ideas");
  revalidatePath("/blog");
  // Said, not silent (tracker #27). Editing an idea already rescores, so "none changed" is the usual answer.
  const open = await db.blogIdea.count({ where: { workspaceId: workspace.id, status: { in: ["discovered", "approved"] } } });
  redirect(`/ideas?ok=${encodeURIComponent(changed
    ? `Recomputed ${open} open article idea${open === 1 ? "" : "s"} — ${changed} changed priority.`
    : `Recomputed ${open} open article idea${open === 1 ? "" : "s"} — all were already up to date (editing an idea rescores it at once). Video ideas aren't scored this way.`)}`);
}

/**
 * FR-5 merge: fold one idea into another. The loser keeps a pointer rather than
 * being deleted, so the board's history stays honest about what was combined.
 */
export async function mergeBlogIdeasAction(formData: FormData) {
  const sourceId = String(formData.get("sourceId"));
  const targetId = String(formData.get("targetId"));
  const fromPage = formData.get("back") === "edit";
  const refuse = (msg: string) => {
    if (fromPage) redirect(`/ideas/article/${sourceId}?err=${encodeURIComponent(msg)}`);
  };
  if (!sourceId || !targetId || sourceId === targetId) return refuse("Choose the idea to merge this one into.");
  const { workspace } = await requireRole("EDITOR");
  const [source, target] = await Promise.all([
    db.blogIdea.findFirst({ where: { id: sourceId, workspaceId: workspace.id } }),
    db.blogIdea.findFirst({ where: { id: targetId, workspaceId: workspace.id } }),
  ]);
  if (!source || !target || source.status === "drafted" || target.status === "merged") return refuse("That merge isn't possible any more — one of the ideas has moved on.");

  const combinedAngle = [target.angle, source.angle]
    .filter(Boolean)
    .join(" ")
    .slice(0, 500);
  await db.blogIdea.update({
    where: { id: target.id },
    data: {
      angle: combinedAngle || null,
      keyword: target.keyword ?? source.keyword,
      audience: target.audience ?? source.audience,
      targetPage: target.targetPage ?? source.targetPage,
      seasonalHook: target.seasonalHook ?? source.seasonalHook,
      tier: target.tier ?? source.tier,
    },
  });
  await db.blogIdea.update({
    where: { id: source.id },
    data: { status: "merged", mergedIntoId: target.id },
  });
  await rescoreIdeas(workspace.id);
  await writeAudit({
    workspaceId: workspace.id,
    action: "ideas.merged",
    entityType: "blog_idea",
    entityId: target.id,
    meta: { mergedFrom: source.id },
  });
  revalidatePath("/ideas");
  if (fromPage) redirect(`/ideas?ok=${encodeURIComponent(`Merged into “${target.title.slice(0, 80)}”.`)}`);
}

export async function deleteBlogIdeaAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  await db.blogIdea.deleteMany({ where: { id, workspaceId: workspace.id } });
  revalidatePath("/ideas");
  revalidatePath("/blog");
}

/**
 * Draft an idea now — through the same claim and refresh rules as the sweep
 * (lib/idea-drafting.ts). Lands on the article; a site-change idea (retire,
 * merge, a rewrite of a page the app didn't write) explains itself instead.
 *
 * The review screen (/ideas/review) sends its own address as `back`: then the
 * person stays in their queue — the screen names the draft and links to it, or
 * shows why nothing was written. Any other `back` is ignored (lib/ideas-review.ts).
 */
export async function draftFromIdeaAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { user, workspace } = await requireRole("EDITOR");
  const { draftIdeaCore } = await import("@/lib/idea-drafting");
  const r = await draftIdeaCore(workspace.id, id, { from: ["discovered", "approved"], actorId: user.id, finish: "job" });
  revalidatePath("/blog");
  revalidatePath("/ideas");
  const review = reviewReturn(formData.get("back"), r.ok ? "ok" : "err", r.ok ? "Drafted — the article is in Articles." : r.message);
  if (review) redirect(review);
  if (r.ok) redirect(`/blog/${r.postId}`);
  if (r.postId && r.reason === "taken") redirect(`/blog/${r.postId}`);
  redirect(`/ideas?err=${encodeURIComponent(r.message)}`);
}

/** Auto-draft up to 2 approved ideas per run (Spark's pipeline cap). */
export async function autoDraftApprovedAction() {
  const { user, workspace } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) return;
  const { draftIdeaCore, ideaStops, linkRefreshTargets, DRAFT_ORDER } = await import("@/lib/idea-drafting");
  const pool = await linkRefreshTargets(workspace.id, await db.blogIdea.findMany({
    where: { workspaceId: workspace.id, status: "approved" },
    orderBy: DRAFT_ORDER,
    take: 200,
  }));
  const stops = await ideaStops(workspace.id, pool);
  const approved = pool.filter((i) => !stops.has(i.id)).slice(0, 2);
  for (const idea of approved) {
    await draftIdeaCore(workspace.id, idea.id, { from: ["approved"], actorId: user.id, finish: "job" });
  }
  revalidatePath("/blog");
}
