import { isPlatformOperator } from "@/lib/acl";
import { getSetting } from "@/lib/settings";
import { workspaceHold } from "@/lib/workspace-hold";
import type { Role } from "@prisma/client";

/** Who is asking, as `getCurrentUser` gives them. */
export type DoorUser = { id: string; email: string; totpEnabledAt: Date | null };

/**
 * Why a workspace's own pages would turn this member away, or null. ⚠ The same doors as `requireMembership` (lib/acl.ts),
 * for what reads a workspace without opening it: the menu's numbers and the Inbox's list of all workspaces.
 */
export async function shutDoor(user: DoorUser, m: { workspaceId: string; role: Role }): Promise<"held" | "two-factor" | null> {
  if (!isPlatformOperator(user.email) && (await workspaceHold(m.workspaceId))) return "held";
  if (m.role === "ADMIN" && !user.totpEnabledAt && (await getSetting("security:require_2fa_admins", m.workspaceId)) === "true") return "two-factor";
  return null;
}
