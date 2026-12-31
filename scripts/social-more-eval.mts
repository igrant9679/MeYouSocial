// Social posts' last four tabs (2026-12-11, the owner's "Social posts' last four", after the mock-ups on the third
// canvas).
//
//   npx tsx scripts/social-more-eval.mts        (npm run eval:social-more)
//
// Pure functions from src/lib/social/more-tabs-view.ts: the Overview (the sentence, the five figures and where each
// goes, the tag on each attention item — every kind lib/social/overview.ts can raise —, the ONE filled button, the
// replies line), Captions (the address, the library unfolding, the write button, the Pick toggle's fields against
// what updateSpecialDayAction reads, a batch's line, who may write), Evergreen (chips per state, the address — which
// the actions accept as `back` —, counts, the post opened, why due posts wait, the state's words, the controls) and
// RSS (the address, the follow form, where an action returns, a feed's state, the controls). A redesign moves
// functions; it adds and removes none. Exit 1 on any failure. Made-up data only.

import { readFileSync } from "node:fs";

// SOCIAL_MORE_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/social/more-tabs-view") = await import(process.env.SOCIAL_MORE_VIEW_MODULE ?? "../src/lib/social/more-tabs-view");
const {
  OVERVIEW_QUEUE_ROWS, overviewSentence, overviewFigures, attentionTag, primaryFix, repliesLine,
  SCENARIO_KEYS, readCaptionsState, captionsHref, libraryShown, writeDaysButton, pickToggleFields, batchLine, captionsControls,
  EVERGREEN_CHIPS, chipOf, readEvergreenState, evergreenHref, evergreenCounts, pickOpen, slotWait, evergreenStateLabel, evergreenControls,
  readRssState, rssHref, rssFormOpen, rssBack, feedState, rssControls,
} = V;
const { SCENARIOS } = await import("../src/lib/caption-studio/prompts");
const { safeListBack } = await import("../src/lib/social/list-back");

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
const ID = "ckq1w2e3r4t5y6u7i8o9p0a1s";
const ID2 = "clz9x8c7v6b5n4m3q2w1e0r9t";

// ── Overview ─────────────────────────────────────────────────────────────────
check("the Overview lists the next five sends", OVERVIEW_QUEUE_ROWS === 5, OVERVIEW_QUEUE_ROWS);
check("no accounts: the sentence says connect one", /No social account is connected/.test(overviewSentence(0, { when: "Fri 11 Dec, 09:00", tz: "America/New_York" }, 3)));
check("a next send: its time, zone and the count", overviewSentence(6, { when: "Fri 11 Dec, 09:00", tz: "America/New_York" }, 15) === "Next send Fri 11 Dec, 09:00 (America/New_York). 15 in the queue.", overviewSentence(6, { when: "Fri 11 Dec, 09:00", tz: "America/New_York" }, 15));
check("nothing queued: says how a draft gets a slot", /^Nothing in the queue\. Approved drafts take the next free slot/.test(overviewSentence(6, null, 0)));

const figs = overviewFigures({ scheduled: 15, drafts: 1, unread: 0, posted30: 15, freeSlots: 0 });
check("five figures", figs.length === 5, figs.length);
check("figures in order", same(figs.map((f) => f.key), ["scheduled", "drafts", "replies", "published", "slots"]), figs.map((f) => f.key));
check("each figure goes to the list it counts", same(figs.map((f) => f.href), ["/social/queue", "/social/drafts", "/social/engage", "/social/performance", "/setup/schedule"]), figs.map((f) => f.href));
check("1 draft is singular", figs[1].label === "draft", figs[1].label);
check("0 replies is plural", figs[2].label === "replies waiting", figs[2].label);
check("0 free slots warns", figs[4].warn === true && figs[4].n === "0", figs[4]);
check("only the slot figure can warn", figs.slice(0, 4).every((f) => !f.warn));
const figs2 = overviewFigures({ scheduled: 2, drafts: 3, unread: 1, posted30: 0, freeSlots: 1 });
check("1 reply is singular", figs2[2].label === "reply waiting", figs2[2].label);
check("1 free slot is singular, no warning", figs2[4].label === "free slot in the next 7 days" && !figs2[4].warn, figs2[4]);
const figs3 = overviewFigures({ scheduled: 0, drafts: 0, unread: 0, posted30: 0, freeSlots: null });
check("no slots set: a dash, never a zero", figs3[4].n === "—" && /no posting slots set/.test(figs3[4].label) && figs3[4].warn, figs3[4]);

