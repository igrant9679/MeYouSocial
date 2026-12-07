import type { AudienceAvatar, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readJson, writeJson } from "@/lib/db/json";
import { modelChoiceProblem } from "@/lib/llm";
import { writeAudit } from "@/lib/governance";
import { audienceSnapshot, saveVersion } from "@/lib/profile-versions";
import {
  AUDIENCE_SECTIONS,
  THUMB_FIELDS,
  groupDef,
  refusedFor,
  saveGroups,
  type ChannelSave,
  type GroupKey,
} from "@/lib/channel-summary";

/**
 * A channel page's one Save (2026-12-07, the owner's "Build Channels"): writes what the page posted and nothing
 * else (lib/channel-summary.ts savePayload).
 *
 * - Everything is checked BEFORE anything is written: who may change each group (Suggestions from viewers: an
 *   admin; the rest: an editor — an editor's save that touches the admin's group is refused whole), that the voice
 *   profile, template and model named can be used here, and that a new form address is free. A refused save writes
 *   nothing. The writes are ONE transaction, so a save that fails part-way leaves the channel as it was.
 * - Only the fields that changed are written. "What sets it apart" is never emptied: a channel without it is an
 *   unfinished draft (lib/channel-drafts.ts), and the old Settings form turned a finished channel back into one
 *   when the box was cleared.
 * - An edit of the audience keeps a version (E-SET-07), as the audience page's own edits do, so it can be restored
 *   there.
 */

export type ChannelSaveResult = { ok: string; anchor: string | null } | { error: string; group: GroupKey | null };

const RELOAD = "Something on this channel changed while you were editing. Reload the page to see it as it is now; your typing here is still on screen.";

