-- Zernio API v2: how a leg was last sent (version, idempotency key, when), so a repeat goes out under the same key and version.
ALTER TABLE "SocialPostTarget" ADD COLUMN "sendAttempt" TEXT;
