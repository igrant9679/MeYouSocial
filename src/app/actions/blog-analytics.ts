"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { analyticsReturn } from "@/lib/measure-tabs-view";

/**
 * Manual analytics snapshots (Spark FR-14 port). Operator-entered numbers only
 * — the app never invents metrics; GSC/GA4 connectors replace this later.
 */

export async function recordSnapshotAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { workspace } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id } });
  const land = landing(formData);
  if (!post) land("That article isn't in this workspace any more.", false);

  const num = (k: string, float = false) => {
    const raw = String(formData.get(k) ?? "").trim();
    if (!raw) return null;
    const n = float ? parseFloat(raw) : parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const data = {
    impressions: num("impressions"),
    clicks: num("clicks"),
    position: num("position", true),
    sessions: num("sessions"),
    conversions: num("conversions"),
  };
  // Nothing typed used to return without a word; it says so now (2026-12-11).
  if (Object.values(data).every((v) => v === null)) land("Type at least one number — impressions, clicks or position — then Save.", false);
  // ⚠ MEA-17: a reading is ONE day's numbers (the metrics spine sums rows),
  // and it lands on the day named — undated, a typed 28-day total was added
  // on top of the synced day. A day the sync already covers is refused.
  const dayRaw = String(formData.get("day") ?? "").trim();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dayRaw) ? new Date(`${dayRaw}T00:00:00.000Z`) : null;
  const back = (msg: string) => land(msg, false);
  if (!day || Number.isNaN(day.getTime()) || day.getTime() > Date.now()) back("Pick the day these numbers are for — one day's figures, not a total.");
  const synced = await db.blogSnapshot.count({ where: { postId, source: { not: "manual" }, capturedAt: { gte: day!, lt: new Date(day!.getTime() + 86_400_000) } } });
  if (synced) back("Search Console or GA4 already recorded that day for this post — a typed figure would be counted twice.");
  await db.blogSnapshot.create({ data: { postId, capturedAt: day!, source: "manual", ...data } });
  revalidatePath("/blog/analytics");
  land(`Recorded ${dayRaw} for “${post!.title}”.`, true);
}

/** FR-14 hard constraint: shield a top performer from regeneration. */
export async function toggleProtectAction(formData: FormData) {
  const postId = String(formData.get("postId"));
  const { workspace } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id } });
  const land = landing(formData);
  if (!post) land("That article isn't in this workspace any more.", false);
  await db.blogPost.update({
    where: { id: post!.id },
    data: { protectedFromRewrite: !post!.protectedFromRewrite },
  });
  revalidatePath("/blog/analytics");
  revalidatePath(`/blog/${post!.id}`);
  land(post!.protectedFromRewrite ? `“${post!.title}” can be rewritten again.` : `“${post!.title}” is protected from rewrites.`, true);
}

/**
 * Where Article analytics' two forms land (2026-12-11, one screen): the same chip and article (`analyticsReturn` keeps
 * only those), with a sentence for the layout's FlashBanner — `flash` / `flashErr`, never `ok` / `err` (see
 * delete-entity.ts for why).
 */
function landing(formData: FormData) {
  const to = analyticsReturn(String(formData.get("back") ?? ""));
  return (msg: string, ok: boolean): never => redirect(`${to}${to.includes("?") ? "&" : "?"}${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}`);
}
