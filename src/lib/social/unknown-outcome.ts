/**
 * A social leg whose outcome we never learned: the request to Zernio timed
 * out, or the send was interrupted before Zernio answered. It may be live.
 * Retry warns for these rather than offering a blind re-send (audit SOC-12);
 * the older wording on rows from before 2026-10-27 ("aborted due to timeout")
 * counts too.
 */
export const MAY_HAVE_POSTED = "may have posted anyway";

/**
 * Why a leg failed, as it is stored. ⚠ A thread is posted one by one: when one is refused the ones before it stay live,
 * and a retry posts them all again (Zernio's docs, 2026-12-25). So a failed thread always reads as "may have posted".
 */
export function legFailure(error: string, thread: boolean): string {
  if (!thread || mayHavePosted(error)) return error.slice(0, 500);
  return `${error.slice(0, 380).replace(/[.\s]+$/, "")}. It was a thread, so its first posts ${MAY_HAVE_POSTED}: a retry sends them all again.`;
}

export function mayHavePosted(error: string | null | undefined): boolean {
  return !!error && (error.includes(MAY_HAVE_POSTED) || /timed? ?out|aborted/i.test(error));
}

/** A leg whose send was never answered: failed, no Zernio id, and a reason that says it may be out. */
export function isUnanswered(leg: { status: string; providerPostId: string | null; error: string | null }): boolean {
  return leg.status === "failed" && !leg.providerPostId && mayHavePosted(leg.error);
}
