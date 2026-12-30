"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { hit } from "@/lib/rate-limit";
import { DEVICE_COOKIE, addDevice, testDevice, thisDeviceId } from "@/lib/device-alerts";

/** Alerts on the reader's own devices (lib/device-alerts.ts). Always self-scoped. */

export type AlertsAnswer = { ok: boolean; text: string };

export async function turnOnAlertsAction(target: { endpoint: string; p256dh: string; auth: string }): Promise<AlertsAnswer> {
  const { user } = await requireMembership();
  if (!(await hit("alertsPerUser", user.id)).ok) return { ok: false, text: "That was a lot of tries. Wait a few minutes, then try again." };
  const t = { endpoint: String(target?.endpoint ?? ""), p256dh: String(target?.p256dh ?? ""), auth: String(target?.auth ?? "") };
  const r = await addDevice(user.id, t, (await headers()).get("user-agent") ?? "", await thisDeviceId(user.id));
  if ("error" in r) return { ok: false, text: r.error };
  (await cookies()).set(DEVICE_COOKIE, r.id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 400 });
  revalidatePath("/notifications");
  return { ok: true, text: "Alerts are on for this device." };
}

export async function testAlertAction(): Promise<AlertsAnswer> {
  const { user } = await requireMembership();
  if (!(await hit("alertsPerUser", user.id)).ok) return { ok: false, text: "That was a lot of tries. Wait a few minutes, then try again." };
  const id = await thisDeviceId(user.id);
  const r = id ? await testDevice(user.id, id) : "missing";
  if (r === "gone") revalidatePath("/notifications");
  if (r === "sent") return { ok: true, text: "Test sent. If nothing shows within a minute, check that this device lets your browser show notifications." };
  if (r === "failed") return { ok: false, text: "The alert service didn't take the test. Try again in a minute." };
  return { ok: false, text: "Alerts have stopped on this device. Turn them on again." };
}

export async function removeAlertDeviceAction(id: string): Promise<AlertsAnswer> {
  const { user } = await requireMembership();
  const mine = await thisDeviceId(user.id);
  await db.alertDevice.deleteMany({ where: { id: String(id), userId: user.id } });
  if (mine === id) (await cookies()).delete(DEVICE_COOKIE);
  revalidatePath("/notifications");
  return { ok: true, text: mine === id ? "Alerts are off for this device." : "Removed. It gets no more alerts." };
}
