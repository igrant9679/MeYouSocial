import { approvalsHref } from "@/lib/social/approvals-view";
import { db } from "@/lib/db";
import { jobs } from "@/lib/jobs";
import { writeJson, readJson } from "@/lib/db/json";
import { getImageProvider } from "@/lib/images";
import { writeAudit } from "@/lib/governance";
import { needsNoPicture } from "@/lib/social/post-extras";
import { readTargetOptions } from "@/lib/social/platform-options";

/**
 * Auto-image for social posts — "every post defaults to having a picture".
 *
 * Runs as a BACKGROUND JOB rather than inline in the compose action: a real
 * image render takes ~10s, which would make every composer submit (and a
 * 200-row CSV import) hang on the provider. The job lands the image on the
 * post within a worker tick, well before any scheduled send.
 *
 * Honesty rules, in the house style:
 *   - OPT-OUT per workspace (`social:auto_image`; absent = ON, "false" = off) —
 *     the user's chosen default is images-on.
 *   - The MOCK provider is never attached. The mock returns an unrelated stock
 *     photo, which is success-shaped failure — exactly the bug lib/images
 *     documents. No key resolving means no image, visibly, not a fake one.
 *   - A real provider that fails THROWS, so the job records the error instead
 *     of quietly leaving the post half-done.
 *   - Only unsent posts are touched, and never one that already has media —
 *     an author's own image always wins, and history stays history.
 */

let registered = false;

export function registerSocialImageJobs() {
  if (registered) return;
  registered = true;

  // `headline`: the branded frame's headline when the caller knows a better one than a model would write — an
  // article share passes the article's title.
  jobs.register<{ postId: string; headline?: string }>("social.autoimage", async ({ postId, headline }, ctx) => {
    await ctx.progress(0.1);
    const post = await db.socialPost.findUnique({
      where: { id: postId },
      include: { targets: true, campaign: { select: { name: true } }, topic: { select: { name: true } } },
    });
    if (!post) return;
    if (post.status !== "draft" && post.status !== "scheduled") return;
    if (readJson<string[]>(post.mediaKeys, []).length > 0) return; // author's image wins
    if (needsNoPicture(post.targets.map((t) => readTargetOptions(t.options)))) return; // a poll or a PDF everywhere: nobody would see one

    const { getSetting } = await import("@/lib/settings");
    const flag = await getSetting("social:auto_image", post.workspaceId).catch(() => "");
    if (flag === "false") return; // explicit opt-out; absent means ON

    const provider = await getImageProvider(post.workspaceId);
    if (provider.name === "mock") {
      // No usable image key for this workspace. Attaching the mock's stock
      // photo would be the picsum bug reborn — skip, and say so in the log.
      await ctx.progress(1);
      return;
    }
    await ctx.progress(0.3);

    // Square renders survive every network's cropping; only go wide when no
    // square-first network is targeted.
    const squareFirst = new Set(["instagram", "pinterest", "tiktok"]);
    const aspect = post.targets.some((t) => squareFirst.has(t.provider)) ? "1:1" : "16:9";

    // The workspace's style and branded frame (Brand → Post images) through the
    // one renderer Compose uses too (lib/social/post-image.ts).
    // Once per job (ENG-22): a retry after the render reuses the stored image
    // instead of paying for another.
    const img = await ctx.once("social:render", async () => {
      const { renderPostImage } = await import("@/lib/social/post-image");
      const r = await renderPostImage({ workspaceId: post.workspaceId, provider, text: post.text, aspect, campaign: post.campaign?.name ?? null, headline: headline ?? null, headlineFrom: "article" });
      return { key: r.key as string | null, provider: r.provider, style: r.style, frame: r.frame, frameNote: r.frameNote, headlineBy: r.headlineBy };
    });
    if (!img.key) return; // defensive: only real, stored bytes get attached
    await ctx.progress(0.9);

    // ⚠ A reviewer approved this post without the picture (audit SOC-01): the
    // render finished after their yes. An image nobody looked at must not ride
    // that approval out, so the post goes back for review with it attached.
    // An admin's own post (approved at creation, no reviewer) keeps its stamp:
    // the admin chose the images-on default.
    const reviewed = post.approval === "approved" && post.approvedById != null;

    // Re-check nothing changed while we rendered (author attached their own,
    // or the post went out): the guard ran on a snapshot, the write must not
    // trust it. updateMany with the same conditions makes the race harmless.
    const attached = await db.socialPost.updateMany({
      where: { id: post.id, status: { in: ["draft", "scheduled"] }, mediaKeys: "[]" },
      data: {
        mediaKeys: writeJson([img.key]),
        ...(reviewed ? { approval: "pending", approvedById: null, approvedAt: null, status: "draft" } : {}),
      },
    });
    await writeAudit({
      workspaceId: post.workspaceId,
      action: "social.autoimage",
      entityType: "social_post",
      entityId: post.id,
      meta: {
        provider: img.provider, aspect, style: img.style, frame: img.frame,
        ...(img.headlineBy ? { headlineBy: img.headlineBy } : {}),
        ...(img.frameNote ? { frameFailed: true } : {}),
        ...(reviewed && attached.count ? { backToReview: true } : {}),
      },
    });
    if (reviewed && attached.count) {
      const { notify } = await import("@/lib/notify");
      await notify({
        workspaceId: post.workspaceId,
        kind: "approval_needed",
        title: "An image was added to an approved post — approve it again",
        body: post.text.slice(0, 140),
        path: approvalsHref(post.id),
        entityType: "social_post",
        entityId: post.id,
      });
    }
    await ctx.progress(1);
  });
}
