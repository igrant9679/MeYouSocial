import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { networkFor } from "@/lib/social/networks";
import { heldTitle } from "@/lib/social/approvals-view";
import { listReports } from "@/lib/report-defs";
import { clientTokenHolds, clientTokenId, makeApprovalLink } from "@/lib/share-links";
import { ITEM_KINDS, MAX_OPEN_LINKS, orderItems, parseKeys, type ItemKind, type WaitingItem } from "@/lib/client-pages";

/**
 * Reads and writes for a client's page (lib/client-pages.ts holds the rules). Every one takes the workspace, and the
 * public ones take it from the page the token opened, never from the address.
 */

export type OpenClient = { id: string; linkNo: number; workspaceId: string; workspaceName: string; name: string; reports: string[] };

/** The client a token opens — null when it is wrong, was replaced by a new link, or the client or workspace is gone. */
export async function openClientPage(token: string): Promise<OpenClient | null> {
  const id = clientTokenId(token);
  if (!id) return null;
  const c = await db.clientPage.findUnique({ where: { id }, include: { workspace: { select: { name: true, deletedAt: true } } } });
  if (!c || c.workspace.deletedAt || !clientTokenHolds(token, c)) return null;
  return { id: c.id, linkNo: c.linkNo, workspaceId: c.workspaceId, workspaceName: c.workspace.name, name: c.name, reports: parseKeys(c.reports) };
}

/** The reports a client may read, as the Reports page names them. One that was deleted is simply not there. */
export async function clientReports(c: Pick<OpenClient, "workspaceId" | "reports">) {
  if (!c.reports.length) return [];
  return (await listReports(c.workspaceId)).filter((r) => c.reports.includes(r.key));
}

/** The words a post's first account gets: the post's own text isn't shown where every account has its own. */
const shownText = (p: { text: string; targets: { text: string | null }[] }) => (p.targets.length ? p.targets[0].text ?? p.text : p.text);

const POST = { id: true, text: true, scheduledAt: true, targets: { select: { provider: true, text: true }, orderBy: { id: "asc" as const } } };
const ARTICLE = { id: true, title: true, scheduledAt: true };

const postFacts = (p: { text: string; scheduledAt: Date | null; targets: { provider: string; text: string | null }[] }) => ({
  title: heldTitle(shownText(p)),
  goesTo: [...new Set(p.targets.map((t) => networkFor(t.provider)?.label ?? t.provider))].join(", "),
  plannedAt: p.scheduledAt,
});

/** What each of these posts and articles is called, while it still waits for an answer. */
async function waitingFacts(workspaceId: string, want: { kind: string; targetKey: string }[]) {
  const ids = (k: ItemKind) => want.filter((w) => w.kind === k).map((w) => w.targetKey);
  const [posts, articles] = await Promise.all([
    db.socialPost.findMany({ where: { workspaceId, id: { in: ids("post-approval") }, approval: "pending" }, select: POST }),
    db.blogPost.findMany({ where: { workspaceId, id: { in: ids("article-approval") }, status: "final_approval" }, select: ARTICLE }),
  ]);
  return new Map([
    ...posts.map((p) => [p.id, postFacts(p)] as const),
    ...articles.map((a) => [a.id, { title: a.title, goesTo: "", plannedAt: a.scheduledAt }] as const),
  ]);
}

/**
 * What waits for this client's answer. `stuck` are open links whose sender is no longer an admin here: an answer acts in
 * the sender's name, so it would be refused. The client isn't shown those; the admin is told to send them again.
 */
export async function clientItems(workspaceId: string, clientId: string, now = new Date()): Promise<{ items: WaitingItem[]; stuck: WaitingItem[] }> {
  const links = await db.shareLink.findMany({
    where: { workspaceId, clientId, kind: { in: ITEM_KINDS }, revokedAt: null, expiresAt: { gt: now } },
    select: { id: true, kind: true, targetKey: true, createdAt: true, expiresAt: true, createdById: true },
  });
  if (!links.length) return { items: [], stuck: [] };
  const [facts, admins] = await Promise.all([
    waitingFacts(workspaceId, links),
    db.membership.findMany({ where: { workspaceId, status: "active", role: "ADMIN" }, select: { userId: true } }).then((m) => new Set(m.map((x) => x.userId))),
  ]);
  const items: WaitingItem[] = [];
  const stuck: WaitingItem[] = [];
  for (const l of links) {
    const f = facts.get(l.targetKey);
    if (!f) continue;
    (l.createdById && admins.has(l.createdById) ? items : stuck).push({ linkId: l.id, kind: l.kind as ItemKind, sentAt: l.createdAt, expiresAt: l.expiresAt, ...f });
  }
  return { items: orderItems(items, now), stuck: orderItems(stuck, now) };
}

