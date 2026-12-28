// Follower growth (2026-12-28, the owner's "Start follower growth"): what a run of daily counts says about a period.
//
//   npx tsx scripts/followers-eval.mts        (npm run eval:followers)
//
// Pure: no browser, no database, nothing asked of anyone. Exit 1 on any failure.
import { accountFollowers, accountNote, followerSeries, growthChip, growthPct, growthWords, sortAccounts, totalFollowers, totalWords, type FollowerSource } from "../src/lib/social/follower-growth";
import { countOf } from "../src/lib/zernio/counts";
import { followerWords } from "../src/lib/report-words";
import { compareFollowers } from "../src/lib/zernio/compare";
import { bucketSpans, chartPlan, figuresFor } from "../src/lib/measure-summary";

let pass = 0, fail = 0;
const check = (name: string, got: unknown, want: unknown = true) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else { fail++; console.log(`✗ ${name} — got ${JSON.stringify(got)}`); }
};
const d = (s: string) => new Date(`2026-${s}T00:00:00Z`);
const NOW = new Date("2026-12-28T15:00:00Z");
const P = { since: new Date("2026-11-30T05:00:00Z") }; // midnight in New York: a day's count is before it
const src = (over: Partial<FollowerSource> & { counts?: Array<[string, number]> } = {}): FollowerSource => {
  const { counts = [["11-01", 900], ["11-30", 1000], ["12-14", 1020], ["12-28", 1026]], ...rest } = over;
  return { id: "a", provider: "linkedin", name: "LSI", asked: true, readings: counts.map(([x, followers]) => ({ day: d(x), followers })), ...rest };
};
const of = (counts: Array<[string, number]>, period: { since: Date; until?: Date } = P, asked = true) => accountFollowers(src({ counts, asked }), period, NOW);

// ── One account ──
const a = of([["11-01", 900], ["11-30", 1000], ["12-14", 1020], ["12-28", 1026]]);
check("growth is the last count less the one at the start, never a sum", [a.value, a.base, a.growth, a.whole], [1026, 1000, 26, true]);
check("a start missed by a few days is still the start", [of([["11-25", 100], ["12-28", 110]]).growth, of([["11-25", 100], ["12-28", 110]]).whole], [10, true]);
const late = of([["10-01", 50], ["12-10", 400], ["12-28", 405]]);
check("counting that resumed inside the period: growth only since then", [late.growth, late.base, late.whole], [5, 400, false]);
check("…and the row says from which day", accountNote(late, NOW), "Growth is since 10 Dec, its first count in these days");
const fresh = of([["12-20", 5000], ["12-28", 5010]]);
check("an account first counted inside the period didn't gain everyone in it", fresh.growth, 10);
const once = of([["12-28", 77]]);
check("one count is a figure with no growth", [once.value, once.growth, growthChip(once).text], [77, null, "No earlier count"]);
const stale = of([["11-01", 80], ["11-20", 90]]);
check("nothing counted in the period: the last count, its day, no growth", [stale.value, stale.growth, accountNote(stale, NOW)], [90, null, "Last counted 20 Nov"]);
const old = of([["11-30", 80], ["12-12", 90]]);
check("a count that stopped part way keeps its growth and says its day", [old.growth, accountNote(old, NOW)], [10, "Last counted 12 Dec"]);
check("a loss is a loss", growthChip(of([["11-30", 100], ["12-28", 90]])), { text: "▼ 10 (10%)", tone: "down" });
check("no change", growthChip(of([["11-30", 100], ["12-28", 100]])).text, "No change");
const past = of([["11-01", 10], ["11-30", 20], ["12-28", 99]], { since: d("11-01"), until: d("12-01") });
check("a past period never sees a later count", [past.value, past.growth], [20, 10]);
check("a period before counting began", of([["12-20", 5]], { since: d("10-01"), until: d("11-01") }).reason, "Counting began after these days");
check("no answer from the network is a reason, not 0", [of([]).value, of([]).reason], [null, "No count from the network yet"]);
check("never asked says so", of([], P, false).reason, "Not read yet");
check("0 every day is no count", of([["11-30", 0], ["12-28", 0]]).value, null);
check("0 that became something is a count", [of([["11-30", 0], ["12-28", 4]]).growth, growthChip(of([["11-30", 0], ["12-28", 4]])).text], [4, "▲ 4"]);
check("an account that lost everyone is a real 0", [of([["11-30", 3], ["12-28", 0]]).value, of([["11-30", 3], ["12-28", 0]]).growth], [0, -3]);

