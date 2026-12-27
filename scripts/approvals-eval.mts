// Approvals as one review screen (2026-12-08, the owner's "Build Approvals" after the mock-up).
//
//   npx tsx scripts/approvals-eval.mts        (npm run eval:approvals)
//
// Pure functions from src/lib/social/approvals-view.ts: the list's order (soonest asked-for time first, then the rest
// oldest first), a row's title and its line, who a post is by, the open post's line, the head's count, which post is
// open and which opens once it is decided, the screen's address and the only `back` its actions accept, the open
// post's buttons and menu against the post card it replaced (a redesign moves functions; it adds and removes none),
// who may tick a row, and a client link's line. Exit 1 on any failure.

// APPROVALS_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/social/approvals-view") = await import(process.env.APPROVALS_VIEW_MODULE ?? "../src/lib/social/approvals-view");
const { APPROVALS_PATH, orderHeld, heldTitle, byWho, askedFor, rowLine, metaLine, countLine, GROUP_HEAD, pickOpen, nextAfter, approvalsHref, approvalsReturn, openActions, HELD_MENU_TEXT, canTick, linkLine } = V;
import { clientVersions, type ClientLeg } from "../src/lib/social/client-media";
import { DELETABLE_POST_STATUSES } from "../src/lib/social/post-list-view";
import { safeListBack, listBackLabel } from "../src/lib/social/list-back";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const now = new Date("2026-12-08T17:00:00Z");
const at = (iso: string) => new Date(iso);
const fmt = (d: Date) => d.toISOString().slice(5, 16).replace("T", " ");

// ── The list's order ───────────────────────────────────────────────────────────────────────────────────────────
const posts = [
  { id: "a", scheduledAt: null, createdAt: at("2026-12-01T10:00:00Z") },                         // no time, added 1 Dec
  { id: "b", scheduledAt: at("2026-12-21T13:00:00Z"), createdAt: at("2026-12-03T10:00:00Z") },  // for 21 Dec
  { id: "c", scheduledAt: at("2026-12-15T13:00:00Z"), createdAt: at("2026-12-05T10:00:00Z") },  // for 15 Dec
  { id: "d", scheduledAt: at("2026-12-07T13:00:00Z"), createdAt: at("2026-11-30T10:00:00Z") },  // asked for 7 Dec: passed
  { id: "e", scheduledAt: null, createdAt: at("2026-11-29T10:00:00Z") },                         // no time, added 29 Nov
];
const order = orderHeld(posts, now).map((p) => p.id).join("");
check("soonest asked-for time first, then the rest oldest added first", order === "cbeda", order);
check("the order never depends on the input order", orderHeld([...posts].reverse(), now).map((p) => p.id).join("") === "cbeda", orderHeld([...posts].reverse(), now).map((p) => p.id));
check("a time exactly now has passed", orderHeld([{ id: "x", scheduledAt: now, createdAt: at("2026-12-02T00:00:00Z") }, { id: "y", scheduledAt: null, createdAt: at("2026-12-01T00:00:00Z") }], now).map((p) => p.id).join("") === "yx");
check("a tie falls to the id", orderHeld([{ id: "q", scheduledAt: null, createdAt: now }, { id: "p", scheduledAt: null, createdAt: now }], now).map((p) => p.id).join("") === "pq");
check("same asked-for time: the older first", orderHeld([{ id: "n", scheduledAt: at("2026-12-20T00:00:00Z"), createdAt: at("2026-12-05T00:00:00Z") }, { id: "o", scheduledAt: at("2026-12-20T00:00:00Z"), createdAt: at("2026-12-04T00:00:00Z") }], now).map((p) => p.id).join("") === "on");
check("the input is left as it was", posts.map((p) => p.id).join("") === "abcde");

