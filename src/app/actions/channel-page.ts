"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { canAdmin, requireRole } from "@/lib/acl";
import { applyChannelSave } from "@/lib/channel-save";
import { parseChannelSave, type GroupKey } from "@/lib/channel-summary";

/** What a channel page's Save says when it refuses: the sentence, the group it opens, and when (so the same refusal twice still shows). */
export type ChannelSaveState = { error: string | null; group: GroupKey | null; at: number };

/**
 * A channel's ONE "Save changes" (2026-12-07, the owner's "Build Channels"): the page posts what changed as
 * `payload` (lib/channel-summary.ts savePayload). Read back through the same rules the page applies
 * (parseChannelSave), written by lib/channel-save.ts. A refusal comes back as state, so the person's typing stays on
 * the page; a save goes back to the channel with the notice, opened at the first group it changed.
 *
 * It replaced six Saves: the channel settings form, the business toggle, the thumbnail form, the audience page's
 * five section forms, Memory's add and forget, and the suggestions form. EDITOR to call; Suggestions from viewers
 * needs an admin, checked before anything is written.
 */
export async function saveChannelAction(_prev: ChannelSaveState, formData: FormData): Promise<ChannelSaveState> {
  const { user, workspace, membership } = await requireRole("EDITOR");
  const channelId = String(formData.get("channelId") ?? "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(channelId)) return { error: "That channel isn't in this workspace any more.", group: null, at: Date.now() };
  const parsed = parseChannelSave(String(formData.get("payload") ?? ""));
  if (!parsed.ok) return { error: parsed.error, group: parsed.group, at: Date.now() };
  const res = await applyChannelSave({ workspaceId: workspace.id, userId: user.id, isAdmin: canAdmin(membership.role), channelId, save: parsed.save });
  if ("error" in res) return { error: res.error, group: res.group, at: Date.now() };
  revalidatePath(`/channels/${channelId}`, "layout");
  revalidatePath("/channels");
  redirect(`/channels/${channelId}?ok=${encodeURIComponent(res.ok)}${res.anchor ? `#${res.anchor}` : ""}`);
}
