// Notices in Slack and Telegram, and notice emails through the bell (roadmap step 2b and 2c, 2026-12-17).
//
//   npx tsx scripts/team-chats-eval.mts        (npm run eval:team-chats)
//
// The real functions from src/lib/team-chats.ts and src/lib/notify.ts, with fetch replaced by a stand-in that
// records what would have gone to Slack and Telegram. No database, no network. Exit 1 on any failure. Made-up data only.

import {
  CHAT_GROUPS, chatName, chatValue, connectCode, groupOfKind, isSlackWebhook, isWeeklyTime, newNonce, parseChat, parseConnectCode,
  parseGroups, parsePending, pendingMatches, sendSlack, sendTelegram, slackText, startCode, telegramLinks, telegramText, weekKey, weeklyBody,
} from "../src/lib/team-chats";
import { NOTIFICATION_KINDS, noticeEmailLink } from "../src/lib/notify";

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

// ── Which notices go to a chat ──────────────────────────────────────────────
check("approvals waiting go to 'needs'", groupOfKind("approval_needed") === "needs");
check("a client's answer goes to 'needs'", groupOfKind("approval_decided") === "needs");
check("an account that stopped goes to 'needs'", groupOfKind("account_broken") === "needs");
check("published goes to 'published'", groupOfKind("published") === "published");
check("a failed send goes to 'failed'", groupOfKind("publish_failed") === "failed");
for (const personal of ["mentioned", "security", "comment", "assigned", "job_failed", "daily_digest", "ai_budget", "scheduled", "generation_failed", "submission"]) {
  check(`a person's own notice (${personal}) never goes to a chat`, groupOfKind(personal) === null);
}
check("every kind the bell knows is decided one way or the other", NOTIFICATION_KINDS.every((k) => groupOfKind(k) === null || CHAT_GROUPS.includes(groupOfKind(k)!)));

check("unset groups = all four", parseGroups("").length === 4 && parseGroups(null).length === 4);
check("an empty list = nothing", parseGroups("[]").length === 0);
check("a broken value = all four, never silence by accident", parseGroups("{oops").length === 4);
check("unknown names are dropped", JSON.stringify(parseGroups('["failed","bogus","weekly"]')) === '["failed","weekly"]');

// ── The Slack address ───────────────────────────────────────────────────────
const SLACK = "https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/abcdEFGH1234example";
check("a Slack channel address is taken", isSlackWebhook(SLACK));
check("…with spaces around it", isSlackWebhook(`  ${SLACK} `));
for (const bad of [
  SLACK.replace("https:", "http:"),
  SLACK.replace("hooks.slack.com", "hooks.slack.com.example.net"),
  SLACK.replace("hooks.slack.com", "evil.example"),
  `${SLACK}?x=1`,
  `${SLACK}/../../x`,
  "https://hooks.slack.com/workflows/T1/A1/1/x",
  "",
]) check(`not a Slack channel address: ${bad || "(empty)"}`, !isSlackWebhook(bad));

const msg = { title: "A post <waits> & needs you", body: "“Spring sale” — <b>bold</b>", link: "https://app.example/social/approvals" };
const st = slackText(msg);
check("Slack's text escapes < > &", st.includes("&lt;waits&gt; &amp;") && st.includes("&lt;b&gt;bold&lt;/b&gt;") && !st.includes("<b>"));
check("Slack's text links under its own words", st.endsWith("<https://app.example/social/approvals|Open in MeYouSocial Publisher>"));
check("Slack's title is bold", st.startsWith("*A post"));
const tt = telegramText(msg);
check("Telegram's text is plain, the link last", tt.startsWith("A post <waits>") && tt.endsWith("Open in MeYouSocial Publisher: https://app.example/social/approvals"));
check("a long body is cut", telegramText({ title: "t", body: "x".repeat(5000), link: "l" }).length < 1700);

// ── The Telegram connect code ───────────────────────────────────────────────
const n1 = newNonce();
const n2 = newNonce();
check("a nonce is 16 letters and digits", /^[A-Za-z0-9]{16}$/.test(n1));
check("two nonces differ", n1 !== n2);
const ws = "cmabcdefghij0123456789xyz"; // a cuid's length
const code = connectCode(ws, n1);
check("a code fits Telegram's 64 characters and alphabet", code.length <= 64 && /^[A-Za-z0-9_-]+$/.test(code), code.length);
check("a code reads back", JSON.stringify(parseConnectCode(code)) === JSON.stringify({ workspaceId: ws, nonce: n1 }));
check("an older id with dashes reads back", parseConnectCode(connectCode("ws-demo-1", n1))?.workspaceId === "ws-demo-1");
for (const bad of ["", "nounderscore", `_${n1}`, `${ws}_short`, `${ws}_${n1}x`, `a_b_${n1}`, `${ws}_${n1.slice(0, 15)}!`, "x".repeat(70)]) {
  check(`not a code: ${bad.slice(0, 30) || "(empty)"}`, parseConnectCode(bad) === null);
}
check("/start <code> in a private chat", startCode(`/start ${code}`, "PublisherBot") === code);
check("/start@bot <code> in a group", startCode(`/start@PublisherBot ${code}`, "PublisherBot") === code);
check("the bot's name in any case", startCode(`/start@publisherbot ${code}`, "PublisherBot") === code);
check("another bot's /start is ignored", startCode(`/start@OtherBot ${code}`, "PublisherBot") === null);
check("a bare /start is ignored", startCode("/start", "PublisherBot") === null);
check("ordinary talk is ignored", startCode("hello /start there", "PublisherBot") === null && startCode(undefined, "PublisherBot") === null);
const links = telegramLinks("PublisherBot", code);
check("the group link", links.group === `https://t.me/PublisherBot?startgroup=${code}`);
check("the chat link", links.chat === `https://t.me/PublisherBot?start=${code}`);

