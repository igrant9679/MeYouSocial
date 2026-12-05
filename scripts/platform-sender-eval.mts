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
// mailbox disconnects or its workspace is deleted, and for app mail. Since 2026-12-05 also when the
// mailbox sends only for some workspaces (`workspaceIds`), and whose sender a person's app mail
// (verification, reset) goes through (appMailWorkspace). Nothing is sent. It makes its own rows and
// deletes them; exit 1 on any failure.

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
const { appMailWorkspace } = await import("../src/lib/email/index");
const { setPlatformSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { db } = await import("../src/lib/db");

check("parse: empty → none", parsePlatformSender("") === null);
check("parse: garbage → none", parsePlatformSender("{nope") === null && parsePlatformSender('{"id":""}') === null);
check("parse: id and ownFirst", JSON.stringify(parsePlatformSender('{"id":"x","ownFirst":true}')) === JSON.stringify({ id: "x", ownFirst: true, workspaceIds: null }));
check("parse: ownFirst defaults to false", parsePlatformSender('{"id":"x"}')?.ownFirst === false);
check("parse: no list → every workspace", parsePlatformSender('{"id":"x"}')?.workspaceIds === null);
check("parse: an empty or junk list → every workspace (never 'no workspace')",
  parsePlatformSender('{"id":"x","workspaceIds":[]}')?.workspaceIds === null && parsePlatformSender('{"id":"x","workspaceIds":[1,""]}')?.workspaceIds === null);
check("parse: a list is kept", JSON.stringify(parsePlatformSender('{"id":"x","workspaceIds":["a","b"]}')?.workspaceIds) === '["a","b"]');

const tag = randomBytes(4).toString("hex");
const made: string[] = [];
const people: string[] = [];
const set = async (v: string) => { await setPlatformSetting(PLATFORM_SENDER_KEY, v); invalidateSettingsCache(); };
try {
  const lsi = await db.workspace.create({ data: { name: `Platform ${tag}` } });
  const own = await db.workspace.create({ data: { name: `Own mailbox ${tag}` } });
  const none = await db.workspace.create({ data: { name: `No mailbox ${tag}` } });
  const shared = await db.workspace.create({ data: { name: `Shares with platform ${tag}` } });
  made.push(lsi.id, own.id, none.id, shared.id);
  // People for app mail: one in the shared workspace only, one in the no-mailbox workspace only,
  // one in the own-mailbox workspace only.
  const person = async (label: string, workspaceId: string) => {
    const u = await db.user.create({ data: { email: `${label}-${tag}@people.test` } });
    people.push(u.id);
    await db.membership.create({ data: { userId: u.id, workspaceId, role: "ADMIN" } });
    return u.email;
  };
  const inShared = await person("shared", shared.id);
  const inNone = await person("none", none.id);
  const inOwn = await person("own", own.id);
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

  // ── Only some workspaces (2026-12-05): the mailbox's own workspace and the one it shares with ──
  await set("");
  check("unset: app mail of a person whose workspace has no mailbox has no sender", (await appMailWorkspace(inNone)) === undefined);
  check("unset: app mail of a person with a mailboxed workspace goes through it", (await appMailWorkspace(inOwn)) === own.id);

  await set(JSON.stringify({ id: notices.id, ownFirst: false }));
  check("every workspace: app mail goes through the platform's mailbox for everyone", (await appMailWorkspace(inOwn)) === undefined && (await appMailWorkspace(inNone)) === undefined);

  await set(JSON.stringify({ id: notices.id, ownFirst: false, workspaceIds: [lsi.id, shared.id] }));
  const sh = await notificationSender(shared.id);
  check("some: a ticked workspace without a mailbox sends from the platform's", sh?.accountId === `acc-notices-${tag}` && sh?.platform === true, sh);
  check("some: so does the mailbox's own workspace, when ticked", (await notificationSender(lsi.id))?.accountId === `acc-notices-${tag}`);
  const ownSome = await notificationSender(own.id);
  check("some: an unticked workspace keeps its own mailbox", ownSome?.accountId === `acc-own-${tag}` && ownSome?.platform === false, ownSome);
  check("some: an unticked workspace without one still has no sender (as if unset)", (await notificationSender(none.id)) === null);
  check("some: app mail with no workspace gets no platform sender", (await notificationSender()) === null);
  check("some: a person in a ticked workspace gets app mail through it", (await appMailWorkspace(inShared)) === shared.id);
  check("some: a person in an unticked mailboxed workspace gets it through their own", (await appMailWorkspace(inOwn)) === own.id);
  check("some: a person in an unticked workspace without a mailbox gets no sender", (await appMailWorkspace(inNone)) === undefined);
  check("some: the setting names its list", JSON.stringify((await platformEmailSender())?.workspaceIds) === JSON.stringify([lsi.id, shared.id]));

  await set(JSON.stringify({ id: notices.id, ownFirst: true, workspaceIds: [own.id] }));
  const ownTicked = await notificationSender(own.id);
  check("some + ownFirst: a ticked workspace with its own mailbox keeps it", ownTicked?.accountId === `acc-own-${tag}` && ownTicked?.platform === false, ownTicked);
  check("some: the mailbox's own workspace, unticked, sends from its own default", (await notificationSender(lsi.id))?.platform === false);
} finally {
  await set("").catch(() => {});
  await db.unipileAccount.deleteMany({ where: { workspaceId: { in: made } } }).catch(() => {});
  await db.membership.deleteMany({ where: { userId: { in: people } } }).catch(() => {});
  await db.user.deleteMany({ where: { id: { in: people } } }).catch(() => {});
  await db.workspace.deleteMany({ where: { id: { in: made } } }).catch(() => {});
  await db.$disconnect();
}

console.log(`${failed ? "✗" : "✓"} platform sender eval: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
