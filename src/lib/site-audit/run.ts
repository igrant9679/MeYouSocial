/**
 * Site audit (2026-12-01): start an audit, run it (the background job
 * "site.audit"), and store what it found. The crawl is crawl.ts; the findings'
 * names and weights are checks.ts; page speed is pagespeed.ts.
 */

import { db } from "@/lib/db";
import { jobs } from "@/lib/jobs";
import { crawlSite, liveDeps, MAX_PAGES, SITE_CODES, type CrawlDeps, type CrawlSummary } from "@/lib/site-audit/crawl";
import { healthScore, ISSUES, isIssueCode, type Finding, type Severity } from "@/lib/site-audit/checks";
import { FIELD_LABEL, runPageSpeed, type PageSpeedRun } from "@/lib/site-audit/pagespeed";

export const SITE_AUDIT_JOB = "site.audit";
export const SITE_AUDIT_URL_SETTING = "site_audit:url";
/** Audits kept per workspace; older ones are deleted when a new one finishes. */
export const KEEP_AUDITS = 12;
/** Stored rows per finding type — the true count is in the summary. */
const ROWS_PER_CODE = 300;
/** Pages page speed is measured for: the start page and the most linked-to. */
const SPEED_PAGES = 5;

export type AuditSummary = Partial<CrawlSummary> & { pagespeed?: PageSpeedRun; counts?: Record<string, number> };

export function parseSummary(json: string | null | undefined): AuditSummary {
  try {
    const v = JSON.parse(json || "{}");
    return v && typeof v === "object" ? (v as AuditSummary) : {};
  } catch {
    return {};
  }
}

export const auditRefId = (workspaceId: string) => `site-audit:${workspaceId}`;

/** The address the form offers: the last one audited, else the WordPress site, else the Search Console property. */
export async function defaultAuditUrl(workspaceId: string): Promise<string> {
  const { getSetting } = await import("@/lib/settings");
  const saved = await getSetting(SITE_AUDIT_URL_SETTING, workspaceId).catch(() => "");
  if (saved) return saved;
  const wp = await db.wordPressConnection.findUnique({ where: { workspaceId }, select: { baseUrl: true } });
  if (wp?.baseUrl) return wp.baseUrl;
  const gsc = (await getSetting("gsc:site_url", workspaceId).catch(() => "")).trim();
  if (gsc.startsWith("sc-domain:")) return `https://${gsc.slice("sc-domain:".length)}/`;
  return /^https?:\/\//i.test(gsc) ? gsc : "";
}

/** The live audit job for this workspace, if one is queued or running. */
export async function liveAuditJob(workspaceId: string) {
  return db.job.findFirst({ where: { name: SITE_AUDIT_JOB, refId: auditRefId(workspaceId), state: { in: ["queued", "running"] } }, select: { id: true, state: true } });
}

/**
 * Queue an audit of `url` (already vetted by the caller). One at a time per
 * workspace: while one is live, its row is returned and nothing new starts.
 */
