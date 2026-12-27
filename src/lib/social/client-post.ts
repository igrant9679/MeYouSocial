import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { networkFor } from "@/lib/social/networks";
import { videosAmong } from "@/lib/social/validate";
import { clientMedia } from "@/lib/social/client-media";
import type { OpenShare } from "@/lib/share-links";

/**
 * The one held post a client's approval link names, with its files sorted into pictures and videos — null when the link
 * is another kind or the post isn't waiting any more. The page (`/a/<token>`) and the video route
 * (`/api/client-media/<token>/<n>`) both read it here, so the route plays exactly what the page lists.
 */
export async function clientPost(share: OpenShare | null) {
  if (!share || share.kind !== "post-approval") return null;
  const post = await db.socialPost.findFirst({
    where: { id: share.targetKey, workspaceId: share.workspaceId },
    select: { text: true, mediaKeys: true, scheduledAt: true, approval: true, targets: { select: { provider: true, accountName: true, mediaKeys: true } } },
  });
  if (!post || post.approval !== "pending") return null;
  const keysOf = (raw: string | null) => (raw ? readJson<unknown[]>(raw, []) : []).filter((k): k is string => typeof k === "string");
  const base = keysOf(post.mediaKeys);
  const legs = post.targets.map((t) => ({ name: `${networkFor(t.provider)?.label ?? t.provider}${t.accountName ? ` (${t.accountName})` : ""}`, own: keysOf(t.mediaKeys) }));
  const known = await videosAmong(share.workspaceId, [...base, ...legs.flatMap((l) => l.own)]);
  return { text: post.text, scheduledAt: post.scheduledAt, networks: [...new Set(legs.map((l) => l.name))], ...clientMedia(base, legs, (k) => k in known) };
}
