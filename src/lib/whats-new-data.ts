import { cache } from "react";
import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { canFollow } from "@/lib/role-links";
import { whatsNewFor } from "@/lib/whats-new";

/** What one person hasn't put away, read once a page: the shell's marks and the Inbox's card both ask. Across all their workspaces, since a change to the app is the same everywhere. */
export const newsFor = cache(async (userId: string, role: Role, joinedAt: Date) => {
  const rows = await db.elsieDismissal.findMany({ where: { userId, key: { startsWith: "new:" } }, select: { key: true } });
  const dismissed = new Set(rows.map((r) => r.key));
  return { dismissed, entries: whatsNewFor({ now: new Date(), joinedAt, admin: role === "ADMIN", canOpen: (href) => canFollow(href, role), dismissed }) };
});
