-- Tell a signed-up workspace before it stops (2026-12-30): one row per email, made before the email goes, so each goes once.
CREATE TABLE "MemberNotice" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "sentTo" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MemberNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MemberNotice_workspaceId_kind_key_key" ON "MemberNotice"("workspaceId", "kind", "key");
ALTER TABLE "MemberNotice" ADD CONSTRAINT "MemberNotice_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
