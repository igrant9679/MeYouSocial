// One mailbox can send every workspace's notification email (2026-11-30) — run before any deploy
// that touches lib/unipile/accounts.ts or lib/email/index.ts, against a THROWAWAY schema (its name
// must end in "verify"):
//
//   DATABASE_URL="…?schema=<name>verify" npx tsx scripts/platform-sender-eval.mts
//   (npm run eval:platform-sender, with DATABASE_URL set the same way)
//
// On the local `npx prisma dev` Postgres add `&pgbouncer=true` to the URL.
//
// The real resolver (notificationSender, platformEmailSender) on the database: who sends a
// workspace's notification mail with no platform mailbox, with one, with ownFirst, when the chosen
// mailbox disconnects or its workspace is deleted, and for app mail. Nothing is sent. It makes its
// own rows and deletes them; exit 1 on any failure.

import { randomBytes } from "node:crypto";

const schema = (() => { try { return new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? ""; } catch { return ""; } })();
if (!schema.endsWith("verify")) {
  console.error(`Refusing to run: DATABASE_URL's schema is "${schema || "(none)"}" — it must be a throwaway whose name ends in "verify".`);
  process.exit(1);
}
process.env.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString("base64");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail)}` : ""}`);
}

const { notificationSender, platformEmailSender, parsePlatformSender, PLATFORM_SENDER_KEY } = await import("../src/lib/unipile/accounts");
const { setPlatformSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { db } = await import("../src/lib/db");

check("parse: empty → none", parsePlatformSender("") === null);
check("parse: garbage → none", parsePlatformSender("{nope") === null && parsePlatformSender('{"id":""}') === null);
check("parse: id and ownFirst", JSON.stringify(parsePlatformSender('{"id":"x","ownFirst":true}')) === JSON.stringify({ id: "x", ownFirst: true }));
check("parse: ownFirst defaults to false", parsePlatformSender('{"id":"x"}')?.ownFirst === false);

const tag = randomBytes(4).toString("hex");
const made: string[] = [];
const set = async (v: string) => { await setPlatformSetting(PLATFORM_SENDER_KEY, v); invalidateSettingsCache(); };
try {
  const lsi = await db.workspace.create({ data: { name: `Platform ${tag}` } });
  const own = await db.workspace.create({ data: { name: `Own mailbox ${tag}` } });
  const none = await db.workspace.create({ data: { name: `No mailbox ${tag}` } });
  made.push(lsi.id, own.id, none.id);
  const notices = await db.unipileAccount.create({ data: { workspaceId: lsi.id, accountId: `acc-notices-${tag}`, kind: "email", provider: "GOOGLE", name: "notices@platform.test", isDefault: true } });
  await db.unipileAccount.create({ data: { workspaceId: own.id, accountId: `acc-own-${tag}`, kind: "email", provider: "OUTLOOK", name: "team@own.test" } });

  await set("");
  check("unset: a workspace with its own mailbox sends from it", (await notificationSender(own.id))?.accountId === `acc-own-${tag}`);
  check("unset: a workspace without one has no sender (as before)", (await notificationSender(none.id)) === null);
  check("unset: app mail has no platform sender", (await notificationSender()) === null && (await platformEmailSender()) === null);

  await set(JSON.stringify({ id: notices.id, ownFirst: false }));
  const forNone = await notificationSender(none.id);
  check("set: a workspace without a mailbox now sends from the platform's", forNone?.accountId === `acc-notices-${tag}` && forNone?.platform === true, forNone);
  check("set: so does a workspace WITH its own (every workspace)", (await notificationSender(own.id))?.accountId === `acc-notices-${tag}`);
  check("set: and the mailbox's own workspace", (await notificationSender(lsi.id))?.accountId === `acc-notices-${tag}`);
  check("set: app mail uses it", (await notificationSender())?.accountId === `acc-notices-${tag}`);
  const p = await platformEmailSender();
  check("set: names the mailbox and its workspace", p?.name === "notices@platform.test" && p?.workspaceName === `Platform ${tag}`, p);

  await set(JSON.stringify({ id: notices.id, ownFirst: true }));
  const ownNow = await notificationSender(own.id);
  check("ownFirst: a workspace with its own mailbox keeps it", ownNow?.accountId === `acc-own-${tag}` && ownNow?.platform === false, ownNow);
  check("ownFirst: one without still gets the platform's", (await notificationSender(none.id))?.accountId === `acc-notices-${tag}`);

  await db.unipileAccount.update({ where: { id: notices.id }, data: { status: "error" } });
  check("disconnected: the platform mailbox no longer counts", (await platformEmailSender()) === null);
  check("disconnected: each workspace falls back to its own", (await notificationSender(own.id))?.accountId === `acc-own-${tag}` && (await notificationSender(none.id)) === null);
  await db.unipileAccount.update({ where: { id: notices.id }, data: { status: "connected" } });

  await db.workspace.update({ where: { id: lsi.id }, data: { deletedAt: new Date() } });
  check("its workspace deleted: not used", (await platformEmailSender()) === null);
  await db.workspace.update({ where: { id: lsi.id }, data: { deletedAt: null } });

  await set(JSON.stringify({ id: "no-such-row", ownFirst: false }));
  check("a stale id: not used", (await platformEmailSender()) === null && (await notificationSender(own.id))?.accountId === `acc-own-${tag}`);
} finally {
  await set("").catch(() => {});
  await db.unipileAccount.deleteMany({ where: { workspaceId: { in: made } } }).catch(() => {});
  await db.workspace.deleteMany({ where: { id: { in: made } } }).catch(() => {});
  await db.$disconnect();
}

console.log(`${failed ? "✗" : "✓"} platform sender eval: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
