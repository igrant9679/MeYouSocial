import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { requireMembership } from "@/lib/acl";
import { elsewhereOr404 } from "@/lib/record-elsewhere";
import { pickActiveChannel } from "@/lib/channel-summary";

export const CHANNEL_COOKIE = "meyousocial_channel";

/** The channel in use: the one picked (the cookie), else the oldest finished one — never an unfinished draft (pickActiveChannel). */
export async function getActiveChannel() {
  const { workspace, membership, user } = await requireMembership();
  const channels = await db.channel.findMany({
    where: { workspaceId: workspace.id },
    orderBy: { createdAt: "asc" },
  });

  if (channels.length === 0) return { workspace, membership, user, channels, active: null };

  const jar = await cookies();
  const fromCookie = jar.get(CHANNEL_COOKIE)?.value;
  const active = pickActiveChannel(channels, fromCookie);
  return { workspace, membership, user, channels, active };
}

/** Loader for a specific channel; 404s if it's not in the caller's workspace. */
export async function requireChannel(channelId: string) {
  const { workspace, user, membership } = await requireMembership();
  const channel = await db.channel.findFirst({
    where: { id: channelId, workspaceId: workspace.id },
  });
  if (!channel) return elsewhereOr404(`/channels/${channelId}`);
  return { channel, workspace, user, membership };
}
