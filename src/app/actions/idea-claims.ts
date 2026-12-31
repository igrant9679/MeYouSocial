"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { changeIdea, ideaFine, ideaPage, ideaWithout } from "@/lib/idea-claims-run";
import { isIdeaFormat } from "@/lib/ideas-board";
import { reviewReturn } from "@/lib/ideas-review";

/** An editor's answer about an idea that states something nobody has a source for: it's fine, say it without this, or their own words. */
export async function settleIdeaClaimAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const text = (k: string) => String(formData.get(k) ?? "");
  const format = text("format"), id = text("id");
  if (!isIdeaFormat(format)) return;
  const say = text("say");
  const r = say === "without" ? await ideaWithout(workspace.id, format, id, user.id)
    : say === "change" ? await changeIdea(workspace.id, format, id, text("seen"), { title: text("title"), why: text("why") }, user.id)
    : await ideaFine(workspace.id, format, id, user.id);
  revalidatePath("/ideas", "layout");
  const page = await ideaPage(workspace.id, format, id);
  revalidatePath(page);
  redirect(reviewReturn(formData.get("back"), r.ok ? "ok" : "err", r.said) ?? `${page}?${r.ok ? "flash" : "flashErr"}=${encodeURIComponent(r.said)}`);
}