// ── Rows ───────────────────────────────────────────────────────────────────────────────────────────────────────
check("a first line is the title", heldTitle("Protecting the Rights That Matter 📜\n\nOur rights and freedoms…") === "Protecting the Rights That Matter 📜");
check("no first line: the first words", heldTitle("One line, no title of its own") === "One line, no title of its own");
const long = "word ".repeat(40).trim();
check("long words are cut at 90 with an ellipsis", heldTitle(long).length === 90 && heldTitle(long).endsWith("…"), heldTitle(long));
check("exactly 90 is not cut", heldTitle("x".repeat(90)) === "x".repeat(90));
check("a picture alone", heldTitle("") === "(image only)" && heldTitle("  \n ") === "(image only)");
check("a too-long first line is no title: the words run on", heldTitle(`${"y".repeat(120)}\nrest`).startsWith("yyyy") && heldTitle(`${"y".repeat(120)}\nrest`).length === 90);
check("a name wins over the source", byWho("engine", "Kira Sahara") === "Kira Sahara");
check("what made it, when no person did", byWho("engine", null) === "the engine" && byWho("rss", null) === "an RSS feed" && byWho("captions", null) === "Caption Studio" && byWho("assistant", null) === "Elsie" && byWho("import", null) === "a CSV import" && byWho("evergreen", null) === "an evergreen repost");
check("a person who has left", byWho("manual", null) === "a former member");
check("a time ahead", askedFor(at("2026-12-15T13:00:00Z"), now, fmt) === "for 12-15 13:00");
check("a passed time says so", askedFor(at("2026-12-07T13:00:00Z"), now, fmt) === "asked for 12-07 13:00, now passed");
check("no time", askedFor(null, now, fmt) === "no time asked");
check("the row's line", rowLine("Kira Sahara", at("2026-12-15T13:00:00Z"), now, fmt) === "By Kira Sahara · for 12-15 13:00", rowLine("Kira Sahara", at("2026-12-15T13:00:00Z"), now, fmt));
const meta = metaLine({ by: "Kira Sahara", createdAt: at("2026-11-30T17:15:00Z"), scheduledAt: at("2026-12-15T13:00:00Z"), category: "Holiday/Special Days", topic: null, campaign: null, evergreen: false, recycled: false }, now, fmt);
check("the open post's line", meta === "By Kira Sahara · added 11-30 17:15 · for 12-15 13:00 · Holiday/Special Days", meta);
const metaAll = metaLine({ by: "the engine", createdAt: at("2026-11-30T17:15:00Z"), scheduledAt: null, category: null, topic: "SEO", campaign: "Spring", evergreen: true, recycled: true }, now, fmt);
check("topic, campaign and evergreen are said; a blank category is not", metaAll === "By the engine · added 11-30 17:15 · no time asked · Topic: SEO · Campaign: Spring · evergreen · recycled from an evergreen post", metaAll);
check("the head's count", countLine(2, 1) === "2 waiting · 1 sent back" && countLine(3, 0) === "3 waiting" && countLine(0, 2) === "Nothing waiting · 2 sent back" && countLine(0, 0) === "Nothing is waiting.", [countLine(2, 1), countLine(3, 0), countLine(0, 2), countLine(0, 0)]);
check("the group heads", GROUP_HEAD.pending(2) === "Waiting for approval (2)" && GROUP_HEAD.changes(1) === "Sent back for changes (1)");

// ── Which post is open ─────────────────────────────────────────────────────────────────────────────────────────
const P = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];
const C = [{ id: "c1" }];
check("the address names a waiting post", pickOpen(P, C, "p2")?.id === "p2");
check("…or a sent-back one", pickOpen(P, C, "c1")?.id === "c1");
check("a post no longer held: the first waiting", pickOpen(P, C, "gone")?.id === "p1");
check("nothing named: the first waiting", pickOpen(P, C, undefined)?.id === "p1" && pickOpen(P, C, "")?.id === "p1");
check("none waiting: the first sent back", pickOpen([], C, null)?.id === "c1");
check("nothing held: nothing open", pickOpen([], [], "p1") === null);
check("decided: the next one below", nextAfter(P, "p1") === "p2" && nextAfter(P, "p2") === "p3");
check("decided at the foot: the one above", nextAfter(P, "p3") === "p2");
check("the last one: none", nextAfter([{ id: "p1" }], "p1") === null);
check("decided elsewhere meanwhile: the first waiting", nextAfter(P, "zz") === "p1" && nextAfter([], "zz") === null);

