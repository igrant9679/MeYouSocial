"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { ASK_DAYS, ASK_KIND, NAME_MAX, cleanAnswer } from "@/lib/ask-expert";
import { openQuestionsOf, takeAnswers } from "@/lib/ask-expert-data";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { inboxReturn } from "@/lib/inbox-queue";
import { makeApprovalLink, openShare } from "@/lib/share-links";
import { HANDOFF_KIND } from "@/lib/web-handoff";

/**
 * Ask someone who knows (lib/ask-expert.ts): an ADMIN makes the link, the same bar as every link that opens without an
 * account, and sends it themselves. Publisher sends nothing.
 */

/** Back to the Inbox's item when it was pressed there, else to the article's questions. */
function back(formData: FormData, postId: string, ok: boolean, msg: string): never {
  revalidatePath("/inbox");
  revalidatePath(`/blog/${postId}`);
  redirect(inboxReturn(formData.get("back"), ok ? "ok" : "err", msg) ?? `/blog/${postId}?open=improve&${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}#improve`);
}

export async function createAskLinkAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const post = await db.blogPost.findFirst({ where: { id: String(formData.get("postId") ?? ""), workspaceId: workspace.id }, select: { id: true } });
  if (!post) redirect("/inbox");
  const name = cleanAnswer(formData.get("name")).replace(/\s+/g, " ").slice(0, NAME_MAX).trim();
  if (!name) back(formData, post.id, false, "Write the name of the person you're asking: their answers come back under it.");
  const days = Number(formData.get("days"));
  if (!(ASK_DAYS as readonly number[]).includes(days)) back(formData, post.id, false, "Choose how long the link stays open.");
  if (!(await openQuestionsOf(workspace.id, post.id)).length) back(formData, post.id, false, "This article has no open question any more, so no link was made.");
  if ((await db.shareLink.count({ where: { workspaceId: workspace.id, revokedAt: null, expiresAt: { gt: new Date() } } })) >= 50) back(formData, post.id, false, "This workspace has 50 open links. Turn some off first.");
  const link = await makeApprovalLink({ workspaceId: workspace.id, kind: ASK_KIND, targetKey: post.id, label: name, days, userId: user.id });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.question_link_created", entityType: "blog_post", entityId: post.id, meta: { name, days, linkId: link.id } });
  back(formData, post.id, true, `Link made for ${name}. Nothing was sent: copy the message under the questions and send it yourself.`);
}

export async function revokeAskLinkAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const link = await db.shareLink.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, kind: ASK_KIND }, select: { id: true, targetKey: true } });
  if (!link) redirect("/inbox");
  const off = await db.shareLink.updateMany({ where: { id: link.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (off.count) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.question_link_revoked", entityType: "blog_post", entityId: link.targetKey, meta: { linkId: link.id } });
  back(formData, link.targetKey, true, off.count ? "Link turned off. It no longer opens." : "That link was already closed.");
}

/** The page is open in someone's browser. A chat that fetches the link to show a preview runs no script, so it isn't counted. */
export async function openedLinkAction(token: string): Promise<void> {
  const share = await openShare(String(token).slice(0, 200));
  if (share?.kind === ASK_KIND || share?.kind === HANDOFF_KIND) await db.shareLink.updateMany({ where: { id: share.id }, data: { views: { increment: 1 }, lastViewedAt: new Date() } });
}

/**
 * The colleague's Send, without a session: the TOKEN is the permission, checked again here. A refusal comes back as a
 * sentence, so what they typed stays in its boxes.
 */
export async function answerByLinkAction(_: { error: string } | null, formData: FormData): Promise<{ error: string } | null> {
  const token = String(formData.get("token") ?? "").slice(0, 200);
  const r = await takeAnswers(token, (id, n) => formData.get(`a_${id}_${n}`));
  if (!r.ok) return { error: r.message };
  revalidatePath("/inbox");
  redirect(`/q/${encodeURIComponent(token)}`);
}