// Every kind overview.ts can raise has a tag (read from the source, so a new kind fails here until it gets one).
const overviewSrc = readFileSync("src/lib/social/overview.ts", "utf8");
const kinds = [...overviewSrc.matchAll(/kind: "([a-z-]+)"/g)].map((m) => m[1]);
check("overview.ts raises the kinds we know about", kinds.length >= 13, kinds);
for (const k of kinds) check(`attention kind ${k} has a tag`, typeof attentionTag(k) === "string" && attentionTag(k)!.length > 0, attentionTag(k));
check("over the limit is Too long", attentionTag("over-limit") === "Too long");
check("needs an image is No picture", attentionTag("needs-image") === "No picture");
check("an unknown kind has no tag", attentionTag("something-new") === null);

type A = { kind: string; severity: string; href: string };
const items: A[] = [
  { kind: "drafts-idle", severity: "info", href: "/social/calendar" },
  { kind: "accounts-broken", severity: "warn", href: "/admin/connections" },
  { kind: "over-limit", severity: "warn", href: "/social/drafts" },
  { kind: "needs-image", severity: "warn", href: "/social/drafts" },
];
const admin = () => true;
const editor = (h: string) => !h.startsWith("/admin");
const none = () => false;
check("the first warning is the filled button for an admin", primaryFix(items, admin)?.kind === "accounts-broken", primaryFix(items, admin));
check("an editor's filled button skips the admin-only warning", primaryFix(items, editor)?.kind === "over-limit", primaryFix(items, editor));
check("an info item is never the filled button", primaryFix([items[0]], admin) === null);
check("no warning the role can act on: none (New post is filled)", primaryFix(items, none) === null);
check("no items: none", primaryFix([], admin) === null);

const at = new Date("2027-01-05T12:00:00Z");
const comment = { kind: "comment", platform: "linkedin", receivedAt: new Date("2026-10-09T12:00:00Z") };
const dm = (hours: number) => ({ kind: "message", platform: "instagram", receivedAt: new Date(at.getTime() - hours * 3_600_000) });
check("no replies: says none and the 24-hour rule", /^None waiting\./.test(repliesLine([], at)) && /24 hours/.test(repliesLine([], at)));
check("a comment has no 24-hour limit", /^1 new comment\. /.test(repliesLine([comment], at)) && !/24 hours/.test(repliesLine([comment], at)), repliesLine([comment], at));
check("a fresh Instagram message has", /^1 new message and 1 new comment\. .*1 is a Facebook or Instagram message, which can be answered only within 24 hours/.test(repliesLine([comment, dm(2)], at)), repliesLine([comment, dm(2)], at));
check("an old one can't be answered any more", /^2 new messages\. .*more than 24 hours old/.test(repliesLine([dm(30), dm(50)], at)), repliesLine([dm(30), dm(50)], at));
check("a LinkedIn message isn't promised a limit", !/24 hours/.test(repliesLine([{ ...dm(2), platform: "linkedin" }], at)));

// ── Captions ─────────────────────────────────────────────────────────────────
check("the scenario keys are Caption Studio's", same([...SCENARIO_KEYS].sort(), Object.keys(SCENARIOS).sort()), [SCENARIO_KEYS, Object.keys(SCENARIOS)]);
check("no address: special days, nothing unfolded", same(readCaptionsState({}), { s: "special_days", add: null, edit: null }));
check("an unknown scenario reads as special days", readCaptionsState({ s: "nope" }).s === "special_days");
for (const k of SCENARIO_KEYS) check(`scenario ${k} reads`, readCaptionsState({ s: k }).s === k);
for (const a of ["one", "paste", "library"]) check(`add=${a} reads on special days`, readCaptionsState({ add: a }).add === a);
check("an unknown add reads as none", readCaptionsState({ add: "bulk" }).add === null);
check("add is ignored off special days", readCaptionsState({ s: "campaign", add: "one" }).add === null);
check("edit takes a record id", readCaptionsState({ edit: ID }).edit === ID);
check("edit refuses anything else", readCaptionsState({ edit: "../x" }).edit === null && readCaptionsState({ edit: "<script>" }).edit === null);
check("edit is ignored off special days", readCaptionsState({ s: "countdown", edit: ID }).edit === null);

