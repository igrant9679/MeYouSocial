"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { APPROVAL_DAYS, makeApprovalLink, readRecipient } from "@/lib/share-links";
import { seenLine } from "@/lib/client-notices";
import { CLIENT_FINAL_KEY } from "@/lib/client-article";
import { setWorkspaceSetting } from "@/lib/settings";

/**
 * Ask a client about an article (roadmap step 2a). ADMIN — the client's answer acts in the sender's name, the same
 * bar as the post links (E-SOC-03). Each action lands back on the article's Going out group with one sentence.
 */

function back(postId: string, msg: string, ok: boolean): never {
  revalidatePath(`/blog/${postId}`);
  redirect(`/blog/${postId}?open=going&${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}#group-going`);
}

export async function createArticleApprovalLinkAction(formData: FormData) {
  const postId = String(formData.get("postId") ?? "");
  const { workspace, user } = await requireRole("ADMIN");
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id }, select: { id: true, status: true } });
  if (!post) redirect("/blog");
  if (post.status !== "final_approval") back(post.id, "Only an article at final approval can be sent to a client.", false);
  const days = Number(formData.get("days"));
  if (!(APPROVAL_DAYS as readonly number[]).includes(days)) back(post.id, "Choose how long the link stays open.", false);
  const who = await readRecipient(workspace.id, formData);
  if (!who) return back(post.id, "That client isn't on Settings → Clients any more. Nothing was sent.", false);
  const { label, clientId, tells } = who;
  if ((await db.shareLink.count({ where: { workspaceId: workspace.id, revokedAt: null, expiresAt: { gt: new Date() } } })) >= 50) back(post.id, "This workspace has 50 open links — turn some off first.", false);
  // One open link per article: a new one turns the older off, so one answer counts.
  const link = await makeApprovalLink({ workspaceId: workspace.id, kind: "article-approval", targetKey: post.id, label, days, userId: user.id, clientId });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.approval_link_created", entityType: "blog_post", entityId: post.id, meta: { days, label, linkId: link.id, ...(clientId ? { clientId } : {}) } });
  revalidatePath("/publish");
  if (clientId) back(post.id, `On ${label}'s page now. ${seenLine(tells)} The engine leaves this article alone until they answer.`, true);
  back(post.id, `Link made${label ? ` for ${label}` : ""} — copy it below and send it. The engine leaves this article alone until they answer.`, true);
}

export async function revokeArticleApprovalLinkAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { workspace, user } = await requireRole("ADMIN");
  const link = await db.shareLink.findFirst({ where: { id, workspaceId: workspace.id, kind: "article-approval" } });
  if (!link) redirect("/blog");
  await db.shareLink.updateMany({ where: { id, workspaceId: workspace.id, revokedAt: null }, data: { revokedAt: new Date() } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.approval_link_revoked", entityType: "blog_post", entityId: link.targetKey, meta: { linkId: id } });
  revalidatePath("/publish");
  back(link.targetKey, "Link turned off — it no longer opens, and the article goes on as before.", true);
}

/** The workspace tick: does a client's Approve count as final approval? Off by default. */
export async function setClientFinalAction(formData: FormData) {
  const raw = String(formData.get("postId") ?? "");
  const postId = /^[a-z0-9]{6,40}$/i.test(raw) ? raw : "";
  const { workspace, user } = await requireRole("ADMIN");
  const on = formData.get("on") === "on";
  await setWorkspaceSetting(workspace.id, CLIENT_FINAL_KEY, on ? "true" : "");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.client_final_set", entityType: "workspace", entityId: workspace.id, meta: { on } });
  const msg = on ? "A client's Approve now counts as final approval in this workspace." : "A client's Approve no longer counts as final approval — the team still approves.";
  if (postId) back(postId, msg, true);
  revalidatePath("/setup");
  redirect(`/setup?flash=${encodeURIComponent(msg)}`);
}
