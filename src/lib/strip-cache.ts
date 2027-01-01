import type { StripCounts } from "@/lib/stage-counts";

/**
 * The stage strip's numbers, kept for ten seconds (`lib/stage-counts.ts`).
 * On globalThis: a page and the action a person presses are separate bundles, and both must see the one map.
 */
type Kept = { at: number; value: StripCounts };
const shared = globalThis as unknown as { __stripCounts?: { kept: Map<string, Kept>; forgotten: Map<string, number> } };
const store = (shared.__stripCounts ??= { kept: new Map(), forgotten: new Map() });

export async function keptStripCounts(workspaceId: string, ttlMs: number, count: () => Promise<StripCounts>): Promise<StripCounts> {
  const hit = store.kept.get(workspaceId);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value;
  const before = store.forgotten.get(workspaceId) ?? 0;
  const value = await count();
  // Something was done while this was counted: it may be the number from before, so it isn't kept.
  if ((store.forgotten.get(workspaceId) ?? 0) === before) store.kept.set(workspaceId, { at: Date.now(), value });
  return value;
}

/** Something was done here (`writeAudit` calls it): a person who marks a message read sees the tab's number go down with it. */
export function forgetStripCounts(workspaceId: string): void {
  store.kept.delete(workspaceId);
  store.forgotten.set(workspaceId, (store.forgotten.get(workspaceId) ?? 0) + 1);
}
