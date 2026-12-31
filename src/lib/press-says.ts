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

/** No AI answered: what didn't happen, then the reason as far as it is known (a refusing provider is named). */
export async function noAnswerSays(workspaceId: string, outcome: string): Promise<string> {
  const { whyNoAiReply } = await import("@/lib/llm/provider-health");
  return `${outcome} ${await whyNoAiReply(workspaceId)}`;
}

/** What a picture or a voice maker said when it failed, short enough to show. */
export const failureSays = (outcome: string, e: unknown): string =>
  `${outcome} ${(e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").trim().slice(0, 220)}`.trim();
