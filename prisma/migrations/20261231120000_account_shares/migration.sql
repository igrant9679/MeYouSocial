-- One workspace can lend a connected social account to another: the borrower's row points at the lender's.
ALTER TABLE "ZernioAccount" ADD COLUMN "sharedFromId" TEXT;
ALTER TABLE "ZernioAccount" ADD COLUMN "sharedById" TEXT;
ALTER TABLE "ZernioAccount" ADD COLUMN "sharedAt" TIMESTAMP(3);
ALTER TABLE "ZernioAccount" ADD COLUMN "shareEndedAt" TIMESTAMP(3);
ALTER TABLE "ZernioAccount" ADD COLUMN "sharedForAuto" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SocialPostTarget" ADD COLUMN "sentVia" TEXT;
CREATE INDEX "ZernioAccount_sharedFromId_idx" ON "ZernioAccount"("sharedFromId");
ALTER TABLE "ZernioAccount" ADD CONSTRAINT "ZernioAccount_sharedFromId_fkey" FOREIGN KEY ("sharedFromId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
