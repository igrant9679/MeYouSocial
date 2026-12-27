import { listZernioAccounts, listZernioAnalytics, listZernioPosts, type ZernioAccountInfo, type ZernioAnalyticsRow, type ZernioListedPost } from "@/lib/zernio";

/**
 * The same questions asked of both versions of Zernio's API, and what differs (2026-12-26) — for the operator to press
 * before a switch is turned on, and after. Reads only. `eval:zernio-v2` holds the comparing.
 */
export type Compared = { name: string; v1: number; v2: number; differ: string[] };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function join<T>(name: string, a: T[], b: T[], id: (t: T) => string, label: (t: T) => string, same: (x: T, y: T) => string[]): Compared {
  const other = new Map(b.map((t) => [id(t), t]));
  const ids = new Set(a.map(id));
  const differ: string[] = [];
  for (const x of a) {
    const y = other.get(id(x));
    if (!y) differ.push(`${label(x)} is only in version 1`);
    else { const d = same(x, y); if (d.length) differ.push(`${label(x)}: ${d.join(", ")}`); }
  }
  for (const y of b) if (!ids.has(id(y))) differ.push(`${label(y)} is only in version 2`);
  return { name, v1: a.length, v2: b.length, differ };
}

export function compareAccounts(a: ZernioAccountInfo[], b: ZernioAccountInfo[]): Compared {
  const usable = (x: ZernioAccountInfo) => x.isActive && !x.needsReconnection;
  return join("Accounts", a, b, (x) => x.id, (x) => `${x.platform} ${x.username ?? x.displayName ?? x.id}`, (x, y) => [
    ...(x.platform !== y.platform ? ["the network"] : []),
    ...(x.profileId !== y.profileId ? ["the profile"] : []),
    ...(usable(x) !== usable(y) ? [`version 1 says ${usable(x) ? "working" : "not working"}, version 2 says ${usable(y) ? "working" : "not working"}`] : []),
  ]);
}

const legs = (p: ZernioListedPost) => p.perPlatform.map((l) => `${l.accountId ?? l.platform}=${l.status}`).sort().join(" ");
export function comparePosts(a: ZernioListedPost[], b: ZernioListedPost[]): Compared {
  return join("Posts", a, b, (x) => x.postId, (x) => `post ${x.postId}`, (x, y) => [
    ...(legs(x) !== legs(y) ? [`${legs(x) || "no accounts"} against ${legs(y) || "no accounts"}`] : []),
    ...((x.content ?? "").trim() !== (y.content ?? "").trim() ? ["the words"] : []),
  ]);
}

/** Figures move by the minute, so only a gap no minute explains counts: one side has the figure, or they are far apart. */
const FIGURES = ["impressions", "reach", "likes", "comments", "shares", "saves", "clicks", "views"] as const;
export function compareResults(a: ZernioAnalyticsRow[], b: ZernioAnalyticsRow[]): Compared {
  const flat = (rows: ZernioAnalyticsRow[]) => rows.flatMap((r) => r.perPlatform.map((p) => ({ key: `${r.postId}|${p.accountId ?? p.platform}`, name: `${p.platform} results of post ${r.postId}`, m: p.metrics as unknown as Record<string, number | null | undefined> })));
  return join("Results", flat(a), flat(b), (x) => x.key, (x) => x.name, (x, y) => FIGURES.filter((f) => {
    const p = x.m[f] ?? null, q = y.m[f] ?? null;
    if (p === null && q === null) return false;
    if (p === null || q === null) return true;
    return Math.abs(p - q) > Math.max(5, Math.max(p, q) * 0.1);
  }));
}

/** One line a person can read: what was the same, and the first few things that weren't. */
export function comparedLine(rows: Compared[]): { same: boolean; text: string } {
  const same = rows.every((r) => r.differ.length === 0);
  const text = rows.map((r) => {
    const counts = r.v1 === r.v2 ? `${r.v1} on both` : `${r.v1} on version 1, ${r.v2} on version 2`;
    if (!r.differ.length) return `${r.name}: ${counts}, the same.`;
    const more = r.differ.length - 3;
    return `${r.name}: ${counts}, ${plural(r.differ.length, "difference")} — ${r.differ.slice(0, 3).join("; ")}${more > 0 ? `; and ${more} more` : ""}.`;
  }).join(" ");
  return { same, text };
}

const DAYS = 30;
export async function compareVersions(profileId: string, workspaceId: string): Promise<{ same: boolean; text: string }> {
  const fromDate = new Date(Date.now() - DAYS * 86_400_000);
  const both = async <T>(read: (api: "v1" | "v2") => Promise<T>): Promise<[T, T]> => Promise.all([read("v1"), read("v2")]);
  const [accounts, posts, results] = await Promise.all([
    both((api) => listZernioAccounts({ profileId, workspaceId, api })),
    both((api) => listZernioPosts({ profileId, fromDate, toDate: new Date(), workspaceId, api })),
    both(async (api) => {
      const r = await listZernioAnalytics({ profileId, fromDate, max: 200, workspaceId, api });
      if (r.error) throw new Error(r.error);
      return r.rows;
    }),
  ]);
  return comparedLine([compareAccounts(...accounts), comparePosts(...posts), compareResults(...results)]);
}
