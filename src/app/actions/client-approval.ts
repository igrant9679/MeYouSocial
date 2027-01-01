"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { clientToken, openShare } from "@/lib/share-links";
import { titleOf } from "@/lib/client-pages-data";
import type { Answer } from "@/lib/client-pages";
import { approvePost, requestChanges } from "@/lib/social/review";
import { getSetting } from "@/lib/settings";
import { CLEAR_APPROVAL } from "@/lib/blog-gates";
import { handArticle } from "@/lib/web-handoff-data";
import { CLIENT_FINAL_KEY, clientApprovalAt, parsePublishDay } from "@/lib/client-article";
import { getPostingTimeZone, zonedParts, zonedTimeToUtc, formatInZone } from "@/lib/social/slots";

/**
 * A client's answer on an approval link (E-SOC-03). No session: the TOKEN is
 * the permission — checked here on every call (signature, not turned off, not
 * expired, a post-approval link), and it covers exactly one post. The answer
 * goes through the same review path as the in-app buttons, in the name of the
 * admin who sent the link (they delegated it) and recorded as the client's.
 * One answer per link: deciding turns the link off, and the answer is kept on it (2026-12-27).
 *
 * A link sent to a client's page (lib/client-pages.ts) is answered here too; the client then lands back on their page,
 * where the next thing waits.
 */

async function linkFor(token: string, kind: "post-approval" | "article-approval" = "post-approval") {
  const share = await openShare(token);
  if (!share || share.kind !== kind) return null;
  const link = await db.shareLink.findUnique({ where: { id: share.id }, select: { createdById: true } });
  if (!link?.createdById) return null;
  const sender = await db.membership.findFirst({ where: { workspaceId: share.workspaceId, userId: link.createdById, status: "active", role: "ADMIN" }, select: { userId: true } });
  return sender ? { share, senderId: sender.userId } : null;
}

/** After an answer: back to the client's own page when it was sent there, else the thank-you note. */
function answered(token: string, share: { client?: { id: string; linkNo: number } | null }, answer: Answer, msg: string): never {
  if (share.client) redirect(`/c/${encodeURIComponent(clientToken(share.client.id, share.client.linkNo))}?did=${answer}`);
  done(token, msg);
}

function done(token: string, msg: string): never {
  redirect(`/a/${encodeURIComponent(token)}?done=${encodeURIComponent(msg)}`);
}

export async function clientApproveAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const l = await linkFor(token);
  if (!l) done(token, "This link doesn't open any more — nothing was changed.");
  const { share, senderId } = l;
  const title = await titleOf(share.workspaceId, share.kind, share.targetKey);
  const r = await approvePost(share.workspaceId, senderId, share.targetKey, null, ["pending"]);
  if (!r.ok) done(token, "This post isn't waiting for approval any more — nothing was changed.");
  await spend(share.id, "approved", title);
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "social.client_approved", entityType: "social_post", entityId: share.targetKey, meta: { client: share.label, linkId: share.id, sentBy: senderId, outcome: r.outcome ?? null } });
  await notify({ workspaceId: share.workspaceId, kind: "approval_decided", title: `${share.label ?? "The client"} approved a post through its approval link`, body: r.message, path: "/social/approvals", entityType: "social_post", entityId: share.targetKey });
  revalidatePath("/social", "layout");
  answered(token, share, "approved", "Approved — thank you. The team has been told.");
}

export async function clientRequestChangesAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  const l = await linkFor(token);
  if (!l) done(token, "This link doesn't open any more — nothing was changed.");
  if (!note) redirect(`/a/${encodeURIComponent(token)}?err=${encodeURIComponent("Say what should change — the note goes to the team.")}`);
  const { share, senderId } = l;
  const title = await titleOf(share.workspaceId, share.kind, share.targetKey);
  const r = await requestChanges(share.workspaceId, senderId, share.targetKey, `${share.label ?? "Client"}: ${note}`);
  if (!r.ok) done(token, "This post isn't waiting for approval any more — nothing was changed.");
  await spend(share.id, "changes", title);
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "social.client_changes_requested", entityType: "social_post", entityId: share.targetKey, meta: { client: share.label, linkId: share.id, sentBy: senderId, note } });
  await notify({ workspaceId: share.workspaceId, kind: "approval_decided", title: `${share.label ?? "The client"} asked for changes through its approval link`, body: note, path: "/social/approvals", entityType: "social_post", entityId: share.targetKey });
  revalidatePath("/social", "layout");
  answered(token, share, "changes", "Sent — the team has your note. Thank you.");
}

// ── Articles (roadmap step 2a) ─────────────────────────────────────────────────────────────────────────────────

/** Spend the link and keep the answer on it. False when it was already spent: an article's is spent BEFORE acting, so
 *  two presses (or two tabs) give one answer; a post's review state decides that for itself. */
