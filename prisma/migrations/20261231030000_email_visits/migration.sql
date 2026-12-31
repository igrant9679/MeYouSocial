-- The visits emails brought, by landing page, from GA4 (2026-12-30, lib/email-visits.ts). Replaced whole by each sync.
CREATE TABLE "EmailVisit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "postId" TEXT,
    "page" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "engaged" INTEGER NOT NULL,
    "keyEvents" INTEGER,
    "keySessions" INTEGER,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailVisit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EmailVisit_workspaceId_idx" ON "EmailVisit"("workspaceId");
CREATE INDEX "EmailVisit_postId_idx" ON "EmailVisit"("postId");
ALTER TABLE "EmailVisit" ADD CONSTRAINT "EmailVisit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EmailVisit" ADD CONSTRAINT "EmailVisit_postId_fkey" FOREIGN KEY ("postId") REFERENCES "BlogPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;
