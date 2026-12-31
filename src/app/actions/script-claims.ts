"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { callFine, reword } from "@/lib/script-claims-run";

/** An editor's answer about one statement in a script: it's fine, or say it another way (one short AI call). */
export async function settleScriptClaimAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("scriptId") ?? "");
  const claim = String(formData.get("claim") ?? "");
  let ok: boolean, said: string;
  if (formData.get("say") === "reword") {
    const r = await reword(workspace.id, id, claim, user.id);
    ok = r.ok;
    said = r.ok ? `It now says: “${r.text.slice(0, 200)}” The script as it was is under Versions.` : r.reason;
  } else {
    ok = await callFine(workspace.id, id, claim, user.id);
    said = ok ? "Noted as fine. It won't be listed again." : "That isn't in the script any more, or somebody has dealt with it.";
  }
  revalidatePath(`/scripts/${id}`);
  redirect(`/scripts/${encodeURIComponent(id)}?tab=script&${ok ? "flash" : "flashErr"}=${encodeURIComponent(said)}`);
}
