"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { ASK_DAYS, ASK_KIND, NAME_MAX, cleanAnswer } from "@/lib/ask-expert";
import { openQuestionsOf, takeAnswers } from "@/lib/ask-expert-data";
import { STORY_KIND } from "@/lib/customer-stories";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { inboxReturn } from "@/lib/inbox-queue";
import { leftOut, linkCovers, offSays, tickedMore } from "@/lib/link-group";
import { othersToAsk, turnOff } from "@/lib/link-group-data";
import { makeGroupLinks, verifyShareToken } from "@/lib/share-links";
import { TEAM_KIND } from "@/lib/social/team-page";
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
  // Other articles ticked beside it go into the same link, while they still have questions nobody was asked.
  const ticked = tickedMore(formData, post.id);
  const can = ticked.length ? (await othersToAsk(workspace.id, post.id)).filter((o) => ticked.includes(o.id)) : [];
  const gone = ticked.length > can.length ? (await db.blogPost.findMany({ where: { workspaceId: workspace.id, id: { in: ticked.filter((id) => !can.some((o) => o.id === id)) } }, select: { title: true } })).map((p) => p.title) : [];
  const ids = [post.id, ...can.map((o) => o.id)];
  if ((await db.shareLink.count({ where: { workspaceId: workspace.id, revokedAt: null, expiresAt: { gt: new Date() } } })) + ids.length > 50) back(formData, post.id, false, "A workspace can have 50 open links, one for each article, and this would be more. Turn some off first.");
  const links = await makeGroupLinks({ workspaceId: workspace.id, kind: ASK_KIND, targetKeys: ids, label: name, days, userId: user.id });
  for (const l of links) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.question_link_created", entityType: "blog_post", entityId: l.targetKey, meta: { name, days, linkId: l.id, ...(links.length > 1 ? { articles: links.length } : {}) } });
  back(formData, post.id, true, `Link made for ${name}.${linkCovers(ids.length)} Nothing was sent: copy the message under the questions and send it yourself.${leftOut(gone, "its questions were closed, or somebody was asked meanwhile")}`);
}

export async function revokeAskLinkAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const link = await db.shareLink.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, kind: ASK_KIND }, select: { id: true, targetKey: true, groupId: true } });
  if (!link) redirect("/inbox");
  const { off, left } = await turnOff(workspace.id, link, formData.get("all") === "1");
  for (const id of off) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.question_link_revoked", entityType: "blog_post", entityId: id, meta: { linkId: link.id } });
  back(formData, link.targetKey, true, offSays(off.length, left));
}

/** The page is open in someone's browser: one opening of the link, for every article still open in it,
 * also when the first one is already done. A chat that fetches the link to show a preview runs no script, so it isn't counted. */
export async function openedLinkAction(token: string): Promise<void> {
  const id = verifyShareToken(String(token).slice(0, 200));
  const share = id ? await db.shareLink.findFirst({ where: { id, workspace: { deletedAt: null } }, select: { id: true, kind: true, workspaceId: true, groupId: true } }) : null;
  if (share?.kind === ASK_KIND || share?.kind === HANDOFF_KIND || share?.kind === TEAM_KIND || share?.kind === STORY_KIND) {
    await db.shareLink.updateMany({ where: { workspaceId: share.workspaceId, revokedAt: null, ...(share.groupId ? { groupId: share.groupId } : { id: share.id }) }, data: { views: { increment: 1 }, lastViewedAt: new Date() } });
  }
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
  redirect(`/q/${encodeURIComponent(token)}?from=list`);
}
