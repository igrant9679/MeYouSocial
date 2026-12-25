"use server";

import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { listPinterestBoards, usualBoards } from "@/lib/social/pinterest-boards";
import type { PinterestBoard } from "@/lib/social/platform-options";

/** Compose, the Pinterest card: one account's boards, and the one it usually uses. Reads only. */
export async function pinterestBoardsAction(accountRow: string): Promise<{ ok: true; boards: PinterestBoard[]; usual: PinterestBoard | null } | { ok: false; error: string }> {
  const { workspace } = await requireRole("EDITOR");
  try {
    const [boards, usual, account] = await Promise.all([
      listPinterestBoards(workspace.id, String(accountRow)),
      usualBoards(workspace.id),
      db.zernioAccount.findFirst({ where: { id: String(accountRow), workspaceId: workspace.id }, select: { accountId: true } }),
    ]);
    return { ok: true, boards, usual: account ? usual[account.accountId] ?? null : null };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
  }
}
