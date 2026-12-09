// The Calendar as one screen (2026-12-08, the owner's "Build Calendar" after the mock-up).
//
//   npx tsx scripts/calendar-eval.mts        (npm run eval:calendar)
//
// Pure functions from src/lib/social/calendar-view.ts: the address read back and written (defaults left out, the
// same order, a value escaped so the per-post actions accept it as `back`), what a chip is and what it says, the
// filters, the line for drafts with no time (Queue all under its old condition), the panel's buttons and menu against
// the post card and chip they replaced (a redesign moves functions; it adds and removes none), Move to (one post, or
// the ticked ones by the same days and minutes), and the agenda read in the posting time zone. Exit 1 on any failure.

// CALENDAR_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/social/calendar-view") = await import(process.env.CALENDAR_VIEW_MODULE ?? "../src/lib/social/calendar-view");
const {
  CALENDAR_PATH, NO_FILTER, validDay, readState, calendarHref, chipKind, typeLabel, chipNote, matchesFilter, filtersOn,
  filterFields, hiddenLine, tickedLine, draftLine, queueAllTakes, panelActions, PANEL_TEXT, canMove, canTick, localAt, moveTargets,
  moveDefaults, agendaDays, pickOpenPost, panelMeta,
} = V;
import { DELETABLE_POST_STATUSES } from "../src/lib/social/post-list-view";
import { safeListBack, listBackLabel, backWithFlash } from "../src/lib/social/list-back";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const ID = "cm1abcdefghijklmnopqrstuv";
const ID2 = "cm2abcdefghijklmnopqrstuv";

// ── Days ───────────────────────────────────────────────────────────────────────────────────────────────────────
check("a real day", validDay("2026-12-08") === "2026-12-08");
check("29 Feb in a leap year", validDay("2028-02-29") === "2028-02-29");
for (const bad of ["2026-02-30", "2026-13-01", "2026-12-8", "26-12-08", "2026-12-08T00:00", "", "1999-12-31", "2101-01-01"]) {
  check(`not a day: ${bad}`, validDay(bad) === null, validDay(bad));
}
check("not a string", validDay(20261208) === null && validDay(undefined) === null);

// ── The address read back ──────────────────────────────────────────────────────────────────────────────────────
const empty = readState({});
check("defaults: month, all, no day, nothing open, no filter", empty.view === "month" && empty.show === "all" && empty.at === null && empty.open === null
  && JSON.stringify(empty.filter) === JSON.stringify(NO_FILTER), empty);
check("the old Calendar button's view=calendar is Month", readState({ view: "calendar" }).view === "month");
check("week", readState({ view: "week" }).view === "week");
check("agenda", readState({ view: "agenda" }).view === "agenda");
check("an unknown view is Month", readState({ view: "year" }).view === "month");
check("posts", readState({ show: "posts" }).show === "posts");
check("articles", readState({ show: "articles" }).show === "articles");
check("an unknown show is All", readState({ show: "videos" }).show === "all");
check("a day", readState({ at: "2026-12-14" }).at === "2026-12-14");
check("a day that isn't one is dropped", readState({ at: "2026-02-31" }).at === null);
check("a post id", readState({ open: ID }).open === ID);
for (const bad of ["../x", "abc", "cm1ABCDEFGHIJKLMNOPQRSTUV", `${ID}?x=1`, "c" + "a".repeat(40)]) {
  check(`not a post id: ${bad}`, readState({ open: bad }).open === null);
}
const filtered = readState({ net: " FACEBOOK ", cat: "Industry News", camp: ID2, ghosts: "0" });
check("filters", filtered.filter.net === "FACEBOOK" && filtered.filter.cat === "Industry News" && filtered.filter.camp === ID2 && filtered.filter.ghosts === false, filtered.filter);
check("ghosts stay on unless 0", readState({ ghosts: "1" }).filter.ghosts && readState({ ghosts: "" }).filter.ghosts);
check("a filter is cut to length", readState({ cat: "x".repeat(500) }).filter.cat.length === 120 && readState({ net: "y".repeat(90) }).filter.net.length === 40 && readState({ camp: "z".repeat(90) }).filter.camp.length === 40);
check("a repeated parameter takes the first", readState({ view: ["week", "agenda"] }).view === "week");

