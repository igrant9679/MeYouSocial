-- Tell a client when something waits for them (2026-12-30): off until an admin turns it on for that client.
ALTER TABLE "ClientPage" ADD COLUMN "notifySince" TIMESTAMP(3);
ALTER TABLE "ClientPage" ADD COLUMN "notifiedAt" TIMESTAMP(3);
ALTER TABLE "ClientPage" ADD COLUMN "notifyResult" TEXT;
ALTER TABLE "ShareLink" ADD COLUMN "noticeAt" TIMESTAMP(3);
ALTER TABLE "ShareLink" ADD COLUMN "remindAt" TIMESTAMP(3);
