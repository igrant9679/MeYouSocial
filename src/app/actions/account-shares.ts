"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { setAccountForAuto, shareAccounts, stopAccountShare } from "@/lib/social/account-shares";

// Admin-only: let another workspace post to this one's social accounts, and end that. The rules live in
// lib/social/account-shares.ts and are checked there, on the server.

const back = (kind: "flash" | "flashErr", msg: string): never => {
  revalidatePath("/admin/connections");
  redirect(`/admin/connections?${kind}=${encodeURIComponent(msg)}#shared-accounts`);
};
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

export async function shareAccountsAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const toWorkspaceId = String(formData.get("to") ?? "");
  if (!toWorkspaceId) back("flashErr", "Choose the workspace to share with.");
  const auto = formData.get("auto") === "on";
  const res = await shareAccounts({ fromWorkspaceId: workspace.id, toWorkspaceId, rowIds: formData.getAll("account").map(String).slice(0, 100), auto, actorId: user.id });
  if (!res.ok) return back("flashErr", res.error);
  const not = res.skipped.length ? ` Not shared: ${res.skipped.join("; ")}.` : "";
  if (!res.shared.length) back("flashErr", `Nothing was shared.${not}`);
  back("flash", `${res.toName} can now post to ${list(res.shared)}. ${auto ? "Publisher may also pick it there for posts it writes." : "Only when a person there picks it."} Comments and messages stay here.${not}`);
}

export async function stopAccountShareAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const res = await stopAccountShare({ rowId: String(formData.get("row") ?? ""), workspaceId: workspace.id, actorId: user.id });
  if (!res.ok) return back("flashErr", res.error);
  const ahead = res.ahead ? ` ${res.ahead} scheduled post${res.ahead === 1 ? " was" : "s were"} due to go to it ${res.side === "giver" ? "there" : "here"}: ${res.ahead === 1 ? "it isn't" : "they aren't"} sent to this account.` : "";
  back("flash", `${res.side === "giver" ? `${res.other} can no longer post to ${res.label}.` : `This workspace no longer posts to ${res.other}'s ${res.label}.`}${ahead}`);
}

export async function setAccountForAutoAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const on = formData.get("on") === "1";
  const label = await setAccountForAuto(workspace.id, String(formData.get("row") ?? ""), on);
  if (!label) back("flashErr", "That account is no longer shared with this workspace.");
  back("flash", on ? `Publisher may now pick ${label} for posts it writes here.` : `Publisher no longer picks ${label} by itself. People here still can.`);
}
