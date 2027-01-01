import type { Prisma } from "@prisma/client";

/** The approved social ideas the engine takes from, and in which order: read by the writer and by everything that says whose turn it is (lib/social/idea-line.ts). */
// An article's share is written by its own path the moment it's made (lib/social/article-share.ts), never by the weekly
// sweep — not even in the instant between the two.
export const SOCIAL_LINE = { status: "approved", socialPostId: null, source: { not: "share" } } satisfies Prisma.SocialIdeaWhereInput;
export const SOCIAL_ORDER: Prisma.SocialIdeaOrderByWithRelationInput[] = [{ priority: { sort: "desc", nulls: "last" } }, { approvedAt: "asc" }, { createdAt: "asc" }];

/** Ideas without a Topic take their turn together, as one. */
const NONE = "";

/**
 * The Topics take turns (2027-01-01). Ideas are found and approved a Topic at a time, so in the order of approval a feed stayed
 * on one subject for weeks. Among ideas of one priority the next is from the Topic whose last post is longest ago, and within a
 * Topic the order stays. `lastPosts`: the Topics of the latest posts, newest first. Pure; `npm run eval:idea-turns`.
 */
export function topicsInTurn<T extends { topicId: string | null; priority: number | null }>(ideas: readonly T[], lastPosts: readonly (string | null)[]): T[] {
  const last = new Map<string, number>();
  lastPosts.forEach((t, i) => { if (!last.has(t ?? NONE)) last.set(t ?? NONE, -1 - i); });
  const left = [...ideas], out: T[] = [];
  while (left.length) {
    const lane = left.filter((i) => i.priority === left[0].priority);
    let next = lane[0];
    for (const i of lane) if ((last.get(i.topicId ?? NONE) ?? -Infinity) < (last.get(next.topicId ?? NONE) ?? -Infinity)) next = i;
    left.splice(left.indexOf(next), 1);
    last.set(next.topicId ?? NONE, out.push(next));
  }
  return out;
}
