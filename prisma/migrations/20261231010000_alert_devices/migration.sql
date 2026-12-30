-- Alerts on a person's own phone or computer (Web Push). A device is theirs, not a workspace's.
CREATE TABLE "AlertDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSentAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),

    CONSTRAINT "AlertDevice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AlertDevice_endpoint_key" ON "AlertDevice"("endpoint");
CREATE INDEX "AlertDevice_userId_idx" ON "AlertDevice"("userId");
ALTER TABLE "AlertDevice" ADD CONSTRAINT "AlertDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- NULL: the kind's default (ALERT_DEFAULT in lib/notify.ts).
ALTER TABLE "NotificationPreference" ADD COLUMN "alert" BOOLEAN;
