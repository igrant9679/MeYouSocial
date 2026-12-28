-- One page for each client (2026-12-27): a standing address with what waits for their answer and their reports.
CREATE TABLE "ClientPage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "reports" TEXT NOT NULL DEFAULT '[]',
    "linkNo" INTEGER NOT NULL DEFAULT 1,
    "views" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientPage_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ClientPage_workspaceId_idx" ON "ClientPage"("workspaceId");
ALTER TABLE "ClientPage" ADD CONSTRAINT "ClientPage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ShareLink" ADD COLUMN "clientId" TEXT;
ALTER TABLE "ShareLink" ADD COLUMN "answer" TEXT;
ALTER TABLE "ShareLink" ADD COLUMN "answeredAt" TIMESTAMP(3);
ALTER TABLE "ShareLink" ADD COLUMN "answeredTitle" TEXT;
CREATE INDEX "ShareLink_clientId_idx" ON "ShareLink"("clientId");
ALTER TABLE "ShareLink" ADD CONSTRAINT "ShareLink_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "ClientPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReportSchedule" ADD COLUMN "clients" TEXT NOT NULL DEFAULT '[]';
