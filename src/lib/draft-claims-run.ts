import { llm } from "@/lib/llm";
import { askFor, claimsIn, CLAIMS_SYSTEM, settleDraft, type Checked, type Given } from "@/lib/draft-claims";
import { partsOf } from "@/lib/take-out";

/** Read a draft the AI just wrote for figures, studies and client stories nobody gave it (lib/draft-claims.ts). Asks the AI only when there are some; never throws. */
export async function checkDraft(i: { workspaceId: string; model: string | null; body: string; given: Given }): Promise<Checked> {
  const { sanitizeRichHtml } = await import("@/lib/richtext");
  try {
    const parts = partsOf({ body: i.body });
    const claims = claimsIn(parts, i.given);
    if (!claims.length) return { body: i.body, out: [], marked: 0 };
    const res = await llm.complete({
      purpose: "article.claims", model: i.model ?? "", workspaceId: i.workspaceId, maxTokens: 6000, timeoutMs: 90_000,
      system: CLAIMS_SYSTEM, messages: [{ role: "user", content: askFor(parts, claims) }],
    }).catch((e) => { console.warn(`[draft-claims] ${i.workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
    return settleDraft(i.body, i.given, res && res.provider !== "mock" ? (res.content ?? "") : null, sanitizeRichHtml);
  } catch (e) {
    // The draft is paid for: a fault here must not lose it.
    console.error(`[draft-claims] ${i.workspaceId}:`, e instanceof Error ? e.message : e);
    return { body: i.body, out: [], marked: 0 };
  }
}
