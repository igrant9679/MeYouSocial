// Roadmap step 2 against a real database (2026-12-17): notices reach Slack and Telegram once and only as picked, a
// notice email opens the person's bell row, the Telegram webhook connects a chat with a one-time code and lets go of it,
// the weekly summary goes once a week, the engine leaves an article a client is asked about alone, and a client's
// send-back holds the article in review.
//
//   DATABASE_URL=<a THROWAWAY database> APP_URL=http://localhost:3001 npx tsx scripts/step2-db-eval.mts   (npm run eval:step2-db)
//
// ⚠ It writes and deletes its own workspace — never point it at production. It refuses a URL that isn't localhost.
// Slack and Telegram are a stand-in for fetch; mail goes to a stand-in SMTP server on this machine. Made-up data only.

import net from "node:net";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}

// ── A stand-in SMTP server: takes one message at a time and keeps its text ──
const mails: string[] = [];
const smtp = net.createServer((sock) => {
  let data = false;
  let buf = "";
  sock.write("220 stand-in ESMTP\r\n");
  sock.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    for (;;) {
      if (data) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        mails.push(buf.slice(0, end));
        buf = buf.slice(end + 5);
        data = false;
        sock.write("250 queued\r\n");
        continue;
      }
      const nl = buf.indexOf("\r\n");
      if (nl < 0) return;
      const line = buf.slice(0, nl).toUpperCase();
      buf = buf.slice(nl + 2);
      if (line.startsWith("EHLO") || line.startsWith("HELO")) sock.write("250 stand-in\r\n");
      else if (line.startsWith("DATA")) { data = true; sock.write("354 go on\r\n"); }
      else if (line.startsWith("QUIT")) { sock.write("221 bye\r\n"); sock.end(); }
      else sock.write("250 ok\r\n");
    }
  });
});
await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => r()));
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = String((smtp.address() as net.AddressInfo).port);
process.env.SMTP_SECURE = "false";
process.env.EMAIL_FROM = "publisher@example.test";

