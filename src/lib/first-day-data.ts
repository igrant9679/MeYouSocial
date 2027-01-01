import { db } from "@/lib/db";
import { hasOwnKeyFor, needsOwnKey } from "@/lib/own-key";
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
  const [hidden, org, accounts, slots, posts, website, ownKey, ownOnly] = await Promise.all([
    db.elsieDismissal.count({ where: { workspaceId, userId: who.userId, key: FIRST_DAY_KEY } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    db.zernioAccount.count({ where: { workspaceId, status: "connected" } }),
    db.postingSlot.count({ where: { workspaceId, enabled: true } }),
    db.socialPost.count({ where: { workspaceId, createdById: { not: null } } }),
    db.wordPressConnection.count({ where: { workspaceId } }),
    hasOwnKeyFor(workspaceId),
    needsOwnKey(workspaceId),
  ]);
  // A key its company turns away, or without credit, writes nothing: the step isn't done. Over a limit passes by itself.
  const { keyTrouble } = await import("@/lib/add-key-run");
  const trouble = ownKey ? await keyTrouble(workspaceId, ownOnly).catch(() => null) : null;
  return firstDay(
    {
      signupSource: workspace.signupSource, described: Boolean(org?.description?.trim()), accounts, slots, posts,
      website: website > 0, ownKey, keyTrouble: trouble, onTrial: workspace.trialEndsAt !== null,
    },
    { admin: true, hidden: hidden > 0 },
  );
}
