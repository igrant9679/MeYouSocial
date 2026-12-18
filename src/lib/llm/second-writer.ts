import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { getModel, isLightOnlyModel } from "./models";
import type { ProviderRefusal, RefusalKind } from "./provider-health";

/**
 * A second writer (roadmap step 3b, 2026-12-18, the owner's "Start step 3"). Each workspace can name a second model —
 * Claude, Gemini, or one of OpenRouter's. When the model a call asked for is REFUSED (out of credits, over its quota, a
 * rejected key, a model the provider no longer serves — `refusalKind`), the router sends the same request to the second
 * before it would fall back to the placeholder (lib/llm/index.ts `wrapWithFallback`).
 *
 * - The first refusal is still recorded and the Inbox still names it, and why; it adds that the second is writing in its
 *   place (`coverNote`, from the record `recordCover` keeps).
 * - Never the placeholder (mock) writer, never DeepSeek (Light-only), never the model that just failed.
 * - ONLY keys the workspace can already use as its own — its own row, or one another of its admins' workspaces shares
 *   with it (`getOwnApiKey`) — never the platform's keys or an env var (the owner's decision of 2026-12-17).
 * - A one-off error or a timeout is not a refusal: those still end in the placeholder, as before, and the next run tries
 *   again. The second costs only when the first refuses.
 *
 * Pure apart from the reads and writes at the foot, so `npm run eval:safe-alone` checks the rules without a database.
 */

export const SECOND_WRITER_KEY = "ai:second_model";
/** The providers a second writer may be from — the ones that can be a workspace's whole AI. */
export const SECOND_WRITER_PROVIDERS: readonly string[] = ["anthropic", "google", "openrouter"];
const COVER_KEY = (provider: string) => `llm:covered:${provider}`;

export type SecondPick = { model: string; provider: string };

/** Can this model be a second writer at all (before any key is looked at)? */
export function canBeSecondWriter(model: string): boolean {
  const m = getModel(model);
  return Boolean(m && SECOND_WRITER_PROVIDERS.includes(m.provider) && !isLightOnlyModel(model));
}

/**
 * Does the second writer take this failed call — and as what? Null when nothing is named, the failure isn't a refusal,
 * the second IS the model that failed, or it is on the same provider and the refusal is about the provider (its key,
 * credits or quota fail every model it has alike; only a retired model is fixed by another of the same provider's).
 */
export function secondWriterTakes(i: { second: string; failedProvider: string; failedModel: string; kind: RefusalKind | null }): SecondPick | null {
  if (!i.kind || !i.second || !canBeSecondWriter(i.second)) return null;
  if (i.second === i.failedModel) return null;
  const provider = getModel(i.second)!.provider;
  if (provider === i.failedProvider && i.kind !== "model") return null;
  return { model: i.second, provider };
}

/** When the second last wrote in a provider's place. */
export type Cover = { model: string; since: string; at: string };

function readCover(raw: string): Cover | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as Cover;
    return c && typeof c.model === "string" && typeof c.at === "string" ? c : null;
  } catch {
    return null;
  }
}

/** The line the Inbox adds to a refusal the second writer is covering — or null when it hasn't written since the refusal began. */
export function coverNote(r: Pick<ProviderRefusal, "since">, c: Cover | null, label: (model: string) => string): string | null {
  if (!c) return null;
  // The cover is written just after the refusal it answers; a minute's slack keeps the two clocks apart from mattering.
  if (Date.parse(c.at) < Date.parse(r.since) - 60_000) return null;
  return `Your second writer, ${label(c.model)}, is writing in its place, so the work goes on.`;
}

// ── Reads and writes ────────────────────────────────────────────────────────────────────────────────────────────

/** The workspace's second writer, or "" — a workspace row only (WORKSPACE_ONLY_KEYS). */
export async function readSecondWriter(workspaceId: string): Promise<string> {
  const v = (await getSetting(SECOND_WRITER_KEY, workspaceId).catch(() => "")).trim();
  return v && canBeSecondWriter(v) ? v : "";
}

/** The second wrote in `provider`'s place. At most one write every ten minutes per workspace and provider. */
export async function recordCover(workspaceId: string, provider: string, model: string): Promise<void> {
  const prev = readCover(await getSetting(COVER_KEY(provider), workspaceId).catch(() => ""));
  if (prev && prev.model === model && Date.now() - Date.parse(prev.at) < 10 * 60_000) return;
  const now = new Date().toISOString();
  await setWorkspaceSetting(workspaceId, COVER_KEY(provider), JSON.stringify({ model, since: prev && prev.model === model ? prev.since : now, at: now }));
}

/** When the second last wrote in this provider's place, if ever. */
export async function lastCover(workspaceId: string, provider: string): Promise<Cover | null> {
  return readCover(await getSetting(COVER_KEY(provider), workspaceId).catch(() => ""));
}
