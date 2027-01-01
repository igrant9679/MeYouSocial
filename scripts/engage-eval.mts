// Engage as one screen (2026-12-08, the owner's "Build Engage" after the mock-up).
//
//   npx tsx scripts/engage-eval.mts        (npm run eval:engage)
//
// Pure functions from src/lib/social/engage-view.ts: the address read back and written (the old ?dm= / ?post= links
// still open their thread; one item open at a time), the only `back` an Engage action accepts, the ONE list of
// messages, commented posts and reviews (newest first), its chips, network and "Assigned to me", the honest notes under
// it (a network that exposes nothing is never an empty one), and the open item's controls against the old page's —
// a redesign moves functions; it adds and removes none. Exit 1 on any failure.

// ENGAGE_VIEW_MODULE points the checks at another copy (a mutation test); nothing else sets it.
const V: typeof import("../src/lib/social/engage-view") = await import(process.env.ENGAGE_VIEW_MODULE ?? "../src/lib/social/engage-view");
const { answerFor, comesBack, overAfter, readKept } = await import("../src/lib/social/reply-keep");
const {
  ENGAGE_PATH, NO_STATE, readState, engageHref, freshHref, engageReturn, STATE_KIND, buildRows, visibleRows, chipCounts,
  CHIP_LABEL, KIND_LABEL, isOpen, openRef, netOptions, coverage, listsToRead, listNotes, readLine, waitingLine, unseenLine, eventVerb,
  reviewLine, shortWhen, replyMode, canAssign, wholeOrCut, stateButtons, deleteMode, commentState,
} = V;
const { stillStands } = await import("../src/lib/social/item-state");
type EngageState = import("../src/lib/social/engage-view").EngageState;
type Sources = import("../src/lib/social/engage-view").Sources;
type NetInfo = import("../src/lib/social/engage-view").NetInfo;

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
/** The address a link writes, read back the way the page reads it. */
const reread = (href: string) => readState(Object.fromEntries(new URL(href, "http://x").searchParams));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ── The address ────────────────────────────────────────────────────────────────────────────────────────────────
check("an empty address is the plain view", same(readState({}), NO_STATE) && same(NO_STATE, { show: "all", net: null, mine: false, open: null }));
check("each chip reads back", ["all", "dm", "comment", "review"].every((s) => readState({ show: s }).show === s));
check("an unknown chip is All", readState({ show: "spam" }).show === "all" && readState({ show: "" }).show === "all");
check("a network is a lower-case slug", readState({ net: "Facebook" }).net === "facebook" && readState({ net: " instagram " }).net === "instagram");
check("anything else is no network", [ "../admin", "face book", "x".repeat(40), "1abc", "" ].every((n) => readState({ net: n }).net === null));
check("Assigned to me is mine=1 only", readState({ mine: "1" }).mine && !readState({ mine: "true" }).mine && !readState({}).mine);
check("an old message link opens its thread", same(readState({ dm: "c1", acct: "a1" }).open, { kind: "dm", id: "c1", acct: "a1" }));
check("an old post link opens its comments", same(readState({ post: "p1", acct: "a1" }).open, { kind: "post", id: "p1", acct: "a1" }));
check("a review opens by its id alone", same(readState({ review: "r1" }).open, { kind: "review", id: "r1" }));
check("a thread without its account opens nothing (Zernio refuses without it)", readState({ dm: "c1" }).open === null && readState({ post: "p1", acct: " " }).open === null);
check("one item at a time: the message, then the post, then the review",
  readState({ dm: "c", post: "p", review: "r", acct: "a" }).open?.kind === "dm"
  && readState({ post: "p", review: "r", acct: "a" }).open?.kind === "post"
  && readState({ dm: "c", review: "r" }).open?.kind === "review");
check("a repeated parameter takes the first", readState({ show: ["dm", "review"], dm: ["c1", "c2"], acct: ["a1", "a2"] }).show === "dm" && same(readState({ dm: ["c1", "c2"], acct: ["a1", "a2"] }).open, { kind: "dm", id: "c1", acct: "a1" }));
check("ids are trimmed, and a runaway one is refused", readState({ review: " r1 " }).open?.id === "r1" && readState({ review: "r".repeat(301) }).open === null && readState({ review: "r".repeat(300) }).open !== null);

