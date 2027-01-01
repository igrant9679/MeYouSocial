"use server";

import { isRejectReason } from "@/lib/reject-reasons";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { cleanTitle } from "@/lib/list-marker";
import { ownTopicId } from "@/lib/topics";
import { writeAudit } from "@/lib/governance";
import { refusedDraft, reviewReturn } from "@/lib/ideas-review";

// Social ideas on the one Ideas board ("Topics as the spine", 2026-09-21).
// Same verbs as an article idea — add, approve, reject, restore — and the
// same rule: approval is a person's act here; the engine's own gate for the
// ideas it discovers is `ideas:social_gate` (lib/social/gate.ts), never this.

function revalidate() {
  revalidatePath("/ideas", "layout");
  revalidatePath("/inbox");
}

export async function addSocialIdeaAction(formData: FormData) {
  const hook = cleanTitle(String(formData.get("title") ?? formData.get("hook") ?? ""), 240);
  if (!hook) return;
  const { user, workspace } = await requireRole("EDITOR");
  const topicId = await ownTopicId(workspace.id, formData.get("topicId"));
  const angle = String(formData.get("angle") ?? "").trim().slice(0, 300) || null;
  await db.socialIdea.create({
    data: { workspaceId: workspace.id, hook, angle, topicId, source: "manual", createdById: user.id },
  });
  revalidate();
}

export async function setSocialIdeaStatusAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["discovered", "approved", "rejected"].includes(status)) return;
  const { user, workspace } = await requireRole("EDITOR");
  const before = await db.socialIdea.findFirst({ where: { id, workspaceId: workspace.id }, select: { status: true } });
  // A drafted idea already has its post; its state is the post's now. Back to
  // Discovered ("Not yet", E-IDE-25) forgets the approval time with it.
  const r = await db.socialIdea.updateMany({
    where: { id, workspaceId: workspace.id, status: { not: "drafted" } },
    data: {
      status,
      // A reason rides a reject (E-IDE-18); any other move clears it.
      rejectReason: status === "rejected" && isRejectReason(String(formData.get("reason") ?? "")) ? String(formData.get("reason")) : null,
      ...(status === "approved" ? { approvedAt: new Date() } : status === "discovered" ? { approvedAt: null } : {}),
    },
  });
  if (r.count) {
    await writeAudit({
      workspaceId: workspace.id,
      actorId: user.id,
      action: status === "approved" ? "social.idea_approved" : status === "rejected" ? "social.idea_rejected" : before?.status === "approved" ? "social.idea_snoozed" : "social.idea_restored",
      entityType: "social_idea",
      entityId: id,
      // Where it came from, so Undo puts it back (E-IDE-18).
      meta: { from: before?.status ?? null },
    });
  }
  revalidate();
}

export async function updateSocialIdeaAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { workspace } = await requireRole("EDITOR");
  const hook = cleanTitle(String(formData.get("hook") ?? ""), 240);
  if (!hook) return;
  const angle = String(formData.get("angle") ?? "").trim().slice(0, 300) || null;
  await db.socialIdea.updateMany({ where: { id, workspaceId: workspace.id, status: { not: "drafted" } }, data: { hook, angle } });
  revalidate();
}

/**
 * Draft now (IDE-05): write the post for this idea immediately, with the same
 * writer the sweep uses, and open it. Approved social ideas used to have no
 * button at all and could wait for good.
 *
 * The review screen (/ideas/review) sends its own address as `back`: then the
 * person stays in their queue, and the screen names the post and links to it.
 * Any other `back` is ignored (lib/ideas-review.ts).
 */
export async function draftSocialIdeaNowAction(formData: FormData) {
  const { user, workspace, membership } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const { draftSocialIdeaNow } = await import("@/lib/social/drafting");
  const r = await draftSocialIdeaNow(workspace.id, id, { id: user.id, role: membership.role });
  revalidate();
  revalidatePath("/social", "layout");
  const { redirect } = await import("next/navigation");
  const review = reviewReturn(formData.get("back"), r.ok ? "ok" : "err", r.ok ? "Drafted — the post is in Drafts." : r.message);
  if (review) redirect(review);
  redirect(r.ok ? `/social/${r.postId}/edit` : refusedDraft(formData.get("back"), r.message));
}