// ── The address written ────────────────────────────────────────────────────────────────────────────────────────
check("defaults are the bare path", calendarHref(empty) === CALENDAR_PATH && CALENDAR_PATH === "/social/calendar");
const full = { view: "week" as const, show: "posts" as const, at: "2026-12-14", open: ID, filter: { net: "LINKEDIN", cat: "Industry News", camp: ID2, ghosts: false } };
check("every part, in one order", calendarHref(full) === `/social/calendar?show=posts&view=week&at=2026-12-14&open=${ID}&net=LINKEDIN&cat=Industry%20News&camp=${ID2}&ghosts=0`, calendarHref(full));
check("a network value is escaped", calendarHref({ ...full, filter: { ...full.filter, net: "A&B C" } }).includes("&net=A%26B%20C&"), calendarHref({ ...full, filter: { ...full.filter, net: "A&B C" } }));
check("a patch over the state", calendarHref(full, { view: "agenda", open: null }) === `/social/calendar?show=posts&view=agenda&at=2026-12-14&net=LINKEDIN&cat=Industry%20News&camp=${ID2}&ghosts=0`);
check("a filter patch keeps the other filters", calendarHref(full, { filter: { ...full.filter, net: "" } }).includes("cat=Industry%20News") && !calendarHref(full, { filter: { ...full.filter, net: "" } }).includes("net="));
check("the articles' month keeps none of the posts' state", calendarHref(full, { show: "articles" }) === "/social/calendar?show=articles");
check("a bad day or id never reaches the address", calendarHref({ ...empty, at: "2026-02-30", open: "../x" }) === CALENDAR_PATH);
for (const cat of ["Holiday/Special Days", "Q&A (live!)", "50% off*", "It’s new ~ again", "a+b=c", "café"]) {
  const href = calendarHref({ ...empty, view: "week", open: ID, filter: { ...NO_FILTER, cat } });
  check(`back is accepted with the category ${cat}`, safeListBack(href) === href, href);
  const q = new URLSearchParams(href.split("?")[1]);
  const round = readState(Object.fromEntries(q.entries()));
  check(`the category ${cat} reads back as written`, round.filter.cat === cat && round.view === "week" && round.open === ID, round.filter.cat);
}
check("the full address is accepted as back", safeListBack(calendarHref(full)) === calendarHref(full));
check("and its back link says Calendar", listBackLabel(calendarHref(full)) === "Calendar");
const roundFull = readState(Object.fromEntries(new URLSearchParams(calendarHref(full).split("?")[1]).entries()));
check("the full state reads back whole", JSON.stringify(roundFull) === JSON.stringify(full), roundFull);
check("never a flash in the address", !/[?&](ok|err|flash|flashErr)=/.test(calendarHref(full)));
// What Queue, Queue all and Submit for approval come back to (they took no `back` before 2026-12-08).
check("back with a flash keeps the calendar as it was", backWithFlash(calendarHref(full), "Queued for 9 Dec, 09:00.", "ok") === `${calendarHref(full)}&ok=Queued%20for%209%20Dec%2C%2009%3A00.`);
check("the bare calendar with a refusal", backWithFlash(CALENDAR_PATH, "No drafts to queue.", "err") === "/social/calendar?err=No%20drafts%20to%20queue.");
check("the read-back state of a flashed address is unchanged", JSON.stringify(readState(Object.fromEntries(new URLSearchParams(backWithFlash(calendarHref(full), "x", "ok").split("?")[1]).entries()))) === JSON.stringify(full));

