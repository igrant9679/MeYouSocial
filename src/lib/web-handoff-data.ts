import { bodyHash, publishHold } from "@/lib/blog-gates";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { openShare, verifyShareToken } from "@/lib/share-links";
import { HANDOFF_KIND, byHand, liveAddress, readNote, type Handoff, type HandoffNote } from "@/lib/web-handoff";

/** The database half of "Put it on the website" (lib/web-handoff.ts). */

/** Which text someone had in front of them. */
export const textOf = (post: { title: string; body: string | null }): string => bodyHash(`${post.title}\n${post.body ?? ""}`);

const siteOf = async (workspaceId: string) => (await db.wordPressConnection.findUnique({ where: { workspaceId }, select: { id: true } })) !== null;

/** Each article's newest link, while it says something: still open, or answered since the article's last refresh began. */
export async function handoffsFor(workspaceId: string, postIds: string[]): Promise<Map<string, Handoff>> {
  const out = new Map<string, Handoff>();
  if (!postIds.length) return out;
  const rows = await db.shareLink.findMany({ where: { workspaceId, kind: HANDOFF_KIND, targetKey: { in: postIds } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const newest = new Map(rows.map((r) => [r.targetKey, r]));
  const answered = [...newest.values()].filter((r) => r.answeredAt).map((r) => r.targetKey);
  const posts = answered.length ? await db.blogPost.findMany({ where: { workspaceId, id: { in: answered } }, select: { id: true, title: true, body: true, refreshStartedAt: true } }) : [];
  for (const [id, r] of newest) {
    const base = { id: r.id, name: r.label ?? "Someone", until: r.expiresAt, views: r.views };
    const note = r.answeredAt ? readNote(r.answerNote) : null;
    const post = posts.find((p) => p.id === id);
    if (r.answeredAt && note && post) {
      if (!post.refreshStartedAt || r.answeredAt > post.refreshStartedAt) out.set(id, { ...base, live: { url: note.url, at: r.answeredAt, changed: note.text !== "" && note.text !== textOf(post) } });
    } else if (!r.revokedAt && r.expiresAt > new Date()) out.set(id, { ...base, live: null });
  }
  return out;
}

/** Why an article can't be handed over now, in a sentence; null when it can. */
export async function cantHandOff(workspaceId: string, post: { id: string; status: string; body: string | null; refreshStartedAt: Date | null; wpPostId: number | null }): Promise<string | null> {
  if (post.status === "published") return "This article is already published.";
  if (post.status !== "final_approval" || !post.body) return "This article isn't at final approval yet, so there is nothing to put on the website.";
  if (!byHand({ site: await siteOf(workspaceId), refreshStartedAt: post.refreshStartedAt, wpPostId: post.wpPostId })) return "Your website is connected, so Publisher puts this article there itself.";
  const hold = await publishHold(workspaceId, post.id);
  if (!hold || hold.stops.length) return `This article can't go out yet: ${hold?.stops.map((c) => c.label).join("; ") || "its checks couldn't be read"}.`;
  return null;
}

/**
 * What a link opens. `ready`: the article can be copied. `wait`: the team is changing it, but someone who already put it
 * up can still say so. `live`: it is recorded as published. Null when the link doesn't open one.
 */
export async function handoffPage(token: string) {
  const share = await openShare(token);
  if (!share || share.kind !== HANDOFF_KIND) return null;
  const [post, link, workspace] = await Promise.all([
    db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true, slug: true, status: true, body: true, metaTitle: true, metaDescription: true, refreshStartedAt: true, publishedUrl: true, wpPostId: true, images: true } }),
    db.shareLink.findUnique({ where: { id: share.id }, select: { createdById: true } }),
    db.workspace.findUnique({ where: { id: share.workspaceId }, select: { id: true, name: true, defaultLanguage: true } }),
  ]);
  if (!post || !link || !workspace) return null;
  const sender = link.createdById ? await db.membership.findFirst({ where: { workspaceId: share.workspaceId, userId: link.createdById, status: "active" }, select: { userId: true, user: { select: { name: true } } } }) : null;
  const state: "ready" | "wait" | "live" = post.status === "published" ? "live" : (await cantHandOff(share.workspaceId, post)) ? "wait" : "ready";
  return { share, post, workspace, state, replaces: post.refreshStartedAt ? post.publishedUrl : null, senderId: sender?.userId ?? null, senderName: sender?.user.name ?? null };
}

/** The address a used link was answered with; null for any other link. */
export async function handedPage(token: string): Promise<{ url: string } | null> {
  const id = verifyShareToken(token);
  const link = id ? await db.shareLink.findFirst({ where: { id, kind: HANDOFF_KIND, answeredAt: { not: null }, workspace: { deletedAt: null } }, select: { answerNote: true } }) : null;
  const note = readNote(link?.answerNote);
  return note ? { url: note.url } : null;
}

/** "It's live here", from the person who put it up: kept on the link, and whoever sent it is told. Nothing is published. */
export async function takeLive(token: string, rawUrl: string, text: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const page = await handoffPage(token);
  if (!page) return { ok: false, message: "This link doesn't open any more, so nothing was sent. Tell whoever sent it the address yourself." };
  const { share, post } = page;
  if (page.state === "live") return { ok: false, message: "The team has already recorded this article as live. There is nothing left to do." };
  const others = await db.blogPost.findMany({ where: { workspaceId: share.workspaceId, id: { not: post.id }, publishedUrl: { not: null } }, select: { title: true, publishedUrl: true } });
  const said = liveAddress(rawUrl.slice(0, 2_000), others);
  if (!said.ok) return said;
  const at = new Date();
  const note: HandoffNote = { url: said.url, text: /^[0-9a-f]{32}$/.test(text) ? text : "" };
  // Two presses, or two tabs, give one answer.
  const spent = await db.shareLink.updateMany({ where: { id: share.id, revokedAt: null }, data: { revokedAt: at, answer: "live", answeredAt: at, answeredTitle: post.title.slice(0, 200), answerNote: JSON.stringify(note) } });
  if (spent.count !== 1) return { ok: false, message: "This was already sent." };
  const by = share.label ?? "Someone";
  await writeAudit({ workspaceId: share.workspaceId, actorId: null, action: "blog.handoff_live", entityType: "blog_post", entityId: post.id, meta: { by, url: said.url, linkId: share.id, sentBy: page.senderId } });
  // Whoever sent it may have set the article aside until they heard back: they have.
  if (page.senderId) await db.inboxSnooze.deleteMany({ where: { workspaceId: share.workspaceId, userId: page.senderId, itemKey: `article:${post.id}` } });
  await notify({
    workspaceId: share.workspaceId, kind: "assigned", ...(page.senderId ? { userIds: [page.senderId] } : {}), entityType: "blog_post", entityId: post.id,
    path: `/blog/${post.id}?open=going#group-going`,
    title: `${by} says “${post.title.slice(0, 120)}” is live`,
    body: `At ${said.url}. Open it and check, then press ${post.refreshStartedAt ? "Mark as refreshed" : "Mark as published"}: until then Publisher doesn't count it as published.`,
  });
  return { ok: true, url: said.url };
}
