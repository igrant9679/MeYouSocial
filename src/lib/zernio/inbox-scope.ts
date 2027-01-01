import { db } from "@/lib/db";
import { ZernioError } from "@/lib/zernio/config";

/**
 * Whose messages, comments and reviews a workspace may read (2026-12-31). One Zernio key can serve several workspaces
 * (the platform's, or one company's key pasted into each of its products), and Zernio's inbox lists answer for every
 * account the KEY reaches. Until this day Engage showed one workspace the conversations of the others on its key.
 *
 * So each list is asked for the workspace's own profile, and a row is kept only when its account is one the workspace
 * connected itself: an account another workspace lends (lib/social/account-shares.ts) is answered by its owner.
 */
export type InboxScope = { profileId: string; mine: (accountId: string) => boolean };

/** Null: this workspace has nothing of its own to read, so nothing is asked. */
export async function inboxScope(workspaceId: string): Promise<InboxScope | null> {
  const ws = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { zernioProfileId: true, zernioAccounts: { where: { sharedFromId: null }, select: { accountId: true } } },
  });
  if (!ws?.zernioProfileId || !ws.zernioAccounts.length) return null;
  const own = new Set(ws.zernioAccounts.map((a) => a.accountId));
  return { profileId: ws.zernioProfileId, mine: (id) => own.has(id) };
}

/** ⚠ Before a thread is read: the account's id comes from the address bar. */
export async function mustBeOwn(workspaceId: string, accountId: string): Promise<void> {
  if ((await inboxScope(workspaceId))?.mine(accountId)) return;
  throw new ZernioError("That account isn't connected to this workspace, so its messages can't be read here.", 403);
}