// ── What a chip is ─────────────────────────────────────────────────────────────────────────────────────────────
check("scheduled", chipKind({ status: "scheduled", approval: null, scheduledAt: "x" }) === "scheduled");
check("scheduled even when approved", chipKind({ status: "scheduled", approval: "approved", scheduledAt: "x" }) === "scheduled");
check("status first, as the old page: a scheduled post is scheduled whatever its review says", chipKind({ status: "scheduled", approval: "pending", scheduledAt: "x" }) === "scheduled");
check("waiting is held", chipKind({ status: "draft", approval: "pending", scheduledAt: null }) === "held");
check("sent back is held", chipKind({ status: "draft", approval: "changes", scheduledAt: "x" }) === "held");
check("a draft with a time is proposed", chipKind({ status: "draft", approval: null, scheduledAt: "x" }) === "proposed");
check("an approved draft with a time is proposed", chipKind({ status: "draft", approval: "approved", scheduledAt: "x" }) === "proposed");
check("a draft with none is a draft", chipKind({ status: "draft", approval: null, scheduledAt: null }) === "draft");
check("type: queued on a slot", typeLabel("scheduled", undefined, true) === "Queued");
check("type: scheduled off a slot", typeLabel("scheduled", undefined, false) === "Scheduled");
check("type: proposed", typeLabel("proposed", undefined, false) === "Proposed, not scheduled yet");
check("type: waiting", typeLabel("held", "pending", false) === "Awaiting approval");
check("type: sent back", typeLabel("held", "changes", false) === "Changes requested");
check("type: draft", typeLabel("draft", undefined, false) === "Draft, no time yet");
check("note: proposed", chipNote("proposed", undefined) === "proposed, not scheduled yet");
check("note: waiting", chipNote("held", "pending") === "awaiting approval");
check("note: sent back", chipNote("held", "changes") === "changes requested");
check("no note on a plain post", chipNote("scheduled", undefined) === null && chipNote("draft", undefined) === null);

// ── Filters ────────────────────────────────────────────────────────────────────────────────────────────────────
const fp = (kind: "scheduled" | "proposed" | "held" | "draft", extra: Partial<{ providers: string[]; category: string | null; campaignId: string | null }> = {}) =>
  ({ kind, providers: ["FACEBOOK", "LINKEDIN"], category: "News", campaignId: ID2, ...extra });
check("no filter shows every kind", (["scheduled", "proposed", "held", "draft"] as const).every((k) => matchesFilter(fp(k), NO_FILTER)));
const noGhosts = { ...NO_FILTER, ghosts: false };
check("ghosts off hides proposed and held", !matchesFilter(fp("proposed"), noGhosts) && !matchesFilter(fp("held"), noGhosts));
check("ghosts off keeps scheduled and drafts", matchesFilter(fp("scheduled"), noGhosts) && matchesFilter(fp("draft"), noGhosts));
check("network", matchesFilter(fp("scheduled"), { ...NO_FILTER, net: "LINKEDIN" }) && !matchesFilter(fp("scheduled"), { ...NO_FILTER, net: "X" }));
check("category", matchesFilter(fp("scheduled"), { ...NO_FILTER, cat: "News" }) && !matchesFilter(fp("scheduled"), { ...NO_FILTER, cat: "Holiday" }));
check("no category", matchesFilter(fp("scheduled", { category: null }), { ...NO_FILTER, cat: "__none__" }) && !matchesFilter(fp("scheduled"), { ...NO_FILTER, cat: "__none__" }));
check("campaign", matchesFilter(fp("scheduled"), { ...NO_FILTER, camp: ID2 }) && !matchesFilter(fp("scheduled", { campaignId: null }), { ...NO_FILTER, camp: ID2 }));
check("filters on: none", filtersOn(NO_FILTER) === 0);
check("filters on: ghosts off counts", filtersOn(noGhosts) === 1);
check("filters on: all four", filtersOn({ net: "X", cat: "News", camp: ID2, ghosts: false }) === 4);
check("one network: no network select", !filterFields({ networks: 1, categories: 0, campaigns: 0 }).net);
check("two networks: a network select", filterFields({ networks: 2, categories: 0, campaigns: 0 }).net);
check("a category: the category select", filterFields({ networks: 0, categories: 1, campaigns: 0 }).cat && !filterFields({ networks: 0, categories: 0, campaigns: 0 }).cat);
check("a campaign: the campaign select", filterFields({ networks: 0, categories: 0, campaigns: 1 }).camp && !filterFields({ networks: 0, categories: 0, campaigns: 0 }).camp);
check("hidden line", hiddenLine(3) === "3 hidden by these filters" && hiddenLine(0) === null);
check("ticked: none", tickedLine(0) === null);
check("ticked: one", tickedLine(1) === "1 ticked: tick another to move them together.");
check("ticked: several", tickedLine(3) === "3 ticked: drag one and the others move with it, keeping their spacing.");