check("the plain view's address is the page", engageHref(NO_STATE) === ENGAGE_PATH && ENGAGE_PATH === "/social/engage");
const full: EngageState = { show: "comment", net: "facebook", mine: true, open: { kind: "post", id: "p 1&x", acct: "a/1" } };
check("the address in one order: chip, network, mine, the open item",
  engageHref(full) === "/social/engage?show=comment&net=facebook&mine=1&post=p+1%26x&acct=a%2F1", engageHref(full));
check("every view reads back as written", [full, NO_STATE, { ...NO_STATE, open: { kind: "review", id: "r#1" } }, { ...NO_STATE, show: "dm", open: { kind: "dm", id: "t_9?", acct: "acc" } }]
  .every((s) => same(reread(engageHref(s as EngageState)), s)));
check("a link changes one part", engageHref(full, { show: "all" }) === "/social/engage?net=facebook&mine=1&post=p+1%26x&acct=a%2F1"
  && engageHref(full, { open: null }) === "/social/engage?show=comment&net=facebook&mine=1"
  && engageHref(full, { mine: false, net: null }) === "/social/engage?show=comment&post=p+1%26x&acct=a%2F1");
check("a review leaves no account behind", engageHref({ ...NO_STATE, open: { kind: "review", id: "r1" } }) === "/social/engage?review=r1");
check("Refresh now reads the same view again", freshHref(NO_STATE) === "/social/engage?fresh=1" && freshHref({ ...NO_STATE, net: "instagram" }) === "/social/engage?net=instagram&fresh=1");

// ── The only way back ──────────────────────────────────────────────────────────────────────────────────────────
check("back to the plain page", engageReturn("/social/engage", "ok", "Sent.") === "/social/engage?ok=Sent.");
check("back to the view, the thread still open", engageReturn("/social/engage?dm=c1&acct=a1&net=facebook", "ok", "Sent on facebook.") === "/social/engage?dm=c1&acct=a1&net=facebook&ok=Sent+on+facebook.");
check("an old answer and a refresh are left behind", engageReturn("/social/engage?ok=old&err=older&fresh=1&review=r1", "err", "No.") === "/social/engage?review=r1&err=No.");
check("anywhere else is refused", ["/social/engagex", "/social/engage/../admin", "//evil.example/social/engage", "https://evil.example/social/engage", "/social/approvals", "social/engage", "", " /social/engage"]
  .every((b) => engageReturn(b, "ok", "x") === null));
check("⚠ refused, the next try still answers the same comment; sent, it is over", engageReturn("/social/engage?post=p1&acct=a1&to=c1", "err", "No.") === "/social/engage?post=p1&acct=a1&to=c1&err=No." && engageReturn("/social/engage?post=p1&acct=a1&to=c1", "ok", "Sent.") === "/social/engage?post=p1&acct=a1&ok=Sent.");
const kept = (o: object) => readKept(JSON.stringify(o));
check("⚠ a refused reply comes back into the box", comesBack(kept({ text: "Hi", sent: true }), "err")?.text === "Hi");
check("⚠ one that went out never does", comesBack(kept({ text: "Hi", sent: true }), "ok") === null);
check("words not sent stand through another button's answer", comesBack(kept({ text: "Hi" }), "ok")?.text === "Hi" && comesBack(kept({ text: "Hi" }), null)?.unsure === false);
check("pressed, and the page never said: they come back with a warning", comesBack(kept({ text: "Hi", sent: true }), null)?.unsure === true);
check("⚠ submitted for approval: its words are over with the ok, under the name the box had then", overAfter({ how: "ok", box: "p1::no-pending" }) === "mys:reply:p1::no-pending" && overAfter({ how: "err", box: "p1::no-pending" }) === null && overAfter(null) === null);
check("⚠ another button's ok says nothing of words on their way: they come back with a warning", overAfter({ how: "ok", box: null }) === null && comesBack(kept({ text: "Hi", sent: true }), answerFor({ how: "ok", box: null }, "t1"))?.unsure === true && comesBack(kept({ text: "Hi", sent: true }), answerFor({ how: "ok", box: "t2" }, "t1"))?.text === "Hi" && comesBack(kept({ text: "Hi", sent: true }), answerFor({ how: "ok", box: "t1" }, "t1")) === null);
check("the answer names its box, and the next one doesn't carry it on", engageReturn("/social/engage?dm=t1&acct=a&re=old", "ok", "Sent.", "a:t1") === "/social/engage?dm=t1&acct=a&ok=Sent.&re=a%3At1" && engageReturn("/social/engage?re=old", "ok", "Marked.") === "/social/engage?ok=Marked.");
{
  // Two presses in a row: the first one's answer takes both forms off the page (lib/press-pending.ts).
  class Form { method = "post"; isConnected = true; getAttribute() { return ""; } }
  const on: Record<string, (e: { target: unknown }) => void> = {};
  Object.assign(globalThis, { HTMLFormElement: Form, document: { addEventListener: (k: string, f: (e: { target: unknown }) => void) => { on[k] = f; }, removeEventListener: () => {} } });
  const { pressWaiting, watchPresses } = await import("../src/lib/press-pending");
  watchPresses();
  const [a, b] = [new Form(), new Form()];
  on.submit({ target: a });
  a.isConnected = false;
  check("one press answered: nothing waits", !pressWaiting());
  a.isConnected = true; on.submit({ target: a }); on.submit({ target: b });
  a.isConnected = b.isConnected = false;
  check("⚠ a second press still running is waited for, though its form is gone", pressWaiting() && !pressWaiting(Date.now() + 21_000));
}
check("nothing kept, or something else there: an empty box", [null, "", "{", "null", "[]", '{"text":5}', '{"text":""}'].every((r) => comesBack(readKept(r), null) === null));
check("only a string", engageReturn(null, "ok", "x") === null && engageReturn(undefined, "ok", "x") === null && engageReturn(42, "ok", "x") === null);
check("the answer is capped", (engageReturn("/social/engage", "err", "e".repeat(400)) ?? "").length === "/social/engage?err=".length + 300);
check("a fragment never rides along", engageReturn("/social/engage?review=r1#top", "ok", "x") === "/social/engage?review=r1&ok=x");

