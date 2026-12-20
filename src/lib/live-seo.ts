import { db } from "@/lib/db";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { checkLiveHead, seoChecksOff, type HeadCheck, type LiveHead, type SeoExpected } from "@/lib/live-head";
import { isSeoPlugin } from "@/lib/seo-plugins";
import { writeAudit } from "@/lib/governance";
import { liveRecheckDue, parseLiveRecheck, type LiveRecheckRun } from "@/lib/get-found";

/**
 * Get found, part A (2026-12-19, the owner's "Approve A to D"): the live page says what we wrote.
 *
 * For weeks every one of LSI Media's live pages showed Google its article title cut short by Squirrly, not the
 * SEO title Publisher wrote, and nothing noticed: the after-publish read (`lib/live-head.ts`) looked only at the
 * share card, and only once. Now that read also compares the page's `<title>` and meta description with what
 * Publisher sent, the engine reads every live article again once a week (a plugin update, a theme change or a
 * cache can change a page long after it went out), and the Inbox lists the pages that differ with one admin
 * button that sends their SEO fields again — exactly as Re-push SEO meta does — and reads each page back.
 *
 * ⚠ Only a page on the connected site's own host is ever read (`checkLiveHead`'s rule). Nothing on the site
 * changes except through `pushSeoFields`, an admin's press.
 */

export const LIVE_RECHECK_KEY = "live:seo_rechecked_at";
/** A run reads at most this many articles; the rest wait for the next week's (the oldest check first). */
const MAX_PER_RUN = 150;

type PostForSeo = { title: string; metaTitle: string | null; metaDescription: string | null };

/** What was sent to the SEO plugin for this article — null when the site has no SEO plugin chosen (nothing was). */
export function expectedSeo(post: PostForSeo, seoPlugin: string | null | undefined): SeoExpected | null {
  if (!seoPlugin || !isSeoPlugin(seoPlugin) || seoPlugin === "none") return null;
  return { title: post.metaTitle ?? post.title, description: post.metaDescription ?? null };
}

function readReport(raw: string | null | undefined): Record<string, unknown> {
  try {
    const v = JSON.parse(raw ?? "{}") as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const storedLive = (raw: string | null | undefined): LiveHead | null => {
  const l = readReport(raw).liveHead as LiveHead | null | undefined;
  return l && typeof l === "object" && typeof l.at === "string" ? l : null;
};

/**
 * Read one live article's page again — share card, title and description — and keep the answer in its publish
 * report (`liveHead`, what the article's Results group shows). Null when the article isn't live or the site isn't
 * connected. Never throws for the page: a page that can't be read is kept with its `error`.
 */
export async function recheckLivePage(workspaceId: string, postId: string): Promise<LiveHead | null> {
  const [post, conn] = await Promise.all([
    db.blogPost.findFirst({
      where: { id: postId, workspaceId },
      select: { id: true, title: true, metaTitle: true, metaDescription: true, publishedUrl: true, publishReport: true },
    }),
    db.wordPressConnection.findUnique({ where: { workspaceId }, select: { baseUrl: true, seoPlugin: true } }),
  ]);
  if (!post?.publishedUrl || !conn) return null;
  const report = readReport(post.publishReport);
  const ogImageUrl = typeof report.ogImageUrl === "string" ? report.ogImageUrl : null;
  const live = await checkLiveHead(post.publishedUrl, conn.baseUrl, ogImageUrl, expectedSeo(post, conn.seoPlugin));
  // Read the report again just before writing: a publish may have replaced it while the page was being read.
  const fresh = await db.blogPost.findUnique({ where: { id: post.id }, select: { publishReport: true } });
  await db.blogPost.update({ where: { id: post.id }, data: { publishReport: JSON.stringify({ ...readReport(fresh?.publishReport), liveHead: live }) } });
  return live;
}

/**
 * The weekly read of every live article (the analytics sweep calls it every few hours; it runs when a week has
 * passed since the last run). The articles checked longest ago go first, at most MAX_PER_RUN.
 */
export async function recheckAllLiveWeekly(workspaceId: string, now = new Date()): Promise<"not-due" | "no-site" | LiveRecheckRun> {
  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId }, select: { id: true } });
  if (!conn) return "no-site";
  const last = parseLiveRecheck(await getSetting(LIVE_RECHECK_KEY, workspaceId).catch(() => null));
  if (!liveRecheckDue(last, now)) return "not-due";
  const posts = await db.blogPost.findMany({
    where: { workspaceId, status: "published", publishedUrl: { not: null }, retiredAt: null },
    select: { id: true, publishReport: true },
  });
  const order = posts
    .map((p) => ({ id: p.id, at: storedLive(p.publishReport)?.at ?? "" }))
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, MAX_PER_RUN);
  let off = 0;
  let unread = 0;
  for (const p of order) {
    try {
      const live = await recheckLivePage(workspaceId, p.id);
      if (!live) continue;
      if (live.error) unread++;
      else if (seoChecksOff(live).length) off++;
    } catch (e) {
      unread++;
      console.warn(`[live-seo] ${p.id}:`, e instanceof Error ? e.message : e);
    }
  }
  const run: LiveRecheckRun = { at: now.toISOString(), checked: order.length, off, unread };
  await setWorkspaceSetting(workspaceId, LIVE_RECHECK_KEY, JSON.stringify(run));
  return run;
}

