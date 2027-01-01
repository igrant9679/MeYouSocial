-- What a customer said in their own words, and how they may be named (lib/customer-stories.ts).
CREATE TABLE "CustomerStory" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'asked',
    "about" TEXT,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "company" TEXT,
    "naming" TEXT NOT NULL DEFAULT 'unnamed',
    "answers" TEXT NOT NULL DEFAULT '[]',
    "kept" TEXT,
    "typed" BOOLEAN NOT NULL DEFAULT false,
    "agreed" TEXT,
    "agreedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CustomerStory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CustomerStory_workspaceId_status_idx" ON "CustomerStory"("workspaceId", "status");
ALTER TABLE "CustomerStory" ADD CONSTRAINT "CustomerStory_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
