// Safe to leave alone (roadmap step 3, 2026-12-18): publishing hours, the second writer's rules and the Made with AI
// label.
//
//   npx tsx scripts/safe-alone-eval.mts        (npm run eval:safe-alone)
//
// The real functions: the hours and when publishing by itself next runs (src/lib/publish-hours.ts with the real zone
// helpers from src/lib/social/slots.ts), the Articles overview's words for it (src/lib/articles-view.ts), the Settings
// list's rows (src/lib/settings-list.ts), which refused call the second writer takes and what the Inbox adds
// (src/lib/llm/second-writer.ts), and which posts carry each network's AI label (src/lib/social/platform-options.ts).
// No database. Exit 1 on any failure. Made-up data only.

import {
  ANY_TIME, HOUR_PRESETS, SUGGESTED_HOURS, hoursChoice, hoursLabel, insideHours, isHoursPreset, parseHoursValue, publishHours, publishWindow,
} from "../src/lib/publish-hours";
import { zonedParts, zonedTimeToUtc } from "../src/lib/social/slots";
import { goingGroup, nextLine, nextPublishRun, stepTiles } from "../src/lib/articles-view";
import { CLIENT_DEFAULT_MINUTE } from "../src/lib/client-article";
import { SETTINGS, effectFor } from "../src/lib/settings-list";
import { canBeSecondWriter, coverNote, secondWriterTakes } from "../src/lib/llm/second-writer";
import { refusalKind } from "../src/lib/llm/provider-health";
import {
  AI_WRITTEN_SOURCES, MADE_WITH_AI_MODES, TIKTOK_DEFAULTS, aiLabelFields, buildPlatformData, readMadeWithAi, wantsAiLabel,
} from "../src/lib/social/platform-options";
import { SOURCES, sourceOf } from "../src/lib/social/post-list-view";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── 3a: the hours ───────────────────────────────────────────────────────────
check("a stored range reads", same(parseHoursValue("8-17"), { start: 8, end: 17 }));
check("any time reads", parseHoursValue("any") === ANY_TIME);
check("nonsense reads as unset", parseHoursValue("17-8") === null && parseHoursValue("8:00-17:00") === null && parseHoursValue("") === null && parseHoursValue("0-25") === null);
check("unset with a publish day: 08:00 to 17:00 (the owner's decision)", same(publishHours("", true), SUGGESTED_HOURS) && same(SUGGESTED_HOURS, { start: 8, end: 17 }));
check("unset with no publish day: any time, as before", publishHours("", false) === null);
check("a saved choice wins either way", same(publishHours("9-12", false), { start: 9, end: 12 }) && publishHours("any", true) === null);
check("the picker shows the default spelled out", hoursChoice("", true) === "8-17" && hoursChoice("", false) === ANY_TIME && hoursChoice("9-17", true) === "9-17");
check("words", hoursLabel({ start: 8, end: 17 }) === "08:00 to 17:00" && hoursLabel(null) === "any time of day");
check("the start is inside, the end is not", insideHours(8 * 60, { start: 8, end: 17 }) && !insideHours(17 * 60, { start: 8, end: 17 }) && insideHours(16 * 60 + 59, { start: 8, end: 17 }) && !insideHours(7 * 60 + 59, { start: 8, end: 17 }));
check("no hours: always inside", insideHours(3 * 60, null));
check("every preset can be saved, and nothing else", HOUR_PRESETS.every((p) => isHoursPreset(p.value)) && !isHoursPreset("0-24") && !isHoursPreset(""));
check("every preset holds 09:00 — the hour a client's Approve gives an article", HOUR_PRESETS.every((p) => insideHours(CLIENT_DEFAULT_MINUTE, publishHours(p.value, true))), CLIENT_DEFAULT_MINUTE);

const TZ = "America/New_York";
const THU = 4;
const H = { start: 8, end: 17 };
const win = (iso: string, day: number | null, h: { start: number; end: number } | null) => publishWindow(new Date(iso), TZ, day, h, zonedParts, zonedTimeToUtc);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

