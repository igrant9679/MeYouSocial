"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { isGloballyPaused } from "@/lib/governance";
import { jobs } from "@/lib/jobs";
import { ownKeyStop } from "@/lib/own-key";
import { TRANSLATE_JOB, translateRef, versionsOf } from "@/lib/translate-article";
import { cantTranslate } from "@/lib/translate-text";
import { languageName } from "@/lib/writing-language";

/** "Make it" on an article's Another language card: starts the job and says what will happen (lib/translate-article.ts). */
export async function translateArticleAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id"));
  const to = String(formData.get("to") ?? "");
  const done = (message: string, kind: "flash" | "flashErr" = "flash"): never => redirect(`/blog/${id}?${kind}=${encodeURIComponent(message)}#languages`);
  const v = await versionsOf(workspace.id, id);
  if (!v) redirect("/blog");
  if (await isGloballyPaused(workspace.id)) done("Everything is paused for this workspace, so nothing was started.", "flashErr");
  const noKey = await ownKeyStop(workspace.id);
  if (noKey) done(noKey, "flashErr");
  const why = cantTranslate({ body: v.post.body, to, own: v.own, made: v.others.map((o) => o.language) });
  if (why) done(why, "flashErr");
  await jobs.enqueue(TRANSLATE_JOB, { workspaceId: workspace.id, postId: id, to, actorId: user.id }, { refId: translateRef(v.root, to), workspaceId: workspace.id, maxAttempts: 2 });
  revalidatePath(`/blog/${id}`);
  done(`Making the version in ${languageName(to)}. It takes a few minutes, and appears here as a new article that waits for you.`);
}