// ── The line for drafts with no time ───────────────────────────────────────────────────────────────────────────
const dl = (c: Partial<{ undated: number; queueable: number; heldDrafts: number; hasSlots: boolean; view: "month" | "week" | "agenda"; filtered: boolean }>) =>
  draftLine({ undated: 0, queueable: 0, heldDrafts: 0, hasSlots: true, view: "month", ...c });
check("nothing to say: no line", dl({}) === null);
// Queue all's count is what Queue all takes — the action filters with the same function.
check("Queue all takes a plain draft", queueAllTakes({ heldAt: null, approval: null }, false) && queueAllTakes({ heldAt: null, approval: "approved" }, true));
check("Queue all leaves a parked draft", !queueAllTakes({ heldAt: new Date(), approval: null }, false));
check("Queue all leaves a draft on review", !queueAllTakes({ heldAt: null, approval: "pending" }, false) && !queueAllTakes({ heldAt: null, approval: "changes" }, false));
check("Queue all leaves an unreviewed draft when this person's posts need review", !queueAllTakes({ heldAt: null, approval: null }, true));
check("drafts to queue but no schedule, none undated: no line", dl({ queueable: 3, hasSlots: false }) === null);
const one = dl({ undated: 1, queueable: 1 });
check("one undated", one?.head === "1 draft has no time yet." && one.queue?.label === "Queue all 1 draft", one);
const many = dl({ undated: 4, queueable: 6, heldDrafts: 2 });
check("several undated; Queue all counts every draft that isn't held", many?.head === "4 drafts have no time yet." && many.queue?.label === "Queue all 6 drafts", many);
check("Queue all's title names the held ones", many?.queue?.title.includes("2 held drafts stay in Drafts") === true, many?.queue?.title);
check("one held draft", dl({ undated: 1, queueable: 1, heldDrafts: 1 })?.queue?.title.includes("1 held draft stays in Drafts") === true);
check("no held: the title says nothing of them", dl({ undated: 1, queueable: 1 })?.queue?.title.includes("held") === false);
check("Queue all needs a schedule", dl({ undated: 2, queueable: 2, hasSlots: false })?.queue === null && dl({ undated: 2, queueable: 2, hasSlots: false })?.head === "2 drafts have no time yet.");
check("Queue all needs a draft that isn't held", dl({ undated: 2, queueable: 0 })?.queue === null);
const dated = dl({ undated: 0, queueable: 2 });
check("filtered: none shown is not every draft dated", dl({ undated: 0, queueable: 2, filtered: true })?.head === "No draft with no time matches these filters.");
check("filtered: the count says it is filtered", dl({ undated: 2, filtered: true })?.head === "2 drafts have no time yet among these filters.");
check("every draft dated but some to queue: the line stays for Queue all", dated?.head === "Every draft has a time." && dated.hint === null && dated.queue?.label === "Queue all 2 drafts", dated);
check("month's hint: a day at 09:00", dl({ undated: 1 })?.hint?.includes("onto a day (09:00)") === true);
check("week's hint: the half hour", dl({ undated: 1, view: "week" })?.hint?.includes("snaps to the half hour") === true);
check("the hint names the panel's Move to", dl({ undated: 1 })?.hint?.endsWith("press it for Move to") === true);

