import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { PRODUCT } from "@/lib/product";
import { isPushTarget, newPushKeys, sendPush, type PushKeys, type PushOutcome, type PushTarget } from "@/lib/web-push";

/**
 * Alerts on a person's own phone or computer (2026-12-30). lib/web-push.ts is the protocol; this is who gets what.
 *
 * - A device is a PERSON's (`AlertDevice`), turned on by them, on it. Nobody turns one on for someone else. Which kinds
 *   alert them is theirs per workspace (`NotificationPreference.alert`; null = `ALERT_DEFAULT` in lib/notify.ts).
 * - An alert is the bell's own notice, said once: `notify()` sends it after its dedupe, to active members only.
 * - Signing out of a browser takes its alerts with it (the auth `signOut` event reads the cookie below), and so does
 *   somebody else signing in there (`signIn`): a session can also just run out.
 * - Google, Mozilla, Apple and Microsoft carry it sealed; they can't read it.
 * - Publisher's own key pair is made once, on first use, and kept sealed in the platform's settings (`push:vapid`).
 *   ⚠ Never replace it: every device is tied to it and would stop without a word.
 */

export const DEVICE_COOKIE = "mys_alert_device";
export const MAX_DEVICES = 10;
const KEYS = "push:vapid";
/** Who a push service can look up about the sender: the family's public site, never a person's address. */
const SUBJECT = "https://www.meyousocial.com";

let kept: PushKeys | null = null;

function readKeys(v: string | undefined): PushKeys | null {
  if (!v) return null;
  try {
    const k = JSON.parse(v) as Partial<PushKeys>;
    return typeof k.publicKey === "string" && typeof k.privateKey === "string" ? { publicKey: k.publicKey, privateKey: k.privateKey } : null;
  } catch {
    return null;
  }
}

/** Publisher's key pair, made on first use. Null when the stored one can't be opened: it is never written over. */
export async function alertKeys(): Promise<PushKeys | null> {
  if (kept) return kept;
  const read = () => db.setting.findUnique({ where: { key: KEYS } });
  let row = await read();
  if (!row) {
    // Two servers at once: the first row wins and both read it.
    await db.setting.create({ data: { key: KEYS, value: JSON.stringify(newPushKeys()) } }).catch(() => undefined);
    row = await read();
  }
  kept = readKeys(row?.value);
  return kept;
}

/** "Chrome on Windows": enough for a person to know which of their devices it is. */
export function deviceName(userAgent: string): string {
  const has = (r: RegExp) => r.test(userAgent);
  const browser = has(/Edg(A|iOS)?\//) ? "Edge" : has(/OPR\//) ? "Opera" : has(/SamsungBrowser\//) ? "Samsung Internet" : has(/Firefox\/|FxiOS\//) ? "Firefox" : has(/Chrome\/|CriOS\//) ? "Chrome" : has(/Safari\//) || has(/iPhone|iPad/) ? "Safari" : "A browser";
  const on = has(/iPhone/) ? "iPhone" : has(/iPad/) ? "iPad" : has(/Android/) ? "Android" : has(/Windows/) ? "Windows" : has(/CrOS/) ? "ChromeOS" : has(/Macintosh/) ? "Mac" : has(/Linux/) ? "Linux" : null;
  return on ? `${browser} on ${on}` : browser;
}

export type Alert = { title: string; body?: string | null; url: string; tag?: string };

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** What the device is sent. Short: a push service refuses more than 4 KB, and a lock screen shows two lines. */
export function alertMessage(a: Alert): string {
  return JSON.stringify({ title: cut(a.title, 120), body: cut(a.body?.trim() ?? "", 240), url: a.url, tag: a.tag ?? null });
}

/** Where pressing it lands: that person's bell row (it opens in the right workspace and is marked read), else the bell. A path, never an address. */
export function alertPath(rowId: string | null): string {
  return rowId ? `/notifications/open/${encodeURIComponent(rowId)}` : "/notifications?scope=all";
}

async function sendTo(d: PushTarget & { id: string }, message: string, keys: PushKeys): Promise<PushOutcome> {
  const r = await sendPush(d, message, keys, SUBJECT);
  // Kept, marked: the person sees on Notifications that this device stopped, instead of alerts ending without a word.
  if (r === "sent") await db.alertDevice.updateMany({ where: { id: d.id }, data: { lastSentAt: new Date() } });
  if (r === "gone") await db.alertDevice.updateMany({ where: { id: d.id, stoppedAt: null }, data: { stoppedAt: new Date() } });
  return r;
}

/** Each person's alert, to every device they turned on. Returns how many were taken. Never throws. */
export async function alertPeople(workspaceId: string, alerts: Map<string, Alert>): Promise<number> {
  try {
    if (!alerts.size) return 0;
    const { sessionsValidAfter } = await import("@/lib/incident");
    // "Sign everyone out" (incident mode) takes the devices turned on before it, as it takes their sessions.
    const after = await sessionsValidAfter().catch(() => null);
    const devices = await db.alertDevice.findMany({
      where: {
        userId: { in: [...alerts.keys()] }, stoppedAt: null,
        ...(after ? { createdAt: { gte: new Date(after) } } : {}),
        user: { deletedAt: null, memberships: { some: { workspaceId, status: "active" } } },
      },
    });
    if (!devices.length) return 0;
    const [keys, ws] = await Promise.all([alertKeys(), db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } })]);
    if (!keys) return 0;
    const results = await Promise.all(
      devices.map((d) => {
        const a = alerts.get(d.userId)!;
        return sendTo(d, alertMessage({ ...a, body: [ws?.name, a.body?.trim()].filter(Boolean).join(": ") }), keys).catch(() => "failed" as const);
      }),
    );
    return results.filter((r) => r === "sent").length;
  } catch (e) {
    console.warn("[alerts] not sent:", e instanceof Error ? e.message : e);
    return 0;
  }
}

