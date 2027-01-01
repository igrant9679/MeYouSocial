import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import type { IdeaFormat } from "@/lib/ideas-board";

/**
 * Approving and rejecting ideas, for the board's bulk bar and for "Sort them all at once" alike. Each table keeps its own
 * rules — the open states its card's buttons allow — so a press for many can't do what no single button could (approve a
 * drafted idea into a second article, reject a video that has a script).
 */
export const RULES: Record<IdeaFormat, { waiting: string; approve: { from: string[]; to: string }; reject: { from: string[]; to: string }; open: string[] }> = {
  article: { waiting: "discovered", approve: { from: ["discovered", "rejected"], to: "approved" }, reject: { from: ["discovered", "approved"], to: "rejected" }, open: ["discovered", "approved", "rejected"] },
  video: { waiting: "new", approve: { from: ["new", "archived"], to: "approved" }, reject: { from: ["new", "approved"], to: "archived" }, open: ["new", "approved", "archived"] },
  social: { waiting: "discovered", approve: { from: ["discovered", "rejected"], to: "approved" }, reject: { from: ["discovered", "approved"], to: "rejected" }, open: ["discovered", "approved", "rejected"] },
};
export type Selected = Record<IdeaFormat, string[]>;

/**
 * Only rows in a state the press may move from, claimed in the same conditional update, each recorded like its card's
 * button. `waitingOnly`: leaves alone whatever somebody decided since the page was drawn.
 */
export async function moveIdeas(workspaceId: string, actorId: string, which: "approve" | "reject", sel: Selected, waitingOnly = false): Promise<{ changed: number; keys: string[]; channels: string[] }> {
  let changed = 0;
  const keys: string[] = [], channels = new Set<string>();
  const rule = (f: IdeaFormat) => ({ to: RULES[f][which].to, from: waitingOnly ? [RULES[f].waiting] : RULES[f][which].from });

  if (sel.article.length) {
    const { from, to } = rule("article");
    const rows = await db.blogIdea.findMany({ where: { id: { in: sel.article }, workspaceId, status: { in: from } }, select: { id: true, status: true, title: true } });
    if (rows.length) {
      changed += (await db.blogIdea.updateMany({ where: { id: { in: rows.map((r) => r.id) }, workspaceId, status: { in: from } }, data: { status: to } })).count;
      for (const r of rows) {
        keys.push(`article:${r.id}`);
        await writeAudit({ workspaceId, actorId, action: to === "approved" ? "ideas.approved" : "ideas.rejected", entityType: "blog_idea", entityId: r.id, meta: { from: r.status, title: r.title, bulk: true } });
      }
    }
  }

  if (sel.video.length) {
    const { from, to } = rule("video");
    const rows = await db.idea.findMany({ where: { id: { in: sel.video }, channel: { workspaceId }, status: { in: from } }, select: { id: true, status: true, title: true, channelId: true } });
    if (rows.length) {
      changed += (await db.idea.updateMany({ where: { id: { in: rows.map((r) => r.id) }, status: { in: from } }, data: { status: to } })).count;
      for (const r of rows) {
        keys.push(`video:${r.id}`);
        channels.add(r.channelId);
        await writeAudit({ workspaceId, actorId, action: to === "approved" ? "ideas.approved" : "ideas.rejected", entityType: "video_idea", entityId: r.id, meta: { from: r.status, to, title: r.title, bulk: true } });
      }
    }
  }

  if (sel.social.length) {
    const { from, to } = rule("social");
    const rows = await db.socialIdea.findMany({ where: { id: { in: sel.social }, workspaceId, status: { in: from } }, select: { id: true, status: true } });
    if (rows.length) {
      changed += (await db.socialIdea.updateMany({
        where: { id: { in: rows.map((r) => r.id) }, workspaceId, status: { in: from } },
        data: { status: to, ...(to === "approved" ? { approvedAt: new Date() } : {}) },
      })).count;
      for (const r of rows) {
        keys.push(`social:${r.id}`);
        await writeAudit({ workspaceId, actorId, action: to === "approved" ? "social.idea_approved" : "social.idea_rejected", entityType: "social_idea", entityId: r.id, meta: { from: r.status, bulk: true } });
      }
    }
  }
  return { changed, keys, channels: [...channels] };
}
