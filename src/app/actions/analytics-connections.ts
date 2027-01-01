"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { setWorkspaceSetting } from "@/lib/settings";
import { getPublicUrl } from "@/lib/public-url";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";

/**
 * Settings → Analytics: connect Google Search Console, GA4 and YouTube.
 *
 * Per-workspace by design — each company has its own site, property and
 * channel. Saving runs a LIVE probe (same pattern as the Drive storage card)
 * so a misconfiguration is caught here rather than surfacing later as silently
 * empty data.
 */

// 600: a verify message can carry a site check after it (E-MEA-11).
const back = (msg: string, ok = false) =>
  redirect(`/admin/analytics?${ok ? "ok" : "err"}=${encodeURIComponent(msg.slice(0, 600))}`);

// ── Search Console ───────────────────────────────────────────────────────────

export async function saveGscAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const serviceAccount = String(formData.get("service_account") ?? "").trim();
  const siteUrl = String(formData.get("site_url") ?? "").trim();

  if (serviceAccount) {
    const { parseServiceAccount } = await import("@/lib/google/service-account");
    if (!parseServiceAccount(serviceAccount)) {
      back("That doesn't look like a service-account JSON key (needs client_email and private_key).");
    }
  }
  const { getGscConfig, gscVerify } = await import("@/lib/analytics/gsc");
  const was = await getGscConfig(workspace.id);
  if (serviceAccount) await setWorkspaceSetting(workspace.id, "gsc:service_account", serviceAccount);
  await setWorkspaceSetting(workspace.id, "gsc:site_url", siteUrl);

  const { invalidateGoogleTokenCache } = await import("@/lib/google/service-account");
  invalidateGoogleTokenCache();

  if (!siteUrl) {
    await forgotten(workspace.id, "gsc", was?.siteUrl);
    back("Search Console site cleared.", true);
  }
  const result = await gscVerify(workspace.id);
  // E-MEA-11: verified access says nothing about WHICH site — compare it with ours.
  const { gscSiteWarning } = await import("@/lib/analytics/site-check");
  const warn = result.ok ? await gscSiteWarning(workspace.id, siteUrl).catch(() => null) : null;
  // Read at once: the page shows what Google said at the last read, which was about the old site. The sync pulls a missing
  // history by itself.
  const history = await readChanged(workspace.id, "gsc", was?.siteUrl, (await getGscConfig(workspace.id))?.siteUrl, !!serviceAccount);
  revalidatePath("/admin/analytics");
  back(`${warn ? `${result.message} ⚠ ${warn}` : result.message}${history}`, result.ok && !warn);
}

/** Ask Google again, by the sync itself, and say what it answered about Search Console alone. */
async function readAgain(workspaceId: string): Promise<never> {
  const { readSyncStatus, syncWorkspaceAnalytics } = await import("@/lib/analytics/sync");
  let problem = "";
  try {
    const out = await syncWorkspaceAnalytics(workspaceId);
    if (out.gscOk === undefined) problem = out.message;
  } catch (e) {
    problem = `The check couldn't run: ${e instanceof Error ? e.message : String(e)}`;
  }
  const st = (await readSyncStatus(workspaceId)).gsc;
  revalidatePath("/admin/analytics");
  if (problem) return back(problem);
  if (st?.ok) return back("Google lets Publisher read this site now. The last ten days are in, and the history follows in the background.", true);
  return back(st?.offer ? `Google still refuses the site as it is entered, but the account can read it as ${st.offer}. Press Use this one below.` : "Google still refuses this site. If somebody has just added the address, give it a few minutes and check again.");
}

export async function checkSearchAccessAction() {
  const { workspace } = await requireRole("ADMIN");
  return readAgain(workspace.id);
}

/** Read the same website under the name the account can see. ⚠ Only what Google lists for this workspace's own account now. */
export async function usePropertyAction() {
  const { workspace, membership } = await requireRole("ADMIN");
  const { getGscConfig, otherProperty } = await import("@/lib/analytics/gsc");
  const was = (await getGscConfig(workspace.id))?.siteUrl;
  const site = await otherProperty(workspace.id).catch(() => null);
  if (!was || !site) return back("The account can't read this website under another name any more. Nothing was changed.");
  await setWorkspaceSetting(workspace.id, "gsc:site_url", site);
  await import("@/lib/analytics/sync").then((m) => m.sourceChanged(workspace.id, { gsc: was }, ["gsc"]));
  await writeAudit({ workspaceId: workspace.id, actorId: membership.userId, action: "analytics.property_changed", entityType: "workspace", entityId: workspace.id, meta: { was, site } });
  return readAgain(workspace.id);
}

