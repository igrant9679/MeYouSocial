// Which voice profile the voice job writes, and what it writes there (2026-12-07, the owner's "continue" on the two
// older Channels problems). The job runs when a channel is first set up AND when "Link and retrain" points a channel at
// a YouTube channel. It used to write the fixed row `voice-<channel>-default` every time, marking it the default without
// unmarking the profile a person had chosen (two defaults), and it wrote the generic starting settings over that row
// BEFORE training, so a retrain that then failed (no key, a model error, too few videos) left a trained voice replaced
// by the starting settings, with no version to go back to. Pure, so scripts/voice-brief-eval.mts checks it.

export type ProfileRow = { id: string; isDefault: boolean; data: string | null };

export type RetrainTarget = {
  /** The row to write. */
  id: string;
  /** The profile as it is now, when there is one: it is kept untouched until a trained answer replaces it. */
  existing: ProfileRow | null;
  /** Mark it the default: only when the channel has no default, so there is never a second. */
  makeDefault: boolean;
};

/** The id the job gave a channel's first voice profile; kept for the rows it already wrote. */
export const firstProfileId = (channelId: string) => `voice-${channelId}-default`;

/**
 * Retraining retrains the voice scripts use: the channel's default profile, whatever its id. A channel with no default
 * gets the job's own row, made the default (a new channel, or one whose default is gone).
 */
export function retrainTarget(channelId: string, profiles: ProfileRow[]): RetrainTarget {
  const chosen = profiles.find((p) => p.isDefault);
  if (chosen) return { id: chosen.id, existing: chosen, makeDefault: false };
  const own = profiles.find((p) => p.id === firstProfileId(channelId)) ?? null;
  return { id: firstProfileId(channelId), existing: own, makeDefault: true };
}

function objectOf(raw: string | null | undefined): Record<string, unknown> {
  try {
    const v = JSON.parse(raw ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * What a trained answer writes over an existing profile: the trained content, with the profile's "_" working notes
 * kept as they were (as the voice page's own retrain keeps them) — a person's refine instruction still applies.
 */
export function retrainedData(existingData: string | null | undefined, trained: Record<string, unknown>): Record<string, unknown> {
  const content = Object.fromEntries(Object.entries(trained).filter(([k]) => !k.startsWith("_")));
  const scratch = Object.fromEntries(Object.entries(objectOf(existingData)).filter(([k]) => k.startsWith("_")));
  return { ...content, ...scratch };
}

/**
 * A retrain that failed, over an existing profile: one that was never trained takes the new reason (its `source` only,
 * so the page says why now); a trained profile, or one with no record of what built it, is left as it was (null).
 */
export function failedRetrainData(existingData: string | null | undefined, source: Record<string, unknown>): Record<string, unknown> | null {
  const d = objectOf(existingData);
  const was = d.source;
  if (!was || typeof was !== "object" || (was as { trained?: unknown }).trained === true) return null;
  return { ...d, source };
}
