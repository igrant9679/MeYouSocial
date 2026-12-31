import { db } from "@/lib/db";
import { llm, resolveUsableModel } from "@/lib/llm";
import { brandContextBlock, motifPromptFor } from "@/lib/motifs";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { buildPrompt, expectedItems, type ScenarioInput } from "@/lib/caption-studio/prompts";
import { checkBatch, parseReply, type CaptionItem, type Flag } from "@/lib/caption-studio/checks";
import { claimFlag, openClaims, typedFor, type Checked } from "@/lib/caption-studio/claims";
import { companyFacts } from "@/lib/unsourced";

/**
 * Run one Caption Studio scenario for a workspace. The client is the
 * workspace itself — its name, profile, brand guardrails and tone — so the
 * doc's "make every caption clearly relevant to the specific client" has
 * something real to stand on.
 *
 * ⚠ The mock is fluent. Its output is never returned as captions: a person
 * would review it, find it plausible, and schedule it to a real feed. No real
 * provider → a plain refusal.
 */
export type GenerateResult =
  | { ok: true; items: CaptionItem[]; flags: Flag[][]; provider: string; model: string }
  | { ok: false; error: string };

/** Every caption's flags: the house rules, and first of all what it states that nobody gave the AI (claims.ts). */
export function flagBatch(input: ScenarioInput | null, items: Checked[], company: string): Flag[][] {
  const previous = input && (input.scenario === "campaign" || input.scenario === "images") ? input.previous : [];
  return checkBatch(items, previous).map((flags, i) => {
    const said = input ? openClaims(items[i], typedFor(input, i), company) : [];
    return said.length ? [claimFlag(said), ...flags] : flags;
  });
}

export async function generateCaptions(workspaceId: string, input: ScenarioInput, actorId: string | null): Promise<GenerateResult> {
  if (await isGloballyPaused(workspaceId)) return { ok: false, error: "AI is paused for this workspace (Settings → Automation), so nothing was generated." };
  const expected = expectedItems(input);
  if (expected.length === 0) return { ok: false, error: "Nothing to write — pick at least one item." };
  if (expected.length > 20) return { ok: false, error: "At most 20 captions in one go — split it into two batches." };

  const [workspace, org, guardrails, tone, company] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true, defaultModel: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, industry: true, audience: true } }),
    brandContextBlock(workspaceId).catch(() => null),
    motifPromptFor(workspaceId, {}, "short").catch(() => null),
    companyFacts(workspaceId),
  ]);
  if (!workspace) return { ok: false, error: "Workspace not found." };

  const { system, user } = buildPrompt(input, {
    name: workspace.name,
    description: org?.description,
    industry: org?.industry,
    audience: org?.audience,
    guardrails,
    tone,
  });
  const model = await resolveUsableModel("", workspaceId, "captions");
  const res = await llm.complete({
    purpose: "captions",
    model,
    system,
    messages: [{ role: "user", content: user }],
    // ⚠ Reasoning models spend a small budget thinking and return EMPTY text
    // (the CLAUDE.md trap) — 8000 leaves room for 20 captions after thought.
    maxTokens: 8000,
    timeoutMs: 150_000,
    temperature: 0.8,
    workspaceId,
  });
  if (res.provider === "mock" || !res.content?.trim()) {
    await writeAudit({ workspaceId, actorId, action: "captions.failed", entityType: "workspace", meta: { scenario: input.scenario, provider: res.provider, reason: "no real AI provider replied" } });
    return { ok: false, error: "No working AI provider replied, so nothing was written. Check the AI key under Settings → Keys." };
  }
  const items = parseReply(res.content, expected);
  if (items.length !== expected.length || items.some((it) => !it.body)) {
    await writeAudit({ workspaceId, actorId, action: "captions.failed", entityType: "workspace", meta: { scenario: input.scenario, provider: res.provider, got: items.length, wanted: expected.length } });
    return { ok: false, error: `The model returned ${items.filter((i) => i.body).length} usable caption${items.length === 1 ? "" : "s"} of the ${expected.length} asked for. Try again.` };
  }
  const flags = flagBatch(input, items, company);
  await writeAudit({ workspaceId, actorId, action: "captions.generated", entityType: "workspace", meta: { scenario: input.scenario, count: items.length, provider: res.provider, claims: flags.filter((f) => f.some((x) => x.code === "claim")).length } });
  return { ok: true, items, flags, provider: String(res.provider ?? "unknown"), model: String(model ?? "") };
}