export async function clearGscAction() {
  const { workspace } = await requireRole("ADMIN");
  const was = await import("@/lib/analytics/gsc").then((m) => m.getGscConfig(workspace.id));
  await setWorkspaceSetting(workspace.id, "gsc:service_account", "");
  await setWorkspaceSetting(workspace.id, "gsc:site_url", "");
  await forgotten(workspace.id, "gsc", was?.siteUrl);
  revalidatePath("/admin/analytics");
  back("Search Console disconnected.", true);
}

// ── GA4 ──────────────────────────────────────────────────────────────────────

export async function saveGa4Action(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const serviceAccount = String(formData.get("service_account") ?? "").trim();
  const propertyRaw = String(formData.get("property_id") ?? "").trim();

  if (serviceAccount) {
    const { parseServiceAccount } = await import("@/lib/google/service-account");
    if (!parseServiceAccount(serviceAccount)) {
      back("That doesn't look like a service-account JSON key (needs client_email and private_key).");
    }
  }

  const { getGa4Config, normalizePropertyId, ga4Verify } = await import("@/lib/analytics/ga4");
  const propertyId = normalizePropertyId(propertyRaw);
  if (propertyRaw && !propertyId) {
    back("A GA4 property ID is the numeric id (e.g. 123456789) — not the measurement ID (G-XXXX).");
  }
  const was = await getGa4Config(workspace.id);
  if (serviceAccount) await setWorkspaceSetting(workspace.id, "ga4:service_account", serviceAccount);
  await setWorkspaceSetting(workspace.id, "ga4:property_id", propertyId);

  const { invalidateGoogleTokenCache } = await import("@/lib/google/service-account");
  invalidateGoogleTokenCache();

  if (!propertyId) {
    await forgotten(workspace.id, "ga4", was?.propertyId);
    back("GA4 property cleared.", true);
  }
  const result = await ga4Verify(workspace.id);
  // E-MEA-11: the property's web streams against this workspace's website.
  const { ga4StreamWarning } = await import("@/lib/analytics/site-check");
  // Read again at once, or the old property's verdict would stand here and in the Inbox until the next sync.
  if (result.ok) await import("@/lib/analytics/ga4-site").then((m) => m.refreshGa4SiteCheck(workspace.id, true)).catch(() => null);
  const warn = result.ok ? await ga4StreamWarning(workspace.id).catch(() => null) : null;
  const changed = await readChanged(workspace.id, "ga4", was?.propertyId, propertyId, !!serviceAccount);
  const history = (result.ok ? await queueBackfillQuietly(workspace.id) : "") || changed;
  revalidatePath("/admin/analytics");
  back(`${warn ? `${result.message} ⚠ ${warn}` : result.message}${history}`, result.ok && !warn);
}

/** Get found, part D: read the GA4 property's websites and its 28 days of visits now, as the sync does. Read only. */
export async function checkGa4SiteAction() {
  const { workspace } = await requireRole("ADMIN");
  const { refreshGa4SiteCheck, connectedSiteHost } = await import("@/lib/analytics/ga4-site");
  const { ga4SiteVerdict, ga4VerdictLine } = await import("@/lib/get-found");
  const check = await refreshGa4SiteCheck(workspace.id, true).catch(() => null);
  revalidatePath("/admin/analytics");
  if (!check) back("GA4 isn't connected here, so there's nothing to check.");
  const v = ga4SiteVerdict(check, await connectedSiteHost(workspace.id).catch(() => null));
  redirect(`/admin/analytics?${v.kind === "ok" ? "ok" : "err"}=${encodeURIComponent(ga4VerdictLine(v).slice(0, 600))}#ga4-site`);
}

