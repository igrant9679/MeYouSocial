import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { ASSISTANT_NAME } from "@/lib/ai-answers";
import { assistantsFor } from "@/lib/ai-answers-run";
import { ownSite } from "@/lib/find-answers-run";
import { houseRules } from "@/lib/house-rules";
import { ownKeyMissing } from "@/lib/own-key";
import { SORT_KEY } from "@/lib/idea-sort-run";
import { unusedFor, UNUSED_PREFIX, type InUseFacts, type UnusedView } from "@/lib/not-in-use";
import { lastSettingChanges } from "@/lib/setting-history";
import { getSetting } from "@/lib/settings";
import { BRAND_CHECK_KEY, brandCheckOn, rulesFrom } from "@/lib/social/brand-check";
import { PICKABLE } from "@/lib/social/account-shares";
import { ABOUT_KEY } from "@/lib/social/about-us";
import { namedLately } from "@/lib/social/about-us-data";
import { FULLER_KEY, FULLER_NETWORKS } from "@/lib/social/fuller";
import { LEAD_TO_KEY, leadPlace } from "@/lib/social/lead-to";
import { networkFor } from "@/lib/social/networks";
import { topPerformers } from "@/lib/social/post-results";
import { TEAM_KIND } from "@/lib/social/team-page";
import { notificationSender } from "@/lib/unipile/accounts";
import { onFreeTrial } from "@/lib/video";

/**
 * What lib/not-in-use.ts asks, read from the workspace. Nothing here calls a provider or writes.
 * ⚠ Something switched off again was decided, not overlooked: for those the row or link that was made counts, on or off.
 */

const WINDOW_MS = 30 * 86_400_000;
const LINK = /https?:\/\//i;

export async function inUseFacts(workspaceId: string, userId: string, now = new Date()): Promise<InUseFacts> {
  const [devices, site, facts, rules, autogen, sentRows, decided, changed, accounts, team, article, video, social, assistants, asked, top, evergreen, mail, reports, check, trial, keyless, ended, stories, storiesGone, lately, fromSite] = await Promise.all([
    db.alertDevice.count({ where: { userId, stoppedAt: null } }),
    ownSite(workspaceId),
    db.brandFact.count({ where: { workspaceId, kind: "differentiator" } }),
    houseRules(workspaceId),
    getSetting("social:autogen", workspaceId),
    db.socialPost.findMany({
      where: { workspaceId, status: { in: ["posted", "partial"] }, publishedAt: { gte: new Date(now.getTime() - WINDOW_MS) } },
      select: { source: true, text: true, targets: { select: { text: true, firstComment: true, options: true } } },
    }),
    db.workspaceSetting.findMany({ where: { workspaceId, key: { in: [LEAD_TO_KEY, FULLER_KEY, SORT_KEY, ABOUT_KEY] } }, select: { key: true } }),
    lastSettingChanges(workspaceId, [LEAD_TO_KEY, FULLER_KEY]), // an emptied setting leaves no row
    db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE }, select: { platform: true } }),
    db.shareLink.count({ where: { workspaceId, kind: TEAM_KIND } }),
    db.blogIdea.count({ where: { workspaceId, status: "discovered" } }),
    db.idea.count({ where: { channel: { workspaceId }, status: "new" } }),
    db.socialIdea.count({ where: { workspaceId, status: "discovered" } }),
    assistantsFor(workspaceId),
    db.aiAnswer.count({ where: { workspaceId } }),
    topPerformers(workspaceId, now.getTime()),
    db.socialPost.count({ where: { workspaceId, evergreen: true } }),
    notificationSender(workspaceId),
    db.reportSchedule.count({ where: { workspaceId } }),
    getSetting(BRAND_CHECK_KEY, workspaceId),
    onFreeTrial(workspaceId),
    ownKeyMissing(workspaceId),
    db.auditLog.findMany({ where: { workspaceId, OR: [{ action: "entity.deleted", entityType: "reportSchedule" }, { action: "social.evergreen_off" }] }, distinct: ["action"], select: { action: true } }),
    db.customerStory.count({ where: { workspaceId } }),
    db.auditLog.count({ where: { workspaceId, action: "entity.deleted", entityType: "customerStory" } }),
    namedLately(workspaceId, now),
    db.auditLog.count({ where: { workspaceId, action: "social.site_read" } }),
  ]);
  const made = new Set([...decided.map((d) => d.key), ...changed.keys()]);
  const linked = (p: (typeof sentRows)[number]) => [p.text, ...p.targets.flatMap((t) => [t.text, t.firstComment, t.options])].some((t) => LINK.test(t ?? ""));
  const on = new Set(accounts.map((a) => a.platform.toLowerCase()));
  return {
    devices, facts, sent: sentRows.length, noLink: sentRows.filter((p) => p.source === "engine" && !linked(p)).length,
    site: site ? new URL(site).hostname.replace(/^www\./, "") : null,
    stories: stories + storiesGone > 0, rules: rulesFrom(rules).length, checked: brandCheckOn(check), ai: !keyless, linkNetworks: [...on].filter((p) => leadPlace(p, false)).length, engineWrites: autogen === "true", leads: made.has(LEAD_TO_KEY),
    longNetworks: FULLER_NETWORKS.filter((n) => on.has(n)).map((n) => networkFor(n)?.label ?? n), longer: made.has(FULLER_KEY),
    named: lately.named, looksOurs: lately.names, shared: made.has(ABOUT_KEY),
    teamLink: team > 0, ideas: article + video + social, sorted: made.has(SORT_KEY), sitePosts: fromSite > 0,
    assistants: trial ? [] : assistants.map((a) => ASSISTANT_NAME[a]), asked: asked > 0,
    best: top.ids.size, evergreen: evergreen > 0 || ended.some((a) => a.action === "social.evergreen_off"), mail: Boolean(mail),
    reports: reports || Number(ended.some((a) => a.action === "entity.deleted")),
  };
}

/** The list for one person. A read that fails shows nothing: this is a hint, never the page. */
export async function unusedList(workspaceId: string, user: { id: string; role: Role }): Promise<UnusedView> {
  try {
    const [facts, away] = await Promise.all([
      inUseFacts(workspaceId, user.id),
      db.elsieDismissal.findMany({ where: { workspaceId, userId: user.id, key: { startsWith: UNUSED_PREFIX } }, select: { key: true } }),
    ]);
    return unusedFor(facts, user.role, new Set(away.map((a) => a.key)));
  } catch (e) {
    console.warn(`[not-in-use] ${workspaceId}: ${e instanceof Error ? e.message : e}`);
    return { rows: [], hidden: 0 };
  }
}