// Thursday 24 Dec 2026 in New York is UTC−5.
let w = win("2026-12-24T11:00:00Z", THU, H); // 06:00 Thursday
check("Thursday 06:00: not yet — opens 08:00 the same day", !w.open && iso(w.opens) === "2026-12-24T13:00:00.000Z", w);
w = win("2026-12-24T15:00:00Z", THU, H); // 10:00
check("Thursday 10:00: open until 17:00", w.open && iso(w.closes) === "2026-12-24T22:00:00.000Z", w);
w = win("2026-12-24T22:30:00Z", THU, H); // 17:30
check("Thursday 17:30: closed — opens next Thursday 08:00", !w.open && iso(w.opens) === "2026-12-31T13:00:00.000Z", w);
w = win("2026-12-23T15:00:00Z", THU, H); // Wednesday 10:00
check("Wednesday: opens Thursday 08:00", !w.open && iso(w.opens) === "2026-12-24T13:00:00.000Z", w);
w = win("2026-12-25T03:00:00Z", THU, H); // Thursday 22:00 in New York, Friday in UTC
check("late Thursday in New York is still Thursday, and closed", !w.open && iso(w.opens) === "2026-12-31T13:00:00.000Z", w);
w = win("2026-12-24T05:00:00Z", THU, null); // Thursday 00:00, any time
check("any time on the publish day: open all day", w.open && w.closes === null, w);
w = win("2026-12-23T23:00:00Z", null, H); // Wednesday 18:00, no day
check("no publish day but hours: the next morning", !w.open && iso(w.opens) === "2026-12-24T13:00:00.000Z", w);
w = win("2026-12-23T23:00:00Z", null, null);
check("no day, no hours: always open (unchanged)", w.open && w.closes === null);
// Across the March clock change: Thursday 12 Mar 2026 is still EST, Thursday 19 Mar is EDT (UTC−4).
w = win("2026-03-12T23:00:00Z", THU, H);
check("the next Thursday after the clocks change opens at 08:00 local (12:00 UTC)", !w.open && iso(w.opens) === "2026-03-19T12:00:00.000Z", w);
w = win("2026-12-24T15:00:00Z", THU, { start: 9, end: 24 });
check("an end of midnight closes at 23:59 local", w.open && iso(w.closes) === "2026-12-25T04:59:00.000Z", w);

// ── 3a: what the Articles overview says ─────────────────────────────────────
const run = (nowIso: string, dayRaw: string, h: { start: number; end: number } | null) => {
  const day = dayRaw === "" ? null : Number(dayRaw);
  return nextPublishRun(new Date(nowIso), dayRaw, TZ, publishWindow(new Date(nowIso), TZ, day, h, zonedParts, zonedTimeToUtc), h);
};
let r = run("2026-12-24T11:00:00Z", "4", H);
check("before the hours on the day: today, from 08:00", !!r && r.today && !r.open && nextLine({ auto: true, when: r, ready: 2 }) === "Publish day: today, Thursday 24 Dec, from 08:00 · 2 ready, waiting until then", r && nextLine({ auto: true, when: r, ready: 2 }));
r = run("2026-12-24T15:00:00Z", "4", H);
check("inside the hours: until 17:00", !!r && r.open && nextLine({ auto: true, when: r, ready: 1 }) === "Publish day: today, Thursday 24 Dec, until 17:00 · 1 ready", r && nextLine({ auto: true, when: r, ready: 1 }));
r = run("2026-12-24T22:30:00Z", "4", H);
check("after the hours: next Thursday, from 08:00", !!r && !r.today && nextLine({ auto: true, when: r, ready: 1 }) === "Publish day: Thursday 31 Dec, from 08:00 · 1 ready, waiting until then", r && nextLine({ auto: true, when: r, ready: 1 }));
r = run("2026-12-24T22:30:00Z", "4", H);
check("nothing ready: no 'waiting'", !!r && nextLine({ auto: true, when: r, ready: 0 }) === "Publish day: Thursday 31 Dec, from 08:00 · nothing ready");
r = run("2026-12-23T23:00:00Z", "", { start: 9, end: 17 });
check("hours with no day say the hours", !!r && nextLine({ auto: true, when: r, ready: 1 }) === "Publishing hours: 09:00 to 17:00, next Thursday 24 Dec, 09:00 · 1 ready, waiting until then", r && nextLine({ auto: true, when: r, ready: 1 }));
check("no day and no hours: as before", run("2026-12-23T23:00:00Z", "", null) === null && nextLine({ auto: true, when: null, ready: 3 }) === "Publish day: any day · 3 ready");
check("publishing not automatic: no line", nextLine({ auto: false, when: run("2026-12-24T15:00:00Z", "4", H), ready: 1 }) === null);
const tiles = (nowIso: string) =>
  stepTiles({ counts: { drafting: 0, draft_review: 0, final_approval: 1, published: 0 }, held: 0, heldAtFinal: 0, newestPublished: null, when: run(nowIso, "4", H), auto: true, tz: TZ });
