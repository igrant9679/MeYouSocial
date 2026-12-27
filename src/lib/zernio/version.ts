import { getSetting } from "@/lib/settings";

/**
 * Which version of Zernio's API each part of Publisher uses (2026-12-26). Version 1 gets fixes until 7 March 2027 and
 * new features are version 2 only, so the calls move in four stages, each with its own switch, each off until the
 * operator turns it on under Settings → Connections — for one workspace first, or for every one.
 *
 * ⚠ One platform setting, never a workspace's: which API a tenant's posts go through is the operator's to say.
 * ⚠ A switch says what NEW work uses. A send that got no answer is asked about, and repeated, on the version it was
 * first sent on, whatever the switch says now (lib/social/send-attempt.ts).
 */
export const ZERNIO_V2_KEY = "zernio:v2";

export const ZERNIO_STAGES = ["reads", "engage", "notices", "sending"] as const;
export type ZernioStage = (typeof ZERNIO_STAGES)[number];
/** Every workspace, or the ids of the ones on version 2. */
export type StageScope = "all" | string[];
export type StageScopes = Record<ZernioStage, StageScope>;

export function readStages(raw: string | null | undefined): StageScopes {
  let v: unknown = null;
  try { v = raw ? JSON.parse(raw) : null; } catch { /* unreadable = version 1 */ }
  const of = (stage: ZernioStage): StageScope => {
    const s = v && typeof v === "object" ? (v as Record<string, unknown>)[stage] : null;
    if (s === "all") return "all";
    return Array.isArray(s) ? [...new Set(s.filter((x): x is string => typeof x === "string" && x !== ""))] : [];
  };
  return { reads: of("reads"), engage: of("engage"), notices: of("notices"), sending: of("sending") };
}

export function stageOn(scopes: StageScopes, stage: ZernioStage, workspaceId: string | null | undefined): boolean {
  const s = scopes[stage];
  return s === "all" || (!!workspaceId && s.includes(workspaceId));
}

export type StageChoice = "v1" | "here" | "all";

/** The setting after one choice: version 1 everywhere, version 2 here as well as wherever it was already, or everywhere. */
export function withStage(scopes: StageScopes, stage: ZernioStage, choice: StageChoice, workspaceId: string): StageScopes {
  const was = scopes[stage];
  const next: StageScope = choice === "all" ? "all" : choice === "v1" ? [] : was === "all" ? [workspaceId] : [...new Set([...was, workspaceId])];
  return { ...scopes, [stage]: next };
}

/** Is this stage on version 2 for this workspace? With no workspace (the platform's own calls), only when it is on for all. */
export async function zernioV2(stage: ZernioStage, workspaceId?: string | null): Promise<boolean> {
  return stageOn(readStages(await getSetting(ZERNIO_V2_KEY).catch(() => "")), stage, workspaceId);
}
