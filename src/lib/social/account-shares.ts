import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { actorIn } from "@/lib/key-shares";
import { networkFor } from "@/lib/social/networks";

/**
 * A connected social account that another workspace of the same company can post to (2026-12-31, the owner's "share
 * Connected accounts and other settings ... for workspaces for different products/or subsidiaries of the same company").
 *
 * The rules, each one a decision:
 *  - A share is a POINTER. The borrower gets a `ZernioAccount` row with `sharedFromId` set: every list of accounts shows
 *    it like its own, its state mirrors the lender's row (`refreshLent`), and no sign-in or key is copied. A post to it
 *    goes out through the LENDER's Zernio connection (`routesFor`), looked up again at every send.
 *  - Only an active admin of BOTH workspaces starts one; an admin on either side ends it. Both sides' logs say so.
 *  - Only a workspace's own accounts can be lent, so shares don't chain.
 *  - ⚠ What people write under or to the account stays with the lender: Engage, its notices and the reviews read only
 *    OWN accounts (`OWN`), and so does everything that answers or deletes there.
 *  - ⚠ Publisher never picks a borrowed account by itself unless an admin ticked that (`sharedForAuto`, `PICKABLE`): a
 *    person who picks it in Compose is choosing whose page it is, the engine isn't.
 *  - The borrower's own rules decide what goes out: its approval, its pause, its queue.
 *  - An ended share keeps its row, disconnected, so what was sent still reads; the same account connected by the
 *    workspace itself turns the row into its own (`saveZernioAccount`).
 */
export const OWN = { sharedFromId: null } as const;
/** Accounts Publisher may pick by itself: a workspace's own, and a borrowed one an admin ticked for it. */
export const PICKABLE = { OR: [{ sharedFromId: null }, { sharedForAuto: true }] };
/** How many workspaces one account may be lent to — a bound, not a product limit. */
export const MAX_ACCOUNT_SHARES = 50;

const HEALTH_FIELDS = {
  platform: true, username: true, displayName: true, profileUrl: true, status: true, tokenExpiresAt: true, needsReconnection: true,
  platformStatus: true, platformStatusReason: true, intentionalDisconnectAt: true, healthCheckedAt: true,
} as const;

/** "LinkedIn (Example Company)" — how an account is named in sentences. */
export const accountLabel = (a: { platform: string; displayName: string | null; username: string | null }): string => {
  const net = networkFor(a.platform)?.label ?? a.platform;
  const who = a.displayName ?? a.username;
  return who ? `${net} (${who})` : net;
};

/** Bring the rows other workspaces borrow in line with the lender's own: call it after anything that changes one. */
export async function refreshLent(lenderId: string, accountIds?: string[]): Promise<void> {
  const lent = await db.zernioAccount.findMany({
    where: { sharedFromId: lenderId, shareEndedAt: null, ...(accountIds ? { accountId: { in: accountIds } } : {}) },
    select: { id: true, accountId: true },
  });
  if (!lent.length) return;
  const [lender, own] = await Promise.all([
    db.workspace.findUnique({ where: { id: lenderId }, select: { deletedAt: true } }),
    db.zernioAccount.findMany({ where: { workspaceId: lenderId, ...OWN, accountId: { in: lent.map((l) => l.accountId) } }, select: { accountId: true, ...HEALTH_FIELDS } }),
  ]);
  const by = new Map(own.map((a) => [a.accountId, a]));
  for (const l of lent) {
    const a = by.get(l.accountId);
    const { accountId: _, ...state } = a ?? { accountId: "" };
    await db.zernioAccount.update({ where: { id: l.id }, data: a && lender && !lender.deletedAt ? state : { ...state, status: "disconnected" } });
  }
}

/** The workspaces that borrow these accounts from `lenderId` now. */
export async function borrowersOf(lenderId: string, accountIds: string[]): Promise<{ workspaceId: string; accountId: string }[]> {
  if (!accountIds.length) return [];
  return db.zernioAccount.findMany({
    where: { sharedFromId: lenderId, shareEndedAt: null, accountId: { in: accountIds }, workspace: { deletedAt: null } },
    select: { workspaceId: true, accountId: true },
  });
}

/** Whose connection a post to an account goes through, or why it can't go (`stop`). */
export type Route = { via: string; stop: string | null };

