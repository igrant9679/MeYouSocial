import { jobs } from "@/lib/jobs";

/**
 * Site audit (2026-12-01): read the workspace's website and store what's wrong
 * with it (lib/site-audit/run.ts). Single attempt — a crawl cut short by a
 * redeploy is marked stopped on the page, and pressing Run again starts fresh.
 */
let registered = false;

export function registerSiteAuditJobs() {
  if (registered) return;
  registered = true;

  jobs.register<{ auditId: string }>("site.audit", async ({ auditId }, ctx) => {
    const { runSiteAudit } = await import("@/lib/site-audit/run");
    await runSiteAudit(auditId, { onProgress: (f) => ctx.progress(f) });
  });
}
