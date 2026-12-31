"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { generateVariantsCore } from "@/lib/blog-autopilot";
import { canMarkPosted, canPost, shareKey, shareNote, shareProvider, shareState, shareText } from "@/lib/social/variant-share";
import { variantShares } from "@/lib/social/variant-share-data";
import { sendNotice } from "@/lib/social/send-notice";
import { titledOptions } from "@/lib/social/platform-options";

const BEING_SENT = "That share is already being sent. Look again in a moment.";

/**
 * Social variants (Spark FR-12 port): per-platform copy for a post, generated
 * in one call, moving draft → approved → posted through a manual queue. When
 * every variant is posted the post auto-advances published → distributed…
 * except MeYouSocial's blog flow ends at published, so we simply record it.
 * {{URL}} in generated copy is substituted with the post's published URL.
 */

export async function generateSocialVariantsAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { workspace, user } = await requireRole("EDITOR");
  // Platform prompts, pause guard, parsing, audit — all in the shared core.
  const n = await generateVariantsCore(workspace.id, postId, user.id);
  revalidatePath(`/blog/${postId}`);
  if (n < 4) {
    const why = n ? `${n} of 4 posts were written. A post that kept stating something nobody gave the writer was left out.` : "No post was written, and the ones that were here are kept. The AI didn't answer, AI is paused, or each post kept stating something nobody gave the writer.";
    redirect(`/blog/${postId}?open=going&flashErr=${encodeURIComponent(why)}`);
  }
}

export async function setSocialVariantStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (!["approved", "posted"].includes(status)) return;
  const { workspace } = await requireRole("EDITOR");
  const variant = await db.socialVariant.findFirst({
    where: { id, post: { workspaceId: workspace.id } },
    include: { post: { select: { publishedUrl: true } } },
  });
  if (!variant) return;
  // Queue discipline: drafts must be approved before they can be marked posted,
  // and what is out or on its way is never put back to approved.
  if (status === "approved" && variant.status !== "draft") return;
  if (status === "posted") {
    const share = (await variantShares(workspace.id, variant.post.publishedUrl, [variant])).get(id);
    if (!share || !canMarkPosted(share.state)) return;
  }
  await db.socialVariant.update({ where: { id }, data: { status } });
  revalidatePath(`/blog/${variant.postId}`);
}

/**
 * Send an approved variant for real: it becomes a social post on the
 * workspace's account for that network and goes out through the same
 * pipeline as everything else (lib/social/publish.ts) — the one send claim,
 * Zernio's duplicate guard, UTM tagging and the record on Distribute.
 *
 * ⚠ It used to call Zernio directly as any editor (audit ART-11): past the
 * approval workflow and its admin rule, with {{URL}} blank when the article
 * wasn't live yet (a post with no link), and without UTM or watermark. Now:
 * ADMIN, and the article must be published with its URL.
 *
 * ⚠ One share, one social post (2026-12-12): the post carries the share's key in
 * `externalId`, so a share that is out, on its way or unanswered is never sent
 * again from here, and one that was refused goes again as the SAME post — the
 * one Retry under Sent sends (lib/social/variant-share.ts).
 */
export async function postSocialVariantAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace, user } = await requireRole("ADMIN");
  const variant = await db.socialVariant.findFirst({
    where: { id, post: { workspaceId: workspace.id } },
    include: { post: { select: { status: true, publishedUrl: true, topicId: true, title: true } } },
  });
  if (!variant) return;
  if (variant.status === "draft") return; // must be approved first

  const [{ zernioConfigured }, { resolveSocialAccount }] = await Promise.all([
    import("@/lib/zernio"),
    import("@/lib/zernio/accounts"),
  ]);
  const revalidate = (msg?: string) => {
    revalidatePath(`/blog/${variant.postId}`);
    if (msg) redirect(`/blog/${variant.postId}?open=going&social_err=${encodeURIComponent(msg)}`);
  };

  if (variant.post.status !== "published" || !variant.post.publishedUrl) {
    return revalidate("The article isn't live yet, so this post would have no link. Post it once the article is published.");
  }
  const share = (await variantShares(workspace.id, variant.post.publishedUrl, [variant])).get(id)!;
  if (!canPost(share.state)) return revalidate(shareNote(share) ?? "That share is already posted.");
  if (!(await zernioConfigured(workspace.id))) return revalidate("Zernio isn't configured — add the API key under Settings → Connections.");
  // Blog variants store their own platform label; normalise it to a Zernio slug.
  const platform = shareProvider(variant.platform);
  const account = await resolveSocialAccount(workspace.id, platform);
  if (!account) return revalidate(`No ${variant.platform} account connected. Connect one under Settings → Connections.`);

  const { getSetting } = await import("@/lib/settings");
  const requireApproval = (await getSetting("social:require_approval", workspace.id).catch(() => "")) === "true";
  // What this share says now: its link, the account as connected, and an admin's
  // own approval, stamped the way Compose stamps one.
  const text = shareText(variant.content, variant.post.publishedUrl);
  const approval = requireApproval ? "approved" : null;
  let postId = share.post?.id ?? null;
  if (postId) {
    const same = await db.socialPost.updateMany({
      where: { id: postId, workspaceId: workspace.id, status: { in: ["draft", "failed", "partial"] } },
      data: { text, approval, externalId: shareKey(id) },
    });
    if (same.count !== 1) return revalidate(BEING_SENT);
    await db.socialPostTarget.updateMany({
      where: { postId, provider: platform, status: { not: "posted" } },
      data: { accountId: account.accountId, accountName: account.name },
    });
  } else {
    postId = await db.socialPost.create({
      data: {
        workspaceId: workspace.id,
        createdById: user.id,
        source: "manual",
        topicId: variant.post.topicId,
        text,
        status: "draft",
        approval,
        externalId: shareKey(id),
        targets: { create: [{ provider: platform, accountId: account.accountId, accountName: account.name, options: titledOptions(platform, variant.post.title) }] },
      },
      select: { id: true },
    }).then((p) => p.id, (e: unknown) => {
      // A second press at the same moment: the first one made the post and is sending it.
      if ((e as { code?: string }).code === "P2002") return null;
      throw e;
    });
    if (!postId) return revalidate(BEING_SENT);
  }
  // Handed over: from here the post says where the share stands, and a share
  // whose post is gone reads as "may have posted", never as ready to send.
  await db.socialVariant.update({ where: { id }, data: { status: "posting" } });
  const { publishSocialPost } = await import("@/lib/social/publish");
  await publishSocialPost(postId, { decided: true }).catch(() => undefined);
  const sent = await db.socialPost.findUnique({
    where: { id: postId },
    select: { status: true, targets: { select: { provider: true, accountName: true, status: true, error: true, providerPostId: true } } },
  });
  const now = shareState("posting", sent);
  await db.socialVariant.update({ where: { id }, data: { status: now === "posted" ? "posted" : canPost(now) ? "approved" : "posting" } });
  revalidatePath(`/blog/${variant.postId}`);
  revalidatePath("/social", "layout");
  const said = sendNotice(sent?.status ?? "", sent?.targets ?? []);
  redirect(`/blog/${variant.postId}?open=going&${said.kind === "ok" ? "social_ok" : "social_err"}=${encodeURIComponent(said.text)}`);
}

export async function deleteSocialVariantAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const variant = await db.socialVariant.findFirst({ where: { id, post: { workspaceId: workspace.id } } });
  if (!variant) return;
  await db.socialVariant.delete({ where: { id } });
  revalidatePath(`/blog/${variant.postId}`);
}