export type LiveSeoMismatch = { postId: string; title: string; link: string; at: string; checks: HeadCheck[] };

/**
 * The live articles whose page shows Google a different title or description from the one Publisher wrote, as
 * last read — and how many live articles have had their title read at all. From our own rows only (the Inbox reads
 * it on every visit).
 */
export async function liveSeoMismatches(workspaceId: string): Promise<{ mismatched: LiveSeoMismatch[]; read: number; live: number; lastRun: LiveRecheckRun | null }> {
  const [posts, conn, lastRaw] = await Promise.all([
    db.blogPost.findMany({
      where: { workspaceId, status: "published", publishedUrl: { not: null }, retiredAt: null },
      select: { id: true, title: true, publishedUrl: true, publishReport: true },
      orderBy: { publishedAt: "desc" },
    }),
    db.wordPressConnection.findUnique({ where: { workspaceId }, select: { seoPlugin: true } }),
    getSetting(LIVE_RECHECK_KEY, workspaceId).catch(() => null),
  ]);
  const lastRun = parseLiveRecheck(lastRaw);
  // No SEO plugin chosen: Publisher sent no title, so there's nothing to compare (and nothing to re-send).
  if (!conn || !isSeoPlugin(conn.seoPlugin) || conn.seoPlugin === "none") return { mismatched: [], read: 0, live: posts.length, lastRun };
  let read = 0;
  const mismatched: LiveSeoMismatch[] = [];
  for (const p of posts) {
    const l = storedLive(p.publishReport);
    if (!l || l.error || !(l.checks ?? []).some((c) => c.tag === "title")) continue;
    read++;
    const off = seoChecksOff(l);
    if (off.length) mismatched.push({ postId: p.id, title: p.title, link: p.publishedUrl!, at: l.at, checks: off });
  }
  return { mismatched, read, live: posts.length, lastRun };
}

export type SeoPushOutcome = { ok: boolean; message: string; sent: number; landed: number };

/**
 * Send an already-published article's SEO fields to its WordPress post again and read back what the site kept —
 * the body of Re-push SEO meta (`pushSeoMetaAction`), shared with Re-send SEO fields to these N. Never throws.
 */
