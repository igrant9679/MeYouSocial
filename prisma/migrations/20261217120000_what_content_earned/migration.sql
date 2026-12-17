-- What the content earned (2026-12-17, Publisher roadmap step 1, the owner's "Approved, start step 1").
-- 1a: GA4 key events — per article per day (the sessions that BEGAN on it) and per social visit.
-- 1b: each keyword's Search Console position, week by week, kept.
-- 1c: visits from AI assistants (GA4), and Google's AI figures per page (Search Console, scope generativeAi).
-- 1d: Search Console's 28-day numbers for every page of the site, for the content audit.
-- Additive only: new nullable columns and new tables; nothing existing changes.

ALTER TABLE "BlogSnapshot" ADD COLUMN "landings" INTEGER;
ALTER TABLE "BlogSnapshot" ADD COLUMN "keySessions" INTEGER;

ALTER TABLE "SocialVisit" ADD COLUMN "keyEvents" INTEGER;
ALTER TABLE "SocialVisit" ADD COLUMN "keySessions" INTEGER;

CREATE TABLE "AiVisit" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "postId" TEXT,
    "page" TEXT NOT NULL,
    "assistant" TEXT NOT NULL,
    "sessions" INTEGER NOT NULL,
    "engaged" INTEGER NOT NULL,
    "keyEvents" INTEGER,
    "keySessions" INTEGER,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiVisit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AiVisit_workspaceId_idx" ON "AiVisit"("workspaceId");
CREATE INDEX "AiVisit_postId_idx" ON "AiVisit"("postId");
ALTER TABLE "AiVisit" ADD CONSTRAINT "AiVisit_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AiVisit" ADD CONSTRAINT "AiVisit_postId_fkey" FOREIGN KEY ("postId") REFERENCES "BlogPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "SearchPage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "postId" TEXT,
    "page" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION,
    "aiClicks" INTEGER,
    "aiImpressions" INTEGER,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SearchPage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SearchPage_workspaceId_page_key" ON "SearchPage"("workspaceId", "page");
CREATE INDEX "SearchPage_postId_idx" ON "SearchPage"("postId");
ALTER TABLE "SearchPage" ADD CONSTRAINT "SearchPage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SearchPage" ADD CONSTRAINT "SearchPage_postId_fkey" FOREIGN KEY ("postId") REFERENCES "BlogPost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "KeywordWeek" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "keywordId" TEXT NOT NULL,
    "weekStart" TIMESTAMP(3) NOT NULL,
    "position" DOUBLE PRECISION,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KeywordWeek_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "KeywordWeek_keywordId_weekStart_key" ON "KeywordWeek"("keywordId", "weekStart");
CREATE INDEX "KeywordWeek_workspaceId_weekStart_idx" ON "KeywordWeek"("workspaceId", "weekStart");
ALTER TABLE "KeywordWeek" ADD CONSTRAINT "KeywordWeek_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "KeywordWeek" ADD CONSTRAINT "KeywordWeek_keywordId_fkey" FOREIGN KEY ("keywordId") REFERENCES "Keyword"("id") ON DELETE CASCADE ON UPDATE CASCADE;