check("special days keeps month, library, add and edit", captionsHref({ s: "special_days", month: "2027-01", lib: "US", add: "library", edit: ID }) === `/social/captions?s=special_days&month=2027-01&lib=US&add=library&edit=${ID}`, captionsHref({ s: "special_days", month: "2027-01", lib: "US", add: "library", edit: ID }));
check("another scenario drops the month's state", captionsHref({ s: "campaign", month: "2027-01", lib: "US", add: "one", edit: ID }) === "/social/captions?s=campaign");
check("a non-id edit is not written", !captionsHref({ s: "special_days", edit: "x" }).includes("edit="));
{
  const href = captionsHref({ s: "special_days", month: "2027-01", add: "paste", edit: ID });
  const back = Object.fromEntries(new URL(href, "http://x").searchParams);
  check("the address reads back as written", same(readCaptionsState(back), { s: "special_days", add: "paste", edit: ID }), readCaptionsState(back));
}

check("an empty month shows the library", libraryShown(0, null) === true);
check("a month with days hides it", libraryShown(3, null) === false);
check("asked for, it shows with days", libraryShown(3, "library") === true);
check("another add way doesn't show it", libraryShown(3, "one") === false);

check("no day picked: disabled, with the reason", same(writeDaysButton(0), { label: "Write captions for 0 picked days", disabled: true, note: "Pick at least one day above first." }), writeDaysButton(0));
check("one day picked", same(writeDaysButton(1), { label: "Write captions for 1 picked day", disabled: false, note: null }), writeDaysButton(1));
check("several picked", writeDaysButton(4).label === "Write captions for 4 picked days" && !writeDaysButton(4).disabled);

// The Pick button posts to updateSpecialDayAction, which reads selected/verified as "on", note, and day. Flip
// `selected`; keep everything else exactly as stored, or a Pick would clear a note or un-check a date.
const reads = (f: Record<string, string>) => ({ selected: f.selected === "on", verified: f.verified === "on", note: (f.note ?? "").trim() || null, day: f.day });
{
  const d = { selected: false, verified: true, note: "mention our open house", day: "2027-01-01" };
  check("Pick on an unpicked day picks it and keeps the rest", same(reads(pickToggleFields(d)), { selected: true, verified: true, note: "mention our open house", day: "2027-01-01" }), pickToggleFields(d));
  const e = { selected: true, verified: false, note: null, day: "2027-01-18" };
  check("Pick on a picked day un-picks it and keeps the rest", same(reads(pickToggleFields(e)), { selected: false, verified: false, note: null, day: "2027-01-18" }), pickToggleFields(e));
  check("Pick never moves the date", pickToggleFields(e).day === e.day);
  check("Pick sends the note it has, even empty", "note" in pickToggleFields(e) && pickToggleFields(e).note === "");
}

check("a batch none of whose captions became posts is in review", same(batchLine([{ postId: null }, { postId: null, flags: [] }]), { inReview: true, line: "2 captions · in review" }), batchLine([{ postId: null }, { postId: null, flags: [] }]));
check("flags are counted while in review", batchLine([{ postId: null, flags: ["x"] }, { postId: null }]).line === "2 captions · in review · 1 flagged", batchLine([{ postId: null, flags: ["x"] }, { postId: null }]));
check("one posted: no longer in review", same(batchLine([{ postId: "p1" }, { postId: null, flags: ["x"] }]), { inReview: false, line: "2 captions · 1 posted to the queue or drafts" }), batchLine([{ postId: "p1" }, { postId: null, flags: ["x"] }]));
check("one caption is singular", batchLine([{ postId: null }]).line === "1 caption · in review");
check("all posted, none flagged: not in review", batchLine([{ postId: "p1" }, { postId: "p2" }]).inReview === false);
check("an editor writes and edits days (the old page's `editor &&`)", same(captionsControls(true), { write: true, editDays: true, batches: true }));
check("a viewer sees only the batches (the old page showed them to everyone)", same(captionsControls(false), { write: false, editDays: false, batches: true }));