const now = new Date("2026-12-17T12:00:00Z");
const pending = parsePending(JSON.stringify({ nonce: n1, expiresAt: "2026-12-17T12:30:00Z", by: "u1" }));
check("a pending connect reads", pending?.nonce === n1 && pending.by === "u1");
check("the nonce it issued matches", pendingMatches(pending, n1, now));
check("another nonce doesn't", !pendingMatches(pending, n2, now));
check("an expired one doesn't", !pendingMatches(pending, n1, new Date("2026-12-17T12:31:00Z")));
check("none issued doesn't", !pendingMatches(null, n1, now) && parsePending("not json") === null);

const chat = { id: -1001234567890, title: "Example team", type: "supergroup", at: "2026-12-17T12:00:00Z", by: "u1" };
check("a chat is stored id first (the webhook finds it by that)", chatValue(chat).startsWith(`{"id":${chat.id},`));
check("a chat reads back", JSON.stringify(parseChat(chatValue(chat))) === JSON.stringify(chat));
check("a broken chat reads as none", parseChat("{") === null && parseChat('{"id":"x"}') === null);
check("a chat is named by its title", chatName(chat) === "Example team");
check("a private chat without a title says so", chatName({ title: "", type: "private" }) === "a private chat with the bot");

// ── The weekly summary ──────────────────────────────────────────────────────
check("Monday 09:00 is the time", isWeeklyTime({ weekday: 1, minute: 9 * 60 }));
check("Monday 08:59 isn't", !isWeeklyTime({ weekday: 1, minute: 9 * 60 - 1 }));
check("Tuesday isn't", !isWeeklyTime({ weekday: 2, minute: 10 * 60 }));
check("the week's key is its Monday", weekKey({ year: 2026, month: 12, day: 21 }) === "2026-12-21");
const wb = weeklyBody({ articles: 4, articleTitles: ["One", "Two", "Three", "Four"], postsSent: 12, sendsFailed: 0, postsWaiting: 1, articlesWaiting: 2 });
check("the summary names the articles, three then 'and more'", wb.startsWith("4 articles published: “One”, “Two”, “Three” and more"), wb);
check("the summary counts posts sent", wb.includes("12 social posts sent"));
check("no failure is said as such", wb.includes("No send failed"));
check("what waits now is said", wb.includes("Now: 1 post waits for approval; 2 articles are at final approval"));
const quiet = weeklyBody({ articles: 0, articleTitles: [], postsSent: 0, sendsFailed: 2, postsWaiting: 0, articlesWaiting: 0 });
check("a quiet week says its zeros, and the failures", quiet === "0 articles published\n0 social posts sent\n2 sends failed", quiet);

// ── Sending, against a stand-in for Slack and Telegram ──────────────────────
type Sent = { url: string; body: Record<string, unknown> };
const sent: Sent[] = [];
let answer: () => Response = () => new Response("ok", { status: 200 });
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  sent.push({ url: String(url), body: JSON.parse(String(init?.body ?? "{}")) });
  return answer();
}) as typeof fetch;

let r = await sendSlack(SLACK, "hello");
check("Slack: a 200 is sent", r.ok && sent.length === 1 && sent[0].body.text === "hello");
answer = () => new Response("no_service", { status: 404 });
r = await sendSlack(SLACK, "hello");
check("Slack: a removed webhook is 'gone' and says to paste it again", !r.ok && !!r.gone && /paste the channel's address again/.test(r.error), r);
answer = () => { throw new Error("connect ECONNREFUSED"); };
r = await sendSlack(SLACK, "hello");
check("Slack: no answer is said, never thrown", !r.ok && /couldn't be reached/.test(r.error), r);
const before = sent.length;
r = await sendSlack("https://example.com/hook", "hello");
check("Slack: a non-Slack address is refused without a request", !r.ok && sent.length === before);

answer = () => Response.json({ ok: true, result: {} });
r = await sendTelegram("123:token", -100, "hi");
check("Telegram: sent to the chat, link previews off", r.ok && sent.at(-1)!.url.endsWith("/bot123:token/sendMessage") && sent.at(-1)!.body.chat_id === -100 && (sent.at(-1)!.body.link_preview_options as { is_disabled: boolean }).is_disabled === true);
answer = () => Response.json({ ok: false, error_code: 403, description: "Forbidden: bot was kicked from the supergroup chat" });
r = await sendTelegram("123:token", -100, "hi");
check("Telegram: a kicked bot is 'gone' and says to connect again", !r.ok && !!r.gone && /connect the chat again/.test(r.error), r);
answer = () => Response.json({ ok: false, error_code: 400, description: "Bad Request: group chat was upgraded to a supergroup chat", parameters: { migrate_to_chat_id: -1009 } });
r = await sendTelegram("123:token", -100, "hi");
check("Telegram: a group that became a supergroup gives its new id", !r.ok && r.migrateTo === -1009, r);

// ── 2c: a notice email opens the person's bell row ──────────────────────────
check("with a row, the email opens it through the bell", noticeEmailLink("https://app.example/", "cnotif123", "/blog/abc") === "https://app.example/notifications/open/cnotif123");
check("without a row (bell off for that kind), the page itself", noticeEmailLink("https://app.example", null, "/blog/abc") === "https://app.example/blog/abc");
check("no page, the app", noticeEmailLink("https://app.example", null, null) === "https://app.example");
check("an address off the site is never linked", noticeEmailLink("https://app.example", null, "//evil.example/x") === "https://app.example");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
