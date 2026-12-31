"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { GenerationPausedError } from "@/lib/governance";
import { draftFromSlides, restoreSlides, saveSlides, writeSlides, type SlidesPost, type SlidesResult } from "@/lib/slides";
import { SLIDES_MAX, type SlidesText } from "@/lib/slides-text";

// Slides from an article (lib/slides.ts). Each answers in words; none of them sends anything.

export async function writeSlidesAction(postId: string): Promise<SlidesResult> {
  const { workspace, user } = await requireRole("EDITOR");
  try {
    const r = await writeSlides(workspace.id, String(postId), user.id);
    revalidatePath(`/blog/${postId}`);
    return r;
  } catch (e) {
    // Paused, on hold, or waiting for the workspace's own key: each says which.
    if (e instanceof GenerationPausedError) return { ok: false, message: e.message };
    console.error("[slides]", e instanceof Error ? e.message : e);
    return { ok: false, message: "The slides weren't written: something went wrong here. Try again." };
  }
}

export async function saveSlidesAction(postId: string, at: string, t: SlidesText): Promise<SlidesResult> {
  const { workspace } = await requireRole("EDITOR");
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const slides = (Array.isArray(t?.slides) ? t.slides : []).slice(0, SLIDES_MAX + 1).map((x) => ({ heading: s(x?.heading, 1_000), text: s(x?.text, 2_000) }));
  const r = await saveSlides(workspace.id, String(postId), s(at, 100), { slides, caption: s(t?.caption, 10_000) });
  revalidatePath(`/blog/${postId}`);
  return r;
}

export async function restoreSlidesAction(postId: string, at: string): Promise<SlidesResult> {
  const { workspace } = await requireRole("EDITOR");
  const r = await restoreSlides(workspace.id, String(postId), String(at));
  revalidatePath(`/blog/${postId}`);
  return r;
}

export async function draftFromSlidesAction(postId: string, at: string): Promise<SlidesPost> {
  const { workspace, user, membership } = await requireRole("EDITOR");
  try {
    const r = await draftFromSlides(workspace.id, String(postId), String(at), { id: user.id, role: membership.role });
    revalidatePath(`/blog/${postId}`);
    revalidatePath("/social", "layout");
    return r;
  } catch (e) {
    console.error("[slides] draft", e instanceof Error ? e.message : e);
    return { ok: false, message: "The slides couldn't be stored just now, so no post was made. Try again in a minute." };
  }
}
