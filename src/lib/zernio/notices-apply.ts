import { after } from "next/server";
import { db } from "@/lib/db";
import { getSetting, setPlatformSetting, setWorkspaceSetting } from "@/lib/settings";
import { getZernioPost, listZernioAccounts } from "@/lib/zernio";
import { OWN, refreshLent, sentThrough } from "@/lib/social/account-shares";
import { accountsAreBack, saveZernioAccount } from "@/lib/zernio/accounts";
import { LAST_NOTICE_KEY, NOTICE_SECRET_KEY, readNotice, verifyNotice, type InboxNotice } from "@/lib/zernio/notices";
import { accountOfV2, postOfV2 } from "@/lib/zernio/v2-shapes";
import { zernioV2 } from "@/lib/zernio/version";

/**
 * What a notice from Zernio changes here, whichever version it came in (2026-12-26).
 *
 * ⚠ EACH THING THAT HAPPENED COUNTS ONCE. While a workspace moves to version 2 both webhooks deliver, and one comment
 * arrives twice under two event ids. The "notices" switch says which version is listened to; the other is answered and
 * put aside. Version 1 is only put aside once version 2 has been heard from the same sender, so a switch turned on
 * before its webhook works loses nothing.
 */
type Reply = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown> = {}): Reply => ({ status: 200, body: { ok: true, ...body } });
const NOT_OURS = "signed for another workspace";

export type LastNotice = { at: string; type: string; test: boolean };
export function readLastNotice(raw: string | null | undefined): LastNotice | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<LastNotice>) : null;
    return v && typeof v.at === "string" && !Number.isNaN(Date.parse(v.at)) ? { at: v.at, type: String(v.type ?? ""), test: v.test === true } : null;
  } catch {
    return null;
  }
}

/** The last version 2 notice from one sender: a workspace's own webhook, or the platform's. */
export async function lastNotice(bound: string | null): Promise<LastNotice | null> {
  const row = bound
    ? await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId: bound, key: LAST_NOTICE_KEY } }, select: { value: true } })
    : await db.setting.findUnique({ where: { key: LAST_NOTICE_KEY }, select: { value: true } });
  return readLastNotice(row?.value);
}

async function heard(bound: string | null, type: string, test: boolean): Promise<void> {
  const was = await lastNotice(bound);
  // Once a minute is enough to say when it last spoke.
  if (was && Date.now() - Date.parse(was.at) < 60_000 && (test || !was.test)) return;
  const value = JSON.stringify({ at: new Date().toISOString(), type, test } satisfies LastNotice);
  await (bound ? setWorkspaceSetting(bound, LAST_NOTICE_KEY, value) : setPlatformSetting(LAST_NOTICE_KEY, value));
}

/** A version 1 delivery that version 2 also brings, and which is therefore put aside. */
export async function heardOnV2(workspaceId: string, bound: string | null): Promise<boolean> {
  return (await zernioV2("notices", workspaceId)) && (await lastNotice(bound)) !== null;
}

/** An account came (back): its record is read from Zernio, and the legs waiting on it go — after the answer. */
export async function accountCameBack(workspaceId: string, profileId: string, accountId: string): Promise<Reply> {
  // Re-read from Zernio rather than trusting the payload's own fields: the signature proves the sender, but listing gives
  // the canonical record (username, display name, active flag) in one shape. The workspace's own key is used — the
  // platform key may belong to another Zernio user now.
  const found = (await listZernioAccounts({ profileId, workspaceId })).find((a) => a.id === accountId);
  if (!found) return ok({ ignored: "account not visible" });
  await saveZernioAccount(workspaceId, found);
  // A connect is the evidence "Reconnect and retry" waits for: the legs waiting on this account go now — after the
  // answer, so Zernio isn't kept waiting on a send (E-SOC-07).
  after(() => accountsAreBack(workspaceId, [found.id]));
  return ok();
}

/** Once the request is answered; at once where there is no request (a script). */
async function afterAnswer(work: () => Promise<void>): Promise<void> {
  try { after(work); } catch { await work(); }
}

const V2_ROW = "v2:";
const SAME_THING_MS = 10 * 60_000;

/**
 * Something someone wrote to us. ⚠ A redelivery is the SAME event and never comes back as unread; and one the other
 * version already brought (the minutes around a switch) is that event too, though its id is another.
 */