// ── Slack and Telegram: a stand-in for fetch ────────────────────────────────
type Call = { url: string; body: Record<string, unknown> };
const calls: Call[] = [];
let tgAnswer: (method: string, body: Record<string, unknown>) => Record<string, unknown> = () => ({ ok: true, result: {} });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (u.startsWith("https://hooks.slack.com/") || u.startsWith("https://api.telegram.org/")) {
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url: u, body });
    if (u.includes("api.telegram.org")) return Response.json(tgAnswer(u.split("/").pop()!, body));
    return new Response("ok");
  }
  return realFetch(input as string, init);
}) as typeof fetch;
const slackCalls = () => calls.filter((c) => c.url.includes("hooks.slack.com"));
const tgSends = () => calls.filter((c) => c.url.endsWith("/sendMessage"));

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, setPlatformSetting, getWorkspaceSettingRaw, invalidateSettingsCache } = await import("../src/lib/settings");
const { notify } = await import("../src/lib/notify");
const tc = await import("../src/lib/team-chats");
const { POST: telegramPost } = await import("../src/app/api/telegram/route");
const { publishCandidates } = await import("../src/lib/sweep-plan");
const { loadEditorialContext, editorialChecks } = await import("../src/lib/blog-slop");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const SLACK = "https://hooks.slack.com/services/T0000EXAMPLE/B0000EXAMPLE/abcdEFGH1234example";
const stamp = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Step 2 eval ${stamp}` } });
const admin = await db.user.create({ data: { email: `admin-${stamp}@example.test`, name: "An Admin" } });
const editor = await db.user.create({ data: { email: `editor-${stamp}@example.test`, name: "An Editor" } });
await db.membership.createMany({ data: [{ userId: admin.id, workspaceId: ws.id, role: "ADMIN" }, { userId: editor.id, workspaceId: ws.id, role: "EDITOR" }] });
const other = await db.workspace.create({ data: { name: `Step 2 other ${stamp}` } });

try {
  // ── 2c: the email opens the person's bell row ─────────────────────────────
  await notify({ workspaceId: ws.id, kind: "approval_needed", title: "A post waits for approval", body: "“Spring sale”", path: "/social/approvals", entityType: "social_post", entityId: `p-${stamp}` });
  const row = await db.notification.findFirst({ where: { workspaceId: ws.id, userId: admin.id, kind: "approval_needed" } });
  check("the admin has a bell row", !!row);
  check("one email went (approvals go to admins)", mails.length === 1, mails.length);
  const mail = (mails[0] ?? "").replace(/=\r\n/g, "").replace(/=3D/g, "=");
  check("the email links to /notifications/open/<their row>", !!row && mail.includes(`/notifications/open/${row.id}`), mail.slice(0, 400));
  check("…not straight to the page", !mail.includes("http://localhost:3001/social/approvals"));
  check("a delivered email is stamped on the row", !!(await db.notification.findUnique({ where: { id: row!.id } }))?.emailedAt);
  check("no chat connected, nothing sent to a chat", calls.length === 0, calls.length);

  // ── 2b: Slack and Telegram take the notice once ───────────────────────────
  await setWorkspaceSetting(ws.id, "slack:webhook_url", SLACK);
  const sealed = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId: ws.id, key: "slack:webhook_url" } } });
  check("the Slack address reads back whole", sealed?.value === SLACK);
  const rawRow = (await db.$queryRawUnsafe<Array<{ value: string }>>(`SELECT value FROM "WorkspaceSetting" WHERE "workspaceId" = $1 AND key = 'slack:webhook_url'`, ws.id))[0];
  check("…and is not stored as plain text when a key is set", !process.env.TOKEN_ENCRYPTION_KEY || rawRow?.value.startsWith("enc:v1:"), rawRow?.value.slice(0, 12));

  await setPlatformSetting("api_key:telegram", "123456:EXAMPLE-token-for-the-eval-only-xxxxxxxx");
  await setPlatformSetting("telegram:bot", JSON.stringify({ id: 1, username: "PublisherEvalBot" }));
  await setPlatformSetting("telegram:webhook_secret", "the-eval-secret");
  invalidateSettingsCache();

  // The webhook: wrong secret, then a real connect.
  const post = (body: unknown, secret = "the-eval-secret") =>
    telegramPost(new Request("http://localhost/api/telegram", { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(body) }));
  check("the webhook refuses a call without Telegram's secret", (await post({}, "wrong")).status === 401);
  const nonce = tc.newNonce();
  await setWorkspaceSetting(ws.id, "notices:telegram_connect", JSON.stringify({ nonce, expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(), by: admin.id }));
  const code = tc.connectCode(ws.id, nonce);
  const groupChat = { id: -1001111, type: "supergroup", title: "Example team" };
  calls.length = 0;
  check("a /start with the code answers 200", (await post({ message: { text: `/start@PublisherEvalBot ${code}`, chat: groupChat } })).status === 200);
  invalidateSettingsCache();
  const chat = tc.parseChat(await getWorkspaceSettingRaw(ws.id, "notices:telegram_chat"));
  check("the chat is connected to the workspace", chat?.id === -1001111 && chat.title === "Example team", chat);
  check("the code is spent", (await getWorkspaceSettingRaw(ws.id, "notices:telegram_connect")) === "");
  check("the bot says Connected in the chat", tgSends().some((c) => c.body.chat_id === -1001111 && /^Connected/.test(String(c.body.text))), tgSends().map((c) => c.body.text));
  check("connecting is on the audit log (admins are told)", (await db.auditLog.count({ where: { workspaceId: ws.id, action: "notices.telegram_connected" } })) === 1);

  calls.length = 0;
  await post({ message: { text: `/start ${code}`, chat: { id: 777, type: "private", first_name: "Someone" } } });
  invalidateSettingsCache();
  check("the same code again doesn't take a second chat", tc.parseChat(await getWorkspaceSettingRaw(ws.id, "notices:telegram_chat"))?.id === -1001111);
  check("…and says the link was used", tgSends().some((c) => c.body.chat_id === 777 && /expired or was already used/.test(String(c.body.text))));
  calls.length = 0;
  await post({ message: { text: "/start somebody_else", chat: { id: 778, type: "private" } } });
  await post({ message: { text: "just chatting", chat: groupChat } });
  check("ordinary talk gets no answer; a bad code says so once", tgSends().length === 1 && tgSends()[0].body.chat_id === 778);

  // A notice now reaches both, once.
  calls.length = 0;
  await notify({ workspaceId: ws.id, kind: "publish_failed", title: "A social post didn't go out on X", body: "“Spring sale” — refused.", path: "/social/abc/edit", entityType: "social_post", entityId: `f-${stamp}` });
  check("a failed send goes to Slack once", slackCalls().length === 1 && /didn't go out/.test(String(slackCalls()[0].body.text)), slackCalls().length);
  check("…and to Telegram once", tgSends().length === 1 && tgSends()[0].body.chat_id === -1001111);
  check("…with a link to the post", String(tgSends()[0]?.body.text).includes("http://localhost:3001/social/abc/edit"));
  calls.length = 0;
  await notify({ workspaceId: ws.id, kind: "publish_failed", title: "A social post didn't go out on X", body: "again", path: "/social/abc/edit", entityType: "social_post", entityId: `f-${stamp}` });
  check("the same failure again the same day goes nowhere (the bell's dedupe)", calls.length === 0, calls.length);
  await notify({ workspaceId: ws.id, kind: "mentioned", title: "An Admin mentioned you", path: "/blog/x", userIds: [editor.id] });
  check("a person's own notice never reaches a chat", calls.length === 0, calls.length);

  await setWorkspaceSetting(ws.id, "notices:slack_kinds", JSON.stringify(["published"]));
  await setWorkspaceSetting(ws.id, "notices:telegram_kinds", JSON.stringify([]));
  invalidateSettingsCache();
  await notify({ workspaceId: ws.id, kind: "publish_failed", title: "Another post didn't go out", path: "/social/def/edit", entityType: "social_post", entityId: `g-${stamp}` });
  check("unpicked groups stay out of both chats", calls.length === 0, calls.length);
  await notify({ workspaceId: ws.id, kind: "published", title: "“An article” is live", path: "/blog/y", entityType: "blog_post", entityId: `h-${stamp}` });
  check("a picked group still goes (Slack: published)", slackCalls().length === 1 && tgSends().length === 0);
  const status = await tc.readNoticeStatus(ws.id);
  check("the page can say when Slack last went through", !!status.slack?.okAt);

  // Telegram's answers: kicked → the page says so; supergroup → followed.
  await setWorkspaceSetting(ws.id, "notices:telegram_kinds", "");
  invalidateSettingsCache();
  tgAnswer = (m, b) => (m === "sendMessage" && b.chat_id === -1001111 ? { ok: false, error_code: 400, description: "group upgraded", parameters: { migrate_to_chat_id: -1002222 } } : { ok: true, result: {} });
  calls.length = 0;
  await notify({ workspaceId: ws.id, kind: "publish_failed", title: "A third post didn't go out", path: "/social/ghi/edit", entityType: "social_post", entityId: `i-${stamp}` });
  invalidateSettingsCache();
  check("a supergroup's new id is followed and the message sent there", tc.parseChat(await getWorkspaceSettingRaw(ws.id, "notices:telegram_chat"))?.id === -1002222 && tgSends().some((c) => c.body.chat_id === -1002222));
  tgAnswer = () => ({ ok: true, result: {} });
  await post({ my_chat_member: { chat: { id: -1002222, type: "supergroup" }, new_chat_member: { status: "kicked" } } });
  invalidateSettingsCache();
  const st2 = await tc.readNoticeStatus(ws.id);
  check("the bot removed from the chat is said on the page", /was removed from Example team/.test(st2.telegram?.error ?? ""), st2.telegram);

  // ── The weekly summary: Monday from 09:00 in the posting time zone, once ──
  await setWorkspaceSetting(ws.id, "social:timezone", "America/New_York");
  await setWorkspaceSetting(ws.id, "notices:slack_kinds", "");
  invalidateSettingsCache();
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "A week's article", status: "published", publishedAt: new Date("2026-12-18T15:00:00Z") } });
  calls.length = 0;
  await tc.sweepWeeklySummaries(new Date("2026-12-21T13:30:00Z")); // Monday 08:30 in New York
  check("before 09:00 on Monday, nothing", slackCalls().length === 0);
  await tc.sweepWeeklySummaries(new Date("2026-12-21T14:30:00Z")); // Monday 09:30
  check("Monday 09:30: the summary goes", slackCalls().length === 1 && /Your week in Publisher/.test(String(slackCalls()[0].body.text)));
  check("…with the week's article by name", /1 article published: “A week's article”/.test(String(slackCalls()[0]?.body.text)), slackCalls()[0]?.body.text);
  invalidateSettingsCache();
  await tc.sweepWeeklySummaries(new Date("2026-12-21T16:00:00Z"));
  check("once a week: not again that Monday", slackCalls().length === 1, slackCalls().length);
  await tc.sweepWeeklySummaries(new Date("2026-12-22T14:30:00Z"));
  check("not on Tuesday", slackCalls().length === 1);

  // ── 2a: the engine leaves an article a client is asked about alone ────────
  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://site.example", username: "eval", encAppPassword: "{}" } });
  const art = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Waiting for a client", status: "final_approval", scheduledAt: new Date(Date.now() - 60_000) } });
  let cands = await publishCandidates(ws.id, "assisted");
  check("a due article at final approval is a candidate", cands.candidates.some((c) => c.id === art.id));
  const link = await db.shareLink.create({ data: { workspaceId: ws.id, kind: "article-approval", targetKey: art.id, label: "Example Client", expiresAt: new Date(Date.now() + 7 * 86_400_000), createdById: admin.id } });
  cands = await publishCandidates(ws.id, "assisted");
  check("with a client link open, it isn't", !cands.candidates.some((c) => c.id === art.id) && cands.waitingForClient === 1);
  cands = await publishCandidates(ws.id, "auto");
  check("…in full autonomy either", !cands.candidates.some((c) => c.id === art.id));
  await db.shareLink.create({ data: { workspaceId: other.id, kind: "article-approval", targetKey: "someone-elses", expiresAt: new Date(Date.now() + 86_400_000) } });
  check("another workspace's link holds nothing here", (await publishCandidates(ws.id, "assisted")).waitingForClient === 1);
  await db.shareLink.update({ where: { id: link.id }, data: { revokedAt: new Date() } });
  check("turned off, the hold lifts", (await publishCandidates(ws.id, "assisted")).candidates.some((c) => c.id === art.id));
  await db.shareLink.create({ data: { workspaceId: ws.id, kind: "article-approval", targetKey: art.id, expiresAt: new Date(Date.now() - 1000) } });
  check("an expired link holds nothing", (await publishCandidates(ws.id, "assisted")).candidates.some((c) => c.id === art.id));

  // A client's send-back: a comment naming the client holds it in review.
  await db.blogComment.create({ data: { postId: art.id, authorId: admin.id, body: "Change the second paragraph.", client: "Example Client" } });
  let ctx = await loadEditorialContext(ws.id, { id: art.id, title: art.title });
  check("the client's comment is counted", ctx.openClientComments === 1);
  check("…and holds the article (a required failing check)", editorialChecks("<p>x</p>", ctx).some((c) => c.id === "client-changes" && c.required && !c.pass));
  await db.blogComment.updateMany({ where: { postId: art.id }, data: { resolved: true } });
  ctx = await loadEditorialContext(ws.id, { id: art.id, title: art.title });
  check("resolved, the hold lifts", !editorialChecks("<p>x</p>", ctx).some((c) => c.id === "client-changes"));
  await db.blogComment.create({ data: { postId: art.id, authorId: editor.id, body: "An ordinary note." } });
  ctx = await loadEditorialContext(ws.id, { id: art.id, title: art.title });
  check("an ordinary open comment isn't a client's", ctx.openClientComments === 0 && ctx.openComments === 1);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [admin.id, editor.id] } } });
  await db.setting.deleteMany({ where: { key: { in: ["api_key:telegram", "telegram:bot", "telegram:webhook_secret"] } } });
  await db.$disconnect();
  smtp.close();
}

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