// ── A person's own devices ──────────────────────────────────────────────────

/** A person's devices, newest first. One from before "Sign everyone out" is sent nothing, so it shows as stopped then. */
export async function devicesOf(userId: string) {
  const { sessionsValidAfter } = await import("@/lib/incident");
  const [rows, after] = await Promise.all([
    db.alertDevice.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, select: { id: true, name: true, createdAt: true, stoppedAt: true } }),
    sessionsValidAfter().catch(() => 0),
  ]);
  return rows.map((d) => ({ ...d, stoppedAt: d.stoppedAt ?? (after && d.createdAt.getTime() < after ? new Date(after) : null) }));
}

/** This browser's device, if it is still this person's. */
export async function thisDeviceId(userId: string): Promise<string | null> {
  const id = (await cookies()).get(DEVICE_COOKIE)?.value;
  return id && (await db.alertDevice.count({ where: { id, userId } })) ? id : null;
}

/** Turn this browser on. The address is unique, so a shared browser belongs to whoever turned it on last. Returns why not, or the id. */
export async function addDevice(userId: string, t: PushTarget, userAgent: string, replaces: string | null): Promise<{ id: string } | { error: string }> {
  if (!isPushTarget(t)) return { error: "This browser's alert service isn't one Publisher knows, so alerts weren't turned on." };
  if (replaces) await db.alertDevice.deleteMany({ where: { id: replaces, userId, endpoint: { not: t.endpoint } } });
  if ((await db.alertDevice.count({ where: { userId, endpoint: { not: t.endpoint } } })) >= MAX_DEVICES) return { error: `Alerts are on for ${MAX_DEVICES} devices. Remove one below first.` };
  const data = { userId, p256dh: t.p256dh, auth: t.auth, name: deviceName(userAgent), stoppedAt: null, createdAt: new Date() };
  const row = await db.alertDevice.upsert({ where: { endpoint: t.endpoint }, create: { ...data, endpoint: t.endpoint }, update: data, select: { id: true } });
  return { id: row.id };
}

export async function testDevice(userId: string, id: string): Promise<PushOutcome | "missing"> {
  const [d, keys, theirs] = await Promise.all([db.alertDevice.findFirst({ where: { id, userId } }), alertKeys(), devicesOf(userId)]);
  // A stopped one would take the test and then nothing else.
  if (!d || !keys || theirs.find((x) => x.id === id)?.stoppedAt) return "missing";
  return sendTo(d, alertMessage({ title: "Alerts work on this device", body: `${PRODUCT} will tell you here when something needs you.`, url: "/notifications#alerts", tag: "test" }), keys);
}

/** Someone signed in here: alerts still on from another person, whose session ended without signing out, go. */
export async function forgetSomeoneElsesDevice(userId: string): Promise<void> {
  const jar = await cookies();
  const id = jar.get(DEVICE_COOKIE)?.value;
  if (!id) return;
  const { count } = await db.alertDevice.deleteMany({ where: { id, userId: { not: userId } } });
  if (count) jar.delete(DEVICE_COOKIE);
}

/** Signing out: this browser's alerts end with it. */
export async function forgetThisDevice(): Promise<void> {
  const jar = await cookies();
  const id = jar.get(DEVICE_COOKIE)?.value;
  if (!id) return;
  await db.alertDevice.deleteMany({ where: { id } });
  jar.delete(DEVICE_COOKIE);
}
