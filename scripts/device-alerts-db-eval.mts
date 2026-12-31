// Who gets an alert, against a real database (2026-12-30). src/lib/device-alerts.ts through notify().
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/device-alerts-db-eval.mts   (npm run eval:device-alerts-db)
//
// ⚠ It writes and deletes its own workspaces and people. It refuses a URL that isn't localhost. The push services are a
// stand-in for fetch: nothing leaves this machine. Each message is opened here with the made-up browser's own key.
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
const got: { who: string; m: { title: string; body: string; url: string; tag: string | null } }[] = [];
const browsers = new Map<string, { ecdh: ReturnType<typeof createECDH>; auth: Buffer; answer: number }>();
function openSealed(b: Buffer, ecdh: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = b.subarray(0, 16), theirs = b.subarray(21, 86), body = b.subarray(86);
  const d = (ikm: Buffer, s: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync("sha256", ikm, s, info, n));
  const ikm = d(ecdh.computeSecret(theirs), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), theirs]), 32);
  const c = createDecipheriv("aes-128-gcm", d(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16), d(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  c.setAuthTag(body.subarray(-16));
  return Buffer.concat([c.update(body.subarray(0, -16)), c.final()]).subarray(0, -1).toString();
}
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://fcm.googleapis.com/")) return realFetch(input as string, init);
  const who = u.split("/").pop()!;
  const b = browsers.get(who)!;
  if (b.answer === 0) throw new Error("network down");
  if (b.answer < 300) got.push({ who, m: JSON.parse(openSealed(Buffer.from(init!.body as Uint8Array), b.ecdh, b.auth)) });
  return new Response(null, { status: b.answer });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { notify } = await import("../src/lib/notify");
const { addDevice, alertKeys, devicesOf, testDevice, MAX_DEVICES } = await import("../src/lib/device-alerts");
const { setPlatformSetting } = await import("../src/lib/settings");
const { SESSIONS_AFTER_SETTING } = await import("../src/lib/incident");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${detail === undefined ? "" : ` — ${JSON.stringify(detail).slice(0, 400)}`}`);
}
const run = Date.now().toString(36);
const target = (who: string) => {
  const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
  const auth = randomBytes(16);
  browsers.set(who, { ecdh, auth, answer: 201 });
  return { endpoint: `https://fcm.googleapis.com/fcm/send/${who}`, p256dh: ecdh.getPublicKey("base64url"), auth: auth.toString("base64url") };
};
const said = async (f: () => Promise<unknown>) => { got.length = 0; await f(); return got.map((g) => g.who).sort().join(); };
const ws = await db.workspace.create({ data: { name: "Alerts eval" } });
const other = await db.workspace.create({ data: { name: "Alerts other" } });
const person = (n: string) => db.user.create({ data: { email: `${n}-${run}@example.com`, name: n } });
const [admin, editor, left] = await Promise.all([person("admin"), person("editor"), person("left")]);
try {
  await db.membership.createMany({ data: [
    { userId: admin.id, workspaceId: ws.id, role: "ADMIN" }, { userId: editor.id, workspaceId: ws.id, role: "EDITOR" },
    { userId: left.id, workspaceId: ws.id, role: "EDITOR", status: "revoked" }, { userId: admin.id, workspaceId: other.id, role: "ADMIN" },
  ] });
  const k = await alertKeys();
  check("the key pair is made once and kept", !!k && JSON.parse((await db.setting.findUnique({ where: { key: "push:vapid" } }))!.value).publicKey === k.publicKey && (await alertKeys()) === k);
  const ids: Record<string, string> = {};
  for (const [who, u] of [["phone", admin], ["laptop", admin], ["editors", editor], ["leavers", left]] as const) {
    const r = await addDevice(u.id, target(who), "Chrome/1 Windows", null);
    ids[who] = "id" in r ? r.id : "";
  }
  const fire = (p: Partial<Parameters<typeof notify>[0]> = {}) => notify({ workspaceId: ws.id, kind: "publish_failed", title: "A post didn't go out", body: "LinkedIn refused it.", path: "/social/sent", entityId: `e${Math.random()}`, ...p });

  check("everyone it is for, on every device; never someone who left", (await said(() => fire())) === "editors,laptop,phone", got.map((g) => g.who));
  const row = await db.notification.findFirst({ where: { workspaceId: ws.id, userId: admin.id }, orderBy: { createdAt: "desc" } });
  const m = got.find((g) => g.who === "phone")!.m;
  check("it says what and where, and opens their own row", m.title === "A post didn't go out" && m.body === "Alerts eval: LinkedIn refused it." && m.url === `/notifications/open/${row!.id}`, m);
  check("someone named who has left gets nothing", (await said(() => fire({ userIds: [left.id] }))) === "");
  check("an approval goes to admins", (await said(() => fire({ kind: "approval_needed" }))) === "laptop,phone");
  check("never the person who caused it", (await said(() => fire({ excludeUserId: admin.id }))) === "editors");
  check("news doesn't alert unless asked for", (await said(() => fire({ kind: "published" }))) === "");
  check("the same thing again is not said twice", (await said(async () => { await fire({ entityId: "same" }); await fire({ entityId: "same" }); })) === "editors,laptop,phone");

  const pref = (kind: string, alert: boolean | null, inApp = true) => db.notificationPreference.upsert({ where: { workspaceId_userId_kind: { workspaceId: ws.id, userId: admin.id, kind } }, create: { workspaceId: ws.id, userId: admin.id, kind, alert, inApp }, update: { alert, inApp } });
  await pref("publish_failed", false);
  await pref("published", true);
  check("their own choice wins, both ways", (await said(() => fire())) === "editors" && (await said(() => fire({ kind: "published" }))) === "laptop,phone");
  check("…and is per workspace", (await said(() => fire({ workspaceId: other.id }))) === "laptop,phone");
  await pref("publish_failed", null);
  check("a choice saved before alerts existed keeps the default", (await said(() => fire())) === "editors,laptop,phone");
  await pref("publish_failed", true, false);
  await said(() => fire());
  check("with the bell off it still alerts, and opens the bell", got.find((g) => g.who === "phone")?.m.url === "/notifications?scope=all");

  browsers.get("laptop")!.answer = 410;
  browsers.get("phone")!.answer = 0;
  check("one that is gone or unreachable stops nothing else", (await said(() => fire())) === "editors");
  const after = await db.alertDevice.findMany({ where: { userId: admin.id } });
  check("gone is marked, for its owner to see; unreachable is kept", !!after.find((d) => d.id === ids.laptop)?.stoppedAt && !after.find((d) => d.id === ids.phone)?.stoppedAt);
  browsers.get("phone")!.answer = 201;
  check("a test goes to that device only, and only its owner's", (await said(() => testDevice(admin.id, ids.phone))) === "phone" && (await testDevice(editor.id, ids.phone)) === "missing");

  await setPlatformSetting(SESSIONS_AFTER_SETTING, new Date(Date.now() + 1000).toISOString());
  check("\"sign everyone out\" ends the devices from before it", (await said(() => fire())) === "");
  check("…and each shows as stopped, and takes no test", (await devicesOf(admin.id)).every((d) => d.stoppedAt) && (await testDevice(admin.id, ids.phone)) === "missing");
  await setPlatformSetting(SESSIONS_AFTER_SETTING, "");
  check("before that, the one that works shows as on", (await devicesOf(admin.id)).find((d) => d.id === ids.phone)?.stoppedAt === null);

  const phone = { endpoint: "https://fcm.googleapis.com/fcm/send/phone", p256dh: browsers.get("phone")!.ecdh.getPublicKey("base64url"), auth: browsers.get("phone")!.auth.toString("base64url") };
  await addDevice(editor.id, phone, "", null);
  check("a shared browser belongs to who turned it on last", (await db.alertDevice.findUnique({ where: { endpoint: phone.endpoint } }))?.userId === editor.id && (await db.alertDevice.count({ where: { endpoint: phone.endpoint } })) === 1);
  await addDevice(admin.id, target("laptop2"), "", ids.laptop);
  check("turning a browser on again replaces its old row", !(await db.alertDevice.findUnique({ where: { id: ids.laptop } })));
  const strange = await addDevice(admin.id, { ...target("x"), endpoint: "https://10.0.0.1/x" }, "", null);
  check("a strange address is refused", "error" in strange);
  while ((await db.alertDevice.count({ where: { userId: admin.id } })) < MAX_DEVICES) await addDevice(admin.id, target(`d${Math.random()}`), "", null);
  check(`${MAX_DEVICES} devices at most`, "error" in (await addDevice(admin.id, target("one-more"), "", null)));
} finally {
  await setPlatformSetting(SESSIONS_AFTER_SETTING, "").catch(() => undefined);
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [admin.id, editor.id, left.id] } } });
}
check("a deleted person's devices go with them", (await db.alertDevice.count({ where: { userId: { in: [admin.id, editor.id, left.id] } } })) === 0);
await db.$disconnect();
console.log(`device alerts (database): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
