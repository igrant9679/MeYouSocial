"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { NAME_MAX, cleanAnswer } from "@/lib/ask-expert";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { inboxReturn } from "@/lib/inbox-queue";
import { leftOut, linkCovers, offSays, tickedMore } from "@/lib/link-group";
import { othersToHandOff, turnOff } from "@/lib/link-group-data";
import { makeGroupLinks } from "@/lib/share-links";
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
  // Other finished articles ticked beside it go into the same link, each read and checked as this one was.
  const ticked = tickedMore(formData, post.id);
  await Promise.all(ticked.map((id) => readArticleNow(workspace.id, id)));
  const can = ticked.length ? (await othersToHandOff(workspace.id, post.id)).filter((o) => ticked.includes(o.id)) : [];
  const gone = ticked.length > can.length ? (await db.blogPost.findMany({ where: { workspaceId: workspace.id, id: { in: ticked.filter((id) => !can.some((o) => o.id === id)) } }, select: { title: true } })).map((p) => p.title) : [];
  const ids = [post.id, ...can.map((o) => o.id)];
  if ((await db.shareLink.count({ where: { workspaceId: workspace.id, revokedAt: null, expiresAt: { gt: new Date() } } })) + ids.length > 50) back(formData, post.id, false, "A workspace can have 50 open links, one for each article, and this would be more. Turn some off first.");
  const links = await makeGroupLinks({ workspaceId: workspace.id, kind: HANDOFF_KIND, targetKeys: ids, label: name, days, userId: user.id });
  for (const l of links) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.handoff_link_created", entityType: "blog_post", entityId: l.targetKey, meta: { name, days, linkId: l.id, ...(links.length > 1 ? { articles: links.length } : {}) } });
  back(formData, post.id, true, `Link made for ${name}.${linkCovers(ids.length)} Nothing was sent: copy the message and send it yourself.${leftOut(gone, "it can't go out now, or somebody has it already")}`);
}

/** Look for a finished article on the company's own website now (lib/seen-live.ts). It marks nothing. */
export async function lookOnWebsiteAction(formData: FormData) {
  const { workspace, membership } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id: String(formData.get("postId") ?? ""), workspaceId: workspace.id }, select: { id: true, status: true } });
  if (!post) redirect("/inbox");
  if (post.status !== "final_approval") back(formData, post.id, false, post.status === "published" ? "This article is already recorded as published." : "This article isn't at final approval, so Publisher doesn't look for it yet.");
  const { lookNow } = await import("@/lib/seen-live-run");
  const r = await lookNow(workspace.id, post.id, membership.role === "ADMIN");
  back(formData, post.id, r.seen.has(post.id), r.lines.get(post.id) ?? "There is nothing to look for: somebody already said where it is, or Publisher puts this article on the site itself.");
}

export async function revokeHandoffAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const link = await db.shareLink.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id, kind: HANDOFF_KIND }, select: { id: true, targetKey: true, groupId: true } });
  if (!link) redirect("/inbox");
  const { off, left } = await turnOff(workspace.id, link, formData.get("all") === "1");
  for (const id of off) await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.handoff_link_revoked", entityType: "blog_post", entityId: id, meta: { linkId: link.id } });
  back(formData, link.targetKey, true, offSays(off.length, left));
}

/** "It's live", without a session: the TOKEN is the permission, checked again here. A refusal comes back as a sentence. */
export async function reportLiveAction(_: { error: string; url: string } | null, formData: FormData): Promise<{ error: string; url: string } | null> {
  const token = String(formData.get("token") ?? "").slice(0, 200);
  const url = String(formData.get("url") ?? "");
  const r = await takeLive(token, url);
  if (!r.ok) return { error: r.message, url };
  revalidatePath("/inbox");
  revalidatePath("/publish");
  redirect(`/w/${encodeURIComponent(token)}?from=list`);
}
