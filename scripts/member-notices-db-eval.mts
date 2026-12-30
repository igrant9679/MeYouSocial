// The emails before a signed-up workspace stops (2026-12-30) against a real database: off by default, each once, to the
// right people, old pauses left alone. src/lib/member-notices.ts.
//
//   DATABASE_URL=<a THROWAWAY database> APP_URL=http://localhost:3001 npx tsx scripts/member-notices-db-eval.mts   (npm run eval:member-notices-db)
//
// ⚠ It writes and deletes its own workspaces and two platform settings — never point it at production. It refuses a URL
// that isn't localhost. Mail goes to a stand-in SMTP server on this machine. Made-up data only.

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
const N = await import("../src/lib/member-notices");
const { forgetHold } = await import("../src/lib/workspace-hold");
const { setPlatformSetting } = await import("../src/lib/settings");
const { SIGNUP_KEYS } = await import("../src/lib/trial-policy");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};
const stamp = Date.now().toString(36);
const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY);
const ids: string[] = [], userIds: string[] = [];
const made = async (name: string, o: object = {}) => {
  const w = await db.workspace.create({ data: { name: `${name} ${stamp}`, createdAt: ago(12), signupSource: "app", ...o } });
  ids.push(w.id);
  return w;
};
const join = async (workspaceId: string, n: string, role: "ADMIN" | "EDITOR" = "ADMIN") => {
  const u = await db.user.create({ data: { email: `${n}-${stamp}@example.test`, name: n } });
  userIds.push(u.id);
  await db.membership.create({ data: { userId: u.id, workspaceId, role } });
  return u.email!;
};
const member = async (workspaceId: string, n: string, invitedDaysAgo: number) => {
  const email = `${n}-${stamp}@example.test`;
  const inv = await db.invitation.create({ data: { workspaceId, email, role: "ADMIN", token: `tok-${n}-${stamp}`, createdAt: ago(invitedDaysAgo), expiresAt: new Date(ago(invitedDaysAgo).getTime() + 30 * DAY) } });
  await db.membershipGrant.create({ data: { externalMemberId: `${n}-${stamp}`, externalPlanId: "1", email, access: "workspace", workspaceId, invitationId: inv.id, lastEventAt: new Date() } });
  return { email, token: inv.token };
};
const sweep = async () => { forgetHold(); mails.length = 0; const r = await N.sweepMemberNotices(); return { ...r, to: mails.flatMap((m) => m.to).sort() }; };

try {
  await setPlatformSetting(SIGNUP_KEYS.noticesSince, "");
  const plain = await made("The operator's own", { signupSource: null });
  await join(plain.id, "plain");
  const ending = await made("Ending", { trialEndsAt: new Date(Date.now() + 2 * DAY) });
  const ann = await join(ending.id, "ann"); await join(ending.id, "ed", "EDITOR");
  const old = await made("Paused before", { heldAt: ago(1), holdReason: "membership_lapsed" });
  await join(old.id, "old");
  const spent = await made("Used up before", { trialEndsAt: new Date(Date.now() + 9 * DAY) });
  await join(spent.id, "spent");
  await db.usageLog.create({ data: { workspaceId: spent.id, action: "ai.text", tokens: 1_000_000, provider: "anthropic", createdAt: ago(1) } });
  const kim = await made("Not joined", { signupSource: "website", trialEndsAt: new Date(Date.now() + 9 * DAY), createdAt: ago(4) });
  const k = await member(kim.id, "kim", 4);
  const fresh = await made("Fresh", { signupSource: "website", trialEndsAt: new Date(Date.now() + 14 * DAY), createdAt: ago(0) });
  await member(fresh.id, "fresh", 0);

  // ── Off ──
  const off = await sweep();
  check("off: nobody is written to, nothing is recorded", off.sent === 0 && off.to.length === 0 && (await db.memberNotice.count({ where: { workspaceId: { in: ids } } })) === 0, off);
  const seen = (await N.previewMemberNotices()).filter((p) => ids.includes(p.id));
  const of = (id: string) => seen.find((p) => p.id === id);
  check("the operator sees who would be written to, before turning it on", of(ending.id)?.due.join() === "ending" && of(ending.id)?.to.join() === ann && of(kim.id)?.due.join() === "invite", seen);
  check("…and what comes later", of(fresh.id)?.due.length === 0 && of(fresh.id)?.next?.kind === "invite");
  check("…never the ones already paused, nor the operator's own", !of(old.id) && !of(spent.id) && !of(plain.id));

  // ── On ──
  await N.turnOnMemberNotices();
  const on = await sweep();
  check("on: exactly what was shown", JSON.stringify(on.to) === JSON.stringify([ann, k.email].sort()) && on.sent === 2, on);
  const body = (to: string) => mails.find((m) => m.to.includes(to))?.body ?? "";
  check("the member's email carries their own link", body(k.email).includes(`http://localhost:3001/invitations/${k.token}`));
  check("the admin's says what happens", /ends soon/.test(body(ann)) && /Nothing is deleted/.test(body(ann)));
  check("recorded as sent, with whom", (await db.memberNotice.findMany({ where: { workspaceId: ending.id } })).map((n) => `${n.kind} ${n.result} ${n.sentTo}`).join() === `ending sent ${ann}`);
  check("in that workspace's audit log, without addresses", (await db.auditLog.findMany({ where: { workspaceId: ending.id, action: "membership.notice_sent" } })).every((a) => !JSON.stringify(a.meta).includes("@")) && (await db.auditLog.count({ where: { workspaceId: ending.id, action: "membership.notice_sent" } })) === 1);
  const again = await sweep();
  check("a second round sends nothing", again.sent === 0 && again.to.length === 0, again);

  // ── Two rounds at once ──
  await db.usageLog.create({ data: { workspaceId: ending.id, action: "ai.text", tokens: 850_000, provider: "anthropic", createdAt: new Date() } });
  forgetHold(); mails.length = 0;
  await Promise.all([N.sweepMemberNotices(), N.sweepMemberNotices()]);
  check("two copies at once: one email", mails.length === 1 && mails[0].to[0] === ann && /85%/.test(mails[0].body), mails.map((m) => m.to));

  // ── It ends ──
  await db.workspace.update({ where: { id: ending.id }, data: { trialEndsAt: new Date(Date.now() - 1) } });
  const over = await sweep();
  check("paused: told once", over.to.join() === ann && /is paused/.test(body(ann)) && (await sweep()).sent === 0, over);

  // ── Nobody to deliver it ──
  await db.invitation.updateMany({ where: { workspaceId: fresh.id }, data: { createdAt: ago(5) } });
  await new Promise<void>((r) => { smtp.close(() => r()); });
  const dead = await sweep();
  const row = await db.memberNotice.findFirst({ where: { workspaceId: fresh.id } });
  check("not delivered is said, and not tried again", dead.sent === 0 && row?.result === "undelivered" && (await sweep()).sent === 0 && (await db.memberNotice.count({ where: { workspaceId: fresh.id } })) === 1, row);

  // ── Off again ──
  await setPlatformSetting(SIGNUP_KEYS.noticesSince, "");
  check("off again", (await N.noticesSince()) === null);
} finally {
  await setPlatformSetting(SIGNUP_KEYS.noticesSince, "");
  await db.workspace.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await db.$disconnect();
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
