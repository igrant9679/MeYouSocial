"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { jobs } from "@/lib/jobs";
import { registerOnboardingJobs } from "@/lib/jobs/onboarding";
import { images } from "@/lib/images";
import { failureSays, pressSays } from "@/lib/press-says";

registerOnboardingJobs();

// The avatar's sections and questions are edited on the channel's page since 2026-12-07 (its Audience group, saved
// by lib/channel-save.ts with a version each time); updateAudienceSectionAction went with the audience page's forms.

/** Fully refresh from latest YouTube data (overwrite, with confirmation). */
export async function refreshAudienceAction(formData: FormData) {
  const channelId = String(formData.get("channelId"));
  const { workspace } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId: workspace.id } });
  if (!channel) return;
  const { ownKeyStop } = await import("@/lib/own-key");
  const noKey = await ownKeyStop(workspace.id);
  if (noKey) redirect(`/channels/${channelId}?flashErr=${encodeURIComponent(noKey)}`);
  await jobs.enqueue("onboarding.audience", { channelId }, { refId: channelId, workspaceId: workspace.id });
  revalidatePath(`/channels/${channelId}`, "layout");
}

/** Generate a representative audience photo. */
export async function generateAudiencePhotoAction(formData: FormData) {
  const channelId = String(formData.get("channelId"));
  const { workspace } = await requireRole("EDITOR");
  const channel = await db.channel.findFirst({
    where: { id: channelId, workspaceId: workspace.id },
    include: { audience: true },
  });
  if (!channel) return;
  const to = `/channels/${channelId}/audience`;
  if (!channel.audience) return pressSays(to, "err", "Describe the audience first; the picture is made from it.");
  let failed: unknown = null;

  const result = await images.generate({
    prompt: `Editorial portrait of the ideal viewer of a ${channel.nicheDescription} channel — natural lighting, warm tones.`,
    aspectRatio: "1:1",
    workspaceId: workspace.id,
  }).catch((e: unknown) => { failed = e; return null; });
  if (!result) return pressSays(to, "err", failureSays("The picture wasn't made.", failed));
  await db.audienceAvatar.update({
    where: { channelId },
    data: { photoUrl: result.url },
  });
  revalidatePath(`/channels/${channelId}`, "layout");
}
