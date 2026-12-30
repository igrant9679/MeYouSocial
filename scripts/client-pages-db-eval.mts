// One page for each client (2026-12-27) against a real database: what a client sees and never sees, a new link, taking
// back, the engine's hold, a report mailed to a client, and removal.
//
//   DATABASE_URL=<a THROWAWAY database> APP_URL=http://localhost:3001 npx tsx scripts/client-pages-db-eval.mts   (npm run eval:client-pages-db)
//
// ⚠ It writes and deletes its own workspaces — never point it at production. It refuses a URL that isn't localhost.
// Mail goes to a stand-in SMTP server on this machine. Made-up data only.

import net from "node:net";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.AUTH_SECRET ??= "made-up-secret-for-a-local-check-0123456789";
process.env.APP_URL ??= "http://localhost:3001";

// ── A stand-in SMTP server: keeps who each message was for, and its text ────
const mails: { to: string[]; body: string }[] = [];
const smtp = net.createServer((sock) => {
  let data = false, buf = "", to: string[] = [];
  sock.on("error", () => {});
  sock.write("220 stand-in ESMTP\r\n");
  sock.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    for (;;) {
      if (data) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        mails.push({ to, body: buf.slice(0, end).replace(/=\r\n/g, "").replace(/=3D/g, "=") });
        buf = buf.slice(end + 5); data = false; to = [];
        sock.write("250 queued\r\n");
        continue;
      }
      const nl = buf.indexOf("\r\n");
      if (nl < 0) return;
      const raw = buf.slice(0, nl);
      const line = raw.toUpperCase();
      buf = buf.slice(nl + 2);
      if (line.startsWith("RCPT")) to.push(/<([^>]+)>/.exec(raw)?.[1] ?? raw);
      if (line.startsWith("EHLO") || line.startsWith("HELO")) sock.write("250 stand-in\r\n");
      else if (line.startsWith("DATA")) { data = true; sock.write("354 go on\r\n"); }
      else if (line.startsWith("QUIT")) { sock.write("221 bye\r\n"); sock.end(); }
      else sock.write("250 ok\r\n");
    }
  });
});
await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => r()));
Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String((smtp.address() as net.AddressInfo).port), SMTP_SECURE: "false", EMAIL_FROM: "publisher@example.test" });

