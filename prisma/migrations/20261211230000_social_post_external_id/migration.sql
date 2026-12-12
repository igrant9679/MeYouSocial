-- A post sent from Producer Studio (2026-12-11, Producer's roadmap step 12): the export it came from, so a second
-- send of the same export answers with the post already made (src/lib/producer-intake.ts). Null for every other post;
-- Postgres lets any number of rows share a null, so the unique index constrains only the sent ones.
ALTER TABLE "SocialPost" ADD COLUMN "externalId" TEXT;
CREATE UNIQUE INDEX "SocialPost_workspaceId_externalId_key" ON "SocialPost"("workspaceId", "externalId");