export async function startSiteAudit(workspaceId: string, url: string, userId: string | null): Promise<{ auditId: string; started: boolean }> {
  const live = await liveAuditJob(workspaceId);
  if (live) {
    const row = await db.siteAudit.findFirst({ where: { workspaceId, status: { in: ["queued", "running"] } }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (row) return { auditId: row.id, started: false };
  }
  const audit = await db.siteAudit.create({ data: { workspaceId, siteUrl: url, startedById: userId } });
  await jobs.enqueue(SITE_AUDIT_JOB, { auditId: audit.id }, { refId: auditRefId(workspaceId), workspaceId, maxAttempts: 1 });
  return { auditId: audit.id, started: true };
}

const ms = (v: number) => `${(v / 1000).toFixed(1)} s`;

/** Findings page speed adds: poor field measures, and a lab score under 50. */
export function speedFindings(run: PageSpeedRun, root: string): Finding[] {
  const out: Finding[] = [];
  let originDone = false;
  for (const r of run.results) {
    if (r.error) continue;
    const f = r.field;
    if (f) {
      const poor = [
        f.lcp?.category === "SLOW" && `LCP ${ms(f.lcp.p75)}`,
        f.inp?.category === "SLOW" && `INP ${Math.round(f.inp.p75)} ms`,
        f.cls?.category === "SLOW" && `CLS ${f.cls.p75.toFixed(2)}`,
      ].filter(Boolean) as string[];
      if (poor.length) {
        if (f.scope === "page") out.push({ code: "cwv_poor", url: r.url, detail: `${poor.join(", ")} (${FIELD_LABEL.SLOW}, 28 days of real visits)` });
        else if (!originDone) { originDone = true; out.push({ code: "cwv_poor", url: root, detail: `whole site: ${poor.join(", ")} (too few visits to judge single pages)` }); }
      }
    }
    if (r.score !== null && r.score < 50) out.push({ code: "perf_low", url: r.url, detail: `${r.score} / 100 on a phone` });
  }
  return out;
}

/** Run one audit to the end and store it. Marks the row failed (and rethrows) on an error. */
export async function runSiteAudit(
  auditId: string,
  opts: { deps?: CrawlDeps; pagespeed?: (urls: string[], workspaceId: string) => Promise<PageSpeedRun>; onProgress?: (fraction: number) => Promise<void>; maxPages?: number } = {},
): Promise<void> {
  const audit = await db.siteAudit.findUnique({ where: { id: auditId } });
  if (!audit) return;
  await db.siteAudit.update({ where: { id: auditId }, data: { status: "running", startedAt: new Date(), error: null } });
  // A retry starts clean.
  await db.siteAuditPage.deleteMany({ where: { auditId } });
  await db.siteAuditIssue.deleteMany({ where: { auditId } });
  const maxPages = opts.maxPages ?? MAX_PAGES;
  try {
    const out = await crawlSite(audit.siteUrl, opts.deps ?? liveDeps(), {
      maxPages,
      onProgress: async (pages) => {
        await db.siteAudit.update({ where: { id: auditId }, data: { pagesChecked: pages } }).catch(() => {});
        await opts.onProgress?.(Math.min(0.75, (pages / maxPages) * 0.75));
      },
    });
    await opts.onProgress?.(0.8);

    // Page speed: the start page and the most linked-to pages that answered.
    const ok = out.pages.filter((p) => p.isHtml && p.status === 200);
    const startPage = ok.find((p) => p.depth === 0);
    const speedUrls = [
      ...(startPage ? [startPage.finalUrl] : []),
      ...ok.filter((p) => p !== startPage && p.indexable).sort((a, b) => b.inLinks - a.inLinks).slice(0, SPEED_PAGES - 1).map((p) => p.finalUrl),
    ];
    const speed = await (opts.pagespeed ?? runPageSpeed)(speedUrls, audit.workspaceId).catch((e): PageSpeedRun => ({ state: "error", message: e instanceof Error ? e.message : String(e), results: [] }));
    const root = `${new URL(out.summary.start).origin}/`;
    const findings = [...out.findings, ...speedFindings(speed, root)];

    // Tallies: per page (site-wide findings excluded), per severity, per type.
    const sev = (code: string): Severity => (isIssueCode(code) ? ISSUES[code].severity : "notice");
    const perPage = new Map<string, Record<Severity, number>>();
    const totals: Record<Severity, number> = { error: 0, warning: 0, notice: 0 };
    const counts: Record<string, number> = {};
    for (const f of findings) {
      const s = sev(f.code);
      totals[s]++;
      counts[f.code] = (counts[f.code] ?? 0) + 1;
      if (SITE_CODES.has(f.code)) continue;
      const c = perPage.get(f.url) ?? { error: 0, warning: 0, notice: 0 };
      c[s]++;
      perPage.set(f.url, c);
    }
    const pagesWithErrors = out.pages.filter((p) => (perPage.get(p.url)?.error ?? 0) > 0).length;

    const pageRows = out.pages.map((p) => {
      const c = perPage.get(p.url) ?? { error: 0, warning: 0, notice: 0 };
      return {
        auditId,
        url: p.url.slice(0, 2000),
        status: p.status,
        depth: p.depth,
        title: p.title?.slice(0, 300) ?? null,
        redirectTo: p.redirectTo?.slice(0, 2000) ?? null,
        words: p.words,
        ms: Math.round(p.ms),
        indexable: p.indexable,
        inLinks: p.inLinks,
        errors: c.error,
        warnings: c.warning,
        notices: c.notice,
      };
    });
    const kept = new Map<string, number>();
    const issueRows = findings
      .slice()
      .sort((a, b) => ({ error: 0, warning: 1, notice: 2 })[sev(a.code)] - ({ error: 0, warning: 1, notice: 2 })[sev(b.code)])
      .filter((f) => {
        const n = kept.get(f.code) ?? 0;
        if (n >= ROWS_PER_CODE) return false;
        kept.set(f.code, n + 1);
        return true;
      })
      .map((f) => ({ auditId, code: f.code, severity: sev(f.code), url: f.url.slice(0, 2000), detail: f.detail?.slice(0, 500) ?? null }));

    for (let i = 0; i < pageRows.length; i += 500) await db.siteAuditPage.createMany({ data: pageRows.slice(i, i + 500) });
    for (let i = 0; i < issueRows.length; i += 500) await db.siteAuditIssue.createMany({ data: issueRows.slice(i, i + 500) });
    const summary: AuditSummary = { ...out.summary, pagespeed: speed, counts };
    await db.siteAudit.update({
      where: { id: auditId },
      data: {
        status: "done",
        finishedAt: new Date(),
        pagesChecked: out.pages.length,
        pagesWithErrors,
        health: healthScore(out.pages.length, pagesWithErrors),
        errors: totals.error,
        warnings: totals.warning,
        notices: totals.notice,
        summary: JSON.stringify(summary),
        error: out.pages.length ? null : out.summary.robots.disallowed ? "robots.txt blocks the start page, so no page was read." : "No page could be read.",
      },
    });

    // Keep the newest KEEP_AUDITS finished ones.
    const old = await db.siteAudit.findMany({ where: { workspaceId: audit.workspaceId, status: { in: ["done", "failed"] } }, orderBy: { createdAt: "desc" }, skip: KEEP_AUDITS, select: { id: true } });
    if (old.length) await db.siteAudit.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  } catch (e) {
    await db.siteAudit.update({ where: { id: auditId }, data: { status: "failed", finishedAt: new Date(), error: (e instanceof Error ? e.message : String(e)).slice(0, 500) } }).catch(() => {});
    throw e;
  }
}