// ── The one list ───────────────────────────────────────────────────────────────────────────────────────────────
// Made-up rows: the real ones are other people's private messages and are never copied into a check.
const src: Sources = {
  conversations: [
    { id: "c1", accountId: "fb1", platform: "Facebook", participantName: "A reader", lastMessage: "Do you remediate PDFs?", updatedTime: "2026-12-08T14:12:00Z", unreadCount: 2 },
    { id: "c2", accountId: "ig1", platform: "instagram", participantName: null, lastMessage: null, updatedTime: "2026-12-07T09:00:00Z", unreadCount: -3 },
    { id: "c3", accountId: "ig1", platform: "instagram", participantName: "Old", lastMessage: "hi", updatedTime: null, unreadCount: 0 },
  ],
  posts: [
    { id: "p1", accountId: "li1", platform: "linkedin", content: "Stop losing organic traffic to flat PDFs. Compare our expert Section 508 remediation services with tools.", createdTime: "2026-12-08T10:00:00Z", commentCount: 1, likeCount: 2 },
    { id: "p2", accountId: "fb1", platform: "facebook", content: "No one answered", createdTime: "2026-12-08T11:00:00Z", commentCount: 0, likeCount: 5 },
    { id: "p3", accountId: "fb1", platform: "facebook", content: "", createdTime: "2026-12-01T10:00:00Z", commentCount: 3, likeCount: 0 },
  ],
  reviews: [
    { id: "r1", accountId: "fb1", platform: "facebook", reviewerName: null, text: "  ", created: "2026-12-08T14:12:00Z", rating: null, hasReply: false },
    { id: "r2", accountId: "fb1", platform: "facebook", reviewerName: "Pat", text: "Great work", created: "2026-11-02T10:00:00Z", rating: 5, hasReply: true },
  ],
};
const states: Record<string, "read" | "aside"> = { "conversation:c2": "read", "comment:p3": "aside", "review:r2": "aside" };
const assigned: Record<string, string> = { "conversation:c1": "me", "comment:p1": "kira" };
const facts = {
  stateOf: (k: string, id: string) => states[`${k}:${id}`] ?? null,
  assigneeOf: (k: string, id: string) => assigned[`${k}:${id}`] ?? null,
  pendingPosts: new Set(["p1"]),
  draftedReviews: new Set(["r1"]),
};
const rows = buildRows(src, facts);
const fresh = (o: object | null) => buildRows(src, { ...facts, arrivedUnder: (id) => (id === "p3" || id === "p2" ? (o as never) : null) });
const news = fresh({ count: 2, at: "2026-12-08T18:00:00Z", who: "Lee", text: "Are you open on Sunday?" });
check("⚠ a new comment under an old post puts it on top, marked, with its words", news[0].kind === "comment" && news.slice(0, 2).every((r) => r.unread === 2 && r.last === "Lee: Are you open on Sunday?" && r.at === "2026-12-08T18:00:00Z"), news[0]);
check("…also where the kept list still counts none", news.some((r) => r.id === "p2") && !rows.some((r) => r.id === "p2"));
check("an arrival with no words, older than the post: counted, not moved", fresh({ count: 1, at: "2026-11-01T00:00:00Z", who: null, text: null }).find((r) => r.id === "p3")!.last === "3 comments" && fresh({ count: 1, at: "2026-11-01T00:00:00Z", who: null, text: null }).find((r) => r.id === "p3")!.at === "2026-12-01T10:00:00Z");
const wrote = (at: string, text: string | null) => buildRows(src, { ...facts, wroteIn: (id) => (id === "c2" ? { at, text } : null) });
check("⚠ a message that came after the list was read puts its row on top, with its own words", wrote("2026-12-09T18:00:00Z", "Still there?")[0].id === "c2" && wrote("2026-12-09T18:00:00Z", "Still there?")[0].last === "Still there?");
check("…one the list already has changes nothing, and one with no words keeps the old ones", wrote("2020-01-01T00:00:00Z", "Old").find((r) => r.id === "c2")!.last === "—" && wrote("2026-12-09T18:00:00Z", null)[0].last === "—");
const keys = rows.map((r) => `${r.kind}:${r.id}`).join();
check("one list, newest first; a tie by kind (message, comments, review); no date last", keys === "dm:c1,review:r1,comment:p1,dm:c2,comment:p3,review:r2,dm:c3", keys);
check("a post with no comment isn't a row", !rows.some((r) => r.id === "p2"));
const row = (id: string) => rows.find((r) => r.id === id)!;
check("a message row: who wrote and what", row("c1").who === "A reader" && row("c1").last === "Do you remediate PDFs?" && row("c1").unread === 2 && row("c1").acct === "fb1");
check("a message with no name or text says so", row("c2").who === "Unknown sender" && row("c2").last === "—");
const seen = buildRows({ ...src, conversations: [{ ...src.conversations[0], id: "c2", unreadCount: 4 }] }, facts).find((r) => r.id === "c2")!;
check("marked read: Zernio's own count no longer shows", seen.state === "read" && seen.unread === 0);
const t0 = new Date("2026-12-08T10:00:00Z"), later = new Date("2026-12-08T11:00:00Z"), before = new Date("2026-12-08T09:00:00Z");
check("a state stands while nothing newer arrived", stillStands(t0, null) && stillStands(t0, before) && stillStands(t0, t0) && stillStands(t0, null, { updatedTime: before.toISOString(), unreadCount: 3 }));
check("a newer arrival ends it", !stillStands(t0, later) && !stillStands(t0, null, { updatedTime: later.toISOString(), unreadCount: 1 }));
check("our own reply moves a thread without an unread message, and doesn't", stillStands(t0, null, { updatedTime: later.toISOString(), unreadCount: 0 }) && stillStands(t0, null, { updatedTime: null, unreadCount: 2 }));
check("an unread count is never negative", row("c2").unread === 0);
check("the network is the lower-case slug", row("c1").net === "facebook");
check("a commented post names its post, cut short", row("p1").who === "Comments on “Stop losing organic traffic to flat PDFs. Compare our expert Section…”" && row("p1").who.length - "Comments on “”".length <= 70, row("p1").who);
check("a post with no text still reads", row("p3").who === "Comments on “a post”");
check("comments and likes, counted in words", row("p1").last === "1 comment · 2 likes" && row("p3").last === "3 comments");
check("a review with no name or words says so", row("r1").who === "Anonymous" && row("r1").last === "(no written review)");
check("a review keeps its rating and reply; null stays null", row("r2").rating === 5 && row("r2").replied && row("r1").rating === null && !row("r1").replied);
check("states, owners, waiting replies and drafts land on their rows",
  row("c2").state === "read" && row("p3").state === "aside" && row("c1").assigneeId === "me" && row("p1").assigneeId === "kira"
  && row("p1").pending && !row("p3").pending && row("r1").drafted && !row("r2").drafted && row("r1").assigneeId === null);
