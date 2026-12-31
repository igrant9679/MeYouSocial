/** Telling the team that somebody wrote: `npm run eval:message-notices`. Pure; made-up people. */
import { answeredThere, lastCall, newMessage, remindAt, reminderDue, threadKey, threadLink } from "../src/lib/social/message-notices";
import { ALERT_DEFAULT } from "../src/lib/notify";
import { groupOfKind } from "../src/lib/team-chats";

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const e = { platform: "facebook", accountId: "a1", threadId: "t_1", authorName: "Jo Baker", preview: "Do you bake rye?" };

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
check("⚠ a customer's words never go to Slack or Telegram", groupOfKind("message") === null);

console.log(bad ? `${bad} of ${n} failed` : `message-notices: all ${n} passed`);
process.exit(bad ? 1 : 0);