const finalTile = (nowIso: string) => tiles(nowIso).find((t) => t.step === "final_approval");
check("the Final approval tile before the hours: Goes out today from 08:00", JSON.stringify(finalTile("2026-12-24T11:00:00Z")).includes("Goes out today from 08:00"), finalTile("2026-12-24T11:00:00Z"));
check("…inside them: Goes out today", JSON.stringify(finalTile("2026-12-24T15:00:00Z")).includes("Goes out today\""), finalTile("2026-12-24T15:00:00Z"));
check("…after them: Goes out on Thursday", JSON.stringify(finalTile("2026-12-24T22:30:00Z")).includes("Goes out on Thursday"), finalTile("2026-12-24T22:30:00Z"));

const going = (day: string | null, hours: string | null) => goingGroup({ status: "final_approval", mode: "auto", day, site: true, scheduled: null, sharing: false, liveUrl: null, hours }).summary;
check("the article's Going out group names the hours", going("Thursday", "08:00 to 17:00") === "Thursdays, 08:00 to 17:00, once every check passes · not shared on social", going("Thursday", "08:00 to 17:00"));
check("…hours with no day", going(null, "09:00 to 12:00") === "Any day, 09:00 to 12:00, once every check passes · not shared on social", going(null, "09:00 to 12:00"));
check("…neither: as before", going(null, null) === "The next cycle, once every check passes · not shared on social" && going("Thursday", null) === "Thursdays, once every check passes · not shared on social");

// ── The Settings list ───────────────────────────────────────────────────────
const row = (id: string) => SETTINGS.find((s) => s.id === id);
const hoursRow = row("publishHours");
check("Publishing hours is a row, in place, in When things go out", hoursRow?.group === "when" && hoursRow.kind === "choice" && hoursRow.form?.action === "weekly" && hoursRow.form.field === "publishHours");
check("…offering exactly the presets", same(hoursRow?.options?.map((o) => o.value).sort(), HOUR_PRESETS.map((p) => p.value).sort()), hoursRow?.options?.map((o) => o.value));
check("…each saying what it will do", !!hoursRow && hoursRow.options!.every((o) => effectFor(hoursRow, "8-17", o.value).length > 30));
const aiRow = row("madeWithAi");
check("Made with AI is a row, in place", aiRow?.kind === "choice" && aiRow.form?.action === "madeWithAi" && same(aiRow.options?.map((o) => o.value), ["off", "engine", "all"]));
check("Second writer is a row that opens its card", row("secondWriter")?.kind === "page" && row("secondWriter")?.href === "/admin/settings#second-writer");