export async function pushSeoFields(workspaceId: string, postId: string, actorId: string | null): Promise<SeoPushOutcome> {
  const fail = (message: string): SeoPushOutcome => ({ ok: false, message, sent: 0, landed: 0 });
  try {
    const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
    if (!post) return fail("The article is gone.");
    if (!post.wpPostId) return fail("This post isn't on WordPress yet — publish it first.");
    const conn = await db.wordPressConnection.findUnique({ where: { workspaceId } });
    if (!conn) return fail("No WordPress connection — set one up on Articles → Website.");
    const { decryptSecret } = await import("@/lib/blog-crypto");
    let creds;
    try {
      creds = { baseUrl: conn.baseUrl, username: conn.username, appPassword: decryptSecret(JSON.parse(conn.encAppPassword)) };
    } catch {
      return fail("The stored WordPress password can't be read — enter it again on Articles → Website.");
    }
    const { effectiveFieldMap, buildSeoMeta, verifySeoMeta } = await import("@/lib/seo-plugins");
    const plugin = isSeoPlugin(conn.seoPlugin) ? conn.seoPlugin : "none";
    if (plugin === "none") return fail("Pick your site's SEO plugin on Articles → Website first — with None selected there is nowhere to put the metadata.");
    const fieldMap = effectiveFieldMap(plugin, conn.seoFieldMap);
    const ogImage = (() => {
      // Only a PUBLIC og image: the one the last publish put in the media library (ART-06).
      const u = readReport(post.publishReport).ogImageUrl;
      return typeof u === "string" && /^https?:\/\//.test(u) ? u : undefined;
    })();
    const seoValues = {
      title: post.metaTitle ?? post.title,
      description: post.metaDescription ?? undefined,
      focusKeyword: post.focusKeyword ?? undefined,
      canonical: post.canonicalUrl ?? undefined,
      ogTitle: post.ogTitle ?? post.metaTitle ?? post.title,
      ogDescription: post.ogDescription ?? post.metaDescription ?? undefined,
      ogImage,
    };
    const meta = buildSeoMeta(fieldMap, seoValues);
    if (!Object.keys(meta).length) return fail("Nothing to push — the post has no SEO metadata yet.");
    const { wpUpdatePostMeta, wpReadPost } = await import("@/lib/wordpress");
    const sent = await wpUpdatePostMeta(creds, post.wpPostId, meta);
    if (!sent.ok) {
      // `rest_invalid_param` on meta keys = no plugin registered them = the plugin isn't installed (or is outdated).
      const looksUnregistered = /rest_invalid_param|not one of/i.test(sent.detail ?? "");
      return fail(
        looksUnregistered
          ? `The site refused the ${plugin} meta fields — that usually means ${plugin} isn't installed (or is outdated) on the site. Site said: ${sent.detail}`
          : `The site rejected the meta update. Site said: ${sent.detail ?? "no detail"}`,
      );
    }
    const readBack = await wpReadPost(creds, post.wpPostId);
    const outcomes = verifySeoMeta(fieldMap, seoValues, readBack?.meta ?? null);
    const landed = outcomes.filter((o) => o.accepted).length;
    await writeAudit({
      workspaceId,
      actorId,
      action: "blog.seo_meta_pushed",
      entityType: "blog_post",
      entityId: post.id,
      meta: { plugin, sent: outcomes.length, landed, dropped: outcomes.filter((o) => !o.accepted).map((o) => o.field) },
    });
    if (landed === outcomes.length) return { ok: true, message: `SEO meta pushed — the site stored all ${landed} field(s).`, sent: outcomes.length, landed };
    return {
      ok: false,
      sent: outcomes.length,
      landed,
      message:
        landed === 0
          ? `The site stored NONE of the ${outcomes.length} fields — is ${plugin} actually installed and up to date on the site?`
          : `Partial: ${landed} of ${outcomes.length} fields stored. Dropped: ${outcomes.filter((o) => !o.accepted).map((o) => o.field).join(", ")}.`,
    };
  } catch (e) {
    return fail(`Couldn't send them: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
  }
}