check("a state is looked up under the kind the database uses", STATE_KIND.dm === "conversation" && STATE_KIND.comment === "comment" && STATE_KIND.review === "review");
check("a dateless row and an unreadable date both go last", buildRows({ conversations: [
  { id: "z", accountId: "a", platform: "facebook", participantName: "z", lastMessage: "", updatedTime: "not a date", unreadCount: 0 },
  { id: "y", accountId: "a", platform: "facebook", participantName: "y", lastMessage: "", updatedTime: "2026-01-01T00:00:00Z", unreadCount: 0 },
], posts: [], reviews: [] }, facts).map((r) => r.id).join() === "y,z");

const S = (p: Partial<EngageState> = {}): EngageState => ({ ...NO_STATE, ...p });
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).join();
const all = visibleRows(rows, S(), "me");
check("the list leaves set-aside rows out; they fold at its foot", ids(all.shown) === "c1,r1,p1,c2,c3" && ids(all.aside) === "p3,r2");
check("a chip shows one kind", ids(visibleRows(rows, S({ show: "dm" }), "me").shown) === "c1,c2,c3" && ids(visibleRows(rows, S({ show: "review" }), "me").shown) === "r1" && ids(visibleRows(rows, S({ show: "comment" }), "me").aside) === "p3");
check("the network applies to every kind, set aside too", ids(visibleRows(rows, S({ net: "facebook" }), "me").shown) === "c1,r1" && ids(visibleRows(rows, S({ net: "facebook" }), "me").aside) === "p3,r2" && ids(visibleRows(rows, S({ net: "linkedin" }), "me").shown) === "p1");
check("Assigned to me keeps this person's threads only (a review is no one's)", ids(visibleRows(rows, S({ mine: true }), "me").shown) === "c1" && ids(visibleRows(rows, S({ mine: true }), "kira").shown) === "p1");
check("set-aside rows ignore Assigned to me", ids(visibleRows(rows, S({ mine: true }), "me").aside) === "p3,r2");
check("chips count what is still asking, with the network and mine applied, never the chip",
  same(chipCounts(rows, S(), "me"), { all: 5, dm: 3, comment: 1, review: 1 })
  && same(chipCounts(rows, S({ show: "review" }), "me"), { all: 5, dm: 3, comment: 1, review: 1 })
  && same(chipCounts(rows, S({ net: "instagram" }), "me"), { all: 2, dm: 2, comment: 0, review: 0 })
  && same(chipCounts(rows, S({ mine: true }), "me"), { all: 1, dm: 1, comment: 0, review: 0 }));
