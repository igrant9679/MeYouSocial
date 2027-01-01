import { db } from "@/lib/db";
import { accountLabel } from "@/lib/social/account-shares";
import { toZonedInput } from "@/lib/social/slots";
import { CLOSE_MINUTES, type Near, type NextDoor, nearFor } from "@/lib/social/next-door";

/**
 * The scheduled posts of the other workspaces on the accounts this one shares with them, either way round, soonest first
 * (`lib/social/next-door.ts`). Empty, after one read, for a workspace that shares nothing.
 *
 * ⚠ Only through a share that is live now, and only its account: the rest of the other workspace's calendar stays its own.
 * ⚠ A post's words are for somebody who is in that workspace too (`viewerId`), and so is the name of a workspace that
 * borrows the same account from a third one. Who lends to whom is known to both already.
 */
export async function postsNextDoor(workspaceId: string, viewerId: string | null = null, from = new Date()): Promise<NextDoor[]> {
  const shares = await db.zernioAccount.findMany({
    where: { shareEndedAt: null, sharedFromId: { not: null }, OR: [{ workspaceId }, { sharedFromId: workspaceId }] },
    select: { workspaceId: true, sharedFromId: true, accountId: true, platform: true, displayName: true, username: true },
  });
  if (!shares.length) return [];
  const borrowed = shares.filter((s) => s.workspaceId === workspaceId);
  const fellows = borrowed.length
    ? await db.zernioAccount.findMany({
        where: { shareEndedAt: null, workspaceId: { not: workspaceId }, OR: borrowed.map((b) => ({ sharedFromId: b.sharedFromId, accountId: b.accountId })) },
        select: { workspaceId: true, accountId: true },
      })
    : [];
  /** workspace → the accounts it shares with this one. */
  const uses = new Map<string, Set<string>>();
  const add = (ws: string, accountId: string) => uses.set(ws, (uses.get(ws) ?? new Set()).add(accountId));
  for (const s of shares) add(s.workspaceId === workspaceId ? s.sharedFromId! : s.workspaceId, s.accountId);
  const known = new Set(uses.keys());
  for (const f of fellows) add(f.workspaceId, f.accountId);
  const label = new Map(shares.map((s) => [s.accountId, accountLabel(s)]));

  const [posts, member] = await Promise.all([
    db.socialPost.findMany({
      where: {
        status: { in: ["scheduled", "publishing"] }, scheduledAt: { gte: new Date(from.getTime() - CLOSE_MINUTES * 60_000) }, workspace: { deletedAt: null },
        OR: [...uses].map(([ws, ids]) => ({ workspaceId: ws, targets: { some: { accountId: { in: [...ids] } } } })),
      },
      orderBy: { scheduledAt: "asc" }, take: 500,
      select: { id: true, workspaceId: true, text: true, scheduledAt: true, workspace: { select: { name: true } }, targets: { select: { accountId: true, provider: true } } },
    }),
    viewerId ? db.membership.findMany({ where: { userId: viewerId, status: "active", workspaceId: { in: [...uses.keys()] } }, select: { workspaceId: true } }) : [],
  ]);
  const inside = new Set(member.map((m) => m.workspaceId));
  return posts.map((p) => {
    const legs = p.targets.filter((t) => uses.get(p.workspaceId)!.has(t.accountId));
    return {
      id: p.id, at: p.scheduledAt!.toISOString(),
      accountIds: legs.map((l) => l.accountId),
      where: new Intl.ListFormat("en").format(legs.map((l) => label.get(l.accountId)!)),
      providers: [...new Set(legs.map((l) => l.provider.toUpperCase()))],
      who: known.has(p.workspaceId) || inside.has(p.workspaceId) ? p.workspace.name : "Another workspace",
      text: inside.has(p.workspaceId) ? p.text.replace(/\s+/g, " ").trim().slice(0, 140) : null,
    };
  });
}

/** The same for Compose, which knows accounts by their rows and times as the posting zone's wall clock. */
export const besideFor = (posts: NextDoor[], accounts: { id: string; accountId: string }[], timeZone: string) => posts.map((p) => ({
  at: toZonedInput(new Date(p.at), timeZone), accountIds: accounts.filter((a) => p.accountIds.includes(a.accountId)).map((a) => a.id), where: p.where, who: p.who,
}));

/** Which times are too close for one post: to these accounts, or to the ones it is stored with. */
export async function nearForPost(workspaceId: string, of: { postId?: string; accountIds?: string[] }): Promise<Near | undefined> {
  const posts = await postsNextDoor(workspaceId);
  if (!posts.length) return undefined;
  const ids = of.accountIds ?? (of.postId ? (await db.socialPostTarget.findMany({ where: { postId: of.postId, post: { workspaceId } }, select: { accountId: true } })).map((t) => t.accountId) : []);
  return nearFor(posts, ids);
}
