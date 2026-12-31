"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { NAME_MAX, cleanAnswer } from "@/lib/ask-expert";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { inboxReturn } from "@/lib/inbox-queue";
import { makeApprovalLink } from "@/lib/share-links";
import { HANDOFF_DAYS, HANDOFF_KIND } from "@/lib/web-handoff";
import { cantHandOff, takeLive } from "@/lib/web-handoff-data";

/**
 * Put it on the website (lib/web-handoff.ts): an ADMIN makes the link, the same bar as publishing and as every link that
 * opens without an account, and sends it themselves. Publisher sends nothing.
 */

/** Back to the Inbox's item when it was pressed there, else to the article's Going out group. */
function back(formData: FormData, postId: string, ok: boolean, msg: string): never {
  revalidatePath("/inbox");
  revalidatePath("/publish");
  revalidatePath(`/blog/${postId}`);
  redirect(inboxReturn(formData.get("back"), ok ? "ok" : "err", msg) ?? `/blog/${postId}?open=going&${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}#group-going`);
}

export async function createHandoffAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const post = await db.blogPost.findFirst({ where: { id: String(formData.get("postId") ?? ""), workspaceId: workspace.id }, select: { id: true, status: true, body: true, refreshStartedAt: true, wpPostId: true } });
  if (!post) redirect("/inbox");
  const name = cleanAnswer(formData.get("name")).replace(/\s+/g, " ").slice(0, NAME_MAX).trim();
  if (!name) back(formData, post.id, false, "Write the name of the person who runs the website: their answer comes back under it.");
  const days = Number(formData.get("days"));
  if (!(HANDOFF_DAYS as readonly number[]).includes(days)) back(formData, post.id, false, "Choose how long the link stays open.");
  // The text is about to leave: read it against the brand rules first, as every other way out does.
  const { readArticleNow } = await import("@/lib/article-brand-read");
  await readArticleNow(workspace.id, post.id);
  const cant = await cantHandOff(workspace.id, post);
  if (cant) back(formData, post.id, false, `${cant} No link was made.`);
  if ((await db.shareLink.count({ where: { workspaceId: workspace.id, revokedAt: null, expiresAt: { gt: new Date() } } })) >= 50) back(formData, post.id, false, "This workspace has 50 open links. Turn some off first.");
  const link = await makeApprovalLink({ workspaceId: workspace.id, kind: HANDOFF_KIND, targetKey: post.id, label: name, days, userId: user.id });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.handoff_link_created", entityType: "blog_post", entityId: post.id, meta: { name, days, linkId: link.id } });
  back(formData, post.id, true, `Link made for ${name}. Nothing was sent: copy the message and send it yourself.`);
}

export async function revokeHandoffAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const link = await db.shareLink.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, kind: HANDOFF_KIND }, select: { id: true, targetKey: true } });
  if (!link) redirect("/inbox");
  const off = await db.shareLink.updateMany({ where: { id: link.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (off.count) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.handoff_link_revoked", entityType: "blog_post", entityId: link.targetKey, meta: { linkId: link.id } });
  back(formData, link.targetKey, true, off.count ? "Link turned off. It no longer opens." : "That link was already closed.");
}

/** "It's live", without a session: the TOKEN is the permission, checked again here. A refusal comes back as a sentence. */
export async function reportLiveAction(_: { error: string; url: string } | null, formData: FormData): Promise<{ error: string; url: string } | null> {
  const token = String(formData.get("token") ?? "").slice(0, 200);
  const url = String(formData.get("url") ?? "");
  const r = await takeLive(token, url, String(formData.get("text") ?? ""));
  if (!r.ok) return { error: r.message, url };
  revalidatePath("/inbox");
  revalidatePath("/publish");
  redirect(`/w/${encodeURIComponent(token)}`);
}
