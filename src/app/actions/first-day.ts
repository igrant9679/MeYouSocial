"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { FIRST_DAY_KEY } from "@/lib/first-day";

// The Inbox's first-day list (lib/first-day.ts): hidden or brought back for this person, in this workspace. Their own
// view, so nothing else changes.

export async function hideFirstDayAction() {
  const { workspace, user } = await requireRole("ADMIN");
  await db.elsieDismissal.upsert({
    where: { workspaceId_userId_key: { workspaceId: workspace.id, userId: user.id, key: FIRST_DAY_KEY } },
    create: { workspaceId: workspace.id, userId: user.id, key: FIRST_DAY_KEY },
    update: {},
  });
  revalidatePath("/inbox");
  redirect("/inbox?flash=" + encodeURIComponent("Set-up list hidden. How things are, the second tab here, can bring it back."));
}

export async function showFirstDayAction() {
  const { workspace, user } = await requireRole("ADMIN");
  await db.elsieDismissal.deleteMany({ where: { workspaceId: workspace.id, userId: user.id, key: FIRST_DAY_KEY } });
  revalidatePath("/inbox");
  redirect("/inbox");
}
