"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { inboxReturn } from "@/lib/inbox-queue";
import { NOT_IN_USE_AT, UNUSED_KEY, UNUSED_PREFIX, unusedKey } from "@/lib/not-in-use";

// "Not for us" on the Inbox's Not in use yet list, and its way back: this person's own view, in this workspace. Any role.

const done = (formData: FormData, line: string): never => {
  revalidatePath("/inbox");
  const at = inboxReturn(formData.get("back")) ?? NOT_IN_USE_AT; // beside the queue: the item that was open stays open
  const [path, hash] = at.split("#");
  redirect(`${path}${path.includes("?") ? "&" : "?"}flash=${encodeURIComponent(line)}${hash ? `#${hash}` : ""}`);
};

export async function putAwayUnusedAction(formData: FormData) {
  const { workspace, user } = await requireMembership();
  const key = unusedKey(String(formData.get("id") ?? ""));
  if (!UNUSED_KEY.test(key)) return done(formData, "That one couldn't be put away. Reload the page and try again.");
  await db.elsieDismissal.upsert({
    where: { workspaceId_userId_key: { workspaceId: workspace.id, userId: user.id, key } },
    create: { workspaceId: workspace.id, userId: user.id, key },
    update: {},
  });
  return done(formData, "Put away, for you only. How things are, the last tab here, can bring it back.");
}

export async function bringBackUnusedAction(formData: FormData) {
  const { workspace, user } = await requireMembership();
  const { count } = await db.elsieDismissal.deleteMany({ where: { workspaceId: workspace.id, userId: user.id, key: { startsWith: UNUSED_PREFIX } } });
  return done(formData, count === 1 ? "It is back on the list." : "They are back on the list.");
}
