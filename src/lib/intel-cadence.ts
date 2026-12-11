/**
 * Uploads per week, measured from the uploads one Intel read listed (pure: no
 * database, so the eval and the indexer share it).
 *
 * The uploads listed, counted over the time from the oldest of them to the
 * moment of the read — at least one day. Null with fewer than two dated
 * uploads: one upload is not a pace (IDE-12; it used to show "0.0").
 *
 * ⚠ It used to be (n − 1) gaps over the span from the newest to the oldest
 * upload, which explodes when a channel puts its uploads up seconds apart:
 * CommunityForce's Intel showed one competitor at 139,569.2 uploads a week
 * (found on production, 2026-12-11). Counting up to the read also lets a
 * channel that has stopped uploading slow down instead of keeping the pace of
 * its last burst.
 *
 * `prisma/migrations/20261211120000_intel_uploads_per_week` worked the stored
 * figures out again by this rule — change both together.
 */
export const CADENCE_MIN_SPAN_MS = 86_400_000;

const WEEK_MS = 7 * 86_400_000;

export function uploadsPerWeek(published: ReadonlyArray<string | number | Date | null | undefined>, readAt: number): number | null {
  const times = published
    .map((p) => (p == null ? NaN : p instanceof Date ? p.getTime() : typeof p === "number" ? p : Date.parse(p)))
    .filter(Number.isFinite);
  if (times.length < 2) return null;
  const oldest = Math.min(...times);
  const spanMs = Math.max(readAt - oldest, CADENCE_MIN_SPAN_MS);
  return Math.round((times.length / (spanMs / WEEK_MS)) * 10) / 10;
}