// ── The address and `back` ─────────────────────────────────────────────────────────────────────────────────────
check("the path", APPROVALS_PATH === "/social/approvals");
check("the address with a post open", approvalsHref("cabc123") === "/social/approvals?open=cabc123" && approvalsHref(null) === "/social/approvals" && approvalsHref("") === "/social/approvals");
check("an id is escaped", approvalsHref("a&b") === "/social/approvals?open=a%26b");
check("back to the screen with the sentence", approvalsReturn("/social/approvals?open=c1", "ok", "Approved.") === "/social/approvals?open=c1&ok=Approved.", approvalsReturn("/social/approvals?open=c1", "ok", "Approved."));
check("the bare path is fine", approvalsReturn("/social/approvals", "err", "No.") === "/social/approvals?err=No.");
check("an older sentence is dropped", approvalsReturn("/social/approvals?open=c1&ok=Old&err=Older", "err", "New") === "/social/approvals?open=c1&err=New", approvalsReturn("/social/approvals?open=c1&ok=Old&err=Older", "err", "New"));
check("an older error goes when the news is good", approvalsReturn("/social/approvals?open=c1&err=Old", "ok", "New") === "/social/approvals?open=c1&ok=New", approvalsReturn("/social/approvals?open=c1&err=Old", "ok", "New"));
check("a long sentence is cut at 300", (new URL(`http://x${approvalsReturn(APPROVALS_PATH, "ok", "z".repeat(400))}`).searchParams.get("ok") ?? "").length === 300);
// Only the path itself or the path with a query: a spelling the browser would tidy into it is still refused.
for (const bad of ["/social/queue", "/social/approvalsx", "/social/approvals/../queue", "/social/./approvals?open=c1", "/social/approvals#top","https://evil.test/social/approvals", "//evil.test/social/approvals", "/Social/approvals", "", null, 7, undefined]) {
  check(`refused back: ${JSON.stringify(bad)}`, approvalsReturn(bad, "ok", "x") === null, approvalsReturn(bad, "ok", "x"));
}

// The editor and Duplicate come back to Approvals with the post open (lib/social/list-back.ts, 2026-12-08).
check("the editor may come back to Approvals with its post open", safeListBack(approvalsHref("cmabc123def456ghi789jkl")) === "/social/approvals?open=cmabc123def456ghi789jkl");
check("…and its back link says Approvals", listBackLabel(approvalsHref("cmabc123def456ghi789jkl")) === "Approvals");
check("…but not to a look-alike", safeListBack("/social/approvalsx") === null && safeListBack("/social/approvals/x") === null);