/** Read the property the website sends to. ⚠ Only the one Google lists for this workspace's own account now. */
export async function useGa4PropertyAction() {
  const { workspace, membership } = await requireRole("ADMIN");
  const { refreshGa4SiteCheck } = await import("@/lib/analytics/ga4-site");
  const before = await refreshGa4SiteCheck(workspace.id, true).catch(() => null);
  const offer = before?.offer;
  if (!offer) return back("The account can't see the property the website sends to any more. Nothing was changed.");
  await setWorkspaceSetting(workspace.id, "ga4:property_id", offer.id);
  await writeAudit({ workspaceId: workspace.id, actorId: membership.userId, action: "analytics.property_changed", entityType: "workspace", entityId: workspace.id, meta: { was: before.propertyId, ga4: offer.id, name: offer.name } });
  const { queueAnalyticsBackfill, sourceChanged, syncWorkspaceAnalytics } = await import("@/lib/analytics/sync");
  await sourceChanged(workspace.id, { ga4: before.propertyId }, ["ga4"]);
  const ran = await syncWorkspaceAnalytics(workspace.id).then(() => true, () => false);
  await refreshGa4SiteCheck(workspace.id, true).catch(() => null);
  // Every window is read again, so the old property's visits don't stay in the history.
  const pulled = await queueAnalyticsBackfill(workspace.id).catch(() => null);
  revalidatePath("/admin/analytics");
  return back(`Publisher reads “${offer.name}” (property ${offer.id}) now.${ran ? "" : " Its figures come with the next sync."}${pulled ? " The last 16 months follow in the background." : ""}`, true);
}

export async function clearGa4Action() {
  const { workspace } = await requireRole("ADMIN");
  const was = await import("@/lib/analytics/ga4").then((m) => m.getGa4Config(workspace.id));
  await setWorkspaceSetting(workspace.id, "ga4:service_account", "");
  await setWorkspaceSetting(workspace.id, "ga4:property_id", "");
  await forgotten(workspace.id, "ga4", was?.propertyId);
  revalidatePath("/admin/analytics");
  back("GA4 disconnected.", true);
}

/**
 * Pull Search Console / GA4 data into BlogSnapshot now, instead of waiting for
 * the scheduled sweep. Reports honestly when a connector is live but nothing
 * matched — "connected" and "producing data" are different states.
 */
/**
 * Link a page with traffic to an article published without a URL in the app
 * (E-MEA-10). Only a post with NO live URL, and only a full address — an
 * existing URL is never replaced from here.
 */
export async function linkUnmatchedPageAction(formData: FormData) {
  const { workspace, membership } = await requireRole("ADMIN");
  const url = String(formData.get("url") ?? "").trim();
  const postId = String(formData.get("postId") ?? "");
  if (!/^https?:\/\/[^\s]+$/i.test(url)) return back("That page has no full address to link — only Search Console pages can be linked.");
  if (!postId) return back("Choose the article that page is.");
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id }, select: { id: true, title: true, status: true, publishedUrl: true } });
  if (!post) return back("That article isn't in this workspace.");
  if (post.publishedUrl) return back(`“${post.title}” already has a live URL (${post.publishedUrl}); it wasn't changed.`);
  if (post.status !== "published") return back(`“${post.title}” isn't published, so it can't have a live page yet.`);
  const taken = await db.blogPost.findFirst({ where: { workspaceId: workspace.id, publishedUrl: url }, select: { title: true } });
  if (taken) return back(`That address is already “${taken.title}”.`);
  await db.blogPost.update({ where: { id: post.id }, data: { publishedUrl: url } });
  await writeAudit({ workspaceId: workspace.id, actorId: membership.userId, action: "analytics.url_linked", entityType: "blog_post", entityId: post.id, meta: { url } });
  const { forgetUnmatched, urlKey } = await import("@/lib/analytics/sync");
  await forgetUnmatched(workspace.id, urlKey(url)).catch(() => undefined);
  // Article Social Share: only an article that went live recently is shared by itself (the job checks).
  const { queueArticleShare } = await import("@/lib/social/article-share");
  await queueArticleShare(workspace.id, post.id);
  revalidatePath("/admin/analytics");
  back(`Linked ${url} to “${post.title}”. The next sync (or Sync now) attaches its numbers.`, true);
}

const HISTORY_SAYS = " Pulling the last 16 months of history in the background.";

/** What Google said about a site or property nobody reads any more is forgotten, or the Inbox would go on warning of it. */
async function forgotten(workspaceId: string, which: "gsc" | "ga4", was: string | undefined): Promise<void> {
  const { sourceChanged } = await import("@/lib/analytics/sync");
  await sourceChanged(workspaceId, was ? { [which]: was } : {}, [which]);
}

