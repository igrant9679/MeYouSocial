import { jobs } from "@/lib/jobs";

/**
 * Finish a freshly generated blog draft — park it at review, render its
 * featured/OG images, fill the SEO meta the publish gate requires.
 *
 * Runs as a BACKGROUND JOB rather than inline in the draft actions for the same
 * reason `social.autoimage` does: two real image renders plus an LLM metadata
 * pass is a minute of provider time, and the draft generation the user is
 * already waiting on takes ~40s of its own. Hanging the "Draft this" click on
 * all of it invites a proxy timeout, and a timeout there would look exactly
 * like the stall this work exists to remove.
 *
 * The autopilot calls `completeFreshDraftCore` directly instead — it runs in a
 * sweep with no request to keep alive, and its CycleReport wants the counts.
 */

/** Write an article from an idea in the background: how /api/v1/articles starts one (2026-12-26). */
export const DRAFT_IDEA_JOB = "blog.draftidea";

let registered = false;

export function registerBlogDraftJobs() {
  if (registered) return;
  registered = true;

  jobs.register<{ workspaceId: string; postId: string }>("blog.finishdraft", async ({ workspaceId, postId }, ctx) => {
    await ctx.progress(0.1);
    const { completeFreshDraftCore } = await import("@/lib/blog-autopilot");
    const out = await completeFreshDraftCore(workspaceId, postId, { once: ctx.once });
    ctx.log(`advanced=${out.advanced} images=${out.imagesGenerated} seo=${out.seoOptimized}`);
    await ctx.progress(1);
  });

  jobs.register<{ workspaceId: string; ideaId: string; actorId: string }>(DRAFT_IDEA_JOB, async ({ workspaceId, ideaId, actorId }, ctx) => {
    await ctx.progress(0.1);
    const { draftIdeaCore } = await import("@/lib/idea-drafting");
    const r = await draftIdeaCore(workspaceId, ideaId, { from: ["discovered", "approved"], actorId, finish: "job" });
    if (r.ok) { ctx.log(`drafted ${r.postId}`); return; }
    // Trying again helps only when the writer didn't answer; the rest is a decision or somebody else's draft.
    if (r.reason === "refused" || r.reason === "error") throw new Error(r.message);
    ctx.log(r.message);
  });

  jobs.register<{ workspaceId: string; postId: string; to: string; actorId: string | null }>("blog.translate", async (p, ctx) => {
    const { translateArticle } = await import("@/lib/translate-article");
    ctx.log(`made ${await translateArticle(p, ctx)}`);
  });
}
