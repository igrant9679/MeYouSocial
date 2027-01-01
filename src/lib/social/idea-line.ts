import { db } from "@/lib/db";
import { notResting } from "@/lib/idea-tries-run";
import { aboutUs, inTurn, type About } from "@/lib/social/about-us";
import { shareFor } from "@/lib/social/about-us-data";
import { countsInFeed } from "@/lib/social/feed-memory-data";
import { topicsInTurn } from "@/lib/social/idea-order";

/** What the order of the line is read from. */
export const LINE_PICK = { id: true, hook: true, angle: true, topicId: true, priority: true } as const;
export type LineIdea = { id: string; hook: string; angle: string | null; topicId: string | null; priority: number | null };

/** The Topics, the one posted about last first. A read that fails costs the line its turns, never the post. */
async function lastTopics(workspaceId: string): Promise<(string | null)[]> {
  try {
    const rows = await db.socialPost.groupBy({ by: ["topicId"], where: countsInFeed(workspaceId, true), _max: { createdAt: true } });
    return rows.sort((a, b) => +b._max.createdAt! - +a._max.createdAt!).map((r) => r.topicId);
  } catch (e) {
    console.warn(`[idea-line] ${workspaceId}:`, e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * The approved ideas as the engine takes them, given in SOCIAL_ORDER: without those that rest after a failed try, the Topics in
 * turn, and an idea for the reader ahead of one about us when it is the reader's turn. ⚠ The one order of the line: the sweep,
 * the board, "Next sweep will…" and the example all ask here.
 */
export async function inLine<T extends LineIdea>(workspaceId: string, ideas: T[], opts: { now?: Date; /** Instead of what is saved: an example. */ about?: About } = {}): Promise<T[]> {
  const ready = await notResting(workspaceId, ideas, (i) => ({ id: i.id, title: i.hook, why: i.angle }), opts.now);
  if (ready.length < 2) return ready;
  const [topics, share] = await Promise.all([lastTopics(workspaceId), shareFor(workspaceId, opts.about)]);
  const turns = topicsInTurn(ready, topics);
  return share ? inTurn(turns, (i) => aboutUs(`${i.hook}\n${i.angle ?? ""}`, share.own), share.recent, share.every) : turns;
}
