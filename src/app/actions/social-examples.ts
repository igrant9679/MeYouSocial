"use server";

import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { setExample } from "@/lib/social/feed-memory-data";
import { PERF_PATH, withMessage } from "@/lib/measure-tabs-view";

/** Take a post out of what the post writer learns from, or put it back. The post and its results stay as they are. */
export async function leaveOutExampleAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const back = String(formData.get("back") ?? "");
  const to = back === PERF_PATH || back.startsWith(`${PERF_PATH}?`) ? back : PERF_PATH;
  const use = formData.get("use") === "1";
  const done = await setExample(workspace.id, String(formData.get("id") ?? ""), use, user.id);
  redirect(withMessage(to, done ? "ok" : "err", !done ? "That post isn't in this workspace." : use ? "The post writer learns from that post again." : "The post writer no longer learns from that post."));
}