// ── The open post's buttons and menu, against the card they replace ────────────────────────────────────────────
// The PostCard (components/SocialPostCard.tsx, before 2026-12-08) on a held post, not read-only, every condition as
// written there; plus the page's "Ask a client to approve" card (admins; posts with approval "pending").
function oldCard(p: { approval: string; status: string }, admin: boolean, approvalOn: boolean, canQueue: boolean): Set<string> {
  const out = new Set<string>();
  const held = p.approval === "pending" || p.approval === "changes";
  const unsent = (p.status === "draft" || p.status === "scheduled") && !held;
  if (p.approval === "pending" && admin) { out.add("approve"); out.add("time"); out.add("changes"); }
  if (approvalOn && !admin && (p.approval as string | null) === null && (p.status === "draft" || p.status === "scheduled")) out.add("submit");
  if (unsent && canQueue && !(approvalOn && !admin && (p.approval as string | null) === null)) out.add("queue");
  if (unsent && !(approvalOn && !admin)) out.add("postNow");
  if (p.status === "failed" || p.status === "partial") out.add("retry");
  if (p.status === "scheduled") out.add("cancel");
  if (p.status === "draft" || p.status === "scheduled") out.add("edit");
  out.add("duplicate");
  if (!(p.status === "draft" || p.status === "scheduled")) out.add("open");
  if (DELETABLE_POST_STATUSES.includes(p.status)) out.add("delete");
  if (admin && p.approval === "pending") out.add("client");
  return out;
}
// Every path that holds a post writes status "draft" (review.ts, social.ts on edit, the composer through
// approval-for-create, autogen, rss, caption studio, the assistant, social-image, slots), so a held post is a draft.
let same = 0;
let combos = 0;
for (const approval of ["pending", "changes"]) {
  for (const admin of [true, false]) {
    for (const approvalOn of [true, false]) {
      for (const canQueue of [true, false]) {
        combos++;
        const want = [...oldCard({ approval, status: "draft" }, admin, approvalOn, canQueue)].sort().join(",");
        const { buttons, menu } = openActions({ approval, status: "draft" }, admin);
        const got = [...buttons, ...menu].sort().join(",");
        if (want === got) same++;
        else check(`same functions: ${approval}, admin ${admin}, workflow ${approvalOn}, slots ${canQueue}`, false, { want, got });
      }
    }
  }
}
check(`the open post offers what the card offered, in all ${combos} combinations`, same === combos && combos === 16, same);
check("an admin on a waiting post: the four decisions, in order", openActions({ approval: "pending", status: "draft" }, true).buttons.join(",") === "approve,time,changes,client");
check("an editor decides nothing", openActions({ approval: "pending", status: "draft" }, false).buttons.length === 0);
check("a post sent back: no decision, it is answered by editing", openActions({ approval: "changes", status: "draft" }, true).buttons.length === 0 && openActions({ approval: "changes", status: "draft" }, true).menu[0] === "edit");
check("the menu's order: edit, duplicate, delete", openActions({ approval: "pending", status: "draft" }, true).menu.join(",") === "edit,duplicate,delete");
check("a status the card could not delete is not deleted", !openActions({ approval: "pending", status: "posted" }, true).menu.includes("delete") && !openActions({ approval: "pending", status: "posted" }, true).menu.includes("edit"));
check("every menu entry has its words", (["edit", "duplicate", "delete"] as const).every((k) => HELD_MENU_TEXT[k].label && HELD_MENU_TEXT[k].hint));
check("Edit says it resubmits", HELD_MENU_TEXT.edit.label === "Edit and resubmit" && /approval again/.test(HELD_MENU_TEXT.edit.hint));

// ── Ticks ──────────────────────────────────────────────────────────────────────────────────────────────────────
check("an admin ticks waiting posts when more than one waits", canTick({ approval: "pending" }, true, 2));
check("one waiting: no tick (its own buttons do it)", !canTick({ approval: "pending" }, true, 1));
check("an editor never ticks", !canTick({ approval: "pending" }, false, 5));
check("a sent-back post is never ticked", !canTick({ approval: "changes" }, true, 5));

// ── Client links ───────────────────────────────────────────────────────────────────────────────────────────────
const live = linkLine({ label: "Sam at Acme", expiresAt: at("2026-12-15T17:00:00Z"), revokedAt: null, views: 1 }, now, fmt);
check("a live link", live.live && live.line === "For Sam at Acme · open until 12-15 17:00 · opened 1 time", live);
const unnamed = linkLine({ label: null, expiresAt: at("2026-12-15T17:00:00Z"), revokedAt: null, views: 0 }, now, fmt);
check("no name, never opened", unnamed.line === "For a client · open until 12-15 17:00 · opened 0 times", unnamed);
const answered = linkLine({ label: "Sam", expiresAt: at("2026-12-15T17:00:00Z"), revokedAt: at("2026-12-08T10:00:00Z"), views: 3 }, now, fmt);
check("answered or turned off", !answered.live && answered.line === "For Sam · answered or turned off · opened 3 times", answered);
const expired = linkLine({ label: "Sam", expiresAt: at("2026-12-08T16:59:00Z"), revokedAt: null, views: 2 }, now, fmt);
check("expired", !expired.live && expired.line === "For Sam · expired · opened 2 times", expired);

