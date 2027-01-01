"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { advanceIfReadyCore } from "@/lib/blog-gates";
import { inboxReturn } from "@/lib/inbox-queue";
import { pressSays } from "@/lib/press-says";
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

const plural = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
/** Back to the Inbox's item, or to the article's questions, with a sentence. */
function toQuestions(postId: string, back: FormDataEntryValue | null, kind: "ok" | "err", said: string): never {
  const inbox = inboxReturn(back, kind, said);
  if (inbox) redirect(inbox);
  pressSays(`/blog/${encodeURIComponent(postId)}?open=improve#improve`, kind, said);
}

/** One look for all the article's open questions. Shows what rests on them; changes nothing. */
export async function findAllTakeOutAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const postId = String(formData.get("postId") ?? "");
  const { findAll } = await import("@/lib/take-out-run");
  const r = await findAll(workspace.id, postId, user.id);
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  toQuestions(postId, formData.get("back"), r.ok ? "ok" : "err", !r.ok ? r.reason : r.places
    ? `Found ${plural(r.places, "one place", "places")} that ${r.places === 1 ? "rests" : "rest"} on ${plural(r.questions, "the question", "questions")}. Nothing has changed yet: see “Nobody has the answers?”.`
    : r.more === r.questions ? "The article says nothing that rests on these questions, so they can close. Nothing has changed yet."
    : "No place was found that rests on these questions. Nothing has changed: see “Nobody has the answers?”.");
}

/** Take out what is ticked of what the person was shown, and close the questions that settles. */
export async function takeOutAllAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const postId = String(formData.get("postId") ?? "");
  const words = new Map<number, string>([...formData.entries()].flatMap(([k, v]) => (/^words_\d+$/.test(k) ? [[Number(k.slice(6)), String(v)] as [number, string]] : [])));
  const { applyAll } = await import("@/lib/take-out-run");
  const r = await applyAll(workspace.id, postId, String(formData.get("at") ?? ""), { take: formData.getAll("take").map(Number), words, close: formData.getAll("close").map(String) }, user.id);
  if (r.ok) await advanceIfReadyCore(workspace.id, postId, "took out what nobody could back");
  revalidatePath(`/blog/${postId}`);
  revalidatePath("/inbox");
  revalidatePath("/publish");
  toQuestions(postId, formData.get("back"), r.ok ? "ok" : "err", !r.ok ? r.reason : [
    r.places ? `Taken out of ${plural(r.places, "one place", "places")}${r.worded ? `, and new words in ${plural(r.worded, "one place", "places")}` : ""}.` : r.worded ? `New words are in ${plural(r.worded, "one place", "places")}.` : "",
    `${r.closed === 1 ? "One question" : `${r.closed || "No"} questions`} closed${r.open ? `, ${r.open === 1 ? "one stays" : `${r.open} stay`} open` : ""}.`,
    r.places + r.worded ? "The text as it was is under Versions." : "",
    r.live && r.places + r.worded ? "The page on your site still says it until you update it there." : "",
  ].filter(Boolean).join(" "));
}