// ── Evergreen ────────────────────────────────────────────────────────────────
check("six chips, All first", EVERGREEN_CHIPS.length === 6 && EVERGREEN_CHIPS[0][0] === "all");
const KINDS = ["off", "not_sent", "finished", "ended", "in_flight", "cooling", "due"] as const;
const chipFor: Record<(typeof KINDS)[number], string> = { off: "done", not_sent: "not_sent", finished: "done", ended: "done", in_flight: "in_flight", cooling: "cooling", due: "due" };
for (const k of KINDS) check(`state ${k} falls under ${chipFor[k]}`, chipOf(k) === chipFor[k], chipOf(k));
for (const k of KINDS) check(`state ${k}'s chip exists`, EVERGREEN_CHIPS.some(([c]) => c === chipOf(k)));

check("no address: all, nothing asked to open", same(readEvergreenState({}), { only: "all", open: null }));
check("a chip reads", readEvergreenState({ only: "cooling" }).only === "cooling");
check("an unknown chip reads as all", readEvergreenState({ only: "bogus" }).only === "all");
check("open takes a record id", readEvergreenState({ open: ID }).open === ID);
check("open refuses anything else", readEvergreenState({ open: "javascript:x" }).open === null);
check("all and nothing open is the bare page", evergreenHref({ only: "all" }) === "/social/evergreen");
check("a chip and a post", evergreenHref({ only: "due", open: ID }) === `/social/evergreen?only=due&open=${ID}`);
// The page passes its own address as `back` to setEvergreenAction / saveEvergreenSettingsAction, which accept it only
// when safeListBack does — else they land on /social.
for (const [k] of EVERGREEN_CHIPS) {
  const href = evergreenHref({ only: k, open: ID });
  check(`the actions accept the ${k} address as back`, safeListBack(href) === href, href);
}
check("the bare address is accepted too", safeListBack(evergreenHref({ only: "all" })) === "/social/evergreen");
{
  const back = Object.fromEntries(new URL(evergreenHref({ only: "in_flight", open: ID }), "http://x").searchParams);
  check("the Evergreen address reads back", same(readEvergreenState(back), { only: "in_flight", open: ID }), readEvergreenState(back));
}

const counts = evergreenCounts(["due", "due", "cooling", "finished", "off", "not_sent", "in_flight", "ended"]);
check("counts per chip", same(counts, { all: 8, due: 2, cooling: 1, in_flight: 1, not_sent: 1, done: 3 }), counts);
check("no posts: zeros", same(evergreenCounts([]), { all: 0, due: 0, cooling: 0, in_flight: 0, not_sent: 0, done: 0 }));
check("the chip counts add up to All", Object.entries(counts).filter(([k]) => k !== "all").reduce((a, [, n]) => a + n, 0) === counts.all);

const rows = [{ id: ID }, { id: ID2 }];
check("the post asked for opens", pickOpen(rows, ID2)?.id === ID2);
check("nothing asked: the first opens", pickOpen(rows, null)?.id === ID);
check("one not in the list: the first opens", pickOpen(rows, "cnotthere0000000000000000")?.id === ID);
check("an empty list opens nothing", pickOpen([], ID) === null);

check("fill off: no wait line (the off notice says it)", slotWait({ fill: false, due: 5, paused: false, slotsSet: true, free7: 0 }) === null);
check("nothing due: no wait line", slotWait({ fill: true, due: 0, paused: false, slotsSet: true, free7: 0 }) === null);
check("free slots this week: nothing waits", slotWait({ fill: true, due: 5, paused: false, slotsSet: true, free7: 2 }) === null);
check("one free slot this week is enough to go on", slotWait({ fill: true, due: 5, paused: false, slotsSet: true, free7: 1 }) === null);
check("no free slot in 7 days: LSI's case", slotWait({ fill: true, due: 5, paused: false, slotsSet: true, free7: 0 }) === "All 5 due posts wait: the next 7 days have no free posting slot. A copy only takes a free slot in the coming week.", slotWait({ fill: true, due: 5, paused: false, slotsSet: true, free7: 0 }));
check("one due post is singular", /^The 1 due post wait/.test(slotWait({ fill: true, due: 1, paused: false, slotsSet: true, free7: 0 }) ?? ""), slotWait({ fill: true, due: 1, paused: false, slotsSet: true, free7: 0 }));
check("no slots set: says so", /no posting slots are set/.test(slotWait({ fill: true, due: 2, paused: false, slotsSet: false, free7: 0 }) ?? ""));
check("paused wins over slots (the recycler skips a paused workspace first)", /posting is paused/.test(slotWait({ fill: true, due: 2, paused: true, slotsSet: true, free7: 3 }) ?? ""));

