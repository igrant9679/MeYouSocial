// A meyousocial.com membership on its FREE TRIAL is capped (2026-11-28, the owner's "Yes, cap
// them") — run before any deploy that touches src/lib/membership/process.ts or contract.ts, or the
// trial rules in lib/workspace-hold.ts, against a THROWAWAY schema (its name must end in "verify"):
//
//   DATABASE_URL="…?schema=<name>verify" npx tsx scripts/membership-trial-eval.mts
//   (npm run eval:membership-trial, with DATABASE_URL set the same way)
//
// On the local `npx prisma dev` Postgres add `&pgbouncer=true` to the URL.
//
// The real front door (handleMembershipCall) with signed bodies, end to end on the database: a trial
// activation caps a new workspace with Publisher's trial allowance, the first payment lifts it, a trial
// never downgrades a paid workspace, an app trial taken over by a trial membership stays capped, a
// lapsed member returning on a trial is capped again. It makes its own rows and deletes them; exit 1
// on any failure.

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
  console.error(`✗ ${name}${detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
}

const { handleMembershipCall, memberTrialEnd } = await import("../src/lib/membership/process");
const { eventSchema } = await import("../src/lib/membership/contract");
const { signBody, SECRET_KEY } = await import("../src/lib/membership/signature");
const { savePlans, readPlans } = await import("../src/lib/membership/plans");
const { setPlatformSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { workspaceHold, forgetHold } = await import("../src/lib/workspace-hold");
const { onFreeTrial } = await import("../src/lib/video");
const { db } = await import("../src/lib/db");

const DAY = 86_400_000;
const near = (a: Date | null | undefined, b: number, slackMs = 60_000) => !!a && Math.abs(a.getTime() - b) < slackMs;

// ── 1. The end date (pure) ───────────────────────────────────────────────────
{
  const now = Date.parse("2026-11-28T12:00:00Z");
  check("end: not a trial → none", memberTrialEnd({ trial: false }, now) === null && memberTrialEnd({}, now) === null);
  check("end: MemberPress's date + two days", memberTrialEnd({ trial: true, trialEndsAt: new Date(now + 14 * DAY) }, now)?.getTime() === now + 16 * DAY);
  check("end: no date → a month", memberTrialEnd({ trial: true }, now)?.getTime() === now + 30 * DAY);
  check("end: a date already past → two days from now", memberTrialEnd({ trial: true, trialEndsAt: new Date(now - 5 * DAY) }, now)?.getTime() === now + 2 * DAY);
  check("end: never past 90 days", memberTrialEnd({ trial: true, trialEndsAt: new Date(now + 400 * DAY) }, now)?.getTime() === now + 90 * DAY);
  const bad = eventSchema.safeParse({ id: "evt_trial_bad_1", type: "membership.activated", occurredAt: "2026-11-28T12:00:00Z", member: { id: 1, email: "a@b.test" }, membership: { id: 9001, trial: "yes" } });
  check("contract: a trial flag that isn't true/false is refused", !bad.success);
  const good = eventSchema.safeParse({ id: "evt_trial_ok_1", type: "membership.activated", occurredAt: "2026-11-28T12:00:00Z", member: { id: 1, email: "a@b.test" }, membership: { id: 9001, trial: true, trialEndsAt: "2026-12-10T00:00:00Z" } });
  check("contract: trial + trialEndsAt accepted", good.success && good.data.type === "membership.activated" && good.data.membership.trial === true && good.data.membership.trialEndsAt instanceof Date);
}

// ── 2. End to end ────────────────────────────────────────────────────────────
const tag = randomBytes(4).toString("hex");
const secret = `mys_whsec_eval_${randomBytes(16).toString("hex")}`;
const plansBefore = await readPlans();
const madeWs: string[] = [];
const madeUsers: string[] = [];
let seq = 0;
let clock = Date.now() - 60 * 60_000;
async function send(type: "membership.activated" | "membership.deactivated", memberId: string, email: string, membershipId: string, extra: Record<string, unknown> = {}) {
  clock += 60_000; // each event a minute after the last, so none is stale
  const body = JSON.stringify({
    id: `evt_trialeval_${tag}_${++seq}`,
    type,
    occurredAt: new Date(clock).toISOString(),
    member: { id: memberId, email, name: `Eval ${memberId}` },
    membership: { id: membershipId, name: `Plan ${membershipId}`, ...extra },
  });
  const res = await handleMembershipCall({ rawBody: body, signature: signBody(secret, body), origin: "http://localhost:3999" });
  const ws = res.body.workspace?.id ?? null;
  if (ws && !madeWs.includes(ws)) madeWs.push(ws);
  return res;
}
const wsRow = (id: string) => db.workspace.findUnique({ where: { id }, select: { trialEndsAt: true, signupSource: true, heldAt: true, holdReason: true } });
const holdOf = async (id: string) => { forgetHold(id); return (await workspaceHold(id))?.reason ?? null; };

try {
  await setPlatformSetting(SECRET_KEY, secret);
  await savePlans([
    ...plansBefore.filter((p) => !["9001", "9002"].includes(p.id)),
    { id: "9001", label: "Eval Member", access: "workspace" },
    { id: "9002", label: "Eval Steward", access: "workspace" },
  ]);
  invalidateSettingsCache();

  // A new member on the free trial.
  const m1 = `m1-${tag}`, e1 = `trial-${tag}@verify.test`;
  const endsAt = Date.now() + 14 * DAY;
  const r1 = await send("membership.activated", m1, e1, "9001", { trial: true, trialEndsAt: new Date(endsAt).toISOString() });
  check("trial: a new member's workspace is made (invited)", r1.status === 200 && r1.body.outcome === "invited", r1.body);
  check("trial: the answer says it's on a trial", /free trial/.test(r1.body.message) && !!r1.body.workspace?.trialEndsAt, r1.body.message);
  const w1 = r1.body.workspace!.id;
  const row1 = await wsRow(w1);
  check("trial: the workspace ends two days after MemberPress's date", near(row1?.trialEndsAt, endsAt + 2 * DAY), row1?.trialEndsAt);
  check("trial: it is a website workspace", row1?.signupSource === "website");
  check("trial: video renders only as the placeholder", await onFreeTrial(w1));
  check("trial: open while under the allowance", (await holdOf(w1)) === null);
  await db.usageLog.create({ data: { workspaceId: w1, action: "ai.text", provider: "anthropic", model: "claude-sonnet", inputTokens: 900_000, outputTokens: 200_000, tokens: 1_100_000 } });
  check("trial: Publisher's allowance applies (paused once used up)", (await holdOf(w1)) === "trial_used_up", await holdOf(w1));

  // A second trial activation keeps the cap and refreshes the end.
  const r1b = await send("membership.activated", m1, e1, "9001", { trial: true });
  check("trial again: unchanged, still capped", r1b.body.outcome === "unchanged" && /still on its free trial/.test(r1b.body.message), r1b.body.message);
  check("trial again: the end refreshed (no date → a month)", near((await wsRow(w1))?.trialEndsAt, Date.now() + 30 * DAY, 5 * 60_000));

  // The first payment.
  const r2 = await send("membership.activated", m1, e1, "9001");
  check("paid: answered upgraded", r2.body.outcome === "upgraded", r2.body);
  check("paid: the trial's end and allowance are gone", (await wsRow(w1))?.trialEndsAt === null && (await holdOf(w1)) === null, await wsRow(w1));
  check("paid: video renders for real", !(await onFreeTrial(w1)));
  const audit = await db.auditLog.findFirst({ where: { action: "membership.trial_paid" }, orderBy: { createdAt: "desc" } });
  check("paid: audited", !!audit);

  // A trial never downgrades a paid workspace.
  const r3 = await send("membership.activated", m1, e1, "9001", { trial: true });
  check("no downgrade: a trial activation for a paid workspace changes nothing", r3.body.outcome === "unchanged" && (await wsRow(w1))?.trialEndsAt === null, r3.body);
  const r3b = await send("membership.activated", m1, e1, "9002", { trial: true });
  check("no downgrade: a second plan on its trial keeps the paid workspace un-trialled", r3b.body.outcome === "attached" && r3b.body.workspace?.id === w1 && (await wsRow(w1))?.trialEndsAt === null, r3b.body);

  // Lapse, then back on a trial.
  await send("membership.deactivated", m1, e1, "9002");
  const r4 = await send("membership.deactivated", m1, e1, "9001");
  check("lapse: held when the last plan ends", r4.body.outcome === "lapsed" && (await holdOf(w1)) === "membership_lapsed", r4.body);
  const r5 = await send("membership.activated", m1, e1, "9001", { trial: true });
  check("return on a trial: reactivated and capped again", r5.body.outcome === "reactivated" && !!(await wsRow(w1))?.trialEndsAt, r5.body);
  check("return on a trial: the lapse hold is gone (only the allowance can hold it now)", (await holdOf(w1)) !== "membership_lapsed", await holdOf(w1));

  // Their own app trial, taken over by a membership on its free trial: stays capped.
  const m2 = `m2-${tag}`, e2 = `apptrial-${tag}@verify.test`;
  const u2 = await db.user.create({ data: { email: e2, name: "App Trial" } });
  madeUsers.push(u2.id);
  const appTrial = await db.workspace.create({ data: { name: `App trial ${tag}`, signupSource: "app", trialEndsAt: new Date(Date.now() + 5 * DAY) } });
  madeWs.push(appTrial.id);
  await db.membership.create({ data: { userId: u2.id, workspaceId: appTrial.id, role: "ADMIN", status: "active" } });
  const r6 = await send("membership.activated", m2, e2, "9001", { trial: true, trialEndsAt: new Date(Date.now() + 7 * DAY).toISOString() });
  check("app trial + trial membership: attached, the same workspace", r6.body.outcome === "attached" && r6.body.workspace?.id === appTrial.id, r6.body);
  check("app trial + trial membership: still capped, on the membership's end", near((await wsRow(appTrial.id))?.trialEndsAt, Date.now() + 9 * DAY, 5 * 60_000), (await wsRow(appTrial.id))?.trialEndsAt);
  const r7 = await send("membership.activated", m2, e2, "9001");
  check("app trial + trial membership: the first payment lifts it", r7.body.outcome === "upgraded" && (await wsRow(appTrial.id))?.trialEndsAt === null, r7.body);

  // A paid membership on an app trial behaves as before: the trial ends there.
  const m3 = `m3-${tag}`, e3 = `apptrial2-${tag}@verify.test`;
  const u3 = await db.user.create({ data: { email: e3, name: "App Trial 2" } });
  madeUsers.push(u3.id);
  const appTrial2 = await db.workspace.create({ data: { name: `App trial 2 ${tag}`, signupSource: "app", trialEndsAt: new Date(Date.now() + 5 * DAY) } });
  madeWs.push(appTrial2.id);
  await db.membership.create({ data: { userId: u3.id, workspaceId: appTrial2.id, role: "ADMIN", status: "active" } });
  const r8 = await send("membership.activated", m3, e3, "9001");
  check("app trial + paid membership: unchanged behaviour — the trial's end and allowance go", r8.body.outcome === "attached" && (await wsRow(appTrial2.id))?.trialEndsAt === null, r8.body);

  // A paid new member: no trial at all.
  const r9 = await send("membership.activated", `m4-${tag}`, `paid-${tag}@verify.test`, "9001");
  check("paid new member: no trial", r9.body.outcome === "invited" && r9.body.workspace?.trialEndsAt === null, r9.body);
} finally {
  await savePlans(plansBefore).catch(() => {});
  await setPlatformSetting(SECRET_KEY, "").catch(() => {});
  await db.membershipGrant.deleteMany({ where: { externalMemberId: { endsWith: tag } } }).catch(() => {});
  await db.membershipEvent.deleteMany({ where: { eventId: { startsWith: `evt_trialeval_${tag}` } } }).catch(() => {});
  await db.invitation.deleteMany({ where: { workspaceId: { in: madeWs } } }).catch(() => {});
  await db.workspace.deleteMany({ where: { id: { in: madeWs } } }).catch(() => {});
  await db.user.deleteMany({ where: { id: { in: madeUsers } } }).catch(() => {});
  await db.$disconnect();
}

console.log(`${failed ? "✗" : "✓"} membership trial eval: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
