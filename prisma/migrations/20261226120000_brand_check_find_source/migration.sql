-- The brand check on social posts, and what Find a source found for a claim (2026-12-26).
ALTER TABLE "SocialPost" ADD COLUMN "brandCheck" TEXT;
ALTER TABLE "BlogCitation" ADD COLUMN "found" TEXT;