const fmt = (d: Date) => d.toISOString().slice(0, 10);
const when = new Date("2027-01-20T12:00:00Z");
check("due with free slots: next free slot, green", same(evergreenStateLabel({ kind: "due" }, fmt, false), { label: "Due — next free slot", hue: "green" }));
check("due while waiting: says it waits, amber", same(evergreenStateLabel({ kind: "due" }, fmt, true), { label: "Due — waiting for a free slot", hue: "amber" }));
check("cooling names its day", evergreenStateLabel({ kind: "cooling", until: when }, fmt, true).label === "Next out after 2027-01-20");
check("waiting changes only the due words", evergreenStateLabel({ kind: "cooling", until: when }, fmt, true).label === evergreenStateLabel({ kind: "cooling", until: when }, fmt, false).label);
check("a copy queued", evergreenStateLabel({ kind: "in_flight" }, fmt, false).label === "A copy is queued");
check("finished names the count", evergreenStateLabel({ kind: "finished", max: 6 }, fmt, false).label === "Done — recycled 6×");
check("ended names the day", evergreenStateLabel({ kind: "ended", until: when }, fmt, false).label === "Ended 2027-01-20");
check("not sent says when it will", evergreenStateLabel({ kind: "not_sent" }, fmt, false).label === "Recycles once it has gone out");
check("off is Off", evergreenStateLabel({ kind: "off" }, fmt, false).label === "Off");
check("an editor has Settings, Stop recycling and Open (the old row's three)", same(evergreenControls(true), ["settings", "stop", "open"]));
check("a viewer has none (the old row was `editor &&`)", same(evergreenControls(false), []));

// ── RSS ──────────────────────────────────────────────────────────────────────
check("no address: nothing open, form folded", same(readRssState({}), { open: null, add: false }));
check("open takes a record id", readRssState({ open: ID }).open === ID);
check("open refuses anything else", readRssState({ open: "x" }).open === null);
check("add=1 unfolds the form", readRssState({ add: "1" }).add === true && readRssState({ add: "yes" }).add === false);
check("the bare RSS address", rssHref({}) === "/social/rss");
check("a feed and the form", rssHref({ open: ID, add: true }) === `/social/rss?open=${ID}&add=1`);
check("no feeds: the form is open for an editor", rssFormOpen(0, false, true) === true);
check("feeds: folded until asked", rssFormOpen(2, false, true) === false && rssFormOpen(2, true, true) === true);
check("a viewer never gets the form (the old page's `editor &&`)", rssFormOpen(0, true, false) === false);
check("an action returns to its feed with what it said", rssBack({ open: ID }, { ok: "Saved." }) === `/social/rss?open=${ID}&ok=Saved.`, rssBack({ open: ID }, { ok: "Saved." }));
check("a refusal comes back as err", rssBack({ open: ID }, { err: "That feed is paused — resume it first." }).includes("err="));
check("a refused follow unfolds the form again", rssBack({ add: true }, { err: "No." }) === "/social/rss?add=1&err=No.");
check("a forged open is dropped", rssBack({ open: "/../evil" }, { ok: "x" }) === "/social/rss?ok=x");
check("ok wins when both are given", !rssBack({}, { ok: "a", err: "b" }).includes("err="));
{
  const back = Object.fromEntries(new URL(rssBack({ open: ID }, { ok: "Resumed." }), "http://x").searchParams);
  check("the return reads back as the feed open", readRssState(back).open === ID && back.ok === "Resumed.", back);
}
check("a paused feed says Paused", same(feedState({ active: false, lastError: "boom" }), { label: "Paused", hue: "slate" }));
check("a failing feed says so", same(feedState({ active: true, lastError: "404" }), { label: "Last read failed", hue: "rose" }));
check("a healthy feed is Following", same(feedState({ active: true, lastError: null }), { label: "Following", hue: "green" }));
check("an editor has the old card's four", same(rssControls(true), ["check", "pause", "delete", "settings"]));
check("a viewer has none", same(rssControls(false), []));

console.log(`\nsocial more: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
