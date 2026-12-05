import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";

// DB-side resolver for a workspace's connected Unipile MAILBOX. Kept separate
// from the API client (index.ts) so the client stays a thin HTTP wrapper.
//
// `resolveSocialAccount` used to live here too; it moved to
// src/lib/zernio/accounts.ts with the rest of the social integration.

/** The account a workspace sends email from: its default email account, else the first. */
export async function resolveEmailSender(workspaceId: string): Promise<{ accountId: string; name: string | null } | null> {
  const row = await db.unipileAccount.findFirst({
    where: { workspaceId, kind: "email", status: "connected" },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  return row ? { accountId: row.accountId, name: row.name } : null;
}

// ── The platform's notification mailbox (2026-11-30, the owner's "I want the email account that is
// configured for sending notifications to be used for notifications for all workspaces") ──────
//
// One connected mailbox — in any workspace, chosen by the platform operator on Settings → Email —
// sends every workspace's notification mail: notices, the digest, scheduled reports, invitations,
// Agent Mode notices, and the app's own mail (verification, password reset). A connected mailbox is
// the only thing that delivers on this host (Railway blocks SMTP), so before this a workspace with
// no mailbox of its own sent nothing. Unset = each workspace uses its own, as before.
// `ownFirst` = a workspace with a connected mailbox of its own keeps sending from it.
//
// `workspaceIds` (2026-12-05, the owner's "use the LSI Media Outlook mailbox for notifications for
// the LSI Media workspace and workspace I share it with"): null = every workspace, as before; a list =
// ONLY those workspaces — every other one sends from its own mailbox exactly as if nothing were set,
// and app mail with no workspace gets no platform sender (appMailWorkspace follows the person's
// workspace instead).

export const PLATFORM_SENDER_KEY = "email:platform_sender";

export type PlatformSenderSetting = { id: string; ownFirst: boolean; workspaceIds: string[] | null };

export function parsePlatformSender(raw: string): PlatformSenderSetting | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { id?: unknown; ownFirst?: unknown; workspaceIds?: unknown };
    if (typeof v.id !== "string" || !v.id) return null;
    const ids = Array.isArray(v.workspaceIds) ? v.workspaceIds.filter((w): w is string => typeof w === "string" && w !== "") : [];
    return { id: v.id, ownFirst: v.ownFirst === true, workspaceIds: ids.length ? ids : null };
  } catch {
    return null;
  }
}

export type PlatformSender = { rowId: string; accountId: string; name: string | null; workspaceName: string; ownFirst: boolean; workspaceIds: string[] | null };

/** Whether the platform's mailbox sends for this workspace at all (before `ownFirst`). No workspace = app mail. */
export function platformServes(p: Pick<PlatformSender, "workspaceIds">, workspaceId?: string): boolean {
  return p.workspaceIds === null || (workspaceId !== undefined && p.workspaceIds.includes(workspaceId));
}

/** The platform's notification mailbox while it is set AND still connected; null otherwise. */
export async function platformEmailSender(): Promise<PlatformSender | null> {
  const { getSetting } = await import("@/lib/settings");
  const setting = parsePlatformSender(await getSetting(PLATFORM_SENDER_KEY).catch(() => ""));
  if (!setting) return null;
  const row = await db.unipileAccount.findFirst({
    where: { id: setting.id, kind: "email", status: "connected", workspace: { deletedAt: null } },
    include: { workspace: { select: { name: true } } },
  });
  return row
    ? { rowId: row.id, accountId: row.accountId, name: row.name, workspaceName: row.workspace.name, ownFirst: setting.ownFirst, workspaceIds: setting.workspaceIds }
    : null;
}

/**
 * Who sends a workspace's notification mail: the platform's mailbox when set and it sends for this
 * workspace (unless `ownFirst` and the workspace has its own), else the workspace's own; null = no
 * connected mailbox at all. Without a workspace (app mail), the platform's mailbox when it sends for
 * every workspace, or nothing.
 */
export async function notificationSender(workspaceId?: string): Promise<{ accountId: string; name: string | null; platform: boolean } | null> {
  const platform = await platformEmailSender().catch(() => null);
  const own = workspaceId ? await resolveEmailSender(workspaceId) : null;
  if (platform && platformServes(platform, workspaceId) && !(platform.ownFirst && own)) return { accountId: platform.accountId, name: platform.name, platform: true };
  return own ? { ...own, platform: false } : null;
}

// ── Hosted-auth state ────────────────────────────────────────────────────────
// The hosted-auth callback (/api/unipile/webhook) is public. It used to trust
// the posted `name` as the workspace id and only check that the account existed
// under the shared Unipile key — which another company's real mailbox does — so
// a forged POST could hand one tenant's mailbox to another. Now the link carries
// `<workspaceId>:<nonce>`, the nonce is stored on the workspace for the life of
// the link, and the callback accepts it once.

const HOSTED_STATE_KEY = "unipile:hosted_state";
const HOSTED_STATE_TTL_MS = 45 * 60 * 1000; // the link itself lives 30 minutes

