import { waitingForClient } from "@/lib/client-article";
import { bodyHash, publishHold } from "@/lib/blog-gates";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { groupsOf } from "@/lib/link-group-data";
import { notify } from "@/lib/notify";
import { openShare, verifyShareToken } from "@/lib/share-links";
import { HANDOFF_KIND, byHand, dayCame, liveAddress, readCopied, readNote, type Handoff, type HandoffNote } from "@/lib/web-handoff";

/** The database half of "Put it on the website" (lib/web-handoff.ts). */

/** Which text someone had in front of them. */
export const textOf = (post: { title: string; body: string | null }): string => bodyHash(`${post.title}\n${post.body ?? ""}`);

const siteOf = async (workspaceId: string) => (await db.wordPressConnection.findUnique({ where: { workspaceId }, select: { id: true } })) !== null;

/**
 * Each article's newest link that says something: still open, or answered since the article's last refresh began. A
 * later link that was turned off or ran out unanswered doesn't hide an earlier answer.
 */
export async function handoffsFor(workspaceId: string, postIds: string[]): Promise<Map<string, Handoff>> {
  const out = new Map<string, Handoff>();
  if (!postIds.length) return out;
  const rows = await db.shareLink.findMany({ where: { workspaceId, kind: HANDOFF_KIND, targetKey: { in: postIds } }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const answered = [...new Set(rows.filter((r) => r.answeredAt).map((r) => r.targetKey))];
  const posts = answered.length ? await db.blogPost.findMany({ where: { workspaceId, id: { in: answered } }, select: { id: true, title: true, body: true, refreshStartedAt: true } }) : [];
  const groups = await groupsOf(workspaceId, rows.map((r) => (r.revokedAt ? null : r.groupId)));
  for (const r of rows) {
    const id = r.targetKey;
    const base = { id: r.id, name: r.label ?? "Someone", until: r.expiresAt, views: r.views, group: r.revokedAt ? null : groups.get(r.groupId ?? "") ?? null };
    const note = r.answeredAt ? readNote(r.answerNote) : null;
    const post = posts.find((p) => p.id === id);
    if (r.answeredAt && note && post) {
      if (!post.refreshStartedAt || r.answeredAt > post.refreshStartedAt) out.set(id, { ...base, live: { url: note.url, at: r.answeredAt, changed: note.text !== "" && note.text !== textOf(post) } });
    } else if (!r.revokedAt && r.expiresAt > new Date()) out.set(id, { ...base, live: null });
  }
  return out;
}

/** Does a person put this article on the site? */
export const handArticle = async (workspaceId: string, post: { refreshStartedAt: Date | null; wpPostId: number | null }): Promise<boolean> => byHand({ site: await siteOf(workspaceId), ...post });

/** How long after its day an article is still announced: a server that was down for a night, not a list of old ones. */
const STILL_TOLD_MS = 3 * 86_400_000;

/**
 * The day an article was set for has come, and only a person can put it on the site: its admins are told, once for that day.
 * Until 31 December 2026 nothing happened on it at all. ⚠ Not when somebody already said where it is, or Publisher found it there.
 */
export async function tellDaysThatCame(now = new Date()): Promise<number> {
  const due = await db.blogPost.findMany({
    where: { status: "final_approval", scheduledAt: { lte: now, gt: new Date(now.getTime() - STILL_TOLD_MS) }, workspace: { deletedAt: null } },
    select: { id: true, workspaceId: true, title: true, body: true, status: true, scheduledAt: true, refreshStartedAt: true, wpPostId: true },
  });
  let told = 0;
  for (const p of due) {
    try {
      if (!(await handArticle(p.workspaceId, p))) continue;
      const handoff = (await handoffsFor(p.workspaceId, [p.id])).get(p.id) ?? null;
      const { seenFor } = await import("@/lib/seen-live-run");
      if (handoff?.live || (await seenFor(p.workspaceId, [p])).has(p.id)) continue;
      const first = await db.webhookReceipt.createMany({ data: [{ source: "article-day", eventId: `${p.id}:${p.scheduledAt!.toISOString()}` }], skipDuplicates: true });
      if (!first.count) continue;
      const admins = await db.membership.findMany({ where: { workspaceId: p.workspaceId, role: "ADMIN" }, select: { userId: true } });
      if (!admins.length) continue;
      const hold = await publishHold(p.workspaceId, p.id);
      // Quiet, like "found on your website": no email by default, and the Inbox lists the article anyway.
      await notify({ workspaceId: p.workspaceId, kind: "scheduled", userIds: admins.map((a) => a.userId), entityType: "blog_post", entityId: p.id, path: `/inbox?at=article:${p.id}`, ...dayCame(p.title, handoff, hold?.stops.map((c) => c.label) ?? []) });
      told++;
    } catch (e) {
      console.warn(`[website] ${p.workspaceId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return told;
}

/** Why an article can't be handed over now, in a sentence; null when it can. */
export async function cantHandOff(workspaceId: string, post: { id: string; status: string; body: string | null; refreshStartedAt: Date | null; wpPostId: number | null }): Promise<string | null> {
  if (post.status === "published") return "This article is already published.";
  if (post.status !== "final_approval" || !post.body) return "This article isn't at final approval yet, so there is nothing to put on the website.";
  if (!byHand({ site: await siteOf(workspaceId), refreshStartedAt: post.refreshStartedAt, wpPostId: post.wpPostId })) return "Your website is connected, so Publisher puts this article there itself.";
  const hold = await publishHold(workspaceId, post.id);
  if (!hold || hold.stops.length) return `This article can't go out yet: ${hold?.stops.map((c) => c.label).join("; ") || "its checks couldn't be read"}.`;
  if ((await waitingForClient(workspaceId)).includes(post.id)) return "A client has a link to approve this article. Wait for their answer, or turn that link off under Ask a client.";
  return null;
}

/**
 * What a link opens. `ready`: the article can be copied. `wait`: the team is changing it or a client is reading it, but
 * someone who already put it up can still say so. `own`: a website was connected since, so Publisher puts it there itself.
 * `live`: it is recorded as published. Null when the link doesn't open one.
 */
export async function handoffPage(token: string) {
  const share = await openShare(token);
  if (!share || share.kind !== HANDOFF_KIND) return null;
  const [post, link, workspace] = await Promise.all([
    db.blogPost.findFirst({ where: { id: share.targetKey, workspaceId: share.workspaceId }, select: { id: true, title: true, slug: true, status: true, body: true, metaTitle: true, metaDescription: true, refreshStartedAt: true, publishedUrl: true, wpPostId: true, scheduledAt: true, images: true } }),
    db.shareLink.findUnique({ where: { id: share.id }, select: { createdById: true, answerNote: true } }),
    db.workspace.findUnique({ where: { id: share.workspaceId }, select: { id: true, name: true, defaultLanguage: true } }),
  ]);
  if (!post || !link || !workspace) return null;
  const sender = link.createdById ? await db.membership.findFirst({ where: { workspaceId: share.workspaceId, userId: link.createdById, status: "active" }, select: { userId: true, user: { select: { name: true } } } }) : null;
  const own = !byHand({ site: await siteOf(share.workspaceId), refreshStartedAt: post.refreshStartedAt, wpPostId: post.wpPostId });
  const state: "ready" | "wait" | "own" | "live" = post.status === "published" ? "live" : own ? "own" : (await cantHandOff(share.workspaceId, post)) ? "wait" : "ready";
  const copied = readCopied(link.answerNote);
  return { share, post, workspace, state, copied, /** They copied it, and it was changed here since. */ older: copied !== null && copied !== textOf(post), replaces: post.refreshStartedAt ? post.publishedUrl : null, senderId: sender?.userId ?? null, senderName: sender?.user.name ?? null };
}

/**
 * They copied or downloaded the text: remember which. ⚠ People come back days later to say where it went live, and the page
 * shows the text of that day, so only this says what they really put up.
 */
export const noteCopied = (linkId: string, post: { title: string; body: string | null }) =>
  db.shareLink.updateMany({ where: { id: linkId, revokedAt: null, answeredAt: null }, data: { answerNote: JSON.stringify({ text: textOf(post) }) } });

/** The address a used link was answered with; null for any other link. */
export async function handedPage(token: string): Promise<{ url: string } | null> {
  const id = verifyShareToken(token);
  const link = id ? await db.shareLink.findFirst({ where: { id, kind: HANDOFF_KIND, answeredAt: { not: null }, workspace: { deletedAt: null } }, select: { answerNote: true } }) : null;
  const note = readNote(link?.answerNote);
  return note ? { url: note.url } : null;
}

/** "It's live here", from the person who put it up: kept on the link, and whoever sent it is told. Nothing is published. */
export async function takeLive(token: string, rawUrl: string): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const page = await handoffPage(token);
  if (!page) return { ok: false, message: "This link doesn't open any more, so nothing was sent. Tell whoever sent it the address yourself." };
  const { share, post } = page;
  if (page.state === "live") return { ok: false, message: "The team has already recorded this article as live. There is nothing left to do." };
  if (page.state === "own") return { ok: false, message: "The team's website now gets its articles by itself, so nothing was sent. If you already put this one up, tell whoever sent you the link, or it may appear twice." };
  const others = await db.blogPost.findMany({ where: { workspaceId: share.workspaceId, id: { not: post.id }, publishedUrl: { not: null } }, select: { id: true, title: true, publishedUrl: true } });
  // Also what was said of an article nobody marked yet: with several in one link, the last address is still on the clipboard.
  const told = await db.shareLink.findMany({ where: { workspaceId: share.workspaceId, kind: HANDOFF_KIND, targetKey: { not: post.id }, answeredAt: { not: null } }, orderBy: { answeredAt: "desc" }, take: 100, select: { targetKey: true, answeredTitle: true, answerNote: true } });
  // ⚠ One of an article deleted since holds its address for nobody.
  const still = new Set((await db.blogPost.findMany({ where: { workspaceId: share.workspaceId, id: { in: told.map((l) => l.targetKey) } }, select: { id: true } })).map((p) => p.id));
  const waiting = [...new Map(told.reverse().map((l) => [l.targetKey, l])).values()].filter((l) => still.has(l.targetKey) && !others.some((o) => o.id === l.targetKey))
    .map((l) => ({ title: l.answeredTitle ?? "another article", publishedUrl: readNote(l.answerNote)?.url ?? null, told: true }));
  const said = liveAddress(rawUrl.slice(0, 2_000), [...others, ...waiting]);
  if (!said.ok) return said;
  const at = new Date();
  const note: HandoffNote = { url: said.url, text: page.copied ?? "" };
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
