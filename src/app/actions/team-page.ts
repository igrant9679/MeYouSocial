"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { setWorkspaceSetting } from "@/lib/settings";
import { makeApprovalLink } from "@/lib/share-links";
import { TEAM_KIND, TEAM_LEFT_OFF, TEAM_OPEN_DAYS, TEAM_TARGET, withLeftOff } from "@/lib/social/team-page";
import { leftOffTeamPage, teamLink } from "@/lib/social/team-page-data";

/** Social posts → Team sharing (lib/social/team-page.ts). ADMIN: the link opens without an account. Nothing is sent to anyone. */

function back(ok: boolean, msg: string): never {
  revalidatePath("/social/team");
  redirect(`/social/team?${ok ? "flash" : "flashErr"}=${encodeURIComponent(msg)}`);
}

/** Make the link, or a new one in place of the old. */
export async function makeTeamLinkAction() {
  const { workspace, user } = await requireRole("ADMIN");
  const had = await teamLink(workspace.id);
  const link = await makeApprovalLink({ workspaceId: workspace.id, kind: TEAM_KIND, targetKey: TEAM_TARGET, label: null, days: TEAM_OPEN_DAYS, userId: user.id });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "social.team_link_created", entityType: "workspace", entityId: workspace.id, meta: { linkId: link.id, replaced: !!had } });
  back(true, had ? "New link made. The old one no longer opens, so send your team this one." : "Link made. Nothing was sent: copy it and send it to your team yourself.");
}

export async function stopTeamLinkAction() {
  const { workspace, user } = await requireRole("ADMIN");
  const off = await db.shareLink.updateMany({ where: { workspaceId: workspace.id, kind: TEAM_KIND, revokedAt: null }, data: { revokedAt: new Date() } });
  if (!off.count) back(true, "The link was already off.");
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "social.team_link_revoked", entityType: "workspace", entityId: workspace.id, meta: {} });
  back(true, "The link is off. Whoever has it sees that it doesn't open any more.");
}

/** Leave one post off the team's page, or put it back. */
export async function leaveOffTeamPageAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const off = formData.get("off") === "1";
  const post = await db.socialPost.findFirst({ where: { id: String(formData.get("id") ?? ""), workspaceId: workspace.id }, select: { id: true } });
  if (!post) back(false, "That post isn't here any more.");
  await setWorkspaceSetting(workspace.id, TEAM_LEFT_OFF, JSON.stringify(withLeftOff(await leftOffTeamPage(workspace.id), post.id, off)));
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: off ? "social.team_post_left_off" : "social.team_post_put_back", entityType: "social_post", entityId: post.id, meta: {} });
  back(true, off ? "That post is off the team's page. It stays on the networks." : "That post is on the team's page again.");
}
