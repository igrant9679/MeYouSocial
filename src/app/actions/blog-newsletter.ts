"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { GenerationPausedError } from "@/lib/governance";
import { restoreNewsletter, saveNewsletter, writeNewsletter, type NewsletterResult } from "@/lib/newsletter";
import type { NewsletterText } from "@/lib/newsletter-text";

// The email to subscribers on an article (lib/newsletter.ts). Each answers in words; none of them sends anything.

export async function writeNewsletterAction(postId: string): Promise<NewsletterResult> {
  const { workspace, user } = await requireRole("EDITOR");
  try {
    const r = await writeNewsletter(workspace.id, String(postId), user.id);
    revalidatePath(`/blog/${postId}`);
    return r;
  } catch (e) {
    // Paused, on hold, or waiting for the workspace's own key: each says which.
    if (e instanceof GenerationPausedError) return { ok: false, message: e.message };
    console.error("[newsletter]", e instanceof Error ? e.message : e);
    return { ok: false, message: "The email wasn't written: something went wrong here. Try again." };
  }
}

export async function saveNewsletterAction(postId: string, at: string, t: NewsletterText): Promise<NewsletterResult> {
  const { workspace } = await requireRole("EDITOR");
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const r = await saveNewsletter(workspace.id, String(postId), s(at), { subject: s(t?.subject), preview: s(t?.preview), body: s(t?.body), button: s(t?.button) });
  revalidatePath(`/blog/${postId}`);
  return r;
}

export async function restoreNewsletterAction(postId: string, at: string): Promise<NewsletterResult> {
  const { workspace } = await requireRole("EDITOR");
  const r = await restoreNewsletter(workspace.id, String(postId), String(at));
  revalidatePath(`/blog/${postId}`);
  return r;
}