check("the chips' words", CHIP_LABEL.all === "All" && CHIP_LABEL.dm === "Messages" && CHIP_LABEL.comment === "Comments on posts" && CHIP_LABEL.review === "Reviews"
  && KIND_LABEL.dm === "Message" && KIND_LABEL.comment === "Comments" && KIND_LABEL.review === "Review");

check("the open row is the one the address names", isOpen(row("c1"), { kind: "dm", id: "c1", acct: "fb1" }) && isOpen(row("p1"), { kind: "post", id: "p1", acct: "li1" }) && isOpen(row("r1"), { kind: "review", id: "r1" }));
check("not on another kind, another account or nothing open", !isOpen(row("c1"), { kind: "post", id: "c1", acct: "fb1" }) && !isOpen(row("c1"), { kind: "dm", id: "c1", acct: "ig1" }) && !isOpen(row("p1"), { kind: "dm", id: "p1", acct: "li1" }) && !isOpen(row("r1"), { kind: "dm", id: "r1", acct: "fb1" }) && !isOpen(row("c1"), null) && !isOpen(row("c1"), { kind: "review", id: "c1" }));
check("a row's link opens that row, the view kept", rows.every((r) => {
  const back = reread(engageHref(S({ show: "all", net: "facebook", mine: true }), { open: openRef(r) }));
  return isOpen(r, back.open) && back.net === "facebook" && back.mine;
}));