async function spend(id: string, answer: Answer, title: string | null): Promise<boolean> {
  const now = new Date();
  const r = await db.shareLink.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now, answer, answeredAt: now, answeredTitle: title?.slice(0, 200) ?? null } });
  return r.count === 1;
}

export async function clientApproveArticleAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const l = await linkFor(token, "article-approval");
  if (!l) done(token, "This link doesn't open any more — nothing was changed.");
  const { share, senderId } = l;
  const post = await db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true, status: true, scheduledAt: true, refreshStartedAt: true, wpPostId: true } });
  if (!post || post.status !== "final_approval") done(token, "This article isn't waiting for approval any more — nothing was changed.");
  if (!(await spend(share.id, "approved", post.title))) done(token, "This link was already answered — nothing more was changed.");
  const who = share.label ?? "The client";

  // Only where the workspace ticked it does the client's Approve count as final approval: the article gets its
  // day, as a person's scheduling would give it. Otherwise the answer is recorded and the team decides.
  const counts = (await getSetting(CLIENT_FINAL_KEY, share.workspaceId).catch(() => "")) === "true";
  let scheduled: Date | null = null;
  if (counts && !post.scheduledAt) {
    const tz = await getPostingTimeZone(share.workspaceId).catch(() => "UTC");
    const day = parsePublishDay(await getSetting("autopilot:publish_day", share.workspaceId).catch(() => ""));
    const at = clientApprovalAt(new Date(), tz, day, zonedParts, zonedTimeToUtc);
    const r = await db.blogPost.updateMany({ where: { id: post.id, status: "final_approval", scheduledAt: null }, data: { scheduledAt: at } });
    if (r.count) {
      scheduled = at;
      await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "blog.scheduled", entityType: "blog_post", entityId: post.id, meta: { scheduledAt: at.toISOString(), via: "client", client: share.label, sentBy: senderId } });
    }
  }
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "blog.client_approved", entityType: "blog_post", entityId: post.id, meta: { client: share.label, linkId: share.id, sentBy: senderId, counts } });
  const tz = scheduled ? await getPostingTimeZone(share.workspaceId).catch(() => "UTC") : null;
  await notify({
    workspaceId: share.workspaceId,
    kind: "approval_decided",
    title: `${who} approved “${post.title.slice(0, 120)}” through its approval link`,
    body: counts
      ? scheduled ? await handArticle(share.workspaceId, post) ? `That counts as final approval here: its day is ${formatInZone(scheduled, tz!)} (${tz}), and a person puts it on the website.` : `That counts as final approval here: it publishes ${formatInZone(scheduled, tz!)} (${tz}), after the checks run again.` : "That counts as final approval here; it keeps the day it already had."
      : "It still waits for the team's final approval.",
    path: `/blog/${post.id}`,
    entityType: "blog_post",
    entityId: post.id,
  });
  revalidatePath(`/blog/${post.id}`);
  revalidatePath("/publish");
  answered(token, share, "approved", "Approved — thank you. The team has been told.");
}

export async function clientSendBackArticleAction(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 1000);
  const l = await linkFor(token, "article-approval");
  if (!l) done(token, "This link doesn't open any more — nothing was changed.");
  if (!note) redirect(`/a/${encodeURIComponent(token)}?err=${encodeURIComponent("Say what should change — the note goes to the team.")}`);
  const { share, senderId } = l;
  const post = await db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true, status: true, scheduledAt: true } });
  if (!post || post.status !== "final_approval") done(token, "This article isn't waiting for approval any more — nothing was changed.");
  if (!(await spend(share.id, "changes", post.title))) done(token, "This link was already answered — nothing more was changed.");
  const who = share.label ?? "The client";

  // Back to review, approval cleared; the note is a comment that names the client, and the required check
  // "client-changes" holds the article in review until someone resolves it.
  const moved = await db.blogPost.updateMany({ where: { id: post.id, status: "final_approval" }, data: { ...CLEAR_APPROVAL, status: "draft_review" } });
  await db.blogComment.create({ data: { postId: post.id, authorId: senderId, body: note, client: share.label ?? "Client" } });
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "blog.client_sent_back", entityType: "blog_post", entityId: post.id, meta: { client: share.label, linkId: share.id, sentBy: senderId, note, moved: moved.count === 1, ...(moved.count && post.scheduledAt ? { day: post.scheduledAt.toISOString() } : {}) } });
  await notify({
    workspaceId: share.workspaceId,
    kind: "approval_decided",
    title: `${who} sent “${post.title.slice(0, 120)}” back through its approval link`,
    body: `${note.slice(0, 400)} — it is back in review until their comment is resolved.`,
    path: `/blog/${post.id}?open=review#group-review`,
    entityType: "blog_post",
    entityId: post.id,
  });
  revalidatePath(`/blog/${post.id}`);
  revalidatePath("/publish");
  answered(token, share, "changes", "Sent — the team has your note. Thank you.");
}
