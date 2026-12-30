import { db } from "@/lib/db";
import { hasOwnKeyFor } from "@/lib/own-key";
import { FIRST_DAY_KEY, firstDay, type FirstDayView } from "@/lib/first-day";

/**
 * The Inbox's first-day list for this person, or null (lib/first-day.ts says when). `hidden` when they put it away:
 * the queue leaves it out, and How things are offers it back. Reads nothing for a workspace that never signed up.
 */
export async function firstDayFor(
  workspace: { id: string; signupSource: string | null; trialEndsAt: Date | null },
  who: { userId: string; admin: boolean },
): Promise<FirstDayView | null> {
  if (!who.admin || !workspace.signupSource) return null;
  const workspaceId = workspace.id;
  const [hidden, org, accounts, slots, posts, website, ownKey] = await Promise.all([
    db.elsieDismissal.count({ where: { workspaceId, userId: who.userId, key: FIRST_DAY_KEY } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    db.zernioAccount.count({ where: { workspaceId, status: "connected" } }),
    db.postingSlot.count({ where: { workspaceId, enabled: true } }),
    db.socialPost.count({ where: { workspaceId, createdById: { not: null } } }),
    db.wordPressConnection.count({ where: { workspaceId } }),
    hasOwnKeyFor(workspaceId),
  ]);
  return firstDay(
    {
      signupSource: workspace.signupSource, described: Boolean(org?.description?.trim()), accounts, slots, posts,
      website: website > 0, ownKey, onTrial: workspace.trialEndsAt !== null,
    },
    { admin: true, hidden: hidden > 0 },
  );
}
