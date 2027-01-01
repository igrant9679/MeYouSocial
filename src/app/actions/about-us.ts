"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { pressSays } from "@/lib/press-says";
import { setWorkspaceSetting } from "@/lib/settings";
import { ABOUT_CARD, ABOUT_KEY, readAbout } from "@/lib/social/about-us";

/** Settings → Automation → How often posts are about you. */
export async function saveAboutUsAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const to = readAbout(JSON.stringify({ every: Number(formData.get("every")), also: formData.getAll("also").map(String) }));
  // ⚠ Saved as it comes too: a decision, which the Inbox's "Not in use yet" keeps to.
  await setWorkspaceSetting(workspace.id, ABOUT_KEY, JSON.stringify(to));
  revalidatePath("/setup", "layout");
  revalidatePath("/ideas", "layout");
  pressSays(ABOUT_CARD, "ok", to.every ? `From now on ${to.every === 2 ? "about every other post" : "about one post in three"} the engine writes is about you, and the others are for the reader. Posts already written stay as they are.` : "Saved. The engine doesn't count how many posts are about you.");
}