// ── 3b: the second writer ───────────────────────────────────────────────────
check("refusals are the four kinds", refusalKind("402 credit balance is too low") === "credits" && refusalKind("429 rate limit") === "quota" && refusalKind("401 authentication_error") === "key" && refusalKind("404 not_found_error model: x") === "model");
check("a timeout is not a refusal", refusalKind("anthropic timed out after 45000ms") === null);
const takes = (second: string, failedProvider: string, failedModel: string, message: string) => secondWriterTakes({ second, failedProvider, failedModel, kind: refusalKind(message) });
check("Anthropic out of credits → Gemini writes", same(takes("gemini-2.5-pro", "anthropic", "claude-sonnet", "402 credit balance"), { model: "gemini-2.5-pro", provider: "google" }));
check("Google's key rejected → an OpenRouter model writes", same(takes("openrouter:anthropic/claude-sonnet-4.5", "google", "gemini-2.5-flash", "403 PERMISSION_DENIED"), { model: "openrouter:anthropic/claude-sonnet-4.5", provider: "openrouter" }));
check("a timeout: nobody takes over (no refusal)", takes("gemini-2.5-pro", "anthropic", "claude-sonnet", "anthropic timed out after 45000ms") === null);
check("nothing named: nothing", takes("", "anthropic", "claude-sonnet", "402 credit") === null);
check("the second IS the model that failed: nothing", takes("claude-sonnet", "anthropic", "claude-sonnet", "404 not_found_error") === null);
check("same provider, out of credits: nothing (every model of it is refused alike)", takes("claude-haiku", "anthropic", "claude-sonnet", "402 credit") === null);
check("same provider, a retired model: another of its models writes", same(takes("claude-haiku", "anthropic", "claude-opus", "404 not_found_error model: claude-opus"), { model: "claude-haiku", provider: "anthropic" }));
check("never the placeholder writer", !canBeSecondWriter("mock-fast") && takes("mock-fast", "anthropic", "claude-sonnet", "402 credit") === null);
check("never DeepSeek (Light-only)", !canBeSecondWriter("deepseek-flash") && takes("deepseek-flash", "google", "gemini-2.5-pro", "402 credit") === null);
check("never a model nothing here calls", !canBeSecondWriter("grok-2") && !canBeSecondWriter("gpt-4o") && !canBeSecondWriter("nonsense"));
check("Claude, Gemini and OpenRouter models can be", canBeSecondWriter("claude-sonnet") && canBeSecondWriter("gemini-2.5-pro") && canBeSecondWriter("openrouter:google/gemini-2.5-pro"));
const since = "2026-12-18T10:00:00.000Z";
const label = (m: string) => (m === "gemini-2.5-pro" ? "Gemini 2.5 Pro" : m);
check("the Inbox adds the second writer once it has written since the refusal", coverNote({ since }, { model: "gemini-2.5-pro", since, at: "2026-12-18T10:00:05.000Z" }, label) === "Your second writer, Gemini 2.5 Pro, is writing in its place, so the work goes on.");
check("…not from a cover before this refusal began", coverNote({ since }, { model: "gemini-2.5-pro", since: "2026-12-01T00:00:00Z", at: "2026-12-01T00:00:00.000Z" }, label) === null);
check("…not when it never wrote", coverNote({ since }, null, label) === null);

// ── 3c: Made with AI ────────────────────────────────────────────────────────
check("unset reads as posts the engine wrote (the suggested default)", readMadeWithAi("") === "engine" && readMadeWithAi("nonsense") === "engine" && readMadeWithAi("off") === "off" && readMadeWithAi("all") === "all");
check("three choices", same(MADE_WITH_AI_MODES.map((m) => m.value), ["off", "engine", "all"]));
check("every AI-written source is a real source", [...AI_WRITTEN_SOURCES].every((s) => SOURCES.some((x) => x.value === s)));
check("the engine, Elsie, Caption Studio and AI apps wrote theirs", ["engine", "assistant", "captions", "agent"].every((s) => wantsAiLabel("engine", s)));
check("a person, a CSV, an RSS feed and Producer did not", ["manual", "import", "rss", "producer", "evergreen"].every((s) => !wantsAiLabel("engine", s)));
check("an older row with no author is the engine's (sourceOf)", wantsAiLabel("engine", sourceOf({ source: null, recycledFromId: null, createdById: null })));
check("off: nothing; every post: everything", !wantsAiLabel("off", "engine") && wantsAiLabel("all", "manual"));