// ── Networks ───────────────────────────────────────────────────────────────────────────────────────────────────
const nets: NetInfo[] = [
  { slug: "twitter", label: "X (Twitter)", dms: false, comments: false, note: "no inbox at all" },
  { slug: "linkedin", label: "LinkedIn", dms: false, comments: true, note: "comments only — it exposes no direct messages through Zernio" },
  { slug: "instagram", label: "Instagram", dms: true, comments: true },
  { slug: "facebook", label: "Facebook", dms: true, comments: true },
  { slug: "pinterest", label: "Pinterest", dms: false, comments: false, note: "no inbox through Zernio" },
];
const opts = netOptions(nets, null);
check("the picker: All, then the readable networks first", opts.map((o) => o.value).join() === ",facebook,instagram,linkedin,pinterest,twitter", opts);
check("readable before alphabetical: both, then one, then none", netOptions([
  { slug: "aaa", label: "Aaa", dms: false, comments: false },
  { slug: "mmm", label: "Mmm", dms: false, comments: true },
  { slug: "zzz", label: "Zzz", dms: true, comments: true },
], null).map((o) => o.value).join() === ",zzz,mmm,aaa");
check("each says what it lacks, none disabled", opts.map((o) => o.label).join("|") === "All networks|Facebook|Instagram|LinkedIn (comments only)|Pinterest (no inbox)|X (Twitter) (no inbox)");
check("a messages-only network says so", netOptions([{ slug: "zz", label: "Zed", dms: true, comments: false }], null)[1].label === "Zed (messages only)");
check("a network in the address that isn't connected stays in the picker", netOptions(nets, "tiktok").at(-1)?.value === "tiktok" && netOptions(nets, "tiktok").at(-1)?.label === "tiktok (not connected)" && netOptions(nets, "facebook").length === 6);
check("What each network exposes names each limited network", coverage(nets, null).map((c) => c.label).join() === "X (Twitter),LinkedIn,Pinterest" && coverage(nets, null)[1].note.startsWith("comments only"));
check("with a network picked, only that one", coverage(nets, "linkedin").length === 1 && coverage(nets, "facebook").length === 0);

// ── The notes under the list ───────────────────────────────────────────────────────────────────────────────────
const base = { show: "all" as const, net: null, mine: false, nets, conversations: 3, withComments: 1, quiet: 0, shown: 4, aside: 0 };
check("nothing to say when every list has something", same(listNotes(base), { notes: [], empty: null }));
const noDm = listNotes({ ...base, conversations: 0 });
check("no message: which networks are silent, which can't be read", noDm.notes.length === 1 && noDm.notes[0].tone === "plain"
  && noDm.notes[0].text === "No direct messages yet on Instagram, Facebook. X (Twitter), LinkedIn can’t be read at all, so they aren’t counted here.", noDm.notes);
const xOnly = listNotes({ ...base, net: "twitter", conversations: 0, withComments: 0, shown: 0 });
check("a network that exposes nothing is unavailable, not empty", xOnly.notes.map((n) => n.tone).join() === "warn,warn"
  && xOnly.notes[0].text === "Not available, rather than empty. X (Twitter) exposes no direct messages through Zernio, so there is nothing to show — this is not a report that nobody wrote."
  && xOnly.notes[1].text.includes("X (Twitter) exposes no comments through Zernio") && xOnly.empty === null, xOnly);
check("two such networks: expose", listNotes({ ...base, nets: nets.filter((n) => !n.dms), conversations: 0 }).notes[0].text.includes("X (Twitter), LinkedIn expose no direct messages"));
check("no connected account at all is said plainly", listNotes({ ...base, nets: [], conversations: 0, withComments: 0, shown: 0 }).notes.every((n) => n.tone === "warn" && n.text.includes("No connected account exposes")));
check("only DM networks count for messages when none is picked", !listNotes({ ...base, conversations: 0 }).notes[0].text.includes("Pinterest"));
check("comments: every connected network counts", listNotes({ ...base, withComments: 0 }).notes[0].text === "No comments yet on LinkedIn, Instagram, Facebook. X (Twitter), Pinterest can’t be read at all, so they aren’t counted here.");
check("one network that can't be read: it isn't", listNotes({ ...base, nets: [nets[2], nets[0]], conversations: 0 }).notes[0].text.endsWith("X (Twitter) can’t be read at all, so it isn’t counted here."));
check("posts with no comment are counted", listNotes({ ...base, quiet: 4 }).notes.at(-1)?.text === "4 more published posts have no comments yet." && listNotes({ ...base, quiet: 1 }).notes.at(-1)?.text === "1 more published post has no comments yet.");
check("…and with no comment anywhere, said once", listNotes({ ...base, withComments: 0, quiet: 2 }).notes.at(-1)?.text === "2 published posts checked — none has a comment on it yet." && listNotes({ ...base, withComments: 0, quiet: 1 }).notes.at(-1)?.text === "1 published post checked — none has a comment on it yet.");
check("the quiet count explains nothing by itself", listNotes({ ...base, quiet: 3, shown: 0 }).empty === "Nothing here with these filters.");
check("a chip keeps only its own notes", listNotes({ ...base, show: "dm", conversations: 0, withComments: 0, quiet: 2 }).notes.length === 1 && listNotes({ ...base, show: "comment", conversations: 0, withComments: 0 }).notes.length === 1 && listNotes({ ...base, show: "review", conversations: 0, withComments: 0, quiet: 2 }).notes.length === 0);
check("an empty list: mine, set aside, or the filters", listNotes({ ...base, shown: 0, mine: true }).empty === "Nothing here is assigned to you."
  && listNotes({ ...base, shown: 0, aside: 2 }).empty === "Everything here has been set aside."
  && listNotes({ ...base, shown: 0 }).empty === "Nothing here with these filters."
  && listNotes({ ...base, show: "review", shown: 0, conversations: 0 }).empty === "Nothing here with these filters.");