/** ⚠ Asked at every send, from the rows as they stand: a share that ended, or a lender that was deleted, stops the post. */
export async function routesFor(workspaceId: string, accountIds: string[]): Promise<(accountId: string) => Route> {
  const rows = await db.zernioAccount.findMany({
    where: { workspaceId, accountId: { in: accountIds }, sharedFromId: { not: null } },
    select: { accountId: true, platform: true, displayName: true, username: true, sharedFromId: true, shareEndedAt: true, sharedFrom: { select: { name: true, deletedAt: true } } },
  });
  const lenders = rows.length
    ? await db.zernioAccount.findMany({ where: { ...OWN, OR: rows.map((r) => ({ workspaceId: r.sharedFromId!, accountId: r.accountId })) }, select: { workspaceId: true, accountId: true, status: true } })
    : [];
  const routes = new Map<string, Route>(rows.map((r) => {
    const via = r.sharedFromId!;
    const name = r.sharedFrom?.name ?? "the other workspace";
    const own = lenders.find((l) => l.workspaceId === via && l.accountId === r.accountId);
    const stop = r.shareEndedAt ? `${name} no longer shares ${accountLabel(r)} with this workspace, so nothing was sent there. Pick another account.`
      : !r.sharedFrom || r.sharedFrom.deletedAt ? `${name}, which shares ${accountLabel(r)}, was deleted, so nothing was sent there.`
      : own?.status !== "connected" ? `${accountLabel(r)} is disconnected in ${name}, which shares it, so nothing was sent there. An admin reconnects it there.`
      : null;
    return [r.accountId, { via, stop }];
  }));
  return (accountId) => routes.get(accountId) ?? { via: workspaceId, stop: null };
}

/** The workspace whose Zernio connection knows a leg that was sent. */
export const sentThrough = (t: { sentVia: string | null }, workspaceId: string): string => t.sentVia ?? workspaceId;

// ── Starting and ending one ─────────────────────────────────────────────────

export type LentAccount = { rowId: string; accountId: string; label: string; toWorkspaceId: string; toName: string; toDeleted: boolean; auto: boolean; at: Date | null };

/** What this workspace lends, for its Connections page. */
export async function accountsLent(workspaceId: string): Promise<LentAccount[]> {
  const rows = await db.zernioAccount.findMany({
    where: { sharedFromId: workspaceId, shareEndedAt: null },
    orderBy: [{ platform: "asc" }, { sharedAt: "asc" }],
    select: { id: true, accountId: true, platform: true, displayName: true, username: true, sharedForAuto: true, sharedAt: true, workspaceId: true, workspace: { select: { name: true, deletedAt: true } } },
  });
  return rows.map((r) => ({
    rowId: r.id, accountId: r.accountId, label: accountLabel(r), toWorkspaceId: r.workspaceId, toName: r.workspace.name, toDeleted: Boolean(r.workspace.deletedAt), auto: r.sharedForAuto, at: r.sharedAt,
  }));
}

export type AccountShareResult = { ok: true; shared: string[]; skipped: string[]; toName: string } | { ok: false; error: string };

const isAdmin = (m: { role: string; status: string } | null) => m?.status === "active" && m.role === "ADMIN";

/** Lend accounts (this workspace's rows, by id) to another workspace. Every rule is checked here, not on the form. */
export async function shareAccounts(p: { fromWorkspaceId: string; toWorkspaceId: string; rowIds: string[]; auto: boolean; actorId: string }): Promise<AccountShareResult> {
  const member = (workspaceId: string) => db.membership.findUnique({
    where: { userId_workspaceId: { userId: p.actorId, workspaceId } },
    select: { role: true, status: true, workspace: { select: { name: true, deletedAt: true } } },
  });
  if (!p.rowIds.length) return { ok: false, error: "Tick at least one account to share." };
  if (p.fromWorkspaceId === p.toWorkspaceId) return { ok: false, error: "Pick a different workspace to share with." };
  const [giver, taker, rows] = await Promise.all([
    member(p.fromWorkspaceId), member(p.toWorkspaceId),
    db.zernioAccount.findMany({ where: { id: { in: p.rowIds }, workspaceId: p.fromWorkspaceId, ...OWN, status: "connected" }, orderBy: { createdAt: "asc" }, select: { accountId: true, ...HEALTH_FIELDS } }),
  ]);
  if (!isAdmin(giver)) return { ok: false, error: "Only an admin of this workspace can share its accounts." };
  if (!isAdmin(taker) || taker!.workspace.deletedAt) return { ok: false, error: "You can share an account only with a workspace where you are an admin too." };
  if (!rows.length) return { ok: false, error: "That account isn't connected here any more. An account another workspace shares can't be passed on." };
  const toName = taker!.workspace.name, fromName = giver!.workspace.name;

  const shared: string[] = [], skipped: string[] = [];
  for (const { accountId, ...state } of rows) {
    const label = accountLabel(state);
    const [there, count] = await Promise.all([
      db.zernioAccount.findUnique({
        where: { workspaceId_accountId: { workspaceId: p.toWorkspaceId, accountId } },
        select: { id: true, status: true, sharedFromId: true, shareEndedAt: true, sharedFrom: { select: { name: true } } },
      }),
      db.zernioAccount.count({ where: { sharedFromId: p.fromWorkspaceId, accountId, shareEndedAt: null } }),
    ]);
    const why = there && !there.sharedFromId && there.status === "connected" ? `${toName} has its own connection to it`
      : there?.sharedFromId && !there.shareEndedAt ? (there.sharedFromId === p.fromWorkspaceId ? `${toName} can already use it` : `${there.sharedFrom?.name ?? "another workspace"} already shares it with ${toName}`)
      : count >= MAX_ACCOUNT_SHARES ? `it is already shared with ${MAX_ACCOUNT_SHARES} workspaces` : null;
    if (why) { skipped.push(`${label}: ${why}`); continue; }
    const share = { ...state, sharedFromId: p.fromWorkspaceId, sharedById: p.actorId, sharedAt: new Date(), shareEndedAt: null, sharedForAuto: p.auto, isDefault: false };
    try {
      if (there) await db.zernioAccount.update({ where: { id: there.id }, data: share });
      else await db.zernioAccount.create({ data: { workspaceId: p.toWorkspaceId, accountId, ...share } });
    } catch {
      skipped.push(`${label}: it was shared a moment ago`); // two admins at once: the unique pair kept the first
      continue;
    }
    shared.push(label);
    await writeAudit({ workspaceId: p.fromWorkspaceId, actorId: p.actorId, action: "social_account.shared", entityType: "social_account", entityId: accountId, meta: { account: label, withWorkspace: toName, withWorkspaceId: p.toWorkspaceId, auto: p.auto } });
    await writeAudit({ workspaceId: p.toWorkspaceId, actorId: p.actorId, action: "social_account.share_received", entityType: "social_account", entityId: accountId, meta: { account: label, fromWorkspace: fromName, fromWorkspaceId: p.fromWorkspaceId, auto: p.auto } });
  }
  return { ok: true, shared, skipped, toName };
}

