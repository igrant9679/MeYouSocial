import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { createZernioProfile, listZernioProfiles, listZernioAccounts, zernioConnectLink, type ZernioAccountInfo } from "@/lib/zernio";
import { getPublicUrl } from "@/lib/public-url";
import { OWN, PICKABLE, borrowersOf, refreshLent } from "@/lib/social/account-shares";

/**
 * DB-side resolvers for a workspace's Zernio profile and connected accounts.
 * Kept apart from the HTTP client so that stays a thin wrapper (same split as
 * the old unipile/accounts.ts).
 */

/**
 * This workspace's Zernio profile id, creating it on first use.
 *
 * The profile NAME is the workspace id, not its display name: Zernio requires
 * names unique per team, and two customers called "Acme" would otherwise
 * collide. The human-readable name goes in `description`.
 */
export async function ensureZernioProfile(workspaceId: string): Promise<string> {
  const ws = await db.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true, zernioProfileId: true },
  });
  if (!ws) throw new Error("Workspace not found");
  if (ws.zernioProfileId) return ws.zernioProfileId;

  const claim = async (id: string) => {
    await db.workspace.update({ where: { id: ws.id }, data: { zernioProfileId: id } });
    return id;
  };

  // ⚠ ADOPT BEFORE CREATING. This used to create unconditionally, which is
  // wrong in two situations that both really happen:
  //   • the local row was lost (restore, re-seed) but the profile still exists;
  //   • the team already connected accounts in Zernio's own dashboard before
  //     ever using this app — the accounts sit under their existing profile,
  //     and minting `ws_<id>` strands them where the reconcile can't see them,
  //     then asks the user to re-authorise accounts they already authorised.
  // Both leave the app permanently unable to see real, connected accounts.
  const existing = await listZernioProfiles(workspaceId).catch(() => []);
  const byName = existing.find((p) => p.name === `ws_${ws.id}`);
  if (byName?.id) return claim(byName.id);

  // A single unclaimed profile on the team is unambiguous — adopt it. More than
  // one is a real choice and guessing could bind a tenant to another tenant's
  // accounts, so fall through to creating our own.
  //
  // ⚠ Two limits on that (audit SEC-09):
  //   · Never another workspace's profile. `ws_<id>` is how this app names
  //     every profile it makes; one that isn't ours belongs to another
  //     workspace — and a DELETED workspace's profile stays on Zernio with its
  //     company's pages still connected, "unclaimed" in this table. Adopting it
  //     posted to that company's pages.
  //   · Only on this workspace's OWN key. On a key the platform shares, a
  //     profile nobody here made belongs to whoever owns that key.
  const claimed = new Set(
    (await db.workspace.findMany({ where: { NOT: { zernioProfileId: null } }, select: { zernioProfileId: true } }))
      .map((w) => w.zernioProfileId as string),
  );
  const ownKey = Boolean(
    (await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId: ws.id, key: "zernio:api_key" } } }))?.value?.trim(),
  );
  const unclaimed = existing.filter((p) => p.id && !claimed.has(p.id) && !(p.name ?? "").startsWith("ws_"));
  if (ownKey && unclaimed.length === 1) return claim(unclaimed[0].id!);

  const profile = await createZernioProfile(`ws_${ws.id}`, ws.name, workspaceId);
  if (!profile.id) throw new Error("Zernio created a profile but returned no id.");
  return claim(profile.id);
}