/** What this client answered, the newest first. */
export async function clientAnswers(workspaceId: string, clientId: string, take = 10) {
  return db.shareLink.findMany({
    where: { workspaceId, clientId, kind: { in: ITEM_KINDS }, answer: { not: null } },
    orderBy: { answeredAt: "desc" },
    take,
    select: { id: true, kind: true, answer: true, answeredAt: true, answeredTitle: true },
  });
}

/** The posts and articles that wait here and are with no client yet: what the send form offers. */
export async function notSentYet(workspaceId: string, now = new Date()) {
  const open = await db.shareLink.findMany({ where: { workspaceId, kind: { in: ITEM_KINDS }, revokedAt: null, expiresAt: { gt: now } }, select: { targetKey: true } });
  const out = [...new Set(open.map((o) => o.targetKey))];
  const [posts, articles] = await Promise.all([
    db.socialPost.findMany({ where: { workspaceId, approval: "pending", id: { notIn: out } }, select: { ...POST, createdAt: true }, orderBy: { createdAt: "asc" }, take: 100 }),
    db.blogPost.findMany({ where: { workspaceId, status: "final_approval", id: { notIn: out } }, select: { ...ARTICLE, createdAt: true }, orderBy: { createdAt: "asc" }, take: 100 }),
  ]);
  return orderItems(
    [
      ...posts.map((p) => ({ linkId: p.id, id: p.id, kind: "post-approval" as ItemKind, sentAt: p.createdAt, ...postFacts(p) })),
      ...articles.map((a) => ({ linkId: a.id, id: a.id, kind: "article-approval" as ItemKind, sentAt: a.createdAt, title: a.title, goesTo: "", plannedAt: a.scheduledAt })),
    ],
    now,
  );
}

/** Send the picked posts and articles to a client. One that no longer waits, or went to a client meanwhile, is left. */
export async function sendToClient(i: { workspaceId: string; client: { id: string; name: string }; picks: { kind: ItemKind; id: string }[]; days: number; userId: string }) {
  const now = new Date();
  const free = new Set((await notSentYet(i.workspaceId, now)).map((x) => x.id));
  const open = await db.shareLink.count({ where: { workspaceId: i.workspaceId, revokedAt: null, expiresAt: { gt: now } } });
  const good = i.picks.filter((p) => free.has(p.id));
  const go = good.slice(0, Math.max(0, MAX_OPEN_LINKS - open));
  for (const p of go) await makeApprovalLink({ workspaceId: i.workspaceId, kind: p.kind, targetKey: p.id, label: i.client.name, days: i.days, userId: i.userId, clientId: i.client.id });
  return { sent: go, gone: i.picks.length - good.length, over: good.length - go.length };
}

/**
 * A new address for a client's page: the old one stops at once, and so do the addresses of everything on it, which the
 * old page linked to. Each open item keeps its row under a new id (a link's address IS its id, signed), so nothing drops
 * off the page and the engine keeps waiting for the articles among them.
 */
export async function renewClientLink(workspaceId: string, clientId: string): Promise<boolean> {
  return db.$transaction(async (tx) => {
    const up = await tx.clientPage.updateMany({ where: { id: clientId, workspaceId }, data: { linkNo: { increment: 1 } } });
    if (up.count !== 1) return false;
    const now = new Date();
    const open = await tx.shareLink.findMany({ where: { workspaceId, clientId, revokedAt: null, expiresAt: { gt: now } }, select: { id: true } });
    // One answered between the read and here is left as it is: only a link still open moves.
    for (const l of open) await tx.shareLink.updateMany({ where: { id: l.id, revokedAt: null }, data: { id: `c${randomBytes(12).toString("hex")}` } });
    return true;
  });
}

/** The title a client saw, kept with their answer. */
export async function titleOf(workspaceId: string, kind: string, targetKey: string): Promise<string | null> {
  return (await waitingFacts(workspaceId, [{ kind, targetKey }])).get(targetKey)?.title.slice(0, 200) ?? null;
}
