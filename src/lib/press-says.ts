import { redirect } from "next/navigation";

/**
 * How a pressed button ends: with a sentence, shown at the top of the page it came from (`FlashBanner`).
 *
 * ⚠ A bare `return;` leaves the page exactly as it was, which reads as "it worked" or as a dead button. Whatever a
 * person pressed that asks an AI says what it made, or why it made nothing (`npm run eval:press-says`).
 *
 * `to` is an address of ours, with its own query and anchor if it has them.
 */
export function pressSays(to: string, kind: "ok" | "err", text: string): never {
  const [path, anchor] = to.split("#");
  const says = `${kind === "ok" ? "flash" : "flashErr"}=${encodeURIComponent(text.slice(0, 400))}`;
  redirect(`${path}${path.includes("?") ? "&" : "?"}${says}${anchor ? `#${anchor}` : ""}`);
}

/** Everything is paused: the AI isn't asked. */
export const PAUSED_SAYS = "Everything is paused (Settings → Automation), so the AI isn't run — resume to use this.";

/**
 * Why no AI runs here now, in a sentence: a hold, the pause switch, or a member's missing key. Null when it may.
 * ⚠ Asked before anything is stored or looked up: the router refuses with an error, which ended on the error page with the
 * work half done.
 */
export async function aiStop(workspaceId: string, kind: "text" | "image" = "text"): Promise<string | null> {
  const [{ GenerationPausedError, refuseGenerationIfStopped }, { refuseWithoutOwnKey }] = await Promise.all([import("@/lib/governance"), import("@/lib/own-key")]);
  try {
    await refuseGenerationIfStopped(workspaceId);
    await refuseWithoutOwnKey(workspaceId, kind);
    return null;
  } catch (e) {
    if (e instanceof GenerationPausedError) return e.message;
    throw e;
  }
}

/** The same for a pressed button: back to `to` with the reason. */
export async function stopWithoutAi(workspaceId: string, to: string): Promise<void> {
  const why = await aiStop(workspaceId);
  if (why) pressSays(to, "err", why);
}

/** No AI answered: what didn't happen, then the reason as far as it is known (a refusing provider is named). */
export async function noAnswerSays(workspaceId: string, outcome: string, unsure = false): Promise<string> {
  const { whyNoAiReply } = await import("@/lib/llm/provider-health");
  return `${outcome} ${await whyNoAiReply(workspaceId, unsure)}`;
}

/** A provider's own words out of its error: "ElevenLabs HTTP 401: {json}" was shown as it came (until 2026-12-31). */
function plainFailure(raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  const who = text.match(/ElevenLabs|OpenAI|Google/)?.[0] ?? "The provider";
  // The detail can be cut off by whoever threw it, so the closing quote may be missing.
  const said = text.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)/)?.[1]?.replace(/\\n/g, " ").replace(/\\(.)/g, "$1").trim();
  // ⚠ ElevenLabs answers 401 for a used-up quota too: only a word about the key makes it the key.
  if (/HTTP 401/.test(text) && (!said || /api.?key|unauthori|authenticat/i.test(said))) return `${who} rejected the key. Check it under Settings → Keys.`;
  return (said ? `${who} answered: ${said}` : text).slice(0, 220);
}

/** What a picture or a voice maker said when it failed, short enough to show. */
export const failureSays = (outcome: string, e: unknown): string =>
  `${outcome} ${plainFailure(e instanceof Error ? e.message : String(e))}`.trim();