/** The account a workspace posts to for a given platform. */
export async function resolveSocialAccount(
  workspaceId: string,
  platform: string,
): Promise<{ accountId: string; name: string | null } | null> {
  const row = await db.zernioAccount.findFirst({
    where: { workspaceId, platform: platform.toLowerCase(), status: "connected", ...PICKABLE },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  return row ? { accountId: row.accountId, name: row.displayName ?? row.username } : null;
}

/** Upsert one account into a workspace. Used by the webhook and by reconcile. */
export async function saveZernioAccount(workspaceId: string, a: ZernioAccountInfo) {
  const data = {
    platform: a.platform,
    username: a.username,
    displayName: a.displayName,
    profileUrl: a.profileUrl,
    status: a.isActive ? "connected" : "disconnected",
    // Health, mirrored so the app can warn BEFORE a send fails rather than
    // discovering the problem from the failure (how CF's Facebook outage was
    // found, twice, on 2026-08-07).
    tokenExpiresAt: a.tokenExpiresAt,
    needsReconnection: a.needsReconnection,
    platformStatus: a.platformStatus,
    platformStatusReason: a.platformStatusReason,
    intentionalDisconnectAt: a.intentionalDisconnectAt,
    healthCheckedAt: new Date(),
  };
  await db.zernioAccount.upsert({
    where: { workspaceId_accountId: { workspaceId, accountId: a.id } },
    // Listed in this workspace's own profile, so it is its own from here on, also where another lent it before.
    update: { ...data, sharedFromId: null, sharedById: null, sharedAt: null, shareEndedAt: null, sharedForAuto: false },
    create: { workspaceId, accountId: a.id, ...data },
  });
  await refreshLent(workspaceId, [a.id]);
}

/**
 * Re-read this workspace's accounts from Zernio and mirror them locally.
 *
 * The reconcile path Unipile never had. A missed `account.connected` webhook is
 * no longer unrecoverable — accounts are listable by `profileId` at any time,
 * so the local mirror can always be rebuilt from the source of truth.
 *
 * Accounts that have vanished from Zernio are marked `disconnected` rather than
 * deleted: existing SocialPostTarget rows reference them, and history must stay
 * readable.
 */
export async function syncZernioAccounts(
  workspaceId: string,
): Promise<{ found: number; removed: number; profileId: string; adopted: boolean }> {
  // Resolve (and if necessary adopt) the profile rather than giving up when
  // none is stored. Refusing to bind here made Refresh a no-op for exactly the
  // workspace that most needs it: one whose accounts were connected in Zernio's
  // dashboard and never mirrored locally.
  const before = await db.workspace.findUnique({ where: { id: workspaceId }, select: { zernioProfileId: true } });
  const profileId = await ensureZernioProfile(workspaceId);
  // Binding is the consequential half of this action — it decides which
  // workspace owns a team's accounts, and on a multi-workspace install the
  // wrong active workspace silently claims them. Report it so a mis-bind is
  // visible at the moment it happens rather than days later.
  const adopted = before?.zernioProfileId !== profileId;
  // Recorded, and every admin told (E-SEC-12): it decides whose accounts post here.
  if (adopted) await writeAudit({ workspaceId, action: "integration.adopted", entityType: "zernio_profile", entityId: profileId, meta: { kind: "zernio_profile" } });

  const healthBefore = new Map((await db.zernioAccount.findMany({ where: { workspaceId, ...OWN }, select: HEALTH })).map((a) => [a.accountId, a]));
  const remote = await listZernioAccounts({ profileId, workspaceId });
  for (const a of remote) await saveZernioAccount(workspaceId, a);

  const keep = remote.map((a) => a.id);
  const { count } = await db.zernioAccount.updateMany({
    // ⚠ Its own only: an account another workspace lends is never in this profile (lib/social/account-shares.ts).
    where: { workspaceId, ...OWN, accountId: { notIn: keep.length ? keep : ["__none__"] }, status: "connected" },
    data: { status: "disconnected" },
  });
  if (count) await refreshLent(workspaceId);
  // An account this sync saw come back (broken before, healthy now) or arrive
  // is evidence of a reconnect: send the legs that were waiting on it (E-SOC-07).
  const { recovered } = await import("@/lib/social/reconnect-retry");
  const back = recovered(healthBefore, await db.zernioAccount.findMany({ where: { workspaceId, ...OWN }, select: HEALTH }));
  if (back.length) await accountsAreBack(workspaceId, back);
  return { found: remote.length, removed: count, profileId, adopted };
}

/** Accounts came back: the legs waiting on them go, here and in the workspaces that borrow them. */
export async function accountsAreBack(workspaceId: string, accountIds: string[]): Promise<void> {
  const { retryAfterReconnect } = await import("@/lib/social/reconnect-retry");
  const by = new Map([[workspaceId, accountIds]]);
  for (const b of await borrowersOf(workspaceId, accountIds)) by.set(b.workspaceId, [...(by.get(b.workspaceId) ?? []), b.accountId]);
  for (const [id, ids] of by) await retryAfterReconnect(id, { accountIds: ids }).catch((e) => console.warn("[zernio] retry after reconnect failed:", e));
}

const HEALTH = {
  accountId: true, status: true, needsReconnection: true, platformStatus: true,
  platformStatusReason: true, intentionalDisconnectAt: true, tokenExpiresAt: true,
} as const;

/**
 * Zernio's connect page for one network on this workspace's profile, sending
 * the browser back to `returnTo` (a path here). The account itself arrives
 * through the signed `account.connected` webhook, which carries the profileId.
 */
export async function connectLinkFor(workspaceId: string, platform: string, returnTo: string): Promise<string> {
  const profileId = await ensureZernioProfile(workspaceId);
  return zernioConnectLink({ platform, profileId, redirectUrl: `${await getPublicUrl()}${returnTo}`, workspaceId });
}
