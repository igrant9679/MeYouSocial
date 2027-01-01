import { db } from "@/lib/db";
import { getZernioConfig, listZernioFollowers } from "@/lib/zernio";
import { networkFor } from "@/lib/social/networks";
import { accountFollowers, sortAccounts, totalFollowers, type AccountFollowers, type FollowerSource, type FollowerTotal, type Period } from "@/lib/social/follower-growth";

/**
 * Follower counts: read from Zernio, kept day by day, loaded for a period (2026-12-28). What a period's counts mean is
 * `lib/social/follower-growth.ts`.
 *
 * Zernio counts each account once a day, so this asks at most about once a day (the analytics sweep calls it every six
 * hours). An account asked for the first time is read a year back, which is as far as Zernio answers.
 */

const DAY = 86_400_000;
const ASK_EVERY = 20 * 3_600_000;
export const HISTORY_DAYS = 364;
/** Asked again each time, so a count corrected or filled in late is taken too. */
const RECENT_DAYS = 30;

export type FollowerSync = { ok: boolean; accounts: number; days: number; message: string };

const connected = (workspaceId: string) =>
  db.zernioAccount.findMany({ where: { workspaceId, status: "connected" }, select: { id: true, accountId: true, platform: true, username: true, displayName: true, followersReadAt: true, sharedFromId: true } })
    .then((rows) => rows.filter((a) => networkFor(a.platform)));

/** Read the counts for one workspace. `force`: a person asked, so ask now. Never throws: what went wrong is the message. */
export async function syncFollowers(workspaceId: string, opts: { force?: boolean; now?: Date } = {}): Promise<FollowerSync> {
  const now = opts.now ?? new Date();
  const nothing = { ok: true, accounts: 0, days: 0, message: "" };
  const due = (await connected(workspaceId)).filter((a) => opts.force || !a.followersReadAt || now.getTime() - a.followersReadAt.getTime() >= ASK_EVERY);
  if (!due.length) return nothing;
  // One ask per starting day (the new accounts a year back, the others from where they were left) and per connection: an
  // account another workspace lends is read through that workspace's.
  const groups = new Map<string, { back: number; via: string; rows: typeof due }>();
  for (const a of due) {
    const back = a.followersReadAt ? Math.min(HISTORY_DAYS, Math.max(RECENT_DAYS, Math.ceil((now.getTime() - a.followersReadAt.getTime()) / DAY) + 3)) : HISTORY_DAYS;
    const via = a.sharedFromId ?? workspaceId;
    const g = groups.get(`${back}|${via}`);
    if (g) g.rows.push(a); else groups.set(`${back}|${via}`, { back, via, rows: [a] });
  }
  let accounts = 0, days = 0;
  try {
    for (const { back, via, rows } of groups.values()) {
      if (!(await getZernioConfig(via))) continue;
      const read = await listZernioFollowers({ accountIds: rows.map((a) => a.accountId), fromDate: new Date(now.getTime() - back * DAY), toDate: now, workspaceId: via });
      for (const a of rows) {
        const got = read.get(a.accountId) ?? [];
        await db.$transaction([
          db.followerReading.deleteMany({ where: { accountId: a.id, day: { in: got.map((r) => r.day) } } }),
          db.followerReading.createMany({ data: got.map((r) => ({ accountId: a.id, day: r.day, followers: r.followers })), skipDuplicates: true }),
          db.zernioAccount.update({ where: { id: a.id }, data: { followersReadAt: now } }),
        ]);
        if (got.length) accounts++;
        days += got.length;
      }
    }
  } catch (e) {
    return { ok: false, accounts, days, message: `Follower counts couldn't be read: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { ok: true, accounts, days, message: accounts ? `Follower counts read for ${accounts} account${accounts === 1 ? "" : "s"}.` : "No network gave a follower count yet." };
}

/** Every workspace, for the sweep. One that fails is logged and the rest go on. */
export async function syncAllFollowers(): Promise<{ workspaces: number }> {
  const list = await db.workspace.findMany({ where: { deletedAt: null, zernioAccounts: { some: { status: "connected" } } }, select: { id: true } });
  let workspaces = 0;
  for (const w of list) {
    const r = await syncFollowers(w.id).catch((e: unknown) => ({ ok: false, accounts: 0, message: e instanceof Error ? e.message : String(e) }));
    if (!r.ok) console.error(`[followers] ${w.id}: ${r.message}`);
    if (r.accounts) workspaces++;
  }
  return { workspaces };
}

/** Every connected account with all its counts, oldest first. */
export async function followerSources(workspaceId: string): Promise<FollowerSource[]> {
  const rows = await connected(workspaceId);
  if (!rows.length) return [];
  const readings = await db.followerReading.findMany({ where: { accountId: { in: rows.map((a) => a.id) } }, orderBy: { day: "asc" }, select: { accountId: true, day: true, followers: true } });
  const by = new Map<string, FollowerSource["readings"]>();
  for (const r of readings) { const l = by.get(r.accountId); if (l) l.push(r); else by.set(r.accountId, [r]); }
  return rows.map((a) => ({ id: a.id, provider: a.platform.toLowerCase(), name: a.displayName || a.username || networkFor(a.platform)!.label, asked: !!a.followersReadAt, readings: by.get(a.id) ?? [] }));
}

export type FollowerSummary = { accounts: AccountFollowers[]; total: FollowerTotal; end: Date };

export function summarise(sources: FollowerSource[], period: Period, now: Date): FollowerSummary {
  const accounts = sortAccounts(sources.map((s) => accountFollowers(s, period, now)));
  return { accounts, total: totalFollowers(accounts), end: period.until ?? now };
}

export async function followerSummary(workspaceId: string, period: Period, now = new Date()): Promise<FollowerSummary> {
  return summarise(await followerSources(workspaceId), period, now);
}
