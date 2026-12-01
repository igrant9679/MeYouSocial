-- Site audit (2026-12-01, the owner's "Build site audit"): a technical check of the workspace's
-- website — each run, the pages it read, and what it found on them. Measure → Site audit.
CREATE TABLE "SiteAudit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "siteUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "startedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "pagesChecked" INTEGER NOT NULL DEFAULT 0,
    "pagesWithErrors" INTEGER NOT NULL DEFAULT 0,
    "health" INTEGER,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "warnings" INTEGER NOT NULL DEFAULT 0,
    "notices" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT NOT NULL DEFAULT '{}',
    "error" TEXT,

    CONSTRAINT "SiteAudit_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SiteAuditPage" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "depth" INTEGER,
    "title" TEXT,
    "redirectTo" TEXT,
    "words" INTEGER NOT NULL DEFAULT 0,
    "ms" INTEGER NOT NULL DEFAULT 0,
    "indexable" BOOLEAN NOT NULL DEFAULT false,
    "inLinks" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "warnings" INTEGER NOT NULL DEFAULT 0,
    "notices" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SiteAuditPage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SiteAuditIssue" (
    "id" TEXT NOT NULL,
    "auditId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "detail" TEXT,

    CONSTRAINT "SiteAuditIssue_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SiteAudit_workspaceId_createdAt_idx" ON "SiteAudit"("workspaceId", "createdAt");
CREATE INDEX "SiteAuditPage_auditId_idx" ON "SiteAuditPage"("auditId");
CREATE INDEX "SiteAuditIssue_auditId_code_idx" ON "SiteAuditIssue"("auditId", "code");

ALTER TABLE "SiteAudit" ADD CONSTRAINT "SiteAudit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SiteAuditPage" ADD CONSTRAINT "SiteAuditPage_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SiteAuditIssue" ADD CONSTRAINT "SiteAuditIssue_auditId_fkey" FOREIGN KEY ("auditId") REFERENCES "SiteAudit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
