import type { Prisma } from "@prisma/client";

/** The approved social ideas the engine takes from, and in which order: read by the writer and by everything that says whose turn it is. */
// An article's share is written by its own path the moment it's made (lib/social/article-share.ts), never by the weekly
// sweep — not even in the instant between the two.
export const SOCIAL_LINE = { status: "approved", socialPostId: null, source: { not: "share" } } satisfies Prisma.SocialIdeaWhereInput;
export const SOCIAL_ORDER: Prisma.SocialIdeaOrderByWithRelationInput[] = [{ priority: "desc" }, { approvedAt: "asc" }, { createdAt: "asc" }];