// ── The panel against the card and chip it replaced ────────────────────────────────────────────────────────────
// The old page's post card (components/SocialPostCard.tsx PostCard on the calendar: not read-only, no bulk box)
// and the old chip, transcribed control by control from their conditions.
function oldControls(p: { status: string; approval: string | null }, c: { admin: boolean; approvalOn: boolean; canQueue: boolean }): string[] {
  const held = p.approval === "pending" || p.approval === "changes";
  const unsent = (p.status === "draft" || p.status === "scheduled") && !held;
  const out: string[] = [];
  if (p.approval === "pending" && c.admin) out.push("approve", "approve-for-a-time", "request-changes");
  if (c.approvalOn && !c.admin && p.approval === null && (p.status === "draft" || p.status === "scheduled")) out.push("submit");
  if (unsent && c.canQueue && !(c.approvalOn && !c.admin && p.approval === null)) out.push("queue");
  if (unsent && !(c.approvalOn && !c.admin)) out.push("post-now");
  if (p.status === "failed" || p.status === "partial") out.push("retry");
  if (p.status === "scheduled") out.push("cancel");
  if (p.status === "draft" || p.status === "scheduled") out.push("edit");
  out.push("duplicate");
  if (!(p.status === "draft" || p.status === "scheduled")) out.push("eye");
  if (DELETABLE_POST_STATUSES.includes(p.status)) out.push("delete");
  // The chip (only draft and scheduled posts are on the calendar): a held one linked to Approvals.
  if ((p.status === "draft" || p.status === "scheduled") && held) out.push("on-approvals");
  return out;
}
const MAP: Record<string, string> = {
  approve: "approvals", "approve-for-a-time": "approvals", "request-changes": "approvals", "on-approvals": "approvals",
  submit: "submit", queue: "queue", "post-now": "publish", retry: "retry", cancel: "unschedule", edit: "edit",
  duplicate: "duplicate", eye: "open", delete: "delete",
};
const STATUSES_ON_CALENDAR = ["draft", "scheduled"];
const APPROVALS = [null, "approved", "pending", "changes"];
let combos = 0;
for (const status of STATUSES_ON_CALENDAR) {
  for (const approval of APPROVALS) {
    for (const admin of [true, false]) for (const approvalOn of [true, false]) for (const canQueue of [true, false]) {
      const c = { admin, approvalOn, canQueue };
      const { buttons, menu } = panelActions({ status, approval }, c);
      const got = [...new Set([...buttons, ...menu])].sort().join(",");
      const want = [...new Set(oldControls({ status, approval }, c).map((k) => MAP[k]))].sort().join(",");
      check(`panel = old card and chip: ${status}/${approval}/admin ${admin}/approval ${approvalOn}/slots ${canQueue}`, got === want, { got, want });
      check(`no action twice: ${status}/${approval}`, buttons.length + menu.length === new Set([...buttons, ...menu]).size);
      combos++;
    }
  }
}
check("every combination on the calendar was checked", combos === 2 * 4 * 8, combos);
// The card's other statuses (a post that went out while the page was open): the card's controls, no chip.
for (const status of ["failed", "partial", "posted", "publishing"]) {
  for (const approval of [null, "approved"]) for (const admin of [true, false]) for (const approvalOn of [true, false]) for (const canQueue of [true, false]) {
    const c = { admin, approvalOn, canQueue };
    const { buttons, menu } = panelActions({ status, approval }, c);
    const got = [...buttons, ...menu].sort().join(",");
    const want = oldControls({ status, approval }, c).map((k) => MAP[k]).sort().join(",");
    check(`panel = old card: ${status}/${approval} admin=${admin} approval=${approvalOn} slots=${canQueue}`, got === want, { got, want });
  }
}
const sched = panelActions({ status: "scheduled", approval: null }, { admin: true, approvalOn: false, canQueue: true });
check("the mock-up's order: Edit, then Post now", sched.buttons.join(",") === "edit,publish", sched.buttons);
check("the menu: Queue, Cancel, Duplicate, Delete", sched.menu.join(",") === "queue,unschedule,duplicate,delete", sched.menu);
check("a held post: Approvals first", panelActions({ status: "draft", approval: "pending" }, { admin: true, approvalOn: true, canQueue: true }).buttons[0] === "approvals");
check("an editor under approval: Edit, then Submit", panelActions({ status: "draft", approval: null }, { admin: false, approvalOn: true, canQueue: true }).buttons.join(",") === "edit,submit");
check("delete is the menu's last entry", sched.menu[sched.menu.length - 1] === "delete");
check("every action has words", (Object.keys(MAP).map((k) => MAP[k]) as Array<keyof typeof PANEL_TEXT>).every((k) => PANEL_TEXT[k]?.label && PANEL_TEXT[k]?.hint));
check("the mock-up's words", PANEL_TEXT.edit.label === "Edit" && PANEL_TEXT.publish.label === "Post now" && PANEL_TEXT.unschedule.label === "Cancel" && PANEL_TEXT.duplicate.label === "Duplicate" && PANEL_TEXT.delete.hint === "Asks first");

