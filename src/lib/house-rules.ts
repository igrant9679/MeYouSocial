import { db } from "@/lib/db";
import { settingsFrom } from "@/lib/settings";
import { shareRowKey } from "@/lib/settings-groups";
import { rulesFrom } from "@/lib/social/brand-check";

/**
 * The Tone guardrails that count in this workspace: its own, or those of the workspace that shares its writing rules with
 * it (lib/settings-shares.ts). ⚠ Never read `BrandKit.toneGuardrails` for a workspace anywhere else, or a shared rule is
 * told to one writer and not to the next.
 */
export async function houseRules(workspaceId: string): Promise<string | null> {
  const from = await settingsFrom(workspaceId, "rules");
  const kit = await db.brandKit.findUnique({ where: { workspaceId: from?.id ?? workspaceId }, select: { toneGuardrails: true } });
  return kit?.toneGuardrails ?? null;
}

/** The workspaces with at least one rule to check against, their own or a shared one: what the minute passes go through. */
export async function workspacesWithRules(): Promise<string[]> {
  const [kits, shares] = await Promise.all([
    db.brandKit.findMany({ where: { toneGuardrails: { not: null } }, select: { workspaceId: true, toneGuardrails: true } }),
    db.keyShare.findMany({ where: { key: shareRowKey("rules"), from: { deletedAt: null } }, select: { fromWorkspaceId: true, toWorkspaceId: true } }),
  ]);
  const written = new Set(kits.filter((k) => rulesFrom(k.toneGuardrails).length > 0).map((k) => k.workspaceId));
  const takes = new Set(shares.map((s) => s.toWorkspaceId));
  return [...[...written].filter((id) => !takes.has(id)), ...shares.filter((s) => written.has(s.fromWorkspaceId)).map((s) => s.toWorkspaceId)];
}
