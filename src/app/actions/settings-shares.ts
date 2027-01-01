"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { shareSettings, stopSettingsShare } from "@/lib/settings-shares";

// Admin-only: let another workspace use this one's settings, and end that. The rules live in lib/settings-shares.ts and
// are checked there, on the server.

const back = (kind: "flash" | "flashErr", msg: string): never => {
  revalidatePath("/", "layout");
  redirect(`/admin/settings?${kind}=${encodeURIComponent(msg)}#shared-settings`);
};

export async function shareSettingsAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const toWorkspaceId = String(formData.get("to") ?? "");
  if (!toWorkspaceId) back("flashErr", "Choose the workspace to share with.");
  const res = await shareSettings({ fromWorkspaceId: workspace.id, toWorkspaceId, groups: formData.getAll("group").map(String).slice(0, 20), actorId: user.id });
  if (!res.ok) return back("flashErr", res.error);
  const not = res.skipped.length ? ` Not shared: ${res.skipped.join("; ")}.` : "";
  if (!res.shared.length) back("flashErr", `Nothing was shared.${not}`);
  back("flash", `${res.toName} now uses this workspace's settings for: ${res.shared.join("; ")}. Its own are kept and count again when you stop.${not}`);
}

export async function stopSettingsShareAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const res = await stopSettingsShare({ shareId: String(formData.get("share") ?? ""), workspaceId: workspace.id, actorId: user.id });
  if (!res.ok) return back("flashErr", res.error);
  back("flash", res.side === "giver" ? `${res.name}: ${res.other} uses its own again.` : `${res.name}: this workspace uses its own again, as they were before.`);
}