export async function applyChannelSave(input: {
  workspaceId: string;
  userId: string;
  isAdmin: boolean;
  channelId: string;
  save: ChannelSave;
}): Promise<ChannelSaveResult> {
  const { workspaceId, userId, isAdmin, channelId, save } = input;

  const refused = refusedFor(save, isAdmin);
  if (refused.length) {
    return { error: `Only an admin can change ${refused.map((g) => groupDef(g).title.toLowerCase()).join(", ")}. Your other changes were not saved either.`, group: refused[0] };
  }
  const groups = saveGroups(save);
  if (!groups.length) return { ok: "There was nothing new to save.", anchor: null };

  const channel = await db.channel.findFirst({ where: { id: channelId, workspaceId } });
  if (!channel) return { error: "That channel isn't in this workspace any more.", group: null };

  // ── Check everything first ────────────────────────────────────────────────
  if (save.about?.apart !== undefined && !save.about.apart) return { error: RELOAD, group: "about" };

  if (save.voice) {
    const p = await db.voiceProfile.findFirst({ where: { id: save.voice.profileId, channelId }, select: { id: true } });
    if (!p) return { error: RELOAD, group: "voice" };
  }

  if (save.defaults?.template) {
    const t = await db.template.findFirst({ where: { id: save.defaults.template, OR: [{ channelId }, { channelId: null }] }, select: { id: true } });
    if (!t) return { error: RELOAD, group: "defaults" };
  }
  if (save.defaults?.model !== undefined) {
    // Only a model that can write here (audit SET-01); the stored one may stay.
    const problem = await modelChoiceProblem(save.defaults.model, workspaceId, channel.defaultModel);
    if (problem) return { error: `Nothing was saved. ${problem}`, group: "defaults" };
  }

  if (save.subs?.slug) {
    const taken = await db.channel.findFirst({ where: { submitSlug: save.subs.slug, id: { not: channelId } }, select: { id: true } });
    if (taken) return { error: `/submit/${save.subs.slug} is taken. Pick another address.`, group: "subs" };
  }

  // ── Write ─────────────────────────────────────────────────────────────────
  const data: Record<string, unknown> = {};
  const a = save.about;
  if (a?.name !== undefined) data.name = a.name;
  if (a?.style !== undefined) data.presentationStyle = a.style || null;
  if (a?.niche !== undefined) data.nicheDescription = a.niche || null;
  if (a?.apart !== undefined) data.differentiation = a.apart;
  const d = save.defaults;
  if (d?.template !== undefined) data.defaultTemplateId = d.template || null;
  if (d?.lang !== undefined) data.defaultLanguage = d.lang || "en";
  if (d?.model !== undefined) data.defaultModel = d.model || null;
  if (d?.narration !== undefined) data.voiceId = d.narration || null;
  const t = save.thumbnails;
  if (t) {
    const changed = THUMB_FIELDS.filter((k) => t[k] !== undefined);
    if (changed.length) {
      // Other keys in the config (written elsewhere) stay as they are.
      const cfg = readJson<Record<string, unknown>>(channel.thumbnailConfig, {});
      for (const k of changed) cfg[k] = t[k];
      data.thumbnailConfig = writeJson(cfg);
    }
    if (t.limit !== undefined) data.limitThumbnailsPerMonth = t.limit;
  }
  if (save.subs?.open !== undefined) data.submissionsOpen = save.subs.open;
  if (save.subs?.slug !== undefined) data.submitSlug = save.subs.slug || null;

  const writes: Prisma.PrismaPromise<unknown>[] = [];
  if (Object.keys(data).length) writes.push(db.channel.update({ where: { id: channelId }, data }));
  if (save.voice) {
    writes.push(
      db.voiceProfile.updateMany({ where: { channelId }, data: { isDefault: false } }),
      db.voiceProfile.update({ where: { id: save.voice.profileId }, data: { isDefault: true } }),
    );
  }
  let audienceAt = -1;
  const before = save.audience ? await db.audienceAvatar.findUnique({ where: { channelId } }) : null;
  if (save.audience) {
    const fields: Record<string, string> = {};
    // An edited section is the person's own words: it stops being the generic placeholder.
    for (const k of AUDIENCE_SECTIONS) {
      const v = save.audience.sections?.[k];
      if (v !== undefined) fields[k] = writeJson({ summary: v });
    }
    if (save.audience.questions) fields.keyQuestions = writeJson(save.audience.questions);
    audienceAt = writes.push(db.audienceAvatar.upsert({ where: { channelId }, update: fields, create: { channelId, ...fields } })) - 1;
  }
  if (save.memory?.remove.length) writes.push(db.channelMemoryEntry.deleteMany({ where: { id: { in: save.memory.remove }, channelId } }));
  if (save.memory?.add.length) writes.push(db.channelMemoryEntry.createMany({ data: save.memory.add.map((body) => ({ channelId, body })) }));

  let done: unknown[];
  try {
    done = await db.$transaction(writes);
  } catch (e) {
    // The address is unique across the install: another channel can take it between the check and the write.
    const taken = (e as { code?: string }).code === "P2002" && !!save.subs?.slug;
    return { error: taken ? `/submit/${save.subs!.slug} is taken. Pick another address.` : `Nothing was saved. ${RELOAD}`, group: taken ? "subs" : null };
  }

  if (audienceAt >= 0) {
    const avatar = done[audienceAt] as AudienceAvatar;
    await saveVersion({ kind: "audience", profileId: avatar.id, channelId, snapshot: audienceSnapshot(avatar), label: "Edited on the channel page", userId, before: before ? audienceSnapshot(before) : null }).catch(() => {});
  }

  // A door to the internet opened or moved is worth a line in the audit log (E-SET-08).
  if (save.subs) {
    await writeAudit({ workspaceId, actorId: userId, action: "channel.suggestions_form", entityType: "channel", entityId: channelId, meta: { open: save.subs.open, slug: save.subs.slug } }).catch(() => {});
  }

  const name = (a?.name ?? channel.name).trim();
  return {
    ok: `Saved. Scripts for ${name} use it from now on; scripts already written don't change.`,
    anchor: groupDef(groups[0]).anchor,
  };
}