check("a note that says why stands alone", listNotes({ ...base, conversations: 0, shown: 0 }).empty === null);
check("mine wins over a note", listNotes({ ...base, conversations: 0, shown: 0, mine: true }).empty === "Nothing here is assigned to you.");

// ── Lines ──────────────────────────────────────────────────────────────────────────────────────────────────────
const NOW = Date.parse("2026-12-08T15:00:00Z");
check("when the lists were read", readLine(null, false, NOW) === "Lists not read from Zernio yet." && readLine(NOW - 20_000, false, NOW) === "Lists read from Zernio just now."
  && readLine(NOW - 3 * 60_000, false, NOW) === "Lists read from Zernio 3 min ago." && readLine(NOW - 59 * 60_000, false, NOW) === "Lists read from Zernio 59 min ago."
  && readLine(NOW - 60 * 60_000, false, NOW) === "Lists read from Zernio 1 h ago." && readLine(NOW - 50 * 3600_000, false, NOW) === "Lists read from Zernio 2 days ago.");
check("…and that they are being read again", readLine(NOW, true, NOW) === "Lists read from Zernio just now — reading them again now; reload in a moment for the newest.");
check("replies waiting, counted", waitingLine(1) === "1 reply is waiting for your approval." && waitingLine(3) === "3 replies are waiting for your approval.");
check("not seen yet, counted", unseenLine(12) === "12 not marked seen yet");
check("what arrived, in words", eventVerb("comment") === "commented" && eventVerb("review") === "left a review" && eventVerb("conversation") === "started a conversation" && eventVerb("message") === "sent a message" && eventVerb("") === "sent a message");
check("reviews: unanswered, then drafted", reviewLine(rows) === "1 unanswered · 1 drafted" && reviewLine(rows.filter((r) => r.id !== "r1")) === "0 unanswered" && reviewLine([]) === "0 unanswered");

const now = new Date("2026-12-08T15:00:00Z");
const NY = "America/New_York";
check("today is a time", shortWhen("2026-12-08T14:12:00Z", now, "UTC") === "14:12" && shortWhen("2026-12-08T14:12:00Z", now, NY) === "09:12");
check("yesterday, then the weekday", shortWhen("2026-12-07T10:00:00Z", now, "UTC") === "Yesterday" && shortWhen("2026-12-03T10:00:00Z", now, "UTC") === "Thu" && shortWhen("2026-12-02T10:00:00Z", now, "UTC") === "Wed" && shortWhen("2026-12-01T10:00:00Z", now, "UTC") === "01 Dec");
check("this year without it, another year with it", shortWhen("2026-01-05T10:00:00Z", now, "UTC") === "05 Jan" && shortWhen("2025-12-30T10:00:00Z", now, "UTC") === "30 Dec 25");
check("the posting time zone decides the day", shortWhen("2026-12-08T03:00:00Z", now, NY) === "Yesterday" && shortWhen("2026-12-08T03:00:00Z", now, "UTC") === "03:00");
check("no date or a bad one is a dash", shortWhen(null, now, "UTC") === "—" && shortWhen("soon", now, "UTC") === "—");

// ── What each network is asked for ─────────────────────────────────────────────────────────────────────────────
check("every network at once: both lists are read", same(listsToRead(null), { conversations: true, posts: true }));
for (const dms of [false, true]) for (const comments of [false, true]) {
  const read = listsToRead({ dms, comments });
  check(`a network with ${dms ? "" : "no "}messages and ${comments ? "" : "no "}comments is asked only for what it has`, read.conversations === dms && read.posts === comments, read);
  const said = listNotes({ show: "all", net: "n", mine: false, nets: [{ slug: "n", label: "N", dms, comments }], conversations: 0, withComments: 0, quiet: 0, shown: 0, aside: 0 }).notes.map((n) => n.text);
  check("…and what it isn't asked for is said to be unavailable, never empty",
    said.some((t) => t.includes("no direct messages through Zernio")) === !read.conversations && said.some((t) => t.includes("no comments through Zernio")) === !read.posts, said);
}

