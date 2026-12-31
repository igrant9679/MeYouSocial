/**
 * What is said when a paying member's workspace has no AI key of its own (2026-12-29, lib/own-key.ts), and the rule in one
 * line. No imports: the error page is a client component and reads the same words.
 */
export type OwnKeyKind = "text" | "image" | "video";

/** The settings whose own (or shared) value lets each kind of work run. */
export const OWN_KEYS_FOR: Record<OwnKeyKind, readonly string[]> = {
  text: ["api_key:anthropic", "api_key:google", "api_key:openrouter"],
  image: ["api_key:openai", "api_key:google"],
  video: ["api_key:google"],
};

/** Paying = an active membership gave this workspace, and it isn't on that membership's free trial. */
export function payingMember(ws: { trialEndsAt: Date | null; ownPlans: number }): boolean {
  return ws.ownPlans > 0 && !ws.trialEndsAt;
}

export const OWN_KEY_SENTENCE: Record<OwnKeyKind, string> = {
  text: "This workspace needs its own AI key before Publisher's AI can work here. Memberships run on the member's own key once the first payment is made. An admin can add an Anthropic, Google or OpenRouter key under Settings → Keys.",
  image: "This workspace needs its own OpenAI or Google key before pictures can be made. An admin can add one under Settings → Keys.",
  video: "This workspace needs its own Google key before video can be rendered. An admin can add one under Settings → Keys.",
};

/** An error's `digest` survives to the browser in production, where its message doesn't — so the error page can say why. */
const DIGEST = "OWN_KEY_NEEDED:";
/** The digest of a refusal because the workspace is paused or on hold. */
export const PAUSED_DIGEST = "mys-paused";
export const ownKeyDigest = (kind: OwnKeyKind): string => `${DIGEST}${kind}`;
export function ownKeyKindOf(digest: string | undefined): OwnKeyKind | null {
  // Next may add its own "@code" after a digest it keeps.
  const kind = digest?.startsWith(DIGEST) ? digest.slice(DIGEST.length).split("@")[0] : "";
  return Object.hasOwn(OWN_KEY_SENTENCE, kind) ? (kind as OwnKeyKind) : null;
}
