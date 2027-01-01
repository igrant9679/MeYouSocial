"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { pressSays } from "@/lib/press-says";
import { setWorkspaceSetting } from "@/lib/settings";
import { FULLER_CARD, FULLER_KEY, fullerLine, readFuller } from "@/lib/social/fuller";

/** Settings → Automation → Longer posts: the networks that get a fuller text from the engine. None ticked = the same text everywhere. */
export async function saveFullerAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const on = readFuller(formData.getAll("network").map(String).join(","));
  await setWorkspaceSetting(workspace.id, FULLER_KEY, on.join(","));
  revalidatePath("/setup", "layout");
  pressSays(FULLER_CARD, "ok", on.length ? `From now on the engine writes a longer text for ${fullerLine(on)}. Posts already written stay as they are.` : "Saved. The engine's posts say the same on every network.");
}
