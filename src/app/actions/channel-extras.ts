"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { youtubeFor } from "@/lib/youtube";
import { jobs } from "@/lib/jobs";
import { registerOnboardingJobs } from "@/lib/jobs/onboarding";

registerOnboardingJobs();

// Relink / change the linked YouTube channel; re-trains voice + audience. Since 2026-12-07 it sits in the channel
// page's "About the channel" group and goes back there with what happened.
const aboutBack = (channelId: string, q: string): never => redirect(`/channels/${channelId}?${q}#about`);

export async function relinkYoutubeAction(formData: FormData) {
  const channelId = String(formData.get("channelId"));
  const handle = String(formData.get("handle") ?? "").trim();
  if (!handle) aboutBack(channelId, `err=${encodeURIComponent("Type the YouTube channel's @handle first.")}`);
  const { workspace, user } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!channel) return;

  const found = await youtubeFor(workspace.id).findChannel(handle);
  if (!found) aboutBack(channelId, `err=${encodeURIComponent(`YouTube has no channel for ${handle}. Nothing changed.`)}`);

  await db.channel.update({
    where: { id: channelId },
    data: {
      // ⚠ The NAME is adopted too, which this deliberately did not do before.
      // Onboarding's step 2 sets name+id+handle together; relink only moved the
      // id and handle, so a channel pointed at a new YouTube channel kept the
      // old one's name for ever. That is how a row ended up called
      // "Httpswwwyoutubecomlsimedia" — a mock provider had slugged a pasted URL
      // into the name, and no later relink could ever repair it.
      // The name field is editable directly above this form, so adopting the
      // real one costs nothing and is what "relink" plainly means.
      name: found!.name || channel.name,
      linkedYoutubeId: found!.id,
      linkedYoutubeHandle: found!.handle ?? handle,
      defaultLanguage: found!.language ?? channel.defaultLanguage,
    },
  });
  // Kick off re-training jobs in the background. The voice job retrains the channel's default voice and keeps the one
  // it replaces as a version (lib/voice-retrain.ts); a retrain that fails leaves the voice as it was.
  await jobs.enqueue("onboarding.voice", { channelId, by: user.id }, { refId: channelId, workspaceId: channel.workspaceId });
  await jobs.enqueue("onboarding.audience", { channelId }, { refId: channelId, workspaceId: channel.workspaceId });
  revalidatePath(`/channels/${channelId}`, "layout");
  revalidatePath("/channels");
  const { ownKeyMissing } = await import("@/lib/own-key");
  if (await ownKeyMissing(channel.workspaceId)) {
    aboutBack(channelId, `ok=${encodeURIComponent(`Linked to ${found!.handle ?? handle}. The voice and the audience will be retrained from its videos once this workspace has its own AI key (Settings → Keys).`)}`);
  }
  aboutBack(channelId, `ok=${encodeURIComponent(`Linked to ${found!.handle ?? handle}. The voice and the audience are being retrained from its videos, which takes a minute or two; what they replace is kept as a version.`)}`);
}
// The business/brand toggle (setBusinessChannelAction) became the Style choice in "About the channel" on 2026-12-07.
