/** Telling the team that somebody wrote: `npm run eval:message-notices`. Pure; made-up people. */
import { answeredReviews, answeredThere, ARRIVAL, arrivalKind, arrivalOf, lastCall, newComment, newMessage, newReview, remindAt, reminderDue, threadKey, threadLink, untoldReviews } from "../src/lib/social/message-notices";
import { reviewPreview } from "../src/lib/zernio/notices";
import { readState } from "../src/lib/social/engage-view";
import { repliesWaiting } from "../src/lib/social/replies-waiting";
import { ALERT_DEFAULT, isNotificationKind } from "../src/lib/notify";
import { groupOfKind } from "../src/lib/team-chats";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const e = { kind: "message", platform: "facebook", accountId: "a1", threadId: "t_1", authorName: "Jo Baker", preview: "Do you bake rye?" };

const a = newMessage(e);
check("who wrote, where, what, and how long there is", a.title === "New message from Jo Baker on Facebook" && a.body === "“Do you bake rye?” Facebook takes a reply for 24 hours.", a);
check("⚠ the 24 hours are said only where they apply", newMessage({ ...e, platform: "linkedin" }).body === "“Do you bake rye?”");
check("no name, no words", newMessage({ ...e, authorName: null, preview: null, platform: "instagram" }).title === "New message on Instagram" && newMessage({ ...e, preview: null, platform: "linkedin" }).body === "");
check("a long message is cut", newMessage({ ...e, platform: "linkedin", preview: "rye ".repeat(80) }).body.length <= 162);
check("it opens the thread", threadLink(e) === "/social/engage?dm=t_1&acct=a1" && threadLink({ ...e, threadId: null }) === "/social/engage?show=dm");
check("one without a thread is filed under its account", threadKey({ ...e, threadId: null }) === "account:a1");

const at = (s: string) => new Date(s);
const NY = "America/New_York"; // UTC−5 in December
const say = (iso: string) => remindAt(at(iso), NY).toISOString();
check("by day: three hours before it closes", say("2026-12-10T17:00:00Z") === "2026-12-11T14:00:00.000Z", say("2026-12-10T17:00:00Z"));
check("⚠ in the small hours: the evening before", say("2026-12-10T10:00:00Z") === "2026-12-10T22:00:00.000Z", say("2026-12-10T10:00:00Z")); // 05:00 there; due 02:00
check("⚠ late in the evening: that same evening", say("2026-12-11T05:00:00Z") === "2026-12-11T22:00:00.000Z", say("2026-12-11T05:00:00Z")); // 00:00 there; due 21:00
check("08:00 is day, 20:00 is night", say("2026-12-10T16:00:00Z") === "2026-12-11T13:00:00.000Z" && say("2026-12-11T04:00:00Z") === "2026-12-11T22:00:00.000Z");
check("over a month's end", remindAt(at("2026-12-31T10:00:00Z"), NY).toISOString() === "2026-12-31T22:00:00.000Z" && remindAt(at("2027-01-01T08:00:00Z"), NY).toISOString() === "2027-01-01T22:00:00.000Z");
let early = 0, late = 0;
for (let m = 0; m < 48 * 60; m += 7) {
  const got = new Date(Date.UTC(2026, 2, 7, 0, m)), r = remindAt(got, NY).getTime() - got.getTime(); // over the clock change of 8 March
  if (r < 5 * 3_600_000) early++;
  if (r > 21 * 3_600_000) late++;
}
check("⚠ never before the team had five hours, never with less than three left", early === 0 && late === 0, { early, late });

const got = at("2026-12-10T17:00:00Z");
const due = (iso: string, platform = "facebook") => reminderDue({ platform, receivedAt: got }, NY, at(iso));
check("not yet, now, and too late", !due("2026-12-11T13:59:00Z") && due("2026-12-11T14:00:00Z") && !due("2026-12-11T17:00:00Z"));
check("⚠ no last call where nothing closes", !due("2026-12-11T15:00:00Z", "linkedin"));
const last = lastCall({ ...e, receivedAt: got }, at("2026-12-11T14:02:00Z"));
check("the last call says how long", last.title === "About 3 hours left to answer Jo Baker on Facebook" && last.body.includes("until they write again"), last);
check("one hour, and less", lastCall({ ...e, receivedAt: got }, at("2026-12-11T16:00:00Z")).title.startsWith("About 1 hour left") && lastCall({ ...e, authorName: null, receivedAt: got }, at("2026-12-11T16:45:00Z")).title === "Less than an hour left to answer a message on Facebook");
const ours = (iso: string, o: object = {}) => [{ direction: "incoming", createdAt: "2026-12-10T17:00:00Z", isDeleted: false }, { direction: "outgoing", createdAt: iso, isDeleted: false, ...o }];
check("answered in Facebook's own app an hour later", answeredThere(got, ours("2026-12-10T18:00:00Z")));
check("⚠ an automatic answer within seconds, one from before, one taken back, or none: still waiting", ![ours("2026-12-10T17:00:05Z"), ours("2026-12-10T16:00:00Z"), ours("2026-12-10T18:00:00Z", { isDeleted: true }), ours("2026-12-10T18:00:00Z", { createdAt: null }), []].some((t) => answeredThere(got, t)));
check("it alerts the devices somebody turned on", ALERT_DEFAULT.message === true);
check("⚠ a customer's words never go to Slack or Telegram", Object.values(ARRIVAL).every((a) => groupOfKind(a.notice) === null));

