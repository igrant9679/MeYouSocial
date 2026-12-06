"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { inboxReturn, isInboxKey } from "@/lib/inbox-queue";

// Snooze and assign on the Inbox (E-SHL-03). An item key names a card —
// post:<id> · article:<postId> · image:<id> · citation:<id> · invite:<id>
// (lib/inbox.ts `inboxKey`). Keys are only ever matched against this
// workspace's own items, so a made-up one stores nothing anyone sees.
//
// Both take the queue's `back` (lib/inbox-queue.ts `inboxReturn`, the Inbox's
// own address or nothing): the queue shows one item, so a press has to say
// which item comes next. Without it the page is refreshed where it stands.

const SNOOZE_DAYS: Record<string, number> = { "1d": 1, "3d": 3, "1w": 7 };

/** Set an item aside for a day, three days or a week — this person's Inbox only. `for=wake` brings it back. */
export async function snoozeInboxItemAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const itemKey = String(formData.get("key") ?? "");
  const length = String(formData.get("for") ?? "");
  if (!isInboxKey(itemKey)) return;
  const where = { workspaceId_userId_itemKey: { workspaceId: workspace.id, userId: user.id, itemKey } };
  if (length === "wake") {
    await db.inboxSnooze.deleteMany({ where: { workspaceId: workspace.id, userId: user.id, itemKey } });
  } else {
    const days = SNOOZE_DAYS[length];
    if (!days) return;
    const until = new Date(Date.now() + days * 86_400_000);
    await db.inboxSnooze.upsert({ where, create: { workspaceId: workspace.id, userId: user.id, itemKey, until }, update: { until } });
  }
  revalidatePath("/inbox");
  const back = inboxReturn(formData.get("back"));
  if (back) redirect(back);
}

/** Take an item (`intent=take`, from whoever had it) or let it go (`intent=release`, your own only). */
export async function assignInboxItemAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const itemKey = String(formData.get("key") ?? "");
  const intent = String(formData.get("intent") ?? "");
  if (!isInboxKey(itemKey)) return;
  if (intent === "take") {
    await db.inboxAssignment.upsert({
      where: { workspaceId_itemKey: { workspaceId: workspace.id, itemKey } },
      create: { workspaceId: workspace.id, itemKey, userId: user.id },
      update: { userId: user.id },
    });
  } else if (intent === "release") {
    await db.inboxAssignment.deleteMany({ where: { workspaceId: workspace.id, itemKey, userId: user.id } });
  } else return;
  revalidatePath("/inbox");
  const back = inboxReturn(formData.get("back"));
  if (back) redirect(back);
}
