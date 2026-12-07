"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/acl";
import { CHANNEL_COOKIE } from "@/lib/channel";

/** Persist the active-channel cookie. Returns the channel's name, or null when it isn't this workspace's. */
async function pickChannel(formData: FormData): Promise<string | null> {
  const channelId = String(formData.get("channelId") ?? "");
  const { workspace } = await requireMembership();
  const channel = await db.channel.findFirst({
    where: { id: channelId, workspaceId: workspace.id },
  });
  if (!channel) return null;
  const jar = await cookies();
  jar.set(CHANNEL_COOKIE, channel.id, { httpOnly: true, sameSite: "lax", path: "/" });
  return channel.name;
}

/** The Channels list's "Use this channel" (2026-12-07): sets the channel in use and says what that changes. */
export async function setActiveChannelAction(formData: FormData) {
  const name = await pickChannel(formData);
  if (!name) redirect(`/channels?flashErr=${encodeURIComponent("That channel isn't in this workspace any more.")}`);
  revalidatePath("/", "layout");
  redirect(`/channels?flash=${encodeURIComponent(`${name} is now the channel in use. Ideas, Scripts and Video open on it.`)}`);
}

/**
 * Switch the active channel AND land on the same sub-page of the chosen one —
 * the channel pages' own switcher (One-Loop step 6; the header one is gone).
 * `to` is computed client-side from the current path; only a channel path is
 * honoured, so a stray value cannot redirect anywhere else.
 */
export async function switchChannelAction(formData: FormData) {
  await pickChannel(formData);
  const to = String(formData.get("to") ?? "");
  if (/^\/channels\/[A-Za-z0-9_-]+(\/[A-Za-z0-9_/-]*)?$/.test(to)) redirect(to);
}
