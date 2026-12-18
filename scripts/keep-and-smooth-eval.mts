// Moving between sections keeps your place (2026-12-18, the owner's "the loading between sections isn't very smooth"):
//   1. Compose and the post editor keep what you were writing (src/lib/social/composer-keep.ts);
//   2. no blank page between sections — the page you're on stays, and what was pressed lights at once
//      (src/lib/nav-pending.ts; no loading.tsx under src/app/(app));
//   3. a post's editor lights the tab it was opened from, never the Overview (editorTab, src/lib/social/list-back.ts,
//      with the real stage tabs from src/lib/stages.ts).
//
//   npx tsx scripts/keep-and-smooth-eval.mts        (npm run eval:keep-smooth)
//
// The real functions: what is kept, what comes back as the screen opens (Compose, a failed send, a template, the editor
// before and after the post changed), how a kept post is fitted to the screen as it is now, the send menu's rule,
// expiry, the words; the press store; the editor's tab. No browser, no database. Exit 1 on any failure. Made-up data.

import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  KEEP_PREFIX, entryToKeep, expiredKeys, filesLine, fitKept, keepStorageKey, keptTime, offerLine, parseKept, restoreCase,
  restoredLine, sameState, stableJson, whenAllowed, WHEN_ORDER, type KeptEntry, type KeptState, type WhenContext,
} from "../src/lib/social/composer-keep";
import { TIKTOK_DEFAULTS } from "../src/lib/social/platform-options";
import { clearNav, navSnapshot, pendingOn, startNav, subscribeNav } from "../src/lib/nav-pending";
import { editorTab, safeListBack } from "../src/lib/social/list-back";
import { STAGES, currentTab } from "../src/lib/stages";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`);
  }
}

const blank: KeptState = {
  selected: [], text: "", topicId: "", campaignId: "", evergreen: false, recycleEveryDays: "30", variants: {},
  customizing: [], when: "queue", scheduledAt: "", category: "", categoryNew: "", firstComment: "",
  linkToComment: false, ownComments: {}, subFormats: {}, tiktok: TIKTOK_DEFAULTS, watermark: "", clearMedia: false,
  images: [], deviceFiles: 0,
};
const written: KeptState = { ...blank, text: "Our spring award cycle opens Monday.", selected: ["acc-b", "acc-a"] };
const T = new Date(2026, 11, 18, 14, 2).getTime();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

// ── What is kept ──
check("the screen as it opened: nothing kept", entryToKeep(blank, blank, { now: T }) === null);
const e1 = entryToKeep(written, blank, { now: T });
check("something written: kept, with when", e1?.state.text === written.text && e1?.savedAt === T && e1?.sentAt === undefined);
check("…no version on Compose", e1 !== null && !("version" in e1));
const e2 = entryToKeep(written, blank, { now: T, version: "2026-12-18T10:00:00.000Z" });
check("the editor: the post's version goes with it", e2?.version === "2026-12-18T10:00:00.000Z");
const e3 = entryToKeep(blank, blank, { now: T, sentAt: T });
check("sent untouched: still marked sent (the next visit decides)", e3?.sentAt === T);
check("the same accounts in another order are the same post", sameState({ ...written, selected: ["acc-a", "acc-b"] }, written));
check("the same networks customized in another order too", sameState({ ...blank, customizing: ["X", "LINKEDIN"] }, { ...blank, customizing: ["LINKEDIN", "X"] }));
check("a different word is a different post", !sameState({ ...written, text: written.text + "!" }, written));
check("variants in another key order are the same", sameState({ ...blank, variants: { X: "a", LINKEDIN: "b" } }, { ...blank, variants: { LINKEDIN: "b", X: "a" } }));
check("a file added from the computer counts as a change", entryToKeep({ ...blank, deviceFiles: 1 }, blank, { now: T }) !== null);
check("stableJson sorts keys and drops undefined", stableJson({ b: 1, a: { d: undefined, c: [2, 1] } }) === '{"a":{"c":[2,1]},"b":1}');
check("the key is per person, workspace and post", keepStorageKey("ws1:u1:new") === `${KEEP_PREFIX}ws1:u1:new` && keepStorageKey("ws1:u1:new") !== keepStorageKey("ws1:u2:new"));

// ── Read back ──
const raw = JSON.stringify(e1);
check("read back within its days", parseKept(raw, T + 6 * DAY)?.state.text === written.text);
check("past 7 days: gone", parseKept(raw, T + 7 * DAY + MIN) === null);
check("unreadable: gone", parseKept("{nope", T) === null && parseKept(null, T) === null && parseKept("", T) === null);
check("another shape: gone", parseKept(JSON.stringify({ v: 2, savedAt: T, state: written }), T) === null && parseKept(JSON.stringify({ v: 1, savedAt: T, state: { text: 3 } }), T) === null);
const stored: Array<[string, string | null]> = [
  [`${KEEP_PREFIX}a`, raw],
  [`${KEEP_PREFIX}b`, JSON.stringify({ ...e1, savedAt: T - 8 * DAY })],
  [`${KEEP_PREFIX}c`, "garbage"],
  ["mys.assistant.thread:ws1:u1", "thread-1"],
];
const gone = expiredKeys(stored, T);
check("expiry clears old and unreadable kept posts", gone.length === 2 && gone.includes(`${KEEP_PREFIX}b`) && gone.includes(`${KEEP_PREFIX}c`), gone);
check("…and never touches another key", !gone.includes("mys.assistant.thread:ws1:u1"));

// ── What comes back as the screen opens ──
const kept = (over: Partial<KeptEntry> = {}): KeptEntry => ({ v: 1, savedAt: T, state: written, ...over });
check("nothing kept: nothing happens", restoreCase(null, { start: blank }) === "none");
check("Compose: a kept post comes back", restoreCase(kept(), { start: blank }) === "restore");
check("Compose: sent, and no error: it went — let go", restoreCase(kept({ sentAt: T }), { start: blank }) === "drop");
check("Compose: sent, and back with an error: it comes back", restoreCase(kept({ sentAt: T }), { start: blank, failed: true }) === "restore");
check("Compose: an error with nothing new kept: let go", restoreCase(kept({ sentAt: T, state: blank }), { start: blank, failed: true }) === "drop");
check("Compose from a template or a picture: offered, not forced", restoreCase(kept(), { start: blank, seeded: true }) === "offer");
check("…a sent one is still let go there", restoreCase(kept({ sentAt: T }), { start: blank, seeded: true }) === "drop");
check("Compose: kept the same as the screen: let go", restoreCase(kept({ state: blank }), { start: blank }) === "drop");
const v1 = "2026-12-18T10:00:00.000Z";
const v2 = "2026-12-18T15:00:00.000Z";
check("editor: the post as it was: changes come back", restoreCase(kept({ version: v1 }), { start: blank, version: v1 }) === "restore");
check("editor: changed since, nothing sent from here: let go, and said", restoreCase(kept({ version: v1 }), { start: blank, version: v2 }) === "stale");
check("editor: changed since by our own save: let go quietly", restoreCase(kept({ version: v1, sentAt: T }), { start: blank, version: v2 }) === "drop");
check("editor: saved but the post unchanged (the save failed): they come back", restoreCase(kept({ version: v1, sentAt: T }), { start: blank, version: v1 }) === "restore");
check("editor: kept with no version at all (a Compose entry): never put on a post", restoreCase(kept(), { start: blank, version: v1 }) === "stale");

// ── The send menu's rule, and a kept choice fitted to it ──
const ctx = (o: Partial<WhenContext> = {}): WhenContext => ({ editing: false, hasAccounts: true, hasFreeSlot: true, hasOptimal: true, ...o });
const offered = (c: WhenContext) => WHEN_ORDER.filter((w) => whenAllowed(w, c));
check("a new post with everything: all five, in the menu's order", stableJson(offered(ctx())) === '["queue","now","schedule","optimal","draft"]');
check("editing: never Post now", !offered(ctx({ editing: true })).includes("now"));
check("no accounts: drafts only (and the queue if it has a slot)", stableJson(offered(ctx({ hasAccounts: false, hasFreeSlot: false }))) === '["draft"]');
check("no accounts, editing: Schedule stays (as before)", offered(ctx({ hasAccounts: false, editing: true, hasFreeSlot: false })).includes("schedule"));
check("no free slot: no queue", !offered(ctx({ hasFreeSlot: false })).includes("queue"));
check("no measured best time: no optimal", !offered(ctx({ hasOptimal: false })).includes("optimal"));
check("an unknown choice is never on offer", !whenAllowed("later", ctx()));

const fitted = fitKept({ ...written, selected: ["acc-a", "gone"], topicId: "t-gone", campaignId: "c1", when: "queue", deviceFiles: 2 }, {
  accountIds: ["acc-a", "acc-b"], topicIds: ["t1"], campaignIds: ["c1"], when: ctx({ hasFreeSlot: false }), startWhen: "now",
});
check("fitted: a disconnected account is dropped", stableJson(fitted.selected) === '["acc-a"]');
check("fitted: a Topic that's gone is cleared, a campaign still there kept", fitted.topicId === "" && fitted.campaignId === "c1");
check("fitted: the queue filled up — back to how the screen starts", fitted.when === "now");
check("fitted: files never come back", fitted.deviceFiles === 0);
check("fitted: the words are untouched", fitted.text === written.text);

// ── The words ──
check("today: the time only", keptTime(T, T + 30 * MIN) === "14:02");
check("another day: the date too", keptTime(T - DAY, T) === "17 Dec, 14:02");
check("Compose brought back", restoredLine(kept(), { editing: false, now: T }) === "We kept the post you were writing, as you left it at 14:02.");
check("the editor brought back", restoredLine(kept(), { editing: true, now: T }) === "We kept the changes you hadn't saved, as you left them at 14:02.");
check("a failed send", restoredLine(kept({ sentAt: T }), { editing: false, now: T }) === "The post you sent at 14:02 didn't go out, so here it is as you left it.");
check("a failed save", restoredLine(kept({ sentAt: T }), { editing: true, now: T }) === "Your changes from 14:02 weren't saved, so here they are as you left them.");
check("files: none, one, several", filesLine(0) === null && filesLine(1)!.startsWith("The file you'd added") && filesLine(3)!.startsWith("The 3 files"));
check("the offer says it's kept until this one changes", offerLine(kept(), T) === "You also have a post you were writing, from 14:02. It's kept until you change this one.");

// ── 2. A pressed section: pending only while still on the path it was pressed on ──
let heard = 0;
const off = subscribeNav(() => { heard++; });
startNav("/social/queue", "/social/compose");
check("a press is heard and held", heard === 1 && navSnapshot()?.href === "/social/queue");
check("…pending on the page it was pressed on", pendingOn(navSnapshot(), "/social/compose")?.href === "/social/queue");
check("…never once the path has changed (arrived, or gone elsewhere)", pendingOn(navSnapshot(), "/social/queue") === null && pendingOn(navSnapshot(), "/inbox") === null);
clearNav();
check("cleared: nothing pending, and heard", navSnapshot() === null && heard === 2);
clearNav();
check("clearing twice tells nobody twice", heard === 2);
startNav("/social/compose?media=m1", "/social/compose");
check("a press on the page you're on is nothing", navSnapshot() === null && heard === 2);
startNav("/publish", "/inbox");
off();
clearNav();
check("an unsubscribed listener hears nothing more", heard === 3 && navSnapshot() === null);

const appDir = join(process.cwd(), "src", "app", "(app)");
const loadings: string[] = [];
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const full = join(d, f);
    if (statSync(full).isDirectory()) walk(full);
    else if (f === "loading.tsx" || f === "loading.ts" || f === "loading.jsx") loadings.push(full);
  }
};
walk(appDir);
check("no blank loading page left under the app's sections (a new one brings the white moment back)", loadings.length === 0, loadings);

// ── 3. The editor's tab ──
const POST = "cmtdakk6r06abp83t4237fku1";
const social = STAGES["/distribute"].tabs({ channelId: null, studio: false, admin: true, operator: false }).filter((t) => t.href !== "/distribute");
const lit = (pathname: string, back: string | null) => {
  const from = editorTab(pathname, back);
  return ((from ? social.find((t) => t.href === from) ?? null : null) ?? currentTab(pathname, social))?.label ?? "Overview";
};
check("editing from Queue lights Queue", lit(`/social/${POST}/edit`, "/social/queue?page=2") === "Queue");
check("…from Drafts, Drafts", lit(`/social/${POST}/edit`, "/social/drafts") === "Drafts");
check("…from Sent, Sent", lit(`/social/${POST}/edit`, "/social/sent") === "Sent");
check("…from Approvals (with its post open), Approvals", lit(`/social/${POST}/edit`, `/social/approvals?open=${POST}`) === "Approvals");
check("…from Evergreen (a More tab), Evergreen", lit(`/social/${POST}/edit`, "/social/evergreen") === "Evergreen");
check("no back: the Calendar, where its Save goes", lit(`/social/${POST}/edit`, null) === "Calendar" && editorTab(`/social/${POST}/edit`, null) === (safeListBack(null) ?? "/social/calendar"));
check("a forged back: the Calendar too, never a page off the app", lit(`/social/${POST}/edit`, "https://example.com/x") === "Calendar");
check("opened from the post's own page: no tab owns it", editorTab(`/social/${POST}/edit`, `/social/${POST}`) === null);
check("any other page: the strip decides as before", editorTab("/social/queue", "/social/drafts") === null && lit("/social/queue", "/social/drafts") === "Queue");
check("a post's own page still lights the Overview", lit(`/social/${POST}`, "/social/queue") === "Overview");
check("every list editorTab can name is a real Social posts tab",
  ["queue", "sent", "drafts", "calendar", "evergreen", "approvals"].every((t) => social.some((x) => x.href === `/social/${t}`)));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
