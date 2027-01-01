import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { sentReport } from "@/lib/get-found";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { parseSeoDetection, readSeoDetection, type SeoDetection } from "@/lib/wp-seo-detect";

/**
 * Website connection health (E-ART-16): the WordPress connection is tested on
 * save and then never again, so an expired application password or a security
 * plugin blocking the REST API was found by the next publish failing. Now a
 * probe (the same read-only /users/me the save does) runs with the analytics
 * sweep and on "Test now"; the result is kept with when it ran, a connection
 * that stops answering flips to "error" and its admins are told once, and the
 * Website page shows it beside the last publish report.
 */
export const PROBE_SETTING = "wordpress:last_probe";
/** `fails` = probes failed in a row; the connection reads "error" only from the second, so one network blip can't hold a publish. */
export type WpProbe = { at: string; ok: boolean; detail: string; fails: number };

export async function lastProbe(workspaceId: string): Promise<WpProbe | null> {
  try {
    const v = JSON.parse((await getSetting(PROBE_SETTING, workspaceId)) || "null") as WpProbe | null;
    return v?.at ? v : null;
  } catch {
    return null;
  }
}

/**
 * Which SEO plugin the site was last seen running (`lib/wp-seo-detect.ts`):
 * read with every probe, on Save in How articles land and on connecting.
 */
export const SEO_DETECT_SETTING = "wordpress:seo_detected";

export async function lastSeoDetection(workspaceId: string): Promise<SeoDetection | null> {
  return parseSeoDetection(await getSetting(SEO_DETECT_SETTING, workspaceId).catch(() => null));
}

/** Read the site's SEO plugin now and keep the answer. Never throws; null without a readable connection. */
export async function refreshSeoDetection(workspaceId: string): Promise<SeoDetection | null> {
  try {
    const conn = await db.wordPressConnection.findUnique({ where: { workspaceId } });
    if (!conn) return null;
    const { decryptSecret } = await import("@/lib/blog-crypto");
    const d = await readSeoDetection({ baseUrl: conn.baseUrl, username: conn.username, appPassword: decryptSecret(JSON.parse(conn.encAppPassword)) });
    await setWorkspaceSetting(workspaceId, SEO_DETECT_SETTING, JSON.stringify(d));
    return d;
  } catch (e) {
    console.warn(`[website] SEO plugin check failed for ${workspaceId}:`, e instanceof Error ? e.message : e);
    return null;
  }
}

export async function probeWordPress(workspaceId: string): Promise<WpProbe | null> {
  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId } });
  if (!conn) return null;
  const [{ decryptSecret }, { wpTestConnection }] = await Promise.all([import("@/lib/blog-crypto"), import("@/lib/wordpress")]);
  let result: { ok: boolean; detail: string };
  try {
    result = await wpTestConnection({ baseUrl: conn.baseUrl, username: conn.username, appPassword: decryptSecret(JSON.parse(conn.encAppPassword)) });
  } catch (e) {
    result = { ok: false, detail: e instanceof Error ? e.message : "the stored password can't be read" };
  }
  // Only from a site that answered: a failing connection would store its error as "can't see the plugin".
  if (result.ok) await refreshSeoDetection(workspaceId);
  const before = await lastProbe(workspaceId);
  const probe: WpProbe = { at: new Date().toISOString(), ok: result.ok, detail: result.detail.slice(0, 300), fails: result.ok ? 0 : (before?.fails ?? 0) + 1 };
  await setWorkspaceSetting(workspaceId, PROBE_SETTING, JSON.stringify(probe));
  const status = result.ok ? "connected" : probe.fails >= 2 ? "error" : conn.status;
  if (status !== conn.status) {
    await db.wordPressConnection.updateMany({ where: { id: conn.id }, data: { status } });
    if (!result.ok) {
      const { notify } = await import("@/lib/notify");
      await notify({
        workspaceId,
        kind: "account_broken",
        title: "Your website's WordPress connection stopped working",
        body: `${conn.baseUrl.replace(/^https?:\/\//, "")} answered: ${probe.detail}. Articles can't publish there until it's fixed — re-enter the application password on Website.`,
        path: "/website",
        entityType: "wordpress",
        entityId: conn.id,
        userIds: (await db.membership.findMany({ where: { workspaceId, role: "ADMIN", status: "active" }, select: { userId: true } })).map((m) => m.userId),
      });
    }
  }
  return probe;
}