// ── Comments and reviews ──
const c = { ...e, kind: "comment", threadId: "111_222", preview: "Is this wheelchair friendly?" };
check("a comment: who, where, what", newComment(c, 1).title === "Jo Baker commented on your Facebook post" && newComment(c, 1).body === "“Is this wheelchair friendly?”", newComment(c, 1));
check("several under one post are counted, with the newest one's words", newComment(c, 3).title === "3 comments are waiting on your Facebook post" && newComment(c, 3).body === "The newest, from Jo Baker: “Is this wheelchair friendly?”");
check("no name, no words", newComment({ ...c, authorName: null, preview: null }, 1).title === "Someone commented on your Facebook post" && newComment({ ...c, authorName: null, preview: null }, 2).body === "The newest is from Someone.".replace("Someone", "someone"));
const r = { ...e, kind: "review", platform: "googlebusiness", threadId: "accounts/1/locations/2/reviews/x y", preview: reviewPreview(1, "Nobody answered the phone.") };
check("a review: its stars and words", newReview(r).title === "New review from Jo Baker on Google" && newReview(r).body.startsWith("★☆☆☆☆ 1/5 — Nobody answered the phone."), newReview(r));
check("⚠ neither is promised a time limit", !/24/.test(newComment(c, 1).body + newReview({ ...r, platform: "facebook" }).body));
const opens = (x: typeof e) => { const u = new URL(threadLink(x), "http://a.b"); return readState(Object.fromEntries(u.searchParams)).open; };
check("⚠ each link opens its own item in Engage", opens(e)?.kind === "dm" && opens(c)?.kind === "post" && opens(c)?.id === "111_222" && opens(r)?.kind === "review" && opens(r)?.id === r.threadId, [threadLink(c), threadLink(r)]);
check("without a thread: the right chip", threadLink({ ...c, threadId: null }).endsWith("show=comment") && threadLink({ ...r, threadId: null }).endsWith("show=review"));
check("every kind of notice is one people can choose", Object.values(ARRIVAL).every((a) => isNotificationKind(a.notice)) && arrivalOf("customer_review") === "review" && arrivalOf("comment") === null && arrivalKind("conversation") === "message");
check("⚠ a review alerts; a comment only for who wants it", ALERT_DEFAULT.customer_review === true && ALERT_DEFAULT.post_comment === false);
const listed = (id: string, created: string | null, hasReply = false) => ({ id, created, hasReply });
const list = [listed("new", "2026-12-30T10:00:00Z"), listed("older", "2026-12-28T10:00:00Z"), listed("old", "2021-03-01T10:00:00Z"), listed("undated", null), listed("answered", "2026-12-30T10:00:00Z", true), listed("told", "2026-12-30T10:00:00Z"), listed("told2", "2026-12-20T10:00:00Z", true)];
const known = new Set(["told", "told2"]);
check("⚠ the hourly look tells only of new, unanswered, dated reviews, oldest first", untoldReviews(list, known, at("2026-12-31T12:00:00Z")).map((x) => x.id).join() === "older,new", untoldReviews(list, known, at("2026-12-31T12:00:00Z")));
check("one answered on Google itself no longer waits", answeredReviews(list, known).join() === "told2");
const now = at("2026-12-31T12:00:00Z"), ev = (kind: string, platform = "facebook") => ({ kind, platform, receivedAt: at("2026-12-31T11:00:00Z") });
check("⚠ the Inbox calls a review a review, with no 24 hours", repliesWaiting([ev("review")], now)?.title === "1 new review" && !/24/.test(repliesWaiting([ev("review")], now)!.detail), repliesWaiting([ev("review")], now));
check("all three together", repliesWaiting([ev("review"), ev("comment"), ev("message"), ev("message")], now)?.title === "2 new messages, 1 new comment and 1 new review" && /^Arrived.* 2 are/.test(repliesWaiting([ev("review"), ev("comment"), ev("message"), ev("message")], now)!.detail));

console.log(bad ? `${bad} of ${n} failed` : `message-notices: all ${n} passed`);
process.exit(bad ? 1 : 0);
