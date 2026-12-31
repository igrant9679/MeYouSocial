"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { CHANGED, keepWhole, writeDescription } from "@/lib/broken-descriptions";

/** An editor's press on a search description that breaks off: keep its whole sentences (one article or several), or have a new one written. */
export async function mendDescriptionAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const ids = formData.getAll("id").map(String), was = formData.getAll("was").map(String);
  const again = formData.get("how") === "write";
  let ok: string | null = null, err: string | null = null;
  const wrote = again ? await writeDescription(workspace.id, ids[0] ?? "", was[0] ?? "", user.id) : null;
  if (wrote && "problem" in wrote) err = wrote.problem;
  const n = again ? (err ? 0 : 1) : await keepWhole(workspace.id, ids.map((id, i) => ({ id, was: was[i] ?? "" })), user.id);
  if (n) ok = wrote && "now" in wrote ? `The new search description of “${wrote.title}” reads: “${wrote.now}”` : n === 1 ? "The search description ends on a whole sentence now." : `${n} search descriptions end on a whole sentence now.`;
  else err ??= CHANGED;
  for (const p of ["/publish", "/blog", "/inbox", ...ids.map((id) => `/blog/${id}`)]) revalidatePath(p);
  const said = `${ok ? "flash" : "flashErr"}=${encodeURIComponent((ok ?? err)!)}`;
  redirect(formData.get("on") === "article" ? `/blog/${encodeURIComponent(ids[0] ?? "")}?open=search&${said}` : `/publish?${said}#descriptions`);
}
