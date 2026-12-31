-- Links made together for one person (several articles, one address): the id of the first of them.
ALTER TABLE "ShareLink" ADD COLUMN "groupId" TEXT;
CREATE INDEX "ShareLink_groupId_idx" ON "ShareLink"("groupId");
