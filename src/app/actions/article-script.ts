"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { writeArticleScript } from "@/lib/article-script";
import { minutesFrom } from "@/lib/article-script-text";
import { pressSays, stopWithoutAi } from "@/lib/press-says";

/** "Write the script" on an article's Video script card (lib/article-script.ts). It stays on the article: what is typed there isn't lost. */
export async function articleScriptAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const id = String(formData.get("id") ?? "");
  const back = `/blog/${encodeURIComponent(id)}#video-script`;
  await stopWithoutAi(workspace.id, back);
  const r = await writeArticleScript(workspace.id, id, { channelId: String(formData.get("channelId") ?? ""), minutes: minutesFrom(formData.get("minutes")), actorId: user.id });
  if (!r.ok) pressSays(back, "err", r.message);
  revalidatePath(`/blog/${id}`);
  revalidatePath("/studio");
  revalidatePath("/scripts");
  pressSays(back, "ok", r.said);
}
