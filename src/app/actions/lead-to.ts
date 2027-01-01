"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { LEAD_TO_CARD, leadLine } from "@/lib/social/lead-to";
import { saveLeadTo } from "@/lib/social/lead-to-data";
import { db } from "@/lib/db";
import { pressSays } from "@/lib/press-says";

/**
 * Settings → Automation → Where posts lead: the pages an admin named, each opened before it is kept.
 * ⚠ A refusal is the answer, not a redirect: a new address draws the page afresh, and every address typed was gone with it.
 */
export async function saveLeadToAction(_was: string | null, formData: FormData): Promise<string | null> {
  const { workspace } = await requireRole("ADMIN");
  const topics: Record<string, string> = {};
  for (const [k, v] of formData) if (k.startsWith("topic:") && typeof v === "string") topics[k.slice("topic:".length)] = v;
  const r = await saveLeadTo(workspace.id, { on: formData.get("on") === "on", x: formData.get("x") === "on", page: String(formData.get("page") ?? ""), topics });
  if (!r.ok) return r.message;
  revalidatePath("/setup", "layout");
  revalidatePath("/social", "layout");
  const active = await db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, select: { id: true } });
  const line = leadLine(r.to, active.map((t) => t.id));
  pressSays(LEAD_TO_CARD, "ok", r.to.on ? `From now on the posts the engine writes lead to your website: ${line.charAt(0).toLowerCase()}${line.slice(1)}. Posts already written stay as they are.` : "Saved. The posts the engine writes carry no link of their own.");
}
