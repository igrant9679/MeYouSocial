// Telling a client that something waits (2026-12-30): when an email is due and what it says. src/lib/client-notices.ts.
//
//   npx tsx scripts/client-notices-eval.mts        (npm run eval:client-notices)
//
// No database, no mail. Exit 1 on any failure. Made-up data only.

process.env.DATABASE_URL ??= "postgres://nobody@localhost:1/none";
const N = await import("../src/lib/client-notices");
let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};

const now = new Date("2027-01-10T15:00:00Z");
const MIN = 60_000, DAY = 86_400_000;
const since = new Date(now.getTime() - 10 * DAY);
const link = (id: string, ageMs: number, o: object = {}) => ({ id, createdAt: new Date(now.getTime() - ageMs), expiresAt: new Date(now.getTime() - ageMs + 7 * DAY), noticeAt: null, remindAt: null, ...o });
const due = (...l: ReturnType<typeof link>[]) => { const d = N.dueNotices(l, since, now); return `${d.fresh.join()}|${d.remind.join()}`; };
const told = { noticeAt: new Date(now.getTime() - 5 * DAY) };

check("just sent: not yet, so it can be taken back", due(link("a", 4 * MIN)) === "|");
check("five quiet minutes later: one email", due(link("a", 5 * MIN)) === "a|");
check("still sending: they wait for each other", due(link("a", 9 * MIN), link("b", MIN)) === "|" && due(link("a", 9 * MIN), link("b", 6 * MIN)) === "a,b|");
check("…but never past half an hour", due(link("a", 31 * MIN), link("b", MIN)) === "a,b|");
check("told once", due(link("a", DAY, told)) === "|");
check("a reminder in the last day, once", due(link("a", 6 * DAY, told)) === "|a" && due(link("a", 6 * DAY - MIN, told)) === "|" && due(link("a", 6.5 * DAY, { ...told, remindAt: now })) === "|");
check("never a reminder about something they were never told of", due(link("a", 6.5 * DAY)) === "a|");
check("run out: nothing", due(link("a", 7 * DAY, told)) === "|" && due(link("a", 8 * DAY)) === "|");
check("sent before it was turned on: nothing, no reminder either", due(link("a", 11 * DAY, { expiresAt: new Date(now.getTime() + DAY / 2) })) === "|" && due(link("a", 11 * DAY, { ...told, expiresAt: new Date(now.getTime() + DAY / 2) })) === "|");

const item = (o: object = {}) => ({ linkId: "l1", kind: "post-approval" as const, title: "Fall <b>grants</b>\r\nBcc: x@example.test", goesTo: "LinkedIn", plannedAt: new Date(now.getTime() + 2 * DAY), sentAt: now, expiresAt: new Date(now.getTime() + 7 * DAY), ...o });
const mail = (reminder: boolean, items = [item()]) => N.renderClientNotice({ workspaceName: "Acme &\nSons", page: "https://p.example/c/abc.sig", items, reminder, now, fmt: (d) => d.toISOString().slice(0, 10) });
const one = mail(false);
check("the subject says who and how many, on one line", one.subject === "Acme & Sons: 1 thing waits for your answer", one.subject);
check("two of them", mail(false, [item(), item({ linkId: "l2", kind: "article-approval", goesTo: "", plannedAt: null, title: "An article" })]).subject === "Acme & Sons: 2 things wait for your answer");
check("a reminder says so", mail(true).subject === "Reminder from Acme & Sons: 1 thing waits for your answer" && /nearly over/.test(mail(true).text));
check("the page's link, in both parts", one.html.includes('href="https://p.example/c/abc.sig"') && one.text.includes("Open your page: https://p.example/c/abc.sig"));
check("a title is text, never markup", one.html.includes("Fall &lt;b&gt;grants&lt;/b&gt; Bcc") && !one.html.includes("<b>grants"));
check("what it is, when it goes out, and by when to answer", one.text.includes("Post for LinkedIn · planned for 2027-01-12") && one.text.includes("Please answer by 2027-01-17"));
check("who sent it and how to stop it", /Sent to you by Acme & Sons\. Ask them if you'd rather not get these emails\./.test(one.text));

check("the admin reads what happened", N.noticeResult("sent", 2, false) === "Email about 2 things sent" && N.noticeResult("sent", 1, true) === "Reminder about 1 thing sent");
check("a mocked or failed email is never sent", [N.noticeResult("mocked", 1, false), N.noticeResult("failed", 1, true)].every((s) => s.includes("not delivered") && s.includes("Send them their link yourself")));
check("sending says whether an email follows", /one email/.test(N.seenLine(true)) && /next time they open/.test(N.seenLine(false)));
check("off, or with no address, no email follows", N.tellsClient({ email: "a@b.co", notifySince: now }) && !N.tellsClient({ email: null, notifySince: now }) && !N.tellsClient({ email: "a@b.co", notifySince: null }));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
