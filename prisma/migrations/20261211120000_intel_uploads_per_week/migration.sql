-- Intel's uploads per week, worked out again by the rule in src/lib/intel-cadence.ts
-- (2026-12-11, the owner's "Yes, fix Intel"): the uploads the last read listed,
-- counted over the time from the oldest of them to that read, at least one day.
-- The old rule — (n − 1) gaps over the newest-to-oldest span — showed one
-- competitor at 139,569.2 a week because its uploads went up seconds apart.
--
-- No YouTube call. The last read's uploads are the channel's IntelVideo rows
-- sharing the newest "measuredAt" (a read stamps every upload it lists with one
-- moment, which is also the moment the figure was worked out at); a channel
-- whose rows predate "measuredAt" uses its 8 newest uploads (INTEL_READ_UPLOADS)
-- and "lastIndexedAt". Fewer than two dated uploads keeps what is there.
-- Data only; an empty database changes nothing.

WITH stored AS (
  SELECT v."intelChannelId", v."publishedAt", v."measuredAt",
         MAX(v."measuredAt") OVER (PARTITION BY v."intelChannelId") AS "lastRead",
         ROW_NUMBER() OVER (PARTITION BY v."intelChannelId" ORDER BY v."publishedAt" DESC, v."id") AS rn
  FROM "IntelVideo" AS v
  WHERE v."publishedAt" IS NOT NULL
),
per AS (
  SELECT s."intelChannelId", COUNT(*) AS n, MIN(s."publishedAt") AS oldest, MAX(s."lastRead") AS "lastRead"
  FROM stored AS s
  WHERE (s."lastRead" IS NOT NULL AND s."measuredAt" = s."lastRead")
     OR (s."lastRead" IS NULL AND s.rn <= 8)
  GROUP BY s."intelChannelId"
)
UPDATE "IntelChannel" AS c
SET "uploadFrequency" = ROUND(
      (p.n * 604800.0 / GREATEST(EXTRACT(EPOCH FROM (COALESCE(p."lastRead", c."lastIndexedAt") - p.oldest))::numeric, 86400))::numeric,
      1
    )::double precision
FROM per AS p
WHERE p."intelChannelId" = c."id"
  AND COALESCE(p."lastRead", c."lastIndexedAt") IS NOT NULL
  AND p.n >= 2;
