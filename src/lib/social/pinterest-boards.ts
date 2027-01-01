import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { zernioJson } from "@/lib/zernio";
import { v2ListBoards } from "@/lib/zernio/v2";
import { zernioV2 } from "@/lib/zernio/version";
import { readBoard, type PinterestBoard } from "@/lib/social/platform-options";

/**
 * Pinterest boards (roadmap step 4, 2026-12-25). A pin always lands on a board; with none named, Zernio uses the
 * account's own default or the first one it finds. Here a person picks one on the post, and an admin can keep one per
 * account as the usual board, which every post without its own uses — the engine's included.
 */

/** One JSON object: Zernio account id → { id, name }. */
export const USUAL_BOARDS_KEY = "social:pinterest_boards";

export async function usualBoards(workspaceId: string): Promise<Record<string, PinterestBoard>> {
  const raw = readJson<Record<string, { id?: unknown; name?: unknown }>>(await getSetting(USUAL_BOARDS_KEY, workspaceId).catch(() => ""), {});
  const out: Record<string, PinterestBoard> = {};
  for (const [account, b] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
    const board = readBoard(b?.id, b?.name);
    if (board) out[account] = board;
  }
  return out;
}

export async function setUsualBoard(workspaceId: string, accountId: string, board: PinterestBoard): Promise<void> {
  const now = await usualBoards(workspaceId);
  if (now[accountId]?.id === board.id && now[accountId]?.name === board.name) return;
  await setWorkspaceSetting(workspaceId, USUAL_BOARDS_KEY, JSON.stringify({ ...now, [accountId]: board }));
}

/** The boards of one connected Pinterest account of THIS workspace, as Pinterest names them now. */
export async function listPinterestBoards(workspaceId: string, accountRow: string): Promise<PinterestBoard[]> {
  const account = await db.zernioAccount.findFirst({ where: { id: accountRow, workspaceId, platform: "pinterest", status: "connected" }, select: { accountId: true, sharedFromId: true } });
  if (!account) throw new Error("That Pinterest account isn't connected here.");
  // An account another workspace lends is read through that workspace's connection.
  const via = account.sharedFromId ?? workspaceId;
  if (await zernioV2("reads", via)) {
    return (await v2ListBoards(account.accountId, via)).map((b) => readBoard(b.id, b.name)).filter((b): b is PinterestBoard => b !== null);
  }
  const body = await zernioJson(`/accounts/${encodeURIComponent(account.accountId)}/pinterest-boards`, via);
  if (!body) throw new Error("Zernio didn't return this account's boards.");
  const rows = Array.isArray(body.boards) ? (body.boards as Array<Record<string, unknown>>) : [];
  return rows.map((b) => readBoard(b.id, b.name)).filter((b): b is PinterestBoard => b !== null);
}