export type AccountShareEnd = { ok: true; label: string; other: string; side: "giver" | "taker"; ahead: number } | { ok: false; error: string };

/** End one share, from either side. `ahead`: posts there that were still due to go to the account. */
export async function stopAccountShare(p: { rowId: string; workspaceId: string; actorId: string }): Promise<AccountShareEnd> {
  const row = await db.zernioAccount.findFirst({
    where: { id: p.rowId, shareEndedAt: null, sharedFromId: { not: null }, OR: [{ workspaceId: p.workspaceId }, { sharedFromId: p.workspaceId }] },
    select: { id: true, accountId: true, platform: true, displayName: true, username: true, workspaceId: true, sharedFromId: true, workspace: { select: { name: true } }, sharedFrom: { select: { name: true } } },
  });
  // Not found and not yours read the same: a row id from another workspace tells nothing.
  if (!row) return { ok: false, error: "That share has already ended." };
  const side = row.sharedFromId === p.workspaceId ? "giver" : "taker";
  await end([row], side, p.actorId);
  const ahead = await db.socialPostTarget.count({ where: { accountId: row.accountId, status: { not: "posted" }, post: { workspaceId: row.workspaceId, status: "scheduled" } } });
  return { ok: true, label: accountLabel(row), other: (side === "giver" ? row.workspace.name : row.sharedFrom?.name) ?? "the other workspace", side, ahead };
}

type Ending = { id: string; accountId: string; platform: string; displayName: string | null; username: string | null; workspaceId: string; sharedFromId: string | null; workspace: { name: string }; sharedFrom: { name: string } | null };

async function end(rows: Ending[], endedBy: "giver" | "taker", actorId: string | null, because?: string): Promise<void> {
  for (const r of rows) {
    const { count } = await db.zernioAccount.updateMany({ where: { id: r.id, shareEndedAt: null }, data: { shareEndedAt: new Date(), status: "disconnected", isDefault: false } });
    if (!count) continue;
    const meta = { account: accountLabel(r), endedBy, ...(because ? { because } : {}) };
    await writeAudit({ workspaceId: r.sharedFromId!, actorId: await actorIn(r.sharedFromId!, actorId), action: "social_account.share_stopped", entityType: "social_account", entityId: r.accountId, meta: { ...meta, direction: "given", withWorkspace: r.workspace.name, withWorkspaceId: r.workspaceId } });
    await writeAudit({ workspaceId: r.workspaceId, actorId: await actorIn(r.workspaceId, actorId), action: "social_account.share_stopped", entityType: "social_account", entityId: r.accountId, meta: { ...meta, direction: "taken", fromWorkspace: r.sharedFrom?.name, fromWorkspaceId: r.sharedFromId } });
  }
}

/** The lender removed the account: every share of it ends with it, and none comes back to life on its own. */
export async function endSharesOfAccount(lenderId: string, accountId: string, actorId: string | null): Promise<void> {
  const rows = await db.zernioAccount.findMany({
    where: { sharedFromId: lenderId, accountId, shareEndedAt: null },
    select: { id: true, accountId: true, platform: true, displayName: true, username: true, workspaceId: true, sharedFromId: true, workspace: { select: { name: true } }, sharedFrom: { select: { name: true } } },
  });
  await end(rows, "giver", actorId, "account_removed");
}

/** Whether Publisher may pick a borrowed account by itself: the borrowing workspace's choice. */
export async function setAccountForAuto(workspaceId: string, rowId: string, on: boolean): Promise<string | null> {
  const row = await db.zernioAccount.findFirst({ where: { id: rowId, workspaceId, sharedFromId: { not: null }, shareEndedAt: null }, select: { id: true, platform: true, displayName: true, username: true } });
  if (!row) return null;
  await db.zernioAccount.update({ where: { id: row.id }, data: { sharedForAuto: on, ...(on ? {} : { isDefault: false }) } });
  return accountLabel(row);
}