const { db } = await import("../src/lib/db");
const { clientToken, makeApprovalLink, openShare, readRecipient, shareToken } = await import("../src/lib/share-links");
const D = await import("../src/lib/client-pages-data");
const { publishCandidates } = await import("../src/lib/sweep-plan");
const { sendReportSchedule } = await import("../src/lib/report-schedules");
const { sweepClientNotices } = await import("../src/lib/client-notices");
const { DELETABLE } = await import("../src/lib/deletable") as unknown as { DELETABLE: Record<string, { remove(id: string, ws: string, by: string): Promise<unknown>; find(id: string, ws: string): Promise<unknown> }> };
const pdf = (await import("../src/app/c/[token]/reports/[key]/pdf/route")).GET;

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};
const stamp = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Clients eval ${stamp}` } });
const other = await db.workspace.create({ data: { name: `Someone else ${stamp}` } });
const user = (n: string) => db.user.create({ data: { email: `${n}-${stamp}@example.test`, name: n } });
const [ann, bob] = await Promise.all([user("ann"), user("bob")]);
await db.membership.createMany({ data: [{ userId: ann.id, workspaceId: ws.id, role: "ADMIN" }, { userId: bob.id, workspaceId: ws.id, role: "ADMIN" }, { userId: ann.id, workspaceId: other.id, role: "ADMIN" }] });

try {
  const post = (workspaceId: string, text: string, o: object = {}) => db.socialPost.create({ data: { workspaceId, text, mediaKeys: "[]", status: "draft", approval: "pending", ...o } });
  const article = (workspaceId: string, title: string, status = "final_approval") => db.blogPost.create({ data: { workspaceId, title, status } });
  const p1 = await post(ws.id, "The main text nobody sends", { targets: { create: [{ provider: "linkedin", accountId: "1", text: "What LinkedIn gets" }] } });
  const p2 = await post(ws.id, "Second post", { scheduledAt: new Date(Date.now() + 86_400_000) });
  const p3 = await post(ws.id, "Never sent to anyone");
  const done = await post(ws.id, "Already approved", { approval: "approved" });
  const a1 = await article(ws.id, "An article to approve");
  const draft = await article(ws.id, "Still being written", "draft_review");
  const foreign = await post(other.id, "Another company's post");
  const make = (workspaceId: string, name: string, o: object = {}) => db.clientPage.create({ data: { workspaceId, name, ...o } });
  const acme = await make(ws.id, "Acme", { email: "sam@acme.example", reports: '["seo","gone"]' });
  const beta = await make(ws.id, "Beta");
  const theirs = await make(other.id, "Their client");
  const { STOCK_REPORTS } = await import("../src/lib/report-defs");
  const key = STOCK_REPORTS[0].key;
  await db.clientPage.update({ where: { id: acme.id }, data: { reports: JSON.stringify([key, "gone"]) } });
  const titles = async (id: string, w = ws.id) => (await D.clientItems(w, id)).items.map((i) => i.title);

  // ── Nothing by itself ─────────────────────────────────────────────────────
  check("a new client's page is empty", (await titles(acme.id)).length === 0);
  check("what could be sent: waiting here, and only here", (await D.notSentYet(ws.id)).map((x) => x.id).sort().join() === [p1.id, p2.id, p3.id, a1.id].sort().join());

  // A site and a due time, so the engine would take the article if nobody were being asked about it.
  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://site.example", username: "eval", encAppPassword: "{}" } });
  await db.blogPost.update({ where: { id: a1.id }, data: { scheduledAt: new Date(Date.now() - 60_000) } });
  check("before it is sent, the engine would publish the article", (await publishCandidates(ws.id, "assisted")).candidates.some((c) => c.id === a1.id));

  // ── Sending ───────────────────────────────────────────────────────────────
  const pick = (id: string, kind: "post-approval" | "article-approval" = "post-approval") => ({ id, kind });
  const r = await D.sendToClient({ workspaceId: ws.id, client: acme, picks: [pick(p1.id), pick(p2.id), pick(a1.id, "article-approval"), pick(done.id), pick(foreign.id), pick(draft.id, "article-approval")], days: 7, userId: ann.id });
  check("three sent; approved, unfinished and another company's are left", r.sent.length === 3 && r.gone === 3 && r.over === 0, r);
  check("they are on the page, the planned one first", JSON.stringify(await titles(acme.id)) === JSON.stringify(["Second post", "What LinkedIn gets", "An article to approve"]), await titles(acme.id));
  check("a post is named by what an account gets, never by a text none sends", !(await titles(acme.id)).join().includes("nobody sends"));
  check("the other client sees none of it", (await titles(beta.id)).length === 0 && (await D.clientItems(other.id, acme.id)).items.length === 0);
  check("only the post never sent is left to send", (await D.notSentYet(ws.id)).map((x) => x.id).join() === p3.id);
  const again = await D.sendToClient({ workspaceId: ws.id, client: beta, picks: [pick(p1.id)], days: 7, userId: ann.id });
  check("one thing is with one client at a time", again.sent.length === 0 && again.gone === 1 && (await titles(beta.id)).length === 0);
  const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
  check("a form can't name another workspace's client", (await readRecipient(ws.id, form({ clientId: theirs.id }))) === null);
  check("…its own client gives the label; no client, the typed name", (await readRecipient(ws.id, form({ clientId: beta.id, label: "x" })))?.label === "Beta" && (await readRecipient(ws.id, form({ clientId: "", label: " Sam " })))?.label === "Sam");

  // ── The engine waits ──────────────────────────────────────────────────────
  const engineTakes = async () => (await publishCandidates(ws.id, "assisted")).candidates.some((c) => c.id === a1.id);
  check("an article on a client's page is held from the engine", !(await engineTakes()));

  // ── The address ───────────────────────────────────────────────────────────
  const tok = clientToken(acme.id, 1);
  const opened = await D.openClientPage(tok);
  check("the link opens Acme's page", opened?.name === "Acme" && opened.workspaceId === ws.id);
  check("a report that was deleted isn't listed", (await D.clientReports(opened!)).map((x) => x.key).join() === key);
  const get = (token: string, k: string) => pdf(new Request("http://localhost/x"), { params: Promise.resolve({ token, key: k }) });
  const file = await get(tok, key);
  check("a ticked report downloads", file.status === 200 && Buffer.from(await file.arrayBuffer()).subarray(0, 5).toString() === "%PDF-");
  check("one not ticked doesn't", (await get(tok, STOCK_REPORTS[1].key)).status === 404);
  check("a client with none ticked gets none", (await get(clientToken(beta.id, 1), key)).status === 404);

  const before = await db.shareLink.findMany({ where: { clientId: acme.id, revokedAt: null } });
  check("a new link is made", await D.renewClientLink(ws.id, acme.id));
  check("…not for a client of another workspace", !(await D.renewClientLink(ws.id, theirs.id)));
  check("the old address stops at once, its reports too", (await D.openClientPage(tok)) === null && (await get(tok, key)).status === 404);
  const tok2 = clientToken(acme.id, 2);
  check("the new one opens with everything still there", (await D.openClientPage(tok2))?.name === "Acme" && (await titles(acme.id)).length === 3);
  check("the old item addresses stop too", (await Promise.all(before.map((l) => openShare(shareToken(l.id))))).every((x) => x === null));
  check("the engine still waits for the article", !(await engineTakes()));

  // ── Running out, taking back, a sender who left ───────────────────────────
  const link = (targetKey: string) => db.shareLink.findFirstOrThrow({ where: { clientId: acme.id, targetKey, revokedAt: null } });
  await db.shareLink.update({ where: { id: (await link(p1.id)).id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  check("past its last day it leaves the page and can be sent again", !(await titles(acme.id)).includes("What LinkedIn gets") && (await D.notSentYet(ws.id)).some((x) => x.id === p1.id));
  await makeApprovalLink({ workspaceId: ws.id, kind: "post-approval", targetKey: p2.id, label: "Beta", days: 7, userId: ann.id, clientId: beta.id });
  check("sent to another client, it moves", !(await titles(acme.id)).includes("Second post") && (await titles(beta.id)).join() === "Second post");
  await makeApprovalLink({ workspaceId: ws.id, kind: "post-approval", targetKey: p3.id, label: "Acme", days: 7, userId: bob.id, clientId: acme.id });
  await db.membership.updateMany({ where: { userId: bob.id, workspaceId: ws.id }, data: { role: "EDITOR" } });
  const left = await D.clientItems(ws.id, acme.id);
  check("a sender who is no longer an admin: not shown to the client, and the admin is told", !left.items.some((i) => i.title === "Never sent to anyone") && left.stuck.some((i) => i.title === "Never sent to anyone"));
  await db.socialPost.update({ where: { id: p2.id }, data: { approval: "approved" } });
  check("decided in the app meanwhile, it leaves the page", (await titles(beta.id)).length === 0);

  // ── A report by email ─────────────────────────────────────────────────────
  const schedule = await db.reportSchedule.create({ data: { workspaceId: ws.id, reportKey: key, cadence: "weekly", nextAt: new Date(Date.now() + 1e8), recipients: JSON.stringify([ann.id]), clients: JSON.stringify([acme.id, beta.id, theirs.id]) } });
  const sent = await sendReportSchedule(schedule.id);
  const to = mails.map((m) => m.to.join()).sort();
  check("it goes to the member and to Acme only", sent?.delivered === 2 && to.join() === [ann.email, "sam@acme.example"].sort().join(), { sent, to });
  check("the two who can't get it are said", sent?.droppedClients === 2 && /2 clients were left out/.test(sent.result), sent?.result);
  const toAcme = mails.find((m) => m.to.includes("sam@acme.example"))?.body ?? "";
  const toAnn = mails.find((m) => m.to.includes(ann.email))?.body ?? "";
  check("Acme's email links to Acme's page as it is now", toAcme.includes(`/c/${tok2}/reports/${key}`) && !toAcme.includes(`/c/${tok}/`) && !/localhost:3001\/reports\//.test(toAcme));
  check("the member's never carries a client's address", !toAnn.includes("/c/") && toAnn.includes(`/reports/${key}`));
  mails.length = 0;
  await db.clientPage.update({ where: { id: acme.id }, data: { reports: "[]" } });
  const after = await sendReportSchedule(schedule.id);
  check("unticked, the report stops going to them", after?.delivered === 1 && !mails.some((m) => m.to.includes("sam@acme.example")), after);

  // ── Told by email when something waits (2026-12-30) ───────────────────────
  mails.length = 0;
  const MIN = 60_000, DAY = 86_400_000;
  const at = (ms: number) => new Date(Date.now() + ms);
  const gamma = await make(ws.id, "Gamma", { email: "kim@gamma.example" });
  const quiet = await make(ws.id, "Quiet", { email: "lee@quiet.example" });
  const send = async (client: { id: string; name: string }, text: string, sentAgo = 6 * MIN) => {
    const p = await post(ws.id, text);
    const l = await makeApprovalLink({ workspaceId: ws.id, kind: "post-approval", targetKey: p.id, label: client.name, days: 7, userId: ann.id, clientId: client.id });
    return db.shareLink.update({ where: { id: l.id }, data: { createdAt: at(-sentAgo) } });
  };
  const got = (who: string) => mails.filter((m) => m.to.includes(who));
  await send(gamma, "Sent before it was on", 20 * MIN);
  await send(quiet, "Quiet never asked for email");
  await sweepClientNotices();
  check("off by default: nobody is emailed", mails.length === 0);
  await db.clientPage.update({ where: { id: gamma.id }, data: { notifySince: at(-10 * MIN) } });
  await sweepClientNotices();
  check("turned on: nothing about what they already had", mails.length === 0);
  const g1 = await send(gamma, "Gamma one", 6 * MIN);
  const g2 = await send(gamma, "Gamma two", 1 * MIN);
  await sweepClientNotices();
  check("still being sent to: no email yet", mails.length === 0);
  await db.shareLink.update({ where: { id: g2.id }, data: { createdAt: at(-5.5 * MIN) } });
  await Promise.all([sweepClientNotices(), sweepClientNotices(), sweepClientNotices()]);
  const first = got("kim@gamma.example");
  check("then one email about both, however many ticks see it", mails.length === 1 && first.length === 1 && /2 things wait for your answer/.test(first[0].body) && first[0].body.includes("Gamma one") && first[0].body.includes("Gamma two"), mails.map((m) => m.to));
  check("it links to their page and names nothing they weren't sent", first[0].body.includes(`/c/${clientToken(gamma.id, 1)}`) && !/Sent before it was on|Quiet never|Never sent to anyone/.test(first[0].body));
  const g = await db.clientPage.findUniqueOrThrow({ where: { id: gamma.id } });
  check("the admin sees it went", g.notifyResult === "Email about 2 things sent" && !!g.notifiedAt, g.notifyResult);
  await sweepClientNotices();
  await sweepClientNotices(at(3 * DAY));
  check("no second email, days later either", mails.length === 1);
  await db.socialPost.update({ where: { id: g1.targetKey }, data: { approval: "approved" } });
  await sweepClientNotices(new Date(g2.expiresAt.getTime() - 20 * 3_600_000));
  await sweepClientNotices(new Date(g2.expiresAt.getTime() - 10 * 3_600_000));
  const last = got("kim@gamma.example").slice(1);
  check("one reminder in the last day, only about what still waits", last.length === 1 && /Reminder from/.test(last[0].body) && /1 thing waits/.test(last[0].body) && last[0].body.includes("Gamma two") && !last[0].body.includes("Gamma one"), last.length);
  mails.length = 0;
  const back = await send(gamma, "Taken back");
  await db.shareLink.update({ where: { id: back.id }, data: { revokedAt: new Date() } });
  await sweepClientNotices();
  check("taken back in time: never mentioned", mails.length === 0);
  await send(gamma, "While on hold");
  const { forgetHold } = await import("../src/lib/workspace-hold");
  await db.workspace.update({ where: { id: ws.id }, data: { trialEndsAt: at(-DAY) } });
  forgetHold();
  await sweepClientNotices();
  check("a workspace on hold emails nobody", mails.length === 0);
  await db.workspace.update({ where: { id: ws.id }, data: { trialEndsAt: null } });
  forgetHold();
  const port = process.env.SMTP_HOST;
  delete process.env.SMTP_HOST;
  await sweepClientNotices();
  process.env.SMTP_HOST = port;
  const undelivered = await db.clientPage.findUniqueOrThrow({ where: { id: gamma.id } });
  check("no mailbox: said so, and the team is told", /not delivered/.test(undelivered.notifyResult ?? "") && (await db.notification.count({ where: { workspaceId: ws.id, entityId: gamma.id } })) > 0, undelivered.notifyResult);
  await sweepClientNotices();
  check("…and not tried again by itself", mails.filter((m) => m.to.includes("kim@gamma.example")).length === 0);
  check("the one who never asked got nothing at all", got("lee@quiet.example").length === 0);

  // ── Removal ───────────────────────────────────────────────────────────────
  const only = await db.reportSchedule.create({ data: { workspaceId: ws.id, reportKey: key, cadence: "weekly", nextAt: new Date(Date.now() + 1e8), clients: JSON.stringify([acme.id]) } });
  const reg = DELETABLE.clientPage;
  check("another workspace can't find or remove it", (await reg.find(acme.id, other.id)) === null && (await reg.remove(acme.id, other.id, ann.id), !!(await db.clientPage.findUnique({ where: { id: acme.id } }))));
  const openIds = (await db.shareLink.findMany({ where: { clientId: acme.id, revokedAt: null, expiresAt: { gt: new Date() } }, select: { id: true } })).map((x) => x.id);
  await reg.remove(acme.id, ws.id, ann.id);
  check("removed: the page and what was open on it stop", (await D.openClientPage(tok2)) === null && openIds.length > 0 && (await db.shareLink.count({ where: { id: { in: openIds }, revokedAt: null } })) === 0);
  const [s1, s2] = await Promise.all([schedule.id, only.id].map((id) => db.reportSchedule.findUniqueOrThrow({ where: { id } })));
  check("no schedule keeps them; one left with nobody is paused", !s1.clients.includes(acme.id) && s1.enabled && !s2.enabled && /removed/.test(s2.lastResult ?? ""));
  check("the article goes on as before", await engineTakes());
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [ann.id, bob.id] } } });
  smtp.close();
  await db.$disconnect();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