export async function recordInbox(workspaceId: string, eventId: string, e: InboxNotice, v2: boolean): Promise<Reply> {
  const id = v2 ? `${V2_ROW}${eventId}` : eventId;
  const preview = e.preview?.trim() ? e.preview.trim().slice(0, 300) : null;
  const twin = await db.socialInboxEvent.findFirst({
    where: {
      workspaceId, kind: e.kind, accountId: e.accountId, preview,
      // With no words to tell two of them apart, who it is from has to match.
      ...(preview ? {} : { authorName: e.authorName?.slice(0, 120) || null }),
      receivedAt: { gte: new Date(Date.now() - SAME_THING_MS) },
      ...(v2 ? { NOT: { eventId: { startsWith: V2_ROW } } } : { eventId: { startsWith: V2_ROW } }),
    },
    select: { id: true },
  });
  if (twin) return ok({ ignored: "already told by the other version" });
  // A review comes by a notice and is found by the hourly look (lib/social/review-watch.ts), each under an id of its own.
  if (e.kind === "review" && await db.socialInboxEvent.findFirst({
    where: {
      workspaceId, kind: "review", accountId: e.accountId,
      OR: [...(e.threadId ? [{ threadId: e.threadId }] : []), ...(e.authorName ? [{ preview, authorName: e.authorName.slice(0, 120), receivedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }] : [])],
    },
    select: { id: true },
  })) return ok({ ignored: "already recorded" });
  // ⚠ Our own comment under our post (the first comment Publisher adds, an answer given in the network's app) is nothing
  // to answer. The networks mostly mark it as ours; where one doesn't, the name does.
  if (e.kind === "comment" && e.authorName) {
    const us = await db.zernioAccount.findFirst({ where: { workspaceId, accountId: e.accountId }, select: { username: true, displayName: true } });
    const plain = (s: string | null | undefined) => (s ?? "").trim().replace(/^@/, "").toLowerCase();
    if (plain(e.authorName) && [us?.username, us?.displayName].some((x) => plain(x) === plain(e.authorName))) return ok({ ignored: "our own comment" });
  }
  const row = { kind: e.kind, platform: (e.platform ?? "").toLowerCase(), accountId: e.accountId, threadId: e.threadId, authorName: e.authorName?.slice(0, 120) || null, preview };
  const fresh = await db.socialInboxEvent.createMany({ data: [{ workspaceId, eventId: id, ...row }], skipDuplicates: true });
  if (!fresh.count) return ok({ ignored: "already recorded" });
  // Engage's kept lists are behind now (SOC-26).
  const { markInboxStale } = await import("@/lib/zernio/inbox-cache");
  await markInboxStale(workspaceId);
  // After the answer: Zernio isn't kept waiting while phones are told.
  await afterAnswer(async () => {
    const { tellAboutArrival } = await import("@/lib/social/message-notices-run");
    await tellAboutArrival(workspaceId, row).catch((x) => console.warn(`[zernio] telling the team about a ${e.kind} failed:`, x));
  });
  return ok({ recorded: e.kind });
}

/**
 * Do this once per event (SOC-15). Zernio redelivers after a timeout or a 5xx; a second post.published moved the leg's
 * posted time to the redelivery, and a second post.failed told people about the same failure again. Recorded before the
 * work, and taken back if the work fails, so a redelivery after our own error is handled rather than skipped.
 */
export async function oncePerEvent(source: string, eventId: string, work: () => Promise<Reply>): Promise<Reply> {
  if (eventId) {
    const fresh = await db.webhookReceipt.create({ data: { source, eventId } }).then(() => true, (e: { code?: string }) => {
      if (e?.code === "P2002") return false;
      throw e;
    });
    if (!fresh) return ok({ ignored: "already handled" });
    if (Math.random() < 0.02) void db.webhookReceipt.deleteMany({ where: { receivedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } }).catch(() => {});
  }
  try {
    return await work();
  } catch (e) {
    if (eventId) await db.webhookReceipt.deleteMany({ where: { source, eventId } }).catch(() => {});
    throw e;
  }
}

/**
 * Re-roll the parent post from its targets, so a per-leg event moves the post between posted / partial / failed instead
 * of leaving whatever the send-time roll-up wrote.
 * ⚠ One rule, shared with the send and the reconcile pass (`rollUpPostStatus`): while a leg is still in flight the post
 * is "publishing", not "partial" — nothing has failed yet.
 */
export async function rollUpAfterNotice(postId: string): Promise<void> {
  const all = await db.socialPostTarget.findMany({ where: { postId } });
  const posted = all.filter((t) => t.status === "posted").length;
  const { rollUpPostStatus } = await import("@/lib/social/leg-outcome");
  const rolled = rollUpPostStatus(all);
  await db.socialPost.update({ where: { id: postId }, data: { status: rolled, ...(posted > 0 ? {} : { publishedAt: null }) } });
  // A leg Zernio reports failed is told at once (E-SOC-22; once a day per post).
  if (rolled === "failed" || rolled === "partial") {
    const { alertSendFailure } = await import("@/lib/social/send-alerts");
    await alertSendFailure(postId);
  }
  const { tellPostSettled } = await import("@/lib/outgoing/send");
  await tellPostSettled(postId);
}