/** After a save: when the site, the property or the key changed, forget what Google said of the one before. Then read, and say whether a history follows. */
async function readChanged(workspaceId: string, which: "gsc" | "ga4", was: string | undefined, now: string | undefined, newKey: boolean): Promise<string> {
  const { syncWorkspaceAnalytics } = await import("@/lib/analytics/sync");
  if (newKey || was !== now) await forgotten(workspaceId, which, was === now ? undefined : was);
  await syncWorkspaceAnalytics(workspaceId).catch(() => null);
  return (await db.job.count({ where: { name: "analytics.backfill", refId: `analytics-backfill:${workspaceId}`, state: { in: ["queued", "running"] } } })) ? HISTORY_SAYS : "";
}

/** The automatic backfill on a first working connection; its words for the banner, or "" (E-MEA-09). */
async function queueBackfillQuietly(workspaceId: string): Promise<string> {
  const { queueAnalyticsBackfill } = await import("@/lib/analytics/sync");
  const r = await queueAnalyticsBackfill(workspaceId, { onlyIfNever: true }).catch(() => null);
  return r === "queued" ? HISTORY_SAYS : "";
}

/** "Pull 16 months of history" — for a site connected before the backfill existed, or to fill gaps. */
export async function backfillAnalyticsAction() {
  const { workspace } = await requireRole("ADMIN");
  const { queueAnalyticsBackfill } = await import("@/lib/analytics/sync");
  const r = await queueAnalyticsBackfill(workspace.id);
  revalidatePath("/admin/analytics");
  back(r === "running" ? "The history is already being pulled — Settings → Jobs shows how far it is." : "Pulling the last 16 months in the background — Settings → Jobs shows how far it is; Insights fills in as it goes.", true);
}

export async function syncAnalyticsNowAction() {
  const { workspace } = await requireRole("ADMIN");
  const { syncWorkspaceAnalytics } = await import("@/lib/analytics/sync");
  let outcome: Awaited<ReturnType<typeof syncWorkspaceAnalytics>>;
  try {
    outcome = await syncWorkspaceAnalytics(workspace.id);
  } catch (e) {
    // Each source catches its own Google error now; this is the database or
    // the site index — say so on the tab instead of the error page (MEA-06).
    return back(`The sync couldn't run: ${e instanceof Error ? e.message : String(e)}`);
  }
  revalidatePath("/admin/analytics");
  revalidatePath("/insights");
  back(outcome.message, outcome.ok);
}

// ── Google OAuth (shared client; YouTube + Analytics consent flows) ──────────

export async function saveYoutubeOauthAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const clientId = String(formData.get("client_id") ?? "").trim();
  const clientSecret = String(formData.get("client_secret") ?? "").trim();
  await setWorkspaceSetting(workspace.id, "youtube_oauth:client_id", clientId);
  // Keep an existing secret when the field is left blank (it renders masked).
  if (clientSecret) await setWorkspaceSetting(workspace.id, "youtube_oauth:client_secret", clientSecret);
  revalidatePath("/admin/analytics");
  back("Google OAuth client saved — now hit a Connect button.", true);
}

/** Kick off the Search Console + GA4 consent flow (redirects to Google). */
export async function connectGoogleAnalyticsAction() {
  const { workspace } = await requireRole("ADMIN");
  const { buildAnalyticsAuthUrl } = await import("@/lib/google/analytics-oauth");
  const url = await buildAnalyticsAuthUrl(workspace.id, await getPublicUrl());
  if (!url) back("Save a Google OAuth client ID and secret first.");
  redirect(url!);
}

export async function disconnectGoogleAnalyticsAction() {
  const { workspace } = await requireRole("ADMIN");
  const { disconnectAnalyticsOauth } = await import("@/lib/google/analytics-oauth");
  await disconnectAnalyticsOauth(workspace.id);
  await import("@/lib/analytics/sync").then((m) => m.sourceChanged(workspace.id, {}));
  revalidatePath("/admin/analytics");
  back("Google account disconnected — analytics falls back to a service account if one is available.", true);
}

/** Kick off the consent flow (redirects to Google). */
export async function connectYoutubeAction() {
  const { workspace } = await requireRole("ADMIN");
  const { buildYoutubeAuthUrl } = await import("@/lib/youtube/oauth");
  const url = await buildYoutubeAuthUrl(workspace.id, await getPublicUrl());
  if (!url) back("Save an OAuth client ID and secret first.");
  redirect(url!);
}

export async function disconnectYoutubeAction() {
  const { workspace } = await requireRole("ADMIN");
  const { disconnectYoutubeOauth } = await import("@/lib/youtube/oauth");
  await disconnectYoutubeOauth(workspace.id);
  revalidatePath("/admin/analytics");
  back("YouTube disconnected.", true);
}