// ── Together ──
const rows = sortAccounts([a, { ...once, id: "b", name: "B", provider: "threads" }, { ...of([]), id: "c", name: "C", provider: "facebook" }, { ...fresh, id: "e", name: "E", provider: "twitter" }]);
check("biggest first, no count last", rows.map((r) => r.id), ["e", "a", "b", "c"]);
const t = totalFollowers(rows);
check("the total adds counts; its growth only what was measured", [t.value, t.growth, t.base, t.counted, t.uncounted, t.whole], [5010 + 1026 + 77, 36, 6000, 3, 1, false]);
check("the total in words", [totalWords(t), growthWords(t)], ["6,113 followers across 3 accounts", "up 36 (0.6%)"]);
check("no accounts, or none counted, is no total", [totalFollowers([]).value, totalFollowers([of([])]).value, totalWords(totalFollowers([]))], [null, null, ""]);
check("one follower, one account", totalWords(totalFollowers([of([["12-28", 1]])])), "1 follower across 1 account");
check("percentages", [growthPct(1, 5000), growthPct(5, 100), growthPct(-26, 1000), growthPct(3, 0), growthPct(1200, 100)], ["under 0.1%", "5%", "2.6%", null, "1,200%"]);

// ── The chart ──
const plan = chartPlan(28);
const spans = bucketSpans(new Date("2026-12-29T00:00:00Z"), plan);
const daily = (from: string, start: number, step: number, until = "2026-12-28"): FollowerSource["readings"] => {
  const out: FollowerSource["readings"] = [];
  for (let day = d(from).getTime(), v = start; day <= Date.parse(`${until}T00:00:00Z`); day += 86_400_000, v += step) out.push({ day: new Date(day), followers: v });
  return out;
};
const one = src({ readings: daily("11-01", 100, 1) });
const s1 = followerSeries([one], spans);
check("a bar is the count at its end, and the last one is the newest", s1.values.at(-1), one.readings.at(-1)!.followers);
check("bars before anyone counted are not measured, never 0", s1.values[0], null);
check("an account there from the start hasn't joined", s1.joined, []);
const s2 = followerSeries([one, src({ id: "b", provider: "threads", name: "T", readings: daily("12-20", 500, 0) })], spans);
check("an account that joined is in the newest bar and named with its day", [s2.values.at(-1), s2.joined.map((j) => [j.provider, j.day.toISOString().slice(0, 10)])], [one.readings.at(-1)!.followers + 500, [["threads", "2026-12-20"]]]);
const s3 = followerSeries([one, src({ id: "b", readings: daily("11-01", 500, 0, "2026-12-10") })], spans);
check("an account whose counting stopped keeps its last count: the line doesn't fall by it", s3.values.at(-1), one.readings.at(-1)!.followers + 500);
check("a week nobody was counted in is a gap", followerSeries([src({ readings: daily("11-01", 5, 0, "2026-12-10") })], spans).values.at(-1), null);
check("all-0 accounts draw nothing", followerSeries([src({ counts: [["12-01", 0], ["12-28", 0]] })], spans).values.every((v) => v === null));
const blank = { value: null, previous: null, note: null };
const fig = figuresFor({ impressions: blank, clicks: blank, keyEvents: blank, engagement: blank, views: blank, followers: { ...blank, value: 6113, chip: growthChip(t), source: "3 of 4 accounts, since the period began" } }, "followers").find((f) => f.key === "followers")!;
check("Measure's figure", [fig.value, fig.chip.text, fig.source], ["6,113", "▲ 36 (0.6%)", "3 of 4 accounts, since the period began"]);

// ── What Zernio sends ──
check("a day and a whole number", countOf("2026-12-01", 12)?.day.toISOString(), "2026-12-01T00:00:00.000Z");
check("an instant is its day", countOf("2026-12-01T23:10:00.000Z", 12)?.day.toISOString(), "2026-12-01T00:00:00.000Z");
check("anything else is no count", [countOf("2026-12-01", null), countOf("2026-12-01", -1), countOf("2026-12-01", 1.5), countOf("2026-12-01", "9"), countOf("yesterday", 9), countOf(null, 9), countOf("2026-13-45", 9), countOf("2026-12-01", 3e9)], [null, null, null, null, null, null, null, null]);
const m = (o: Record<string, number>) => new Map(Object.entries(o).map(([k, v]) => [k, [{ day: d("12-27"), followers: v }]]));
check("both versions agree when a 0 on one is nothing on the other", compareFollowers(m({ a: 100, z: 0 }), m({ a: 101 }), String).differ, []);
check("a count that differs is named", compareFollowers(m({ a: 1000 }), m({ a: 1100 }), () => "linkedin LSI").differ, ["linkedin LSI: 1000 against 1100"]);

// ── The report ──
const label = (p: string) => ({ linkedin: "LinkedIn", twitter: "X", threads: "Threads", facebook: "Facebook" })[p] ?? p;
const w = followerWords({ accounts: rows, total: t, end: NOW }, 4, label);
check("the report's words", w.lines.map((l) => l.text), [
  "Total: 6,113 followers across 3 accounts, up 36 (0.6%)",
  "X (E): 5,010 followers, up 10 (0.2%). Growth is since 20 Dec, its first count in these days",
  "LinkedIn (LSI): 1,026 followers, up 26 (2.6%)",
  "Threads (B): 77 followers",
  "Facebook (C): not measured",
  "Counts are for the whole account, as each network reported them. Someone who follows two accounts is counted in both.",
]);
check("no account connected", followerWords({ accounts: [], total: totalFollowers([]), end: NOW }, 4, label).lines, [{ text: "No social account is connected.", muted: true }]);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
