import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { getSetting } from "@/lib/settings";
import { getModes, isGloballyPaused } from "@/lib/governance";

/**
 * Why the engine WON'T turn approved ideas into drafts by itself right now —
 * one sentence per format, or null when it will (IDE-05).
 *
 * The board's Approved column promised "the engine makes it" whatever the
 * dials said. Article drafting only runs with `blog_drafting` assisted/auto;
 * social drafting needs social assisted/auto, `social:autogen` on, the ideas
 * source (not the rotation rollback), an account that takes a text post and
 * the weekly quota. Each blocker here mirrors one of those checks in
 * lib/blog-autopilot.ts and lib/social/drafting.ts — keep them in step.
 *
 * Draft now always works regardless; these say when it is the only way.
 */
/** Why, and where to change it (E-IDE-05) — no link when nothing in the app does. */
export type Blocker = {
  text: string;
  href?: string;
  /** Not a fault: this week's number (or today's AI runs) is reached, and the engine goes on by itself from `from`. */
  pace?: { from: Date };
};
export type DraftingBlockers = { article: Blocker | null; social: Blocker | null };
const AUTOMATION = "/setup/automation";

const WEEK_MS = 7 * 86_400_000;

/** Really held: the ideas of this format wait for a person, not for their turn (lib/idea-turns.ts). */
export const isHeld = (b: Blocker | null): boolean => !!b && !b.pace;

/** How many of each the engine writes in any 7 days. Null: no weekly number, so no day can be named. */
export async function weeklyPace(workspaceId: string): Promise<{ article: number | null; social: number }> {
  const [articles, posts] = await Promise.all([
    getSetting("autopilot:weekly_articles", workspaceId).catch(() => ""), getSetting("social:autogen_weekly", workspaceId).catch(() => ""),
  ]);
  const a = parseInt(articles, 10);
  return { article: Number.isFinite(a) && a > 0 ? a : null, social: Math.min(50, Math.max(1, parseInt(posts, 10) || 5)) };
}

/** When the oldest of the last week's `perWeek` leaves the 7 days: the next may be written then. */
async function reached(workspaceId: string, action: string, perWeek: number): Promise<Date | null> {
  const last = await db.auditLog.findMany({ where: { workspaceId, action, createdAt: { gte: new Date(Date.now() - WEEK_MS) } }, orderBy: { createdAt: "desc" }, take: perWeek, select: { createdAt: true } });
  return last.length < perWeek ? null : new Date(last[perWeek - 1].createdAt.getTime() + WEEK_MS);
}

/** Midnight in the posting time zone, when the day's AI runs start again. */
async function tomorrow(workspaceId: string): Promise<Date> {
  const { getPostingTimeZone, zonedParts, zonedTimeToUtc } = await import("@/lib/social/slots");
  const tz = await getPostingTimeZone(workspaceId);
  const z = zonedParts(new Date(Date.now() + 86_400_000), tz);
  return zonedTimeToUtc(z.year, z.month, z.day, 0, 0, tz);
}

export async function draftingBlockers(workspaceId: string): Promise<DraftingBlockers> {
  if (process.env.AUTOPILOT === "off") {
    const off = { text: "The autopilot is switched off on this server, so nothing is drafted by itself — use Draft now." };
    return { article: off, social: off };
  }
  if (await isGloballyPaused(workspaceId)) {
    const paused = { text: "Everything is paused (Settings → Automation), so nothing is drafted until it resumes.", href: AUTOMATION };
    return { article: paused, social: paused };
  }
  const { ownKeyMissing } = await import("@/lib/own-key");
  if (await ownKeyMissing(workspaceId)) {
    const key = { text: "This workspace needs its own AI key, so nothing is drafted until an admin adds one under Settings → Keys.", href: "/admin/api-keys" };
    return { article: key, social: key };
  }
  const { generationsToday, DAILY_AI_BUDGET } = await import("@/lib/blog-autopilot");
  const [modes, used] = await Promise.all([getModes(workspaceId), generationsToday(workspaceId)]);
  const unattended = (m: string) => m === "assisted" || m === "auto";
  const pace = await weeklyPace(workspaceId);
  const budget: Blocker | null = used >= DAILY_AI_BUDGET ? { pace: { from: await tomorrow(workspaceId) }, text: `Today's ${DAILY_AI_BUDGET} unattended AI runs are used, so drafting resumes tomorrow — or use Draft now.` } : null;

  let article: Blocker | null = null;
  if (!unattended(modes.blog_drafting)) article = { text: "Article drafting is manual (Settings → Automation), so approved ideas wait for Draft now.", href: AUTOMATION };
  else if (budget) article = budget;
  else {
    const weekly = pace.article;
    if (weekly) {
      const from = await reached(workspaceId, "blog.draft_generated", weekly);
      if (from) article = { pace: { from }, text: `This week's ${weekly} article${weekly === 1 ? " is" : "s are"} drafted; the next waits for the rolling week — or use Draft now.`, href: AUTOMATION };
    }
  }

  let social: Blocker | null = null;
  const [autogen, source] = await Promise.all([
    getSetting("social:autogen", workspaceId).catch(() => ""),
    getSetting("social:source", workspaceId).catch(() => ""),
  ]);
  if (!unattended(modes.social)) social = { text: "Social is manual (Settings → Automation), so approved social ideas wait for Draft now.", href: AUTOMATION };
  else if (source.trim() === "rotation") social = { text: "Social posts come from Topic rotation on this workspace, not from these ideas — use Draft now." };
  else if (autogen !== "true") social = { text: "Social drafting is switched off (Settings → Automation), so approved social ideas wait for Draft now.", href: AUTOMATION };
  else {
    const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE }, select: { platform: true } });
    const { engineTargets, pictureWillCome } = await import("@/lib/social/picture-networks");
    if (engineTargets(accounts, await pictureWillCome(workspaceId)).length === 0) {
      social = { text: "No connected account can take a post the engine writes: the others need a picture, and no picture will be made — connect another account, or set up images under Settings → Keys.", href: "/setup/connections" };
    } else {
      // The day's AI runs are looked at last: a dial that is off must never read as the engine's own pace.
      const target = pace.social;
      const from = await reached(workspaceId, "social.post_generated", target);
      if (budget) social = budget;
      else if (from) social = { pace: { from }, text: `This week's ${target} social post${target === 1 ? " is" : "s are"} written; the next waits for the rolling week — or use Draft now.`, href: AUTOMATION };
    }
  }
  return { article, social };
}