/** One version 2 delivery, from its signature to what it changes. */
export async function handleV2Notice(raw: string, headers: Headers): Promise<Reply> {
  const platformSecret = await getSetting(NOTICE_SECRET_KEY);
  const own = await db.workspaceSetting.findMany({ where: { key: NOTICE_SECRET_KEY, value: { not: "" } }, select: { workspaceId: true, value: true } });
  if (!platformSecret && own.length === 0) return { status: 503, body: { error: "webhook secret not configured" } };
  // A delivery signed with a workspace's own secret can only touch that workspace, as in version 1.
  const bound = platformSecret && verifyNotice(raw, headers, platformSecret) ? null : own.find((s) => verifyNotice(raw, headers, s.value))?.workspaceId;
  if (bound === undefined) return { status: 401, body: { error: "bad signature" } };

  let payload: Record<string, unknown>;
  try { payload = JSON.parse(raw) as Record<string, unknown>; } catch { return { status: 400, body: { error: "bad json" } }; }
  const n = readNotice(payload);
  await heard(bound, String(payload?.type ?? ""), n.kind === "test");
  if (n.kind === "test") return ok({ test: true });
  if (n.kind === "ignored") return ok({ ignored: n.why });

  const mayTouch = async (workspaceId: string): Promise<string | null> =>
    bound && bound !== workspaceId ? NOT_OURS : (await zernioV2("notices", workspaceId)) ? null : "version 1 is listened to here";
  const eventId = (headers.get("webhook-id") ?? String(payload.id ?? "")).slice(0, 200);

  if (n.kind === "account") {
    const ws = n.profileId
      ? await db.workspace.findFirst({ where: { zernioProfileId: n.profileId }, select: { id: true } })
      : await db.zernioAccount.findFirst({ where: { accountId: n.accountId, ...OWN }, select: { workspaceId: true } }).then((a) => (a ? { id: a.workspaceId } : null));
    if (!ws) return ok({ ignored: "unknown profile" });
    const no = await mayTouch(ws.id);
    if (no) return ok({ ignored: no });
    if (n.connected) {
      const profileId = n.profileId || (await db.workspace.findUnique({ where: { id: ws.id }, select: { zernioProfileId: true } }))?.zernioProfileId;
      return profileId ? accountCameBack(ws.id, profileId, n.accountId) : ok({ ignored: "unknown profile" });
    }
    // Version 2 also says "disconnected" of an account that only needs signing in again: what is stored is what the
    // record says, so it reads as "needs reconnecting", with its reason, and not as gone.
    const known = await db.zernioAccount.findFirst({ where: { workspaceId: ws.id, accountId: n.accountId, ...OWN }, select: { id: true } });
    if (!known) return ok({ ignored: "unknown account" });
    if (n.truncated) {
      await db.zernioAccount.update({ where: { id: known.id }, data: { status: "disconnected" } });
      await refreshLent(ws.id, [n.accountId]);
    } else await saveZernioAccount(ws.id, { ...accountOfV2(n.object), ...(n.intentionalAt ? { intentionalDisconnectAt: n.intentionalAt } : {}) });
    return ok();
  }

  if (n.kind === "inbox") {
    // What people write goes to the workspace whose account it is, never to one that borrows it.
    const rows = await db.zernioAccount.findMany({ where: { accountId: n.accountId, ...OWN, ...(bound ? { workspaceId: bound } : {}) }, select: { workspaceId: true, platform: true } });
    if (!rows.length) return ok({ ignored: "unknown account" });
    // As in version 1, one workspace: the first the account belongs to.
    const { workspaceId, platform } = rows[0];
    const no = await mayTouch(workspaceId);
    return no ? ok({ ignored: no }) : recordInbox(workspaceId, eventId, { ...n.event, platform: n.event.platform ?? platform }, true);
  }

  // A post. The payload carries every leg, so each takes the outcome named for it; one too large to send is read back.
  const target = await db.socialPostTarget.findFirst({ where: { providerPostId: n.postId }, select: { postId: true, sentVia: true, post: { select: { workspaceId: true } } } });
  if (!target) {
    // Not an id we hold. It may be a send that never got its answer: our own post id came back with it.
    const ours = n.externalId ? await db.socialPost.findUnique({ where: { id: n.externalId }, select: { id: true, workspaceId: true, status: true, targets: { select: { sentVia: true } } } }) : null;
    if (!ours || (ours.status !== "failed" && ours.status !== "partial")) return ok({ ignored: "unknown post" });
    // Signed for the workspace it was sent through, which may be one that lends this post's account.
    const through = [...new Set(ours.targets.map((t) => sentThrough(t, ours.workspaceId)))];
    const no = await mayTouch(bound && through.includes(bound) ? bound : ours.workspaceId);
    if (no) return ok({ ignored: no });
    const { lookUpUnanswered } = await import("@/lib/social/unanswered");
    const found = await lookUpUnanswered(ours.id);
    return ok({ lookedUp: found.verdict });
  }
  const { workspaceId } = target.post;
  const via = sentThrough(target, workspaceId);
  const no = await mayTouch(via);
  if (no) return ok({ ignored: no });
  return oncePerEvent("zernio-v2", eventId, async () => {
    const { settleLegsFromZernio } = await import("@/lib/social/publish");
    const record = n.object ? postOfV2(n.object) : await getZernioPost(n.postId, via, "v2");
    if (!record) throw new Error("Zernio's record of the post couldn't be read");
    const updated = await settleLegsFromZernio(n.postId, workspaceId, record);
    await rollUpAfterNotice(target.postId);
    return ok({ updated });
  });
}