/** The sweep's half: every live workspace with a WordPress connection. */
export async function probeAllWordPress(): Promise<{ probed: number; failing: number }> {
  const conns = await db.wordPressConnection.findMany({ where: { workspace: { deletedAt: null } }, select: { workspaceId: true } });
  let failing = 0;
  for (const c of conns) {
    try {
      const p = await probeWordPress(c.workspaceId);
      if (p && !p.ok) failing++;
    } catch (e) {
      console.warn(`[website] probe failed for ${c.workspaceId}:`, e instanceof Error ? e.message : e);
    }
  }
  return { probed: conns.length, failing };
}

export type PublishReportView = {
  postId: string; title: string; at: string | null; link: string | null;
  seoAccepted: number; seoSent: number; seoUnverified: boolean; seoTook: boolean; seoError: string | null;
  featured: "applied" | "not applied" | "upload failed" | "none";
  featuredError: string | null;
  inline: { uploaded: number; failed: number } | null;
  missedTerms: string[];
  /** The live page's social tags (E-ART-05): how many are right, or why it couldn't be read. */
  live: { right: number; of: number; off: string[]; error: string | null } | null;
};

/** The latest article's publish report, readable. */
export async function latestPublishReport(workspaceId: string): Promise<PublishReportView | null> {
  const posts = await db.blogPost.findMany({
    where: { workspaceId, publishReport: { not: null } },
    orderBy: { updatedAt: "desc" },
    take: 20,
    select: { id: true, title: true, publishReport: true, publishedUrl: true },
  });
  const found = posts.map((post) => ({ post, r: sentReport(readJson<Record<string, unknown> | null>(post.publishReport, null)) })).find((x) => x.r);
  if (!found?.r) return null;
  const { post, r } = found;
  const seo = Array.isArray(r.seo) ? (r.seo as { accepted?: boolean }[]) : [];
  const fm = r.featuredMedia as { applied?: boolean | null } | null | undefined;
  const cats = r.categories as { missed?: string[] } | undefined;
  const tags = r.tags as { missed?: string[] } | undefined;
  return {
    postId: post.id,
    title: post.title,
    at: typeof r.at === "string" ? r.at : null,
    link: post.publishedUrl ?? (typeof r.draftLink === "string" ? r.draftLink : null),
    seoAccepted: seo.filter((o) => o.accepted).length,
    seoSent: seo.length,
    seoUnverified: r.seoUnverified === true,
    seoTook: r.seoTook === true,
    seoError: typeof r.seoError === "string" ? r.seoError : null,
    featured: r.featuredUploadFailed ? "upload failed" : fm ? (fm.applied === false ? "not applied" : "applied") : "none",
    featuredError: typeof r.featuredUploadError === "string" ? r.featuredUploadError : null,
    // ⚠ The publish stores `failed` as the LIST of failed pictures (blog-autopilot
    // `inlineImages`), not a count: an empty list is truthy and printed as
    // nothing, so the page said "0 uploaded,  failed". Count it here.
    inline: (() => {
      const i = r.inlineImages as { uploaded?: unknown; failed?: unknown } | undefined;
      if (!i) return null;
      const count = (v: unknown) => (Array.isArray(v) ? v.length : typeof v === "number" && Number.isFinite(v) ? v : 0);
      return { uploaded: count(i.uploaded), failed: count(i.failed) };
    })(),
    missedTerms: [...(cats?.missed ?? []), ...(tags?.missed ?? [])].slice(0, 6),
    live: (() => {
      const l = r.liveHead as { error?: string; checks?: { tag: string; state: string }[] } | null | undefined;
      if (!l) return null;
      const checks = Array.isArray(l.checks) ? l.checks : [];
      return { right: checks.filter((c) => c.state === "ok").length, of: checks.length, off: checks.filter((c) => c.state !== "ok").map((c) => c.tag), error: typeof l.error === "string" ? l.error : null };
    })(),
  };
}
