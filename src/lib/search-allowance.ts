import { db } from "@/lib/db";
import { sharedMap } from "@/lib/shared-map";
import { getOwnSetting, getSetting } from "@/lib/settings";
import { monthOf } from "@/lib/what-to-write";

// Web searches a signed-up workspace makes on the platform's keys (2026-12-30, the owner's five next steps, the third).
// Tavily, Serper and Exa fall back to the platform's keys for every workspace, and nothing counted what a member or a
// trial spent there. Now a workspace that came through sign-up has a number of them a month, set by the operator on
// Settings → Sign-ups. Past it the search goes to the free service (Exa's hosted one) instead: nothing stops.
//
// ⚠ Only searches on the PLATFORM's key count. A workspace's own key, or one shared with it, has no limit, and neither
// have the operator's own workspaces: for those nothing is read, counted or changed.
// The count is read from its row, never through the settings cache, which can be 30 s old.

/** Platform setting, the operator's: searches a month per workspace. Blank = the default, 0 = none on our keys. */
export const SEARCH_CAP_KEY = "search:member_monthly_cap";
/** The workspace's count this month, `{ month, n }`. */
export const SEARCHES_KEY = "search:platform_used";
export const SEARCH_CAP_DEFAULT = 500;
export const SEARCH_CAP_MAX = 100_000;

export type PaidSearchVendor = "tavily" | "serper" | "exa";

/** What the operator typed as a cap: a whole number in range, "" for the default, null when it is neither. */
export function readSearchCap(raw: string): string | null {
  const v = raw.replace(/[,\s]/g, "");
  if (v === "") return "";
  return /^\d{1,6}$/.test(v) && Number(v) <= SEARCH_CAP_MAX ? String(Number(v)) : null;
}
export function searchCapOf(raw: string | null | undefined): number {
  const v = readSearchCap(raw ?? "");
  return v ? Number(v) : SEARCH_CAP_DEFAULT;
}
/** This month's count (UTC); another month's, or a broken row, is none. */
export function searchesIn(raw: string | null | undefined, now: Date): number {
  try {
    const v = JSON.parse(raw ?? "null") as { month?: string; n?: number } | null;
    return v?.month === monthOf(now) ? Math.max(0, Math.floor(Number(v.n) || 0)) : 0;
  } catch {
    return 0;
  }
}

export const searchLimitLine = (cap: number): string =>
  cap === 0
    ? "This workspace has no searches on Publisher's own search keys. An admin can add a Tavily, Serper or Exa key under Settings → Keys."
    : `This month's ${cap.toLocaleString("en-US")} searches on Publisher's own keys are used. They start again on the 1st; an admin can add a Tavily, Serper or Exa key under Settings → Keys to search without a limit.`;

const TTL_MS = 60_000;
const limited = sharedMap<{ yes: boolean; expires: number }>("signed-up");
export const forgetSearchAllowance = (): void => limited.clear();

/** Did this workspace come through sign-up (a trial, a membership)? Unreadable = the last answer, else no. */
async function signedUp(workspaceId: string): Promise<boolean> {
  const hit = limited.get(workspaceId);
  if (hit && hit.expires > Date.now()) return hit.yes;
  try {
    const n = await db.workspace.count({
      where: {
        id: workspaceId,
        OR: [{ signupSource: { not: null } }, { trialEndsAt: { not: null } }, { membershipGrants: { some: { status: "active", access: "workspace" } } }],
      },
    });
    limited.set(workspaceId, { yes: n > 0, expires: Date.now() + TTL_MS });
    return n > 0;
  } catch (e) {
    console.warn(`[search] sign-up read failed for ${workspaceId}:`, e instanceof Error ? e.message : e);
    return hit?.yes ?? false;
  }
}

/** Is the key this workspace would search with the platform's, and the workspace one that is counted? */
export async function onPlatformAllowance(workspaceId: string | null | undefined, vendor: PaidSearchVendor): Promise<boolean> {
  if (!workspaceId || !(await signedUp(workspaceId))) return false;
  return !(await getOwnSetting(workspaceId, `api_key:${vendor}`)).trim();
}

/** The month so far, for a counted workspace; null for one that isn't. */
export async function searchAllowance(workspaceId: string, now = new Date()): Promise<{ used: number; cap: number } | null> {
  if (!(await signedUp(workspaceId))) return null;
  const [row, cap] = await Promise.all([
    db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: SEARCHES_KEY } }, select: { value: true } }),
    getSetting(SEARCH_CAP_KEY).then(searchCapOf),
  ]);
  return { used: searchesIn(row?.value, now), cap };
}

/** The month so far where this workspace really does search on the platform's key: none of its own, and one of ours to use. */
export async function searchAllowanceHere(workspaceId: string): Promise<{ used: number; cap: number } | null> {
  const vendors: PaidSearchVendor[] = ["tavily", "serper", "exa"];
  const month = await searchAllowance(workspaceId);
  if (!month || !(await Promise.all(vendors.map((v) => onPlatformAllowance(workspaceId, v)))).every(Boolean)) return null;
  const keys = await Promise.all(vendors.map(async (v) => (await getSetting(`api_key:${v}`, workspaceId)) || process.env[`${v.toUpperCase()}_API_KEY`] || ""));
  return keys.some((k) => k.trim()) ? month : null;
}

/**
 * Count one search on the platform's key BEFORE it is sent, or say no. Several searches start together (an idea round is
 * three or four), so the row is written only over the value it was read from, and tried again when another got in first.
 * No answer from the database is a no: the free service takes the search.
 */
export async function takeSearch(workspaceId: string, now = new Date()): Promise<boolean> {
  try {
    const cap = searchCapOf(await getSetting(SEARCH_CAP_KEY));
    for (let attempt = 0; attempt < 20; attempt++) {
      const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: SEARCHES_KEY } }, select: { value: true } });
      const used = searchesIn(row?.value, now);
      if (used >= cap) return false;
      const value = JSON.stringify({ month: monthOf(now), n: used + 1 });
      const wrote = row
        ? await db.workspaceSetting.updateMany({ where: { workspaceId, key: SEARCHES_KEY, value: row.value }, data: { value } })
        : await db.workspaceSetting.createMany({ data: [{ workspaceId, key: SEARCHES_KEY, value }], skipDuplicates: true });
      if (wrote.count === 1) return true;
    }
  } catch (e) {
    console.warn(`[search] couldn't count a search for ${workspaceId}:`, e instanceof Error ? e.message : e);
  }
  return false;
}

/** This month's counts for several workspaces, for the operator's page. */
export async function searchesByWorkspace(workspaceIds: string[], now = new Date()): Promise<Map<string, number>> {
  const rows = await db.workspaceSetting.findMany({ where: { workspaceId: { in: workspaceIds }, key: SEARCHES_KEY }, select: { workspaceId: true, value: true } });
  return new Map(rows.map((r) => [r.workspaceId, searchesIn(r.value, now)]));
}
