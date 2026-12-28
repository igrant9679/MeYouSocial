-- How many followers each connected account had, day by day (2026-12-28).
ALTER TABLE "ZernioAccount" ADD COLUMN "followersReadAt" TIMESTAMP(3);

CREATE TABLE "FollowerReading" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "day" TIMESTAMP(3) NOT NULL,
    "followers" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FollowerReading_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FollowerReading_accountId_day_key" ON "FollowerReading"("accountId", "day");
ALTER TABLE "FollowerReading" ADD CONSTRAINT "FollowerReading_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "ZernioAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
