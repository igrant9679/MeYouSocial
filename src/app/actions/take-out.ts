"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { advanceIfReadyCore } from "@/lib/blog-gates";
import { inboxReturn } from "@/lib/inbox-queue";
import type { Ref } from "@/lib/take-out-run";

const refOf = (formData: FormData): Ref => ({ kind: formData.get("kind") === "claim" ? "claim" : "finding", id: String(formData.get("id") ?? "") });
const groupOf = (ref: Ref) => (ref.kind === "claim" ? "review" : "improve");

/** Find what the article says that nobody can back. Shows it; changes nothing. */
export async function findTakeOutAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const { findTakeOut } = await import("@/lib/take-out-run");
  const r = await findTakeOut(workspace.id, refOf(formData), user.id);
  if (r) revalidatePath(`/blog/${r.postId}`);
  revalidatePath("/inbox");
  const back = r ? inboxReturn(formData.get("back")) : inboxReturn(formData.get("back"), "err", "That isn't open any more: someone answered, sourced or dropped it.");
  if (back) redirect(back);
}

/** Take out what the person was just shown. */
export async function takeOutAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const ref = refOf(formData);
  const { applyTakeOut } = await import("@/lib/take-out-run");
  const r = await applyTakeOut(workspace.id, ref, String(formData.get("at") ?? ""), user.id, formData.getAll("words").map(String));
  if (r.ok) await advanceIfReadyCore(workspace.id, r.postId, "took out what nobody could back");
  if (r.postId) revalidatePath(`/blog/${r.postId}`);
  revalidatePath("/inbox");
  revalidatePath("/publish");
  const said = r.ok
    ? `${r.places ? `Taken out of ${r.places === 1 ? "one place" : `${r.places} places`} in the article` : ""}${r.worded ? `${r.places ? ", and " : "The article has "}new words ${r.places ? "are " : ""}in ${r.worded === 1 ? "one place" : `${r.worded} places`}` : ""}.${r.left ? ` ${r.left === 1 ? "One place" : `${r.left} places`} you were shown still ${r.left === 1 ? "says" : "say"} it: reword ${r.left === 1 ? "it" : "them"} yourself.` : ""}${r.live ? " The page on your site still says it until you update it there." : ""}`
    : r.reason;
  const back = inboxReturn(formData.get("back"), r.ok ? "ok" : "err", said);
  if (back) redirect(back);
  if (r.postId) redirect(`/blog/${r.postId}?open=${groupOf(ref)}&${r.ok ? "flash" : "flashErr"}=${encodeURIComponent(said)}#${groupOf(ref)}`);
}
