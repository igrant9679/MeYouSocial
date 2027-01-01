import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { writeAudit } from "@/lib/governance";
import { setWorkspaceSetting } from "@/lib/settings";
import { examplesFor, pickWorked, recentBlock, RECENT_POSTS, workedBlock, WORKED } from "@/lib/social/feed-memory";
import { readingsForWorkspace } from "@/lib/social/performance";
import { resultsByPost } from "@/lib/social/post-results";

/** The reads behind lib/social/feed-memory.ts. */

/** Post ids a person took out of the examples, as a JSON list. */
export const LEFT_OUT_KEY = "social:examples_left_out";

export async function leftOut(workspaceId: string): Promise<string[]> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: LEFT_OUT_KEY } }, select: { value: true } });
  return readJson<unknown[]>(row?.value ?? "[]", []).filter((v): v is string => typeof v === "string");
}

/** The posts the writer learns from, by what the networks reported. */
export async function workedPosts(workspaceId: string, now = new Date()) {
  const [readings, left] = await Promise.all([readingsForWorkspace(workspaceId, new Date(now.getTime() - WORKED.windowDays * 86_400_000)), leftOut(workspaceId)]);
  const results = resultsByPost(readings);
  const posts = await db.socialPost.findMany({
    where: { workspaceId, id: { in: [...results.keys()] } },
    select: { id: true, text: true, topicId: true, publishedAt: true, targets: { where: { postedAt: { not: null } }, select: { postedAt: true } } },
  });
  return pickWorked(posts.flatMap((p) => {
    const sentAt = p.publishedAt ?? p.targets[0]?.postedAt;
    return sentAt ? [{ id: p.id, text: p.text, topicId: p.topicId, sentAt, engagement: results.get(p.id)?.engagement ?? null }] : [];
  }), new Set(left), now);
}

/**
 * The latest posts that went out, will go out or wait for a yes. An evergreen repeat is its source's text; a loose draft may never be
 * sent. `engineDrafts`: with those the engine wrote while no slot was free, which are queued later.
 */
export const countsInFeed = (workspaceId: string, engineDrafts = false) => ({
  workspaceId, recycledFromId: null, text: { not: "" },
  OR: [{ status: { in: ["posted", "partial", "publishing", "scheduled"] } }, { approval: { in: ["pending", "approved"] } }, ...(engineDrafts ? [{ status: "draft", source: "engine" }] : [])],
}) satisfies Prisma.SocialPostWhereInput;

export async function recentPosts(workspaceId: string, opts: { engineDrafts?: boolean } = {}): Promise<string[]> {
  const rows = await db.socialPost.findMany({
    where: countsInFeed(workspaceId, opts.engineDrafts),
    orderBy: { createdAt: "desc" },
    take: RECENT_POSTS,
    select: { text: true },
  });
  return rows.map((r) => r.text);
}

/** What a post or idea writer is told about the feed. A read that fails costs the writer this, never the post. */
export async function feedMemory(workspaceId: string, topicId: string | null, without?: string | null): Promise<{ block: string; recent: string[]; examples: number }> {
  try {
    const [worked, all] = await Promise.all([workedPosts(workspaceId), recentPosts(workspaceId)]);
    const recent = without ? all.filter((t) => t !== without) : all;
    const shown = examplesFor(worked.examples, topicId);
    // One that did well and is recent is listed once, as the example; the new post is still read against it.
    const told = new Set(shown.map((e) => e.text));
    return { block: [workedBlock(shown, worked.usual), recentBlock(recent.filter((t) => !told.has(t)))].filter(Boolean).join("\n\n"), recent, examples: shown.length };
  } catch (e) {
    console.warn(`[feed-memory] ${workspaceId}:`, e instanceof Error ? e.message : e);
    return { block: "", recent: [], examples: 0 };
  }
}

/** Take one of this workspace's posts out of the examples, or put it back. False when it isn't one of ours. */
export async function setExample(workspaceId: string, postId: string, use: boolean, actorId: string): Promise<boolean> {
  if (!(await db.socialPost.count({ where: { id: postId, workspaceId } }))) return false;
  const now = (await leftOut(workspaceId)).filter((id) => id !== postId);
  // The newest 200: an example is at most 180 days old, so an older entry says nothing any more.
  const next = use ? now : [...now, postId].slice(-200);
  await setWorkspaceSetting(workspaceId, LEFT_OUT_KEY, next.length ? JSON.stringify(next) : "");
  await writeAudit({ workspaceId, actorId, action: use ? "social.example_used" : "social.example_left_out", entityType: "social_post", entityId: postId });
  return true;
}
