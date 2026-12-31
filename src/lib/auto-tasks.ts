import { db } from "@/lib/db";
import { notify } from "@/lib/notify";

/**
 * Auto-created production tasks — pipeline events become work items so nothing
 * waits in silence. Rules are workspace-configurable (Setting
 * `production:autotasks`, edited on the Tasks page), and every auto-task is
 * deduped against open tasks with the same title so retry loops can't spam the
 * board.
 *
 * Assignment is deliberately conservative: the post's reviewer or author when
 * one exists, else the first admin — never a guess between peers.
 */

export type AutoTaskRules = {
  reviewTask: boolean;     // post reaches draft_review → task for the reviewer
  assetTask: boolean;      // post reaches final approval missing images → task
  renderFailTask: boolean; // video render failed → task
  wipLimit: number;        // in-progress column limit on the task board
};

export const DEFAULT_AUTO_RULES: AutoTaskRules = {
  reviewTask: true,
  assetTask: true,
  renderFailTask: true,
  wipLimit: 5,
};

export async function getAutoTaskRules(workspaceId?: string): Promise<AutoTaskRules> {
  try {
    // Multi-tenant: rules are per-workspace (they were a global singleton once,
    // which leaked one company's board policy onto every other tenant).
    const { getSetting } = await import("@/lib/settings");
    const value = await getSetting("production:autotasks", workspaceId);
    if (!value) return { ...DEFAULT_AUTO_RULES };
    const raw = JSON.parse(value) as Partial<AutoTaskRules>;
    const wip = Number(raw.wipLimit);
    return {
      reviewTask: raw.reviewTask !== false,
      assetTask: raw.assetTask !== false,
      renderFailTask: raw.renderFailTask !== false,
      wipLimit: Number.isFinite(wip) && wip >= 1 && wip <= 20 ? Math.round(wip) : DEFAULT_AUTO_RULES.wipLimit,
    };
  } catch {
    return { ...DEFAULT_AUTO_RULES };
  }
}

async function firstAdmin(workspaceId: string): Promise<string | null> {
  const admin = await db.membership.findFirst({
    where: { workspaceId, role: "ADMIN", status: "active" },
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });
  return admin?.userId ?? null;
}

/** Create the task unless an open one with this exact title already exists. */
async function createUnlessOpen(params: {
  workspaceId: string;
  title: string;
  description: string;
  assigneeId: string | null;
  dueInDays?: number;
}): Promise<boolean> {
  const exists = await db.task.count({
    where: { workspaceId: params.workspaceId, title: params.title, status: { not: "done" } },
  });
  if (exists) return false;
  const dueDate = params.dueInDays ? new Date(Date.now() + params.dueInDays * 86400000) : null;
  const task = await db.task.create({
    data: {
      workspaceId: params.workspaceId,
      title: params.title.slice(0, 200),
      description: params.description.slice(0, 1000),
      assigneeId: params.assigneeId,
      dueDate,
    },
  });
  if (params.assigneeId) {
    await notify({
      workspaceId: params.workspaceId,
      kind: "assigned",
      title: params.title,
      body: params.description.slice(0, 200),
      path: "/production/tasks",
      entityType: "task",
      entityId: task.id,
      userIds: [params.assigneeId],
    });
  }
  return true;
}

/** Post entered draft_review → the reviewer owns reading it. */
export async function autoTaskForReview(workspaceId: string, post: { id: string; title: string; reviewerId: string | null }) {
  const rules = await getAutoTaskRules(workspaceId);
  if (!rules.reviewTask) return;
  const assignee = post.reviewerId ?? (await firstAdmin(workspaceId));
  await createUnlessOpen({
    workspaceId,
    title: `Review: ${post.title}`,
    description: `The draft is parked at review. Open it at /blog/${post.id} — Before it goes out lists the checks, each with Fix, and Review holds the citations and comments.`,
    assigneeId: assignee,
    dueInDays: 2,
  });
}

/** Post reached final approval but the image gate would block it. */
export async function autoTaskForAssets(
  workspaceId: string,
  post: { id: string; title: string; createdById: string | null; reviewerId: string | null },
) {
  const rules = await getAutoTaskRules(workspaceId);
  if (!rules.assetTask) return;
  const assignee = post.createdById ?? post.reviewerId ?? (await firstAdmin(workspaceId));
  await createUnlessOpen({
    workspaceId,
    title: `Images needed: ${post.title}`,
    description: `Publishing is blocked until the featured and OG images are attached and approved. Fix them under Pictures at /blog/${post.id}?open=pictures.`,
    assigneeId: assignee,
    dueInDays: 1,
  });
}

/** A render failed — someone should look before the retry loop burns budget. */
export async function autoTaskForRenderFailure(workspaceId: string, render: { id: string; title: string; error?: string | null }) {
  const rules = await getAutoTaskRules(workspaceId);
  if (!rules.renderFailTask) return;
  await createUnlessOpen({
    workspaceId,
    title: `Render failed: ${render.title}`,
    description: `${render.error ?? "Provider error"} — inspect and retry at /videos/${render.id}.`,
    assigneeId: await firstAdmin(workspaceId),
    dueInDays: 1,
  });
}

/**
 * Close auto-tasks the pipeline has moved past (audit VID-16): a review task
 * for an article no longer at review, an images task for one that published,
 * a render-failed task for a render that has since finished or gone. Each
 * auto-task's description carries its link, which is how it's matched — the
 * titles change when articles are renamed. Idempotent; run by the cycle and
 * when the Tasks page opens.
 */
export async function closeStaleAutoTasks(workspaceId: string): Promise<number> {
  const open = await db.task.findMany({
    where: { workspaceId, status: { not: "done" }, OR: [{ title: { startsWith: "Review: " } }, { title: { startsWith: "Images needed: " } }, { title: { startsWith: "Render failed: " } }] },
    select: { id: true, title: true, description: true },
    take: 200,
  });
  const stale: string[] = [];
  for (const t of open) {
    const d = t.description ?? "";
    const post = d.match(/\/blog\/([A-Za-z0-9]+)\?tab=(review|assets)/);
    if (post) {
      const p = await db.blogPost.findFirst({ where: { id: post[1], workspaceId }, select: { status: true } });
      if (!p || (post[2] === "review" ? p.status !== "draft_review" : p.status === "published")) stale.push(t.id);
      continue;
    }
    const render = d.match(/\/videos\/([A-Za-z0-9]+)/);
    if (render && t.title.startsWith("Render failed: ")) {
      const r = await db.videoRender.findFirst({ where: { id: render[1], workspaceId }, select: { status: true } });
      if (!r || r.status === "done") stale.push(t.id);
    }
  }
  if (!stale.length) return 0;
  const r = await db.task.updateMany({ where: { id: { in: stale }, workspaceId }, data: { status: "done" } });
  return r.count;
}
