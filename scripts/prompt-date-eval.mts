// What a writer is told about the date, and how a post is read back for it (2026-12-14, the owner's "Yes, fix both").
//
//   npx tsx scripts/prompt-date-eval.mts        (npm run eval:prompt-date)
//
// No prompt said what day it was, so the engine wrote "It's Giving Tuesday" twelve days after it. Checked here: the
// lines the writers get (today and the day a post goes out, in the workspace's own zone), which posts claim a day that
// isn't on, which only look back or ahead, and that such a post is rewritten once or not kept. Then the source: every
// prompt that writes or proposes something for readers carries a date rule. Made-up posts. Exit 1 on any failure.

import { readFileSync } from "node:fs";
import type { PostDates } from "../src/lib/prompt-date";

// PROMPT_DATE_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const M: typeof import("../src/lib/prompt-date") = await import(process.env.PROMPT_DATE_MODULE ?? "../src/lib/prompt-date");
const H: typeof import("../src/lib/caption-studio/holidays") = await import("../src/lib/caption-studio/holidays");
const { longDay, todayRule, ideaDateRule, nowLine, postDateRule, wrongDay, saidDayLine, otherDayRequest, settleDay } = M;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const NY = "America/New_York";
const at = (iso: string) => new Date(iso);
// The night it happened: 13 Dec 2026, 03:10 in New York.
const NOW = at("2026-12-13T08:10:00Z");
const SLOT = at("2027-01-12T14:00:00Z");
const on = (iso: string, goesOut: string | null = iso): PostDates => ({ now: at(iso), goesOut: goesOut ? at(goesOut) : null, timeZone: NY });

// ── The lines ────────────────────────────────────────────────────────────────────────────────────────────────
check("a long day, no comma", longDay(NOW, NY) === "Sunday 13 December 2026", longDay(NOW, NY));
check("the workspace's day, not UTC's", longDay(at("2026-12-14T03:00:00Z"), NY) === "Sunday 13 December 2026" && longDay(at("2026-12-14T03:00:00Z"), "Europe/London") === "Monday 14 December 2026");
const p = postDateRule({ now: NOW, goesOut: SLOT, timeZone: NY });
check("a post is told today and the day it goes out", p.startsWith("Today is Sunday 13 December 2026. The post is likely to go out on about Tuesday 12 January 2027."), p);
check("no slot yet: said, not guessed", postDateRule({ now: NOW, goesOut: null, timeZone: NY }).includes("The post has no date yet"));
check("going out now: today", postDateRule({ now: NOW, goesOut: NOW, timeZone: NY }).includes("The post goes out today."));
check("an idea tied to a passed day keeps its point", p.includes("keep its point and leave the day out"));
check("articles and ideas are told the date too", todayRule(NOW, NY).startsWith("Today is Sunday 13 December 2026.") && ideaDateRule(NOW, NY).startsWith("Today is Sunday 13 December 2026.") && ideaDateRule(NOW, NY).includes("at least three weeks away"));
check("Elsie is told the time as well, and whose", nowLine(NOW, NY).startsWith("It is Sunday 13 December 2026, 03:10 in America/New_York"), nowLine(NOW, NY));

// ── The days themselves ──────────────────────────────────────────────────────────────────────────────────────
const d26 = H.specialDays(2026);
const dates = (n: string) => d26.filter((x) => x.name === n).map((x) => x.date).sort().join(",");
check("Giving Tuesday 2026 is 1 December", dates("Giving Tuesday") === "2026-12-01", dates("Giving Tuesday"));
check("Thanksgiving has Canada's date and America's", dates("Thanksgiving") === "2026-10-12,2026-11-26", dates("Thanksgiving"));
check("names without their notes, both halves of a pair, and the words people use", dates("Easter Monday") === "2026-04-06" && dates("Columbus Day") === "2026-10-12" && dates("Indigenous Peoples' Day") === "2026-10-12" && dates("Christmas") === "2026-12-25" && dates("Presidents' Day") === "2026-02-16", [dates("Easter Monday"), dates("Columbus Day"), dates("Presidents' Day")]);
check("no name carries a bracket or a slash", d26.every((x) => !/[()/]/.test(x.name) && x.name.length > 3), d26.filter((x) => /[()/]/.test(x.name)));

