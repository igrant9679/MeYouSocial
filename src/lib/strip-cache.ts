import type { StripCounts } from "@/lib/stage-counts";

/** The stage strip's numbers, kept for ten seconds (`lib/stage-counts.ts`). */
export const stripCache = new Map<string, { at: number; value: StripCounts }>();

/** Something was done here (`writeAudit` calls it): a person who marks a message read sees the tab's number go down with it. */
export const forgetStripCounts = (workspaceId: string): void => void stripCache.delete(workspaceId);
