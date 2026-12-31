"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { isGloballyPaused } from "@/lib/governance";
import { runContentAuditCore } from "@/lib/content-audit";
import { auditReturn } from "@/lib/articles-tabs-view";
import { PAUSED_SAYS, pressSays } from "@/lib/press-says";

/**
 * FR-15 actions. Nothing here changes the live site — the strongest action is
 * turning a finding into an idea for a human to pick up.
 */

/** The redesigned page (2026-12-10) sends `back` = the view with the NEXT row open; only /blog/audit is accepted. */
function backTo(formData: FormData): void {
  const back = formData.get("back");
  if (typeof back === "string" && back) redirect(auditReturn(back));
}

export async function runContentAuditAction() {
  const { workspace } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) pressSays("/blog/audit", "err", PAUSED_SAYS);
  const r = await runContentAuditCore(workspace.id);
  revalidatePath("/blog/audit");
  if (!r.scanned) pressSays("/blog/audit", "err", r.note ?? "No live post was found to read.");
  pressSays("/blog/audit", "ok", `${r.scanned} live post${r.scanned === 1 ? "" : "s"} read.${r.note ? ` ${r.note}` : ""}`);
}

export async function setAuditItemStatusAction(formData: FormData) {
  const id = String(formData.get("id"));
  const status = String(formData.get("status"));
  if (!["open", "actioned", "dismissed"].includes(status)) return;
  const { workspace } = await requireRole("EDITOR");
  await db.contentAuditItem.updateMany({ where: { id, workspaceId: workspace.id }, data: { status } });
  revalidatePath("/blog/audit");
  backTo(formData);
}

/** Turn an audit finding into a tracked idea so the fix enters the pipeline. */
export async function auditItemToIdeaAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  const item = await db.contentAuditItem.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!item || item.recommendation === "keep") return;

  const verb = item.recommendation === "merge" ? "Merge" : item.recommendation === "retire" ? "Retire" : "Rewrite";
  const title = `${verb}: ${item.title}`.slice(0, 200);
  const exists = await db.blogIdea.count({ where: { workspaceId: workspace.id, title } });
  if (!exists) {
    // A rewrite of an article this app published — on WordPress or by hand at
    // this link — revises that article in place (lib/idea-drafting.ts). Any
    // other page, and every merge or retire, is a change a person makes on the
    // site; the idea says so instead of drafting.
    const bare = item.url.replace(/\/+$/, "");
    const own = item.recommendation === "rewrite"
      ? await db.blogPost.findFirst({
          where: { workspaceId: workspace.id, status: "published", publishedUrl: { in: [bare, `${bare}/`] } },
          select: { id: true },
        })
      : null;
    await db.blogIdea.create({
      data: {
        workspaceId: workspace.id,
        title,
        angle: item.reason?.slice(0, 500) ?? null,
        source: "refresh",
        targetPage: item.mergeTargetUrl,
        refreshPostId: own?.id ?? null,
      },
    });
  }
  await db.contentAuditItem.update({ where: { id }, data: { status: "actioned" } });
  revalidatePath("/blog/audit");
  revalidatePath("/ideas");
  backTo(formData);
}

export async function clearContentAuditAction() {
  const { workspace } = await requireRole("ADMIN");
  await db.contentAuditItem.deleteMany({ where: { workspaceId: workspace.id } });
  revalidatePath("/blog/audit");
}