// ── The mistake ──────────────────────────────────────────────────────────────────────────────────────────────
const late: PostDates = { now: NOW, goesOut: SLOT, timeZone: NY };
const bad = (t: string, d = late) => wrongDay(t, d)?.name ?? null;
check("the post that started it", bad("It's Giving Tuesday, and your donors are flooded with asks. #Nonprofit") === "Giving Tuesday");
check("…with no slot known either", bad("It’s Giving Tuesday, and your donors are flooded with asks.", { ...late, goesOut: null }) === "Giving Tuesday");
check("other ways to say it", ["Today is Giving Tuesday.", "Today's Giving Tuesday.", "Giving Tuesday is here!", "Giving Tuesday has arrived.", "It is finally Giving Tuesday.", "It's #GivingTuesday.", "Happy Giving Tuesday!", "This Giving Tuesday, give time."].every((t) => bad(t) === "Giving Tuesday"), ["Today is Giving Tuesday.", "Today's Giving Tuesday.", "Giving Tuesday is here!", "Giving Tuesday has arrived.", "It is finally Giving Tuesday.", "It's #GivingTuesday.", "Happy Giving Tuesday!", "This Giving Tuesday, give time."].filter((t) => bad(t) !== "Giving Tuesday"));
check("looking back or ahead is fine", ["After Giving Tuesday, thank every donor.", "Giving Tuesday is 50 weeks away. Plan now.", "What did Giving Tuesday teach you?", "Whether it's Giving Tuesday or a spring gala, follow up fast.", "When it's Giving Tuesday, every inbox is full."].every((t) => bad(t) === null), ["After Giving Tuesday, thank every donor.", "Giving Tuesday is 50 weeks away. Plan now.", "What did Giving Tuesday teach you?", "Whether it's Giving Tuesday or a spring gala, follow up fast.", "When it's Giving Tuesday, every inbox is full."].filter((t) => bad(t) !== null));
check("a post with no day in it", bad("End-of-year donor fatigue is high. Simplify your ask.") === null);
check("on the day itself it is right", bad("It's Giving Tuesday!", on("2026-12-01T15:00:00Z")) === null && bad("Happy Giving Tuesday!", on("2026-12-01T15:00:00Z")) === null);
check("the day before, for a post a person places: kept", bad("It's Giving Tuesday!", on("2026-11-20T15:00:00Z", null)) === null);
check("the day before, going out in the next hour: wrong", bad("It's Giving Tuesday!", on("2026-11-20T15:00:00Z")) === "Giving Tuesday");
check("“This Giving Tuesday” a fortnight ahead is right", bad("This Giving Tuesday, plan early.", on("2026-11-20T15:00:00Z")) === null);
check("written before, going out after: judged by the day it goes out", bad("Merry Christmas from all of us!", { now: at("2026-12-20T15:00:00Z"), goesOut: SLOT, timeZone: NY }) === "Christmas" || bad("Merry Christmas from all of us!", { now: at("2026-12-20T15:00:00Z"), goesOut: SLOT, timeZone: NY }) === "Christmas Day");
check("Christmas wishes in time are kept", bad("Merry Christmas from all of us!", on("2026-12-20T15:00:00Z")) === null);
check("Canada's Thanksgiving counts", bad("It's Thanksgiving!", on("2026-10-12T15:00:00Z")) === null && bad("It's Thanksgiving!", on("2026-11-26T15:00:00Z")) === null && bad("It's Thanksgiving!", on("2026-11-10T15:00:00Z")) === "Thanksgiving");
check("New Year's Day at the turn of the year", bad("It's New Year's Day.", on("2027-01-01T15:00:00Z")) === null && bad("It's New Year's Day.", on("2026-12-31T15:00:00Z")) === null && bad("It's New Year's Day.", on("2026-12-13T15:00:00Z")) === "New Year's Day");
check("a week or a season is not the day", bad("It's Black Friday week.", on("2026-11-23T15:00:00Z")) === null);
const said = wrongDay("It's Giving Tuesday!", late)!;
check("the mistake is named with the day's real date", saidDayLine(said, late) === "Giving Tuesday, which was on Tuesday 1 December 2026", saidDayLine(said, late));
check("the rewrite is told the mistake, both dates and to drop the day", (() => { const a = otherDayRequest(said, late); return a.includes("was on Tuesday 1 December 2026") && a.includes("Tuesday 12 January 2027") && a.includes("Rewrite it without that day"); })());

// ── One rewrite, or nothing ──────────────────────────────────────────────────────────────────────────────────
let asked = 0;
const rewrite = (answer: string | null) => async () => { asked++; return answer; };
check("a right post is kept as it is, with no second call", (await settleDay("Donor fatigue is real.", late, rewrite("x"))) === "Donor fatigue is real." && asked === 0);
check("a wrong one is rewritten once", (await settleDay("It's Giving Tuesday!", late, rewrite("Donors are tired. Ask once, and mean it."))) === "Donors are tired. Ask once, and mean it." && asked === 1);
asked = 0;
check("wrong twice: nothing kept, and no third call", (await settleDay("It's Giving Tuesday!", late, rewrite("Happy Giving Tuesday!"))) === null && asked === 1);
check("no reply, or one that fails: nothing kept", (await settleDay("It's Giving Tuesday!", late, rewrite(null))) === null && (await settleDay("It's Giving Tuesday!", late, async () => { throw new Error("down"); })) === null);

// ── Every writer is told ─────────────────────────────────────────────────────────────────────────────────────
const src = (f: string) => readFileSync(new URL(`../src/lib/${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const count = (f: string, re: RegExp) => (src(f).match(re) ?? []).length;
check("both post writers state the date and read the post back", ["social/drafting.ts", "social/autogen.ts"].every((f) => count(f, /postDateRule\(dates\)/g) === 1 && count(f, /await settleDay\(res\.content, dates, again\)/g) === 1 && count(f, /wrongDay\((?:fitted\.)?text, dates\)/g) === 1));
check("both social idea prompts", count("social/ideation.ts", /ideaDateRule\(new Date\(\)/g) === 2);
check("article ideas, outline, draft and variants", count("blog-autopilot.ts", /ideaDateRule\(new Date\(\)/g) === 1 && count("blog-autopilot.ts", /todayRule\(new Date\(\)/g) === 2 && count("blog-autopilot.ts", /postDateRule\(dates\)/g) === 2 && count("blog-autopilot.ts", /await settleDay\(/g) === 1);
check("Elsie, every turn, outside the cached prompt", count("assistant/run.ts", /turnContext\(nowLine\(new Date\(\), timeZone\)/g) === 1);

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