// ── Move to and ticks, against the chip's date box ─────────────────────────────────────────────────────────────
for (const status of STATUSES_ON_CALENDAR) for (const approval of APPROVALS) {
  const held = approval === "pending" || approval === "changes";
  check(`Move to where the chip had a date box: ${status}/${approval}`, canMove({ status, approval }) === !held);
}
check("no Move to once it has gone", !canMove({ status: "posted", approval: null }) && !canMove({ status: "failed", approval: null }));
check("a scheduled post can be ticked", canTick({ scheduledAt: "x", kind: "scheduled" }));
check("a proposed post can be ticked", canTick({ scheduledAt: "x", kind: "proposed" }));
check("a held post can't be ticked", !canTick({ scheduledAt: "x", kind: "held" }));
check("a draft with no time can't be ticked", !canTick({ scheduledAt: null, kind: "draft" }));

const local = (y: number, mo: number, d: number, h = 0, m = 0) => new Date(y, mo - 1, d, h, m, 0, 0);
check("a local time from a day and a time", localAt("2026-12-14", "08:30")?.getTime() === local(2026, 12, 14, 8, 30).getTime());
for (const [d, t] of [["2026-12-14", "24:00"], ["2026-12-14", "9:00"], ["2026-12-14", "08:60"], ["2026-12-32", "08:00"], ["", "08:00"], ["2026-12-14", ""]]) {
  check(`not a time: ${d} ${t}`, localAt(d, t) === null);
}
const p1 = { id: "a", scheduledAt: local(2026, 12, 8, 8, 0).toISOString() };
const p2 = { id: "b", scheduledAt: local(2026, 12, 10, 14, 30).toISOString() };
const p3 = { id: "c", scheduledAt: local(2026, 12, 11, 9, 0).toISOString() };
const single = moveTargets(p1, [], "2026-12-15", "08:00");
check("one post: to the day and time given", single?.length === 1 && single[0].id === "a" && single[0].target.getTime() === local(2026, 12, 15, 8).getTime(), single);
const notTicked = moveTargets(p1, [p2, p3], "2026-12-15", "08:00");
check("an open post that isn't ticked goes alone", notTicked?.length === 1 && notTicked[0].id === "a");
const oneTicked = moveTargets(p1, [p1], "2026-12-15", "08:00");
check("ticked alone goes alone", oneTicked?.length === 1);
const days = moveTargets(p1, [p1, p2, p3], "2026-12-15", "08:00");
const byId = new Map(days?.map((m) => [m.id, m.target.getTime()]));
check("a day moved: every ticked post goes seven days on, each at its own time",
  days?.length === 3 && byId.get("a") === local(2026, 12, 15, 8).getTime() && byId.get("b") === local(2026, 12, 17, 14, 30).getTime() && byId.get("c") === local(2026, 12, 18, 9).getTime(), days);
const both = moveTargets(p1, [p1, p2, p3], "2026-12-09", "10:15");
const byId2 = new Map(both?.map((m) => [m.id, m.target.getTime()]));
check("a day and a time moved: the same days and minutes for each",
  byId2.get("a") === local(2026, 12, 9, 10, 15).getTime() && byId2.get("b") === local(2026, 12, 11, 16, 45).getTime() && byId2.get("c") === local(2026, 12, 12, 11, 15).getTime(), both);
const earlier = moveTargets(p2, [p1, p2], "2026-12-10", "13:00");
const byId3 = new Map(earlier?.map((m) => [m.id, m.target.getTime()]));
check("an hour and a half earlier, the other too", byId3.get("b") === local(2026, 12, 10, 13).getTime() && byId3.get("a") === local(2026, 12, 8, 6, 30).getTime(), earlier);
const dstA = { id: "x", scheduledAt: local(2027, 3, 13, 9).toISOString() };
const dstB = { id: "y", scheduledAt: local(2027, 3, 13, 18).toISOString() };
const overDst = moveTargets(dstA, [dstA, dstB], "2027-03-14", "09:00");
check("across a clock change each keeps its wall clock", overDst?.every((m) => m.target.getDate() === 14) === true
  && overDst.find((m) => m.id === "x")!.target.getHours() === 9 && overDst.find((m) => m.id === "y")!.target.getHours() === 18, overDst?.map((m) => m.target.toString()));