export async function issueHostedAuthState(workspaceId: string): Promise<string> {
  const { randomBytes } = await import("node:crypto");
  const nonce = randomBytes(18).toString("base64url");
  await db.workspaceSetting.upsert({
    where: { workspaceId_key: { workspaceId, key: HOSTED_STATE_KEY } },
    update: { value: JSON.stringify({ nonce, exp: Date.now() + HOSTED_STATE_TTL_MS }) },
    create: { workspaceId, key: HOSTED_STATE_KEY, value: JSON.stringify({ nonce, exp: Date.now() + HOSTED_STATE_TTL_MS }) },
  });
  return `${workspaceId}:${nonce}`;
}

/** True once for a `<workspaceId>:<nonce>` this app issued and that hasn't expired. */
export async function consumeHostedAuthState(name: string): Promise<string | null> {
  const sep = name.lastIndexOf(":");
  if (sep <= 0) return null;
  const workspaceId = name.slice(0, sep);
  const nonce = name.slice(sep + 1);
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: HOSTED_STATE_KEY } } });
  if (!row) return null;
  let stored: { nonce?: string; exp?: number } = {};
  try { stored = JSON.parse(row.value) as typeof stored; } catch { return null; }
  if (!stored.nonce || !stored.exp || stored.exp < Date.now()) return null;
  const { timingSafeEqual } = await import("node:crypto");
  const a = Buffer.from(stored.nonce);
  const b = Buffer.from(nonce);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  // Single use: whoever deletes it is the one callback allowed through.
  const gone = await db.workspaceSetting.deleteMany({ where: { workspaceId, key: HOSTED_STATE_KEY, value: row.value } });
  return gone.count === 1 ? workspaceId : null;
}

/** Unipile account types that carry a mailbox. Anything else is a social/IM account. */
export const MAIL_TYPES = new Set(["MAIL", "GOOGLE", "GMAIL", "OUTLOOK", "IMAP", "EXCHANGE"]);

/**
 * Mirror this Unipile team's MAILBOXES into a workspace — the reconcile the
 * email side never had.
 *
 * Why it's needed: the only automatic mapping from a Unipile account to a
 * workspace is the `name` field the hosted-auth wizard sets. A mailbox
 * connected directly in Unipile's own dashboard has no such marker, so the app
 * cannot see it at all and reports "no mailbox connected" while mail is sitting
 * there, connected and healthy. That is the exact state this install was in.
 *
 * ⚠ ADOPTION IS DELIBERATELY CONSERVATIVE. Unipile credentials are PLATFORM
 * level — one team serving every tenant — so an unattributed mailbox could
 * belong to any workspace. Accounts already claimed by another workspace are
 * never touched, and everything mirrored here lands in the CALLING workspace,
 * which the action names back to the operator. Guessing silently is how you
 * hand one company's mailbox to another.
 */
export async function syncUnipileMailboxes(
  workspaceId: string,
  opts: { adoptUnclaimed: boolean },
): Promise<{ found: number; adopted: number; skipped: number; unclaimed: number; addresses: string[] }> {
  const { listUnipileAccounts } = await import("@/lib/unipile");
  const remote = await listUnipileAccounts();
  const mail = remote.filter((a) => MAIL_TYPES.has(a.type.toUpperCase()));

  const claimedElsewhere = new Set(
    (
      await db.unipileAccount.findMany({
        where: { accountId: { in: mail.map((a) => a.id) }, NOT: { workspaceId } },
        select: { accountId: true },
      })
    ).map((r) => r.accountId),
  );
  const ownIds = new Set(
    (
      await db.unipileAccount.findMany({ where: { workspaceId, accountId: { in: mail.map((a) => a.id) } }, select: { accountId: true } })
    ).map((r) => r.accountId),
  );

  // ⚠ Only the PLATFORM OPERATOR may adopt a mailbox no workspace claims.
  // A tenant admin's refresh used to take every unclaimed mailbox on the shared
  // team — including one another company had just disconnected — make it the
  // default sender, and list its address back. Tenants now only refresh the
  // mailboxes already theirs; the rest wait for the operator to assign.
  let adopted = 0;
  let unclaimed = 0;
  const addresses: string[] = [];
  for (const a of mail) {
    if (claimedElsewhere.has(a.id)) continue;
    if (!ownIds.has(a.id) && !opts.adoptUnclaimed) { unclaimed++; continue; }
    await db.unipileAccount.upsert({
      where: { workspaceId_accountId: { workspaceId, accountId: a.id } },
      update: { provider: a.type, name: a.name, status: "connected" },
      create: { workspaceId, accountId: a.id, kind: "email", provider: a.type, name: a.name, status: "connected" },
    });
    adopted++;
    if (a.name) addresses.push(a.name);
    // A mailbox new to this workspace is recorded, and every admin told (E-SEC-12).
    if (!ownIds.has(a.id)) await writeAudit({ workspaceId, action: "integration.adopted", entityType: "unipile_account", entityId: a.id, meta: { kind: "mailbox", address: a.name ?? null } });
  }

  // First mailbox in becomes the default sender, or nothing would send.
  const hasDefault = await db.unipileAccount.findFirst({ where: { workspaceId, kind: "email", isDefault: true } });
  if (!hasDefault) {
    const first = await db.unipileAccount.findFirst({
      where: { workspaceId, kind: "email", status: "connected" },
      orderBy: { createdAt: "asc" },
    });
    if (first) await db.unipileAccount.update({ where: { id: first.id }, data: { isDefault: true } });
  }

  return { found: mail.length, adopted, skipped: claimedElsewhere.size, unclaimed, addresses };
}
