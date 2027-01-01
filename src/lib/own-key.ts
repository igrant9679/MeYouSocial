import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { sharedMap } from "@/lib/shared-map";
import { GenerationPausedError } from "@/lib/governance";
import { getOwnSetting } from "@/lib/settings";
import { OWN_KEYS_FOR, OWN_KEY_SENTENCE, ownKeyDigest, payingMember, type OwnKeyKind } from "@/lib/own-key-words";

export { OWN_KEY_SENTENCE, type OwnKeyKind } from "@/lib/own-key-words";

// Paying members use their own AI key (2026-12-29, the owner's "Build it"). A membership's free trial runs on the
// platform's keys under a capped allowance; the first payment lifts the cap, and until this rule the workspace simply
// carried on spending the platform's keys with no limit. Now, for a workspace an active meyousocial.com membership gave
// (`MembershipGrant`, access "workspace") that is no longer on a trial:
// - `getApiKey` (lib/llm/keys.ts) answers with the workspace's own key or one shared with it, never the platform's;
// - with no key that can write, the AI stops and says so (`OwnKeyNeededError`) — never the placeholder writer;
// - the engine goes on publishing, queueing and sending; this is not a pause and not a hold.
// Every other workspace — the owner's own, invited ones, trials — resolves keys exactly as before. The operator can still
// cover a member by sharing a key with their workspace (lib/key-shares.ts): a share counts as their own.

const TTL_MS = 30_000;
const cache = sharedMap<{ needs: boolean; expires: number }>("own-key");

/** Drop the cached rule after a membership change (this replica; others catch up within 30 s). */
export function forgetOwnKeyRule(workspaceId?: string): void {
  if (workspaceId) cache.delete(workspaceId);
  else cache.clear();
}

/** Must this workspace's AI run on its own keys? Never throws: an unreadable row keeps the last answer. */
export async function needsOwnKey(workspaceId: string): Promise<boolean> {
  const hit = cache.get(workspaceId);
  if (hit && hit.expires > Date.now()) return hit.needs;
  try {
    const ws = await db.workspace.findUnique({
      where: { id: workspaceId },
      select: { trialEndsAt: true, membershipGrants: { where: { status: "active", access: "workspace" }, select: { id: true }, take: 1 } },
    });
    const needs = ws ? payingMember({ trialEndsAt: ws.trialEndsAt, ownPlans: ws.membershipGrants.length }) : false;
    cache.set(workspaceId, { needs, expires: Date.now() + TTL_MS });
    return needs;
  } catch (e) {
    console.warn(`[own-key] read failed for ${workspaceId}:`, e instanceof Error ? e.message : e);
    return hit?.needs ?? false;
  }
}

/** Has the workspace a key of its own — saved here, or shared with it — for this kind of work? */
export async function hasOwnKeyFor(workspaceId: string, kind: OwnKeyKind = "text"): Promise<boolean> {
  const values = await Promise.all(OWN_KEYS_FOR[kind].map((k) => getOwnSetting(workspaceId, k)));
  return values.some((v) => v.trim() !== "");
}

/** True when the rule applies and there is no such key: this kind of AI work waits. */
export async function ownKeyMissing(workspaceId: string, kind: OwnKeyKind = "text"): Promise<boolean> {
  // The install-wide mock calls nobody, so there is no key to need.
  if (kind === "text" && env.USE_MOCK_LLM) return false;
  return (await needsOwnKey(workspaceId)) && !(await hasOwnKeyFor(workspaceId, kind));
}

/** The routers' refusal. A pause by another name, so whatever already handles a paused workspace handles this. */
export class OwnKeyNeededError extends GenerationPausedError {
  readonly digest: string;
  constructor(kind: OwnKeyKind = "text") {
    super();
    this.message = OWN_KEY_SENTENCE[kind];
    this.name = "OwnKeyNeededError";
    this.digest = ownKeyDigest(kind);
  }
}

export async function refuseWithoutOwnKey(workspaceId: string, kind: OwnKeyKind = "text"): Promise<void> {
  if (await ownKeyMissing(workspaceId, kind)) throw new OwnKeyNeededError(kind);
}

/** Why this can't start here, for a button that answers in words — or null. */
export async function ownKeyStop(workspaceId: string, kind: OwnKeyKind = "text"): Promise<string | null> {
  return (await ownKeyMissing(workspaceId, kind)) ? OWN_KEY_SENTENCE[kind] : null;
}

/** Every live workspace whose AI waits for a key, for sweeps that span workspaces (lib/jobs). */
export async function workspacesMissingOwnKey(): Promise<string[]> {
  const members = await db.workspace.findMany({
    where: { deletedAt: null, trialEndsAt: null, membershipGrants: { some: { status: "active", access: "workspace" } } },
    select: { id: true },
  });
  const missing = await Promise.all(members.map(async (w) => ((await ownKeyMissing(w.id)) ? w.id : null)));
  return missing.filter((id): id is string => id !== null);
}
