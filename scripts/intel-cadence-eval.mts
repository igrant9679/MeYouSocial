// Intel's uploads per week (2026-12-11, the owner's "Yes, fix Intel" after CommunityForce's Intel showed one
// competitor at 139,569.2 uploads a week — its uploads went up seconds apart, and the old rule divided by that span).
//
//   npx tsx scripts/intel-cadence-eval.mts        (npm run eval:intel-cadence)
//
// The pure rule in src/lib/intel-cadence.ts: the uploads one read listed, counted over the time from the oldest of
// them to the read, at least one day; null with fewer than two dated uploads. The migration
// 20261211120000_intel_uploads_per_week does the same sum in SQL over stored rows. Exit 1 on any failure.
// Made-up dates only.

// INTEL_CADENCE_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const M: typeof import("../src/lib/intel-cadence") = await import(process.env.INTEL_CADENCE_MODULE ?? "../src/lib/intel-cadence");
const { uploadsPerWeek } = M;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const readAt = Date.parse("2026-12-11T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
/** n uploads, `gap` apart, the newest `ago` before the read. */
const series = (n: number, gap: number, ago: number) => Array.from({ length: n }, (_, i) => iso(readAt - ago - i * gap));

// ── The case production showed ──────────────────────────────────────────────
const burst = series(8, 5_000, 10 * DAY); // eight uploads five seconds apart, ten days ago
const burstRate = uploadsPerWeek(burst, readAt);
check("eight uploads seconds apart, ten days ago, are 5.6 a week — not a six-figure pace", burstRate === 5.6, burstRate);
const fresh = uploadsPerWeek(series(8, 5_000, HOUR), readAt);
check("the same burst an hour before the read counts over one day: 56 a week", fresh === 56, fresh);
const allAtOnce = uploadsPerWeek(series(8, 0, 3 * DAY), readAt);
check("uploads at the very same second still have a pace (the old rule gave none)", allAtOnce !== null && allAtOnce > 0, allAtOnce);

// ── Ordinary channels read about right ──────────────────────────────────────
const weekly = uploadsPerWeek(series(8, 7 * DAY, 3 * DAY), readAt);
check("a weekly channel, last upload three days ago, is about one a week", weekly === 1.1, weekly);
const busy = uploadsPerWeek(series(8, 8 * HOUR, 0), readAt);
check("three uploads a day is 24 a week", busy === 24, busy);
const twice = uploadsPerWeek(series(8, 3.5 * DAY, 0), readAt);
check("twice a week, read at the newest upload, is a little over two", twice !== null && twice >= 2 && twice <= 2.4, twice);

// ── A channel that stopped slows down ───────────────────────────────────────
const stopped = uploadsPerWeek(series(8, 7 * DAY, 730 * DAY), readAt);
check("a weekly channel that stopped two years ago reads 0.1 a week or less", stopped !== null && stopped <= 0.1, stopped);
const laterRead = uploadsPerWeek(series(8, 7 * DAY, 3 * DAY), readAt + 60 * DAY);
check("the same uploads read two months later count as a slower pace", laterRead !== null && weekly !== null && laterRead < weekly, [weekly, laterRead]);

// ── Never wild, never invented ──────────────────────────────────────────────
for (const gap of [0, 1, 1_000, HOUR, DAY]) {
  for (const ago of [-DAY, 0, 1_000, HOUR, DAY, 30 * DAY]) {
    const r = uploadsPerWeek(series(8, gap, ago), readAt);
    check(`at most seven a day for each upload listed (gap ${gap} ms, newest ${ago} ms before the read)`, r !== null && r > 0 && r <= 8 * 7, r);
  }
}
check("a premiere scheduled after the read counts over one day", uploadsPerWeek([iso(readAt + DAY), iso(readAt + 2 * DAY)], readAt) === 14);
check("one upload is not a pace", uploadsPerWeek(series(1, 0, DAY), readAt) === null);
check("no uploads, no figure", uploadsPerWeek([], readAt) === null);
check("an undated upload doesn't count toward the two", uploadsPerWeek([iso(readAt - DAY), "", null, undefined, "not a date"], readAt) === null);
check("undated uploads are left out of the count", uploadsPerWeek([iso(readAt - 7 * DAY), iso(readAt - DAY), "not a date"], readAt) === 2);

// ── What the indexer and the migration hand it ──────────────────────────────
const asDates = uploadsPerWeek(series(8, 7 * DAY, 3 * DAY).map((s) => new Date(s)), readAt);
const asMs = uploadsPerWeek(series(8, 7 * DAY, 3 * DAY).map((s) => Date.parse(s)), readAt);
check("Dates and milliseconds read the same as ISO strings", asDates === weekly && asMs === weekly, [asDates, asMs, weekly]);
const shuffled = uploadsPerWeek([...series(8, 7 * DAY, 3 * DAY)].reverse(), readAt);
check("the order uploads arrive in doesn't matter", shuffled === weekly, shuffled);
check("one decimal place", [burstRate, weekly, busy, twice, stopped].every((r) => r !== null && Math.round(r * 10) === r * 10));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