const draft = moveTargets({ id: "d", scheduledAt: null }, [p1, p2], "2026-12-20", "09:00");
check("a draft with no time goes alone, at the time given", draft?.length === 1 && draft[0].target.getTime() === local(2026, 12, 20, 9).getTime());
const draftListed = moveTargets({ id: "d", scheduledAt: null }, [{ id: "d", scheduledAt: p1.scheduledAt }, p1, p2], "2026-12-20", "09:00");
check("a post with no time goes alone even when listed with the ticks", draftListed?.length === 1 && draftListed[0].id === "d" && draftListed[0].target.getTime() === local(2026, 12, 20, 9).getTime(), draftListed);
check("no day: nothing moves", moveTargets(p1, [], "", "09:00") === null);
check("defaults for a draft: no day, 09:00", JSON.stringify(moveDefaults(null)) === JSON.stringify({ day: "", time: "09:00" }));
check("defaults for a post: its own day and time", JSON.stringify(moveDefaults(local(2026, 12, 8, 7, 5).toISOString())) === JSON.stringify({ day: "2026-12-08", time: "07:05" }));

// ── The agenda, in the posting time zone ───────────────────────────────────────────────────────────────────────
const ag = agendaDays([
  { id: "late", status: "scheduled", scheduledAt: "2026-12-09T03:30:00Z" },   // 22:30 on Tue 8 Dec in New York
  { id: "next", status: "scheduled", scheduledAt: "2026-12-09T14:00:00Z" },   // 09:00 on Wed 9 Dec
  { id: "draft", status: "draft", scheduledAt: "2026-12-08T15:00:00Z" },      // proposed: not on the agenda
  { id: "early", status: "scheduled", scheduledAt: "2026-12-08T13:00:00Z" },  // 08:00 on Tue 8 Dec
  { id: "none", status: "scheduled", scheduledAt: null },
], "America/New_York");
check("two days", ag.length === 2, ag.map((d) => d.label));
check("the evening post sits under its own day in the posting zone", ag[0]?.posts.map((x) => x.post.id).join(",") === "early,late", ag[0]?.posts.map((x) => x.post.id));
check("times read in the posting zone", ag[0]?.posts.map((x) => x.time).join(",") === "08:00,22:30" && ag[1]?.posts[0]?.time === "09:00", ag.map((d) => d.posts.map((x) => x.time)));
check("the day is named in full", /Tuesday/.test(ag[0]?.label ?? "") && /08 Dec/.test(ag[0]?.label ?? "") && /Wednesday/.test(ag[1]?.label ?? ""), ag.map((d) => d.label));
check("only scheduled posts are on the agenda", !ag.flatMap((d) => d.posts).some((x) => x.post.id === "draft" || x.post.id === "none"));
check("in London the same instants fall on other days", agendaDays([{ status: "scheduled", scheduledAt: "2026-12-09T03:30:00Z" }], "Europe/London")[0]?.posts[0]?.time === "03:30");

// ── The panel's line ───────────────────────────────────────────────────────────────────────────────────────────
check("who and when it was added", panelMeta({ by: "Kira Sahara", added: "30 Nov, 11:46", category: null, topic: null, campaign: null, evergreen: false, recycled: false }) === "By Kira Sahara · added 30 Nov, 11:46");
check("and what it is filed under, as the card's chips said it",
  panelMeta({ by: "the engine", added: "13 Nov, 16:25", category: "Industry News", topic: "Content-led SEO", campaign: "Launch", evergreen: true, recycled: true })
    === "By the engine · added 13 Nov, 16:25 · Industry News · Topic: Content-led SEO · Campaign: Launch · evergreen · recycled from an evergreen post");

// ── The open post ──────────────────────────────────────────────────────────────────────────────────────────────
check("the post the address opens", pickOpenPost([{ id: "a" }, { id: ID }], ID)?.id === ID);
check("a post no longer here opens nothing", pickOpenPost([{ id: "a" }], ID) === null && pickOpenPost([{ id: "a" }], null) === null);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
