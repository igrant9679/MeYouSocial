"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { settleUnsourced } from "@/lib/unsourced";

/** What an editor says about statements with no source: they need one (each becomes a claim), or they are fine. The article's text stays as it is. */
export async function settleUnsourcedAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const asked = formData.get("say") === "ask";
  const n = await settleUnsourced(workspace.id, id, formData.getAll("claim").map(String), asked, user.id);
  revalidatePath(`/blog/${id}`);
  revalidatePath("/publish");
  revalidatePath("/inbox");
  const said = !n
    ? "That isn't in the article any more, or somebody has dealt with it."
    : asked
      ? `${n === 1 ? "It is" : `All ${n} are`} listed under Citations now: find a source, or take ${n === 1 ? "it" : "each"} out.`
      : "Noted as fine. It won't be listed again.";
  redirect(`/blog/${encodeURIComponent(id)}?open=review&${n ? "flash" : "flashErr"}=${encodeURIComponent(said)}#citations`);
}
