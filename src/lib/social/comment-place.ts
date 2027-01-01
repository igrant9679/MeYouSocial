import { db } from "@/lib/db";
import { threadKey, threadLink } from "@/lib/social/message-notices";
import { listCommentablePosts, listInboxComments, readableText } from "@/lib/zernio/inbox";

/**
 * A comment is filed under the post it stands on (2026-12-31). A notice may name the post by another id than the list Engage
 * reads (LinkedIn has several for one post, and until 31 December Zernio's own id was kept), so its row showed nothing new
 * and the notice opened a post that "isn't in the lists". Who wrote it and the words say which post it is, as reviews are
 * matched (lib/social/review-watch.ts). It only reads at the network. `npm run eval:message-notices-db`.
 *
 * ⚠ Matched by the comment itself, read from the network: never "the only post with comments".
 */

const DAYS = 120, POSTS = 8;
const words = (s: string | null | undefined) => readableText(s ?? "").replace(/\s+/g, " ").trim().slice(0, 200).trim().toLowerCase();
const plain = (s: string | null | undefined) => (s ?? "").trim().slice(0, 120).toLowerCase();

export type PlaceDeps = { posts: typeof listCommentablePosts; comments: typeof listInboxComments };

/** Returns the old name → the list's, for each post that was found. */
export async function placeComments(workspaceId: string, deps: PlaceDeps = { posts: listCommentablePosts, comments: listInboxComments }): Promise<Map<string, string>> {
  const moved = new Map<string, string>();
  const open = await db.socialInboxEvent.findMany({
    where: { workspaceId, kind: "comment", readAt: null, preview: { not: null }, authorName: { not: null }, receivedAt: { gte: new Date(Date.now() - DAYS * 86_400_000) } },
    orderBy: { receivedAt: "desc" }, take: 100, select: { id: true, threadId: true, accountId: true, authorName: true, preview: true },
  });
  if (!open.length) return moved;
  const { rows } = await deps.posts({ workspaceId, limit: 100 });
  const listed = new Set(rows.map((p) => p.id));
  let lost = open.filter((e) => !e.threadId || !listed.has(e.threadId));
  for (const accountId of new Set(lost.map((e) => e.accountId))) {
    for (const post of rows.filter((p) => p.accountId === accountId && p.commentCount > 0).slice(0, POSTS)) {
      const mine = lost.filter((e) => e.accountId === accountId);
      if (!mine.length) break;
      const said = await deps.comments({ workspaceId, postId: post.id, accountId }).catch(() => []);
      const all = said.flatMap((c) => [{ by: [c.authorName, c.authorUsername], text: c.message }, ...c.replies.map((r) => ({ by: [r.authorName], text: r.message }))]);
      for (const e of mine) {
        if (!words(e.preview) || !all.some((c) => words(c.text) === words(e.preview) && c.by.some((b) => b && plain(b) === plain(e.authorName)))) continue;
        await db.socialInboxEvent.update({ where: { id: e.id }, data: { threadId: post.id } });
        // Its notice opens the post, and closes once the post is dealt with.
        await db.notification.updateMany({ where: { workspaceId, kind: "post_comment", entityId: threadKey(e) }, data: { entityId: post.id, url: threadLink({ kind: "comment", threadId: post.id, accountId }) } });
        if (e.threadId) moved.set(e.threadId, post.id);
        lost = lost.filter((x) => x.id !== e.id);
      }
    }
  }
  return moved;
}

/** Every hour, beside the look for new reviews. */
export async function placeAllComments(deps?: PlaceDeps): Promise<number> {
  const spaces = await db.socialInboxEvent.findMany({
    where: { kind: "comment", readAt: null, receivedAt: { gte: new Date(Date.now() - DAYS * 86_400_000) }, workspace: { deletedAt: null, zernioProfileId: { not: null } } },
    distinct: ["workspaceId"], select: { workspaceId: true },
  });
  let n = 0;
  for (const { workspaceId } of spaces) {
    try { n += (await placeComments(workspaceId, deps)).size; }
    catch (e) { console.warn(`[comments] ${workspaceId}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return n;
}