const pd = (provider: string, o: { isVideo?: boolean; hasMedia?: boolean; aiLabel?: boolean; tiktok?: boolean; subFormat?: string | null } = {}) =>
  buildPlatformData({ provider, subFormat: o.subFormat ?? null, firstComment: null, options: o.tiktok ? { tiktok: { ...TIKTOK_DEFAULTS, privacy: "PUBLIC_TO_EVERYONE" } } : {}, isVideo: o.isVideo ?? false, hasMedia: o.hasMedia ?? false, aiLabel: o.aiLabel });
check("YouTube: containsSyntheticMedia", same(pd("youtube", { isVideo: true, hasMedia: true, aiLabel: true }), { containsSyntheticMedia: true }));
check("Instagram: isAiGenerated, a picture too", same(pd("instagram", { hasMedia: true, aiLabel: true }), { isAiGenerated: true }));
check("Instagram Story: labelled, with its content type", same(pd("instagram", { hasMedia: true, aiLabel: true, subFormat: "story" }), { contentType: "story", isAiGenerated: true }), pd("instagram", { hasMedia: true, aiLabel: true, subFormat: "story" }));
check("Facebook video: isAiGenerated", same(pd("facebook", { isVideo: true, hasMedia: true, aiLabel: true }), { isAiGenerated: true }));
check("Facebook picture or text: nothing (Zernio labels video only)", pd("facebook", { hasMedia: true, aiLabel: true }) === null && pd("facebook", { aiLabel: true }) === null);
check("Pinterest: isAiGenerated", same(pd("pinterest", { hasMedia: true, aiLabel: true }), { isAiGenerated: true }));
check("X with a picture: madeWithAi", same(pd("twitter", { hasMedia: true, aiLabel: true }), { madeWithAi: true }));
check("X text only: nothing (the label is for pictures and video)", pd("twitter", { aiLabel: true }) === null);
check("LinkedIn and Threads: nothing Zernio passes", pd("linkedin", { hasMedia: true, aiLabel: true }) === null && pd("threads", { hasMedia: true, aiLabel: true }) === null);
const tt = pd("tiktok", { isVideo: true, hasMedia: true, aiLabel: true, tiktok: true }) as { tiktokSettings?: Record<string, unknown> } | null;
check("TikTok video: video_made_with_ai inside its settings", tt?.tiktokSettings?.video_made_with_ai === true && Object.keys(tt ?? {}).length === 1, tt);
const ttPhoto = pd("tiktok", { hasMedia: true, aiLabel: true, tiktok: true }) as { tiktokSettings?: Record<string, unknown> } | null;
check("TikTok photos: never (TikTok rejects it on photo posts)", ttPhoto?.tiktokSettings?.video_made_with_ai === undefined, ttPhoto);
check("the label off: nothing new anywhere", ["youtube", "instagram", "facebook", "pinterest", "twitter"].every((p) => pd(p, { isVideo: true, hasMedia: true, aiLabel: false }) === null));
const ttOff = pd("tiktok", { isVideo: true, hasMedia: true, aiLabel: false, tiktok: true }) as { tiktokSettings?: Record<string, unknown> } | null;
check("…and TikTok's own tick unchanged (off when not ticked)", ttOff?.tiktokSettings?.video_made_with_ai === undefined);
const ttTick = buildPlatformData({ provider: "tiktok", subFormat: null, firstComment: null, options: { tiktok: { ...TIKTOK_DEFAULTS, privacy: "SELF_ONLY", aiGenerated: true } }, isVideo: true }) as { tiktokSettings?: Record<string, unknown> } | null;
check("…and still on when the post's TikTok card is ticked, whatever the dial", ttTick?.tiktokSettings?.video_made_with_ai === true);
check("aiLabelFields says nothing for networks it doesn't know", same(aiLabelFields("bluesky", { isVideo: true, hasMedia: true }), {}) && same(aiLabelFields("googlebusiness", { isVideo: false, hasMedia: true }), {}));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
