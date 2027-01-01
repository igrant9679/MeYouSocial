import { db } from "@/lib/db";

/**
 * What a Gemini reply cost in tokens. ⚠ Google reports the thinking beside the answer (`candidatesTokenCount` leaves it out) and bills both
 * as output; every other provider's count has it in already. Left out until 2027-01-01, so Usage showed Gemini too cheap.
 */
export const geminiTokens = (u?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } | null) => ({
  inputTokens: u?.promptTokenCount,
  outputTokens: u?.candidatesTokenCount == null && u?.thoughtsTokenCount == null ? undefined : (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0),
});

/**
 * One UsageLog row per AI call (audit SET-02): what Settings → Usage reports
 * per provider and model. Written by the two routers (lib/llm, lib/images), so
 * no caller can forget it. The actor is unknown there — the per-person soft
 * limits count their own rows. Never throws: metering must not cost anyone a
 * generation.
 */
export async function meterAi(row: {
  workspaceId?: string | null;
  action: "ai.text" | "ai.image";
  provider: string;
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  /** What the call was for (E-ENG-07), text calls only. */
  purpose?: string | null;
  /** USD the provider itself reported for the call (OpenRouter only) — stored as millionths, never computed here. */
  costUsd?: number | null;
}): Promise<void> {
  if (!row.workspaceId) return;
  const counted = row.inputTokens != null || row.outputTokens != null;
  const costMicros = row.costUsd != null && Number.isFinite(row.costUsd) && row.costUsd >= 0 ? Math.round(row.costUsd * 1_000_000) : null;
  await db.usageLog
    .create({
      data: {
        workspaceId: row.workspaceId,
        action: row.action,
        provider: row.provider,
        model: row.model ?? null,
        inputTokens: row.inputTokens ?? null,
        outputTokens: row.outputTokens ?? null,
        tokens: counted ? (row.inputTokens ?? 0) + (row.outputTokens ?? 0) : null,
        purpose: row.purpose ?? null,
        costMicros,
      },
    })
    .catch(() => {});
  // A counted text call may cross the workspace's token budget (E-ENG-07);
  // checked at most once a minute per workspace, never throws.
  if (counted && row.action === "ai.text") {
    const { checkTokenBudget } = await import("@/lib/ai-spend");
    await checkTokenBudget(row.workspaceId);
  }
}
