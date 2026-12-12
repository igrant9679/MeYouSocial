import { db } from "@/lib/db";
import { llm } from "@/lib/llm";
import { whyNoAiReply } from "@/lib/llm/provider-health";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { syncNewPhrases } from "@/lib/keyword-volumes";
import { stripListMarker } from "@/lib/list-marker";

/**
 * AI keyword discovery grounded in the org profile; dedupes against existing. The Keywords page, Elsie and AI apps
 * (/api/mcp) all run this one: it answers in words and never redirects or reads a session. Until 2026-12-12 Elsie ran the
 * page's button, whose last step is a redirect, so she said "error: NEXT_REDIRECT" even when the keywords had been added.
 * Every outcome says what happened (tracker #19): paused, refused, nothing usable, or N added.
 */
export async function discoverKeywords(workspaceId: string): Promise<{ ok: boolean; said: string }> {
  if (await isGloballyPaused(workspaceId)) return { ok: false, said: "Automation is paused for this workspace, so the AI isn't called until it's resumed." };
  const [org, existing] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId } }),
    db.keyword.findMany({ where: { workspaceId }, select: { phrase: true }, take: 100 }),
  ]);

  const system =
    "You are an SEO strategist. Respond ONLY with a JSON array: " +
    '[{"phrase": string, "tier": 1|2|3|4, "intent": "informational"|"commercial"|"transactional"|"navigational", "cluster": string}]. ' +
    "Tier 1 = head terms, 4 = specific long-tail. Cluster = short topical group name. " +
    "No search-volume numbers — you do not have that data (a search-data provider fills them in afterwards). Lowercase phrases.";
  const prompt = [
    org?.description
      ? `Organization: ${org.description}${org.industry ? ` Industry: ${org.industry}.` : ""}${org.audience ? ` Audience: ${org.audience}.` : ""}`
      : "No org profile set — propose broadly useful business keywords and note grounding is missing.",
    existing.length ? `Do not repeat: ${existing.map((k) => k.phrase).join(", ")}` : null,
    "Propose 12 keywords across tiers 1-4 in 2-4 clusters.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await llm.complete({
    purpose: "keywords",
    // A model this workspace can reach (the channel/workspace/env chain).
    model: "",
    system,
    messages: [{ role: "user", content: prompt }],
    // ⚠ 8000, not 1500 — the documented reasoning-model trap (CLAUDE.md). Both
    // real tenants sit on a gemini `-pro` model, which spends its budget
    // thinking before it emits: at 1500 this returned EMPTY, the JSON match
    // failed, and the action silently created nothing. The audit trail agrees —
    // `keywords.ai_discovery` has never been written in any workspace.
    maxTokens: 8000,
    timeoutMs: 120_000,
    workspaceId,
  });
  // ⚠ Mock keywords are fluent garbage a person would then build a strategy on.
  // Same rule as ideation and SEO: refuse, say so, store nothing.
  if (res.provider === "mock") {
    await writeAudit({
      workspaceId,
      action: "keywords.discovery_failed",
      entityType: "keyword",
      meta: { provider: "mock", reason: "provider unavailable — refused to store mock keywords" },
    });
    return { ok: false, said: `Nothing was generated. ${await whyNoAiReply(workspaceId)}` };
  }
  let rows: Array<{ phrase?: string; tier?: number; intent?: string; cluster?: string }> = [];
  try {
    const m = res.content.match(/\[[\s\S]*\]/);
    rows = m ? JSON.parse(m[0]) : [];
  } catch {
    rows = [];
  }
  const before = await db.keyword.count({ where: { workspaceId } });
  const written: string[] = [];
  for (const r of rows.slice(0, 12)) {
    // stripListMarker: the model writes JSON but still leaves "- " inside the
    // value — the same artefact that put a dash in a published title (A3).
    const phrase = typeof r.phrase === "string" ? stripListMarker(r.phrase).toLowerCase().slice(0, 120).trim() : "";
    if (!phrase) continue;
    written.push(phrase);
    await db.keyword.upsert({
      where: { workspaceId_phrase: { workspaceId, phrase } },
      update: {},
      create: {
        workspaceId,
        phrase,
        tier: typeof r.tier === "number" && r.tier >= 1 && r.tier <= 4 ? r.tier : 3,
        intent: ["informational", "commercial", "transactional", "navigational"].includes(r.intent ?? "") ? r.intent : null,
        cluster: typeof r.cluster === "string" ? r.cluster.trim().slice(0, 80) || null : null,
      },
    });
  }
  // New rows only — the upsert leaves a phrase that was already here untouched.
  const created = (await db.keyword.count({ where: { workspaceId } })) - before;
  await writeAudit({
    workspaceId,
    action: "keywords.ai_discovery",
    entityType: "keyword",
    meta: { created },
  });
  // The model proposes phrases; only the provider may attach numbers to them.
  await syncNewPhrases(workspaceId, written);
  if (!written.length) return { ok: false, said: "The model answered but gave no keywords in the form asked for — try again." };
  if (!created) return { ok: false, said: `The model suggested ${written.length} keyword${written.length === 1 ? "" : "s"}, but all were already here — nothing new was added.` };
  return { ok: true, said: `Added ${created} new keyword${created === 1 ? "" : "s"}${written.length > created ? ` (${written.length - created} suggested were already here)` : ""}. Intent and clusters are the model's; volumes come from the search-data provider.` };
}