// ── What a client is shown ─────────────────────────────────────────────────────────────────────────────────────
const vid = (k: string) => k.startsWith("v");
const fc = (value: string) => ({ label: "First comment", value });
const leg = (name: string, over: Partial<ClientLeg> = {}): ClientLeg => ({ name, text: null, files: [], extras: [], ...over });
const shown = (files: string[], ...l: ClientLeg[]) => clientVersions({ text: "Main", files, extras: [fc("Post comment")] }, l, vid);
const one = shown(["p1", "v1"], leg("X"), leg("LinkedIn"));
check("every account sends the same: one version, its picture and its video", one.versions.length === 1 && one.versions[0].names.join() === "X,LinkedIn" && one.versions[0].text === "Main" && JSON.stringify(one.files) === JSON.stringify([{ key: "p1", video: false }, { key: "v1", video: true }]), one);
const text2 = shown(["p1"], leg("X"), leg("Instagram", { text: "Its own words" }), leg("LinkedIn"));
check("a network's own text is a version of its own", text2.versions.map((v) => `${v.names.join("+")}:${v.text}`).join("|") === "X+LinkedIn:Main|Instagram:Its own words", text2);
check("the picture both send is one file", text2.files.length === 1 && text2.versions.every((v) => v.files.join() === "0"), text2);
const allOwn = shown([], leg("X", { text: "One" }), leg("Instagram", { text: "Two" }));
check("a main text no account sends isn't shown", !allOwn.versions.some((v) => v.text === "Main"), allOwn);
check("own text that only repeats the post's is no version", shown([], leg("X"), leg("Instagram", { text: "Main " })).versions.length === 1);
const file2 = shown(["v1"], leg("Facebook"), leg("Instagram", { files: ["v2", "p2"] }));
check("a network's own files are a version too", file2.versions.length === 2 && file2.versions[1].files.join() === "1,2" && file2.files.map((f) => f.key).join() === "v1,v2,p2", file2);
check("the post's own file that every account replaced isn't shown", shown(["v1"], leg("X", { files: ["p1"] })).files.map((f) => f.key).join() === "p1");
const said = shown([], leg("X"), leg("Facebook", { extras: [fc("Hi")] }), leg("LinkedIn", { extras: [fc("Hi")] }));
check("a first comment only some take says whose, in one version", said.versions.length === 1 && JSON.stringify(said.versions[0].extras) === JSON.stringify([{ ...fc("Hi"), only: ["Facebook", "LinkedIn"] }]), said);
check("one they all take names nobody", shown([], leg("Facebook", { extras: [fc("Hi")] })).versions[0].extras[0].only === null);
check("two different comments are both shown", shown([], leg("Facebook", { extras: [fc("A")] }), leg("LinkedIn", { extras: [fc("B")] })).versions[0].extras.map((e) => `${e.value}@${e.only}`).join() === "A@Facebook,B@LinkedIn");
const none = shown(["v1"]);
check("no account chosen yet: the post as written, with its first comment", none.versions.length === 1 && none.versions[0].names.length === 0 && none.versions[0].text === "Main" && none.versions[0].extras[0].value === "Post comment" && none.files.length === 1, none);
check("no picture is left out", shown(["p1", "p2", "p3", "p4", "p5", "v1"], leg("X")).files.length === 6);

check("a link ending exactly now has expired", !linkLine({ label: null, expiresAt: now, revokedAt: null, views: 0 }, now, fmt).live);

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
