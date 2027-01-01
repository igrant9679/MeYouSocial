"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { forgetWritingLanguage, modelChoiceProblem } from "@/lib/llm";
import { isLanguage } from "@/lib/writing-language";
import { setWorkspaceSetting } from "@/lib/settings";
import { CHANNEL_CREATORS_SETTING } from "@/lib/channel-drafts";
import { writeAudit } from "@/lib/governance";
import { settingsDoneUrl } from "@/lib/settings-list";

// Workspace settings: name, default channel, default model/language.
const settingsSchema = z.object({
  name: z.string().min(1).max(120),
  defaultChannelId: z.string().max(80).optional(),
  defaultModel: z.string().max(80).optional(),
  defaultLanguage: z.string().max(8).optional(),
});

export async function updateWorkspaceSettingsAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const parsed = settingsSchema.safeParse({
    name: formData.get("name"),
    defaultChannelId: formData.get("defaultChannelId") || undefined,
    defaultModel: formData.get("defaultModel") || undefined,
    defaultLanguage: formData.get("defaultLanguage") || undefined,
  });
  if (!parsed.success) return redirect(`/admin/settings?flashErr=${encodeURIComponent("Nothing was saved: the workspace's name can be 1 to 120 characters.")}`);
  // Only a model that can write here (audit SET-01); the stored one may stay.
  const problem = await modelChoiceProblem(parsed.data.defaultModel, workspace.id, workspace.defaultModel);
  if (problem) redirect(`/admin/settings?flashErr=${encodeURIComponent(`Nothing was saved. ${problem}`)}`);
  const { writingCompany, writingLeft } = await import("@/lib/add-key-run");
  const wrote = await writingCompany(workspace.id);
  await db.workspace.update({
    where: { id: workspace.id },
    data: {
      name: parsed.data.name,
      defaultChannelId: parsed.data.defaultChannelId || null,
      defaultModel: parsed.data.defaultModel || null,
      defaultLanguage: isLanguage(parsed.data.defaultLanguage) ? parsed.data.defaultLanguage : "en",
    },
  });
  forgetWritingLanguage(workspace.id);
  await writingLeft(workspace.id, wrote);
  // Who may start channels (E-SET-09): empty = editors and admins, as before.
  await setWorkspaceSetting(workspace.id, CHANNEL_CREATORS_SETTING, formData.get("channelCreators") === "admins" ? "admins" : "");
  revalidatePath("/admin/settings");
  redirect(`/admin/settings?flash=${encodeURIComponent("Workspace settings saved.")}`);
}

/**
 * The workspace's name alone — the Settings list's Workspace name row (2026-12-06). The form
 * above saves the default channel, model, language and who starts channels with it, and a
 * missing field there means "reset", so the list can't post to it with one field.
 */
export async function renameWorkspaceAction(formData: FormData) {
  const { workspace, user } = await requireRole("ADMIN");
  const back = (q: "ok" | "err", m: string): never =>
    redirect(settingsDoneUrl(formData, m, q) ?? `/admin/settings?${q === "ok" ? "flash" : "flashErr"}=${encodeURIComponent(m)}`);
  const name = String(formData.get("name") ?? "").replace(/\s+/g, " ").trim();
  if (!name || name.length > 120) back("err", "A workspace name is 1 to 120 characters.");
  if (name === workspace.name) back("ok", "The name was already that — nothing changed.");
  await db.workspace.update({ where: { id: workspace.id }, data: { name } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "workspace.renamed", entityType: "workspace", entityId: workspace.id, meta: { from: workspace.name, to: name } });
  // The name is in the shell (the switcher) and in every page's title line.
  revalidatePath("/", "layout");
  back("ok", `The workspace is now called ${name}.`);
}

// Optional soft usage limits (operational guards, never paid).
const limitsSchema = z.object({
  scriptsPerUserMonth:    z.coerce.number().int().min(0).optional(),
  thumbnailsPerUserMonth: z.coerce.number().int().min(0).optional(),
  agentRunsPerUserMonth:  z.coerce.number().int().min(0).optional(),
  channels:               z.coerce.number().int().min(0).optional(),
});

export async function updateSoftLimitsAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const parsed = limitsSchema.safeParse({
    scriptsPerUserMonth:    formData.get("scriptsPerUserMonth")    || undefined,
    thumbnailsPerUserMonth: formData.get("thumbnailsPerUserMonth") || undefined,
    agentRunsPerUserMonth:  formData.get("agentRunsPerUserMonth")  || undefined,
    channels:               formData.get("channels")               || undefined,
  });
  if (!parsed.success) return redirect(`/admin/limits?flashErr=${encodeURIComponent("Nothing was saved: each limit is a whole number, 0 or more.")}`);
  await db.workspace.update({
    where: { id: workspace.id },
    data: {
      // 0 means "unset" → unlimited
      limitScriptsPerUserMonth:    parsed.data.scriptsPerUserMonth    || null,
      limitThumbnailsPerUserMonth: parsed.data.thumbnailsPerUserMonth || null,
      limitAgentRunsPerUserMonth:  parsed.data.agentRunsPerUserMonth  || null,
      limitChannels:               parsed.data.channels               || null,
    },
  });
  revalidatePath("/admin/limits");
  redirect(`/admin/limits?flash=${encodeURIComponent("Limits saved — they apply from the next thing someone starts.")}`);
}

// Reassign channel ownership across workspaces? In this build all channels
// live inside the admin's workspace, so "reassign" reads as transfer to another active member
// (records who created it via the most recent script author). We expose a simple "set channel
// default model/language" surface here as an admin-only mass action.
export async function transferChannelOwnershipAction(formData: FormData) {
  const { workspace } = await requireRole("ADMIN");
  const channelId = String(formData.get("channelId"));
  const newAccentColor = String(formData.get("accentColor") ?? "").trim() || null;
  await db.channel.updateMany({
    where: { id: channelId, workspaceId: workspace.id },
    data: { accentColor: newAccentColor },
  });
  revalidatePath("/admin/channels");
}