// ── The open item's controls, against the old page ─────────────────────────────────────────────────────────────
// The old page's conditions, as its JSX read: a DM's box always sent; a review showed its reply, else (commentsLocked)
// a draft-only box, else Send + Save draft; a post's comments showed an admin the waiting reply to approve, else
// (commentsLocked) Submit for approval, else a comment box. commentsLocked = !isAdmin && require_approval.
function oldPage(kind: "dm" | "comment" | "review", isAdmin: boolean, requireApproval: boolean, pending: boolean, replied: boolean) {
  const commentsLocked = !isAdmin && requireApproval;
  if (kind === "dm") return "send";
  if (kind === "review") return replied ? "replied" : commentsLocked ? "draft-only" : "send-or-draft";
  if (pending && isAdmin) return "approve";
  if (commentsLocked) return "submit";
  return "send";
}
let combos = 0;
for (const kind of ["dm", "comment", "review"] as const) for (const admin of [false, true]) for (const requireApproval of [false, true]) for (const pending of [false, true]) for (const replied of [false, true]) {
  combos++;
  const got = replyMode({ kind, admin, requireApproval, pending, replied });
  check(`reply box: ${kind}, ${admin ? "admin" : "editor"}, approval ${requireApproval ? "on" : "off"}${pending ? ", a reply waiting" : ""}${replied ? ", replied" : ""}`, got === oldPage(kind, admin, requireApproval, pending, replied), got);
}
check("every combination checked", combos === 48);
check("an editor's waiting reply, approval since turned off: a plain comment box, as before", replyMode({ kind: "comment", admin: false, requireApproval: false, pending: true, replied: false }) === "send");
check("a thread can be given to someone; a review can't", canAssign("dm") && canAssign("comment") && !canAssign("review"));
check("Mark read and Set aside: on every thread and an unanswered review", stateButtons("dm", false).shown && stateButtons("comment", false).shown && stateButtons("review", false).shown && stateButtons("dm", true).shown);
check("…not on a review that has its reply", !stateButtons("review", true).shown);
check("a review's Set aside takes a reason; a thread's doesn't", stateButtons("review", false).reason && !stateButtons("dm", false).reason && !stateButtons("comment", false).reason);
check("delete: only where the network allows, and only an admin", deleteMode({ canDelete: true, admin: true }) === "delete" && deleteMode({ canDelete: true, admin: false }) === "admin-removes"
  && deleteMode({ canDelete: false, admin: true }) === null && deleteMode({ canDelete: false, admin: false }) === null);
check("a comment's own buttons are on other people's comments only", commentState(false) && !commentState(true));

const start = "Every award has conditions, and each one has to be met before the next payment goes out: reports, matching funds";
check("a post the network cut off says that it goes on", wholeOrCut(`${start}, and`) === `${start}, and…` && wholeOrCut(`${start},`) === `${start}…`);
check("…and a whole one stays as it is", [`${start}.`, start, `${start} #Grants`, "Come by for bread and"].every((s) => wholeOrCut(s) === s));

// ── What a refusal says ──────────────────────────────────────────────────────────────────────────────────────
const { explainInboxSendError: said } = await import("../src/lib/zernio/inbox");
const token = said('Sending to /inbox/comments/p1 failed (HTTP 401): {"error":"Token expired, please reconnect"}');
check("⚠ a refusal is read out in the network's words, without the address or the brackets", token === "The network refused this account. It may need reconnecting under Settings → Connections. It said: “Token expired, please reconnect.”", token);
const gone = said(`Sending to /inbox/x failed (HTTP 400): ${JSON.stringify({ code: 7, message: 'The post "Bread" is gone' })}`);
check("…any other one too", gone === 'The network answered: “The post "Bread" is gone.”', gone);
check("a bare code is left out", !/[{}/]inbox|HTTP|invalid_grant/.test(said('Sending to /inbox/x failed (HTTP 403): {"error":"invalid_grant"}')), said('Sending to /inbox/x failed (HTTP 403): {"error":"invalid_grant"}'));
check("⚠ no answer is not a refusal: it may have gone out", ["Sending to /x failed (HTTP 502): bad gateway", "Zernio is not answering", "fetch failed"].every((m) => /may or may not have gone out/.test(said(m))), said("Sending to /x failed (HTTP 502): bad gateway"));

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
