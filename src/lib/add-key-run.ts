import { db } from "@/lib/db";
import { KEY_NAME, isTried, type TriedId, type Writes } from "@/lib/add-key";
import { writeAudit } from "@/lib/governance";
import { resolveUsableModel, trialModel } from "@/lib/llm";
import { getApiKey, getOwnApiKey } from "@/lib/llm/keys";
import { PICKABLE_MODELS, getModel, modelLabel } from "@/lib/llm/models";
import { clearProviderRefusal, describeRefusal, providerRefusals, type ProviderRefusal } from "@/lib/llm/provider-health";

/** What a key means for the writing in a workspace (lib/add-key.ts says it in words). */

/** Turned away for good until a person does something. ⚠ Over a limit isn't: that passes by itself. */
const stuck = (r: ProviderRefusal) => r.kind === "key" || r.kind === "credits";
type Writer = Exclude<TriedId, "openai">;
const isWriter = (p: string): p is Writer => isTried(p) && p !== "openai";

/** The company whose model writes here now, whether a key for it is there, and its refusal when it turns that key away. */
async function writerNow(workspaceId: string) {
  const model = getModel(await resolveUsableModel("", workspaceId));
  if (!model || !isWriter(model.provider)) return null;
  const [key, refusals] = await Promise.all([getApiKey(model.provider, workspaceId), providerRefusals(workspaceId)]);
  return { model, provider: model.provider, keyed: Boolean(key), refusal: refusals.find((r) => r.provider === model.provider && stuck(r)) ?? null };
}

/** Does anything write here now? ⚠ A key that can't write must not take its place: the own key always goes first. */
export async function writesNow(workspaceId: string): Promise<boolean> {
  const w = await writerNow(workspaceId);
  return !!w?.keyed && !w.refusal;
}

/** The company whose model writes here by default, or "". */
export const writingCompany = async (workspaceId: string): Promise<string> => (await writerNow(workspaceId))?.provider ?? "";

/**
 * The writing moved away from `provider`: what it refused is over, or the Inbox would name it for good, since only a success
 * ends a refusal and nothing asks it now. Whatever still does (a channel set to its model) records it again at once.
 */
export async function writingLeft(workspaceId: string, provider: string): Promise<void> {
  if (provider && (await writingCompany(workspaceId)) !== provider) await clearProviderRefusal(workspaceId, provider);
}

/**
 * After a key of `provider` answered: what writes here now. Where the default model's company turns this workspace away and
 * nobody chose that model, a key just saved (`savedBy`) takes the writing over; otherwise the good key would change nothing.
 * ⚠ A check never does: it only looks.
 */
export async function writesAfter(workspaceId: string, provider: Writer, savedBy: string | null): Promise<Writes | null> {
  const w = await writerNow(workspaceId);
  if (!w) return null;
  if (w.provider === provider) return { label: w.model.label, state: "here" };
  const ws = await db.workspace.findUnique({ where: { id: workspaceId }, select: { defaultModel: true, trialEndsAt: true, signupSource: true } });
  if (w.refusal) {
    const stands = { label: w.model.label, by: KEY_NAME[w.provider] };
    if (ws?.defaultModel || !savedBy) return { ...stands, state: "stuck" };
    const model = provider === "openrouter" ? await trialModel(provider) : PICKABLE_MODELS.find((m) => m.provider === provider)?.id;
    if (!model) return { ...stands, state: "stuck" };
    await db.workspace.updateMany({ where: { id: workspaceId, defaultModel: null }, data: { defaultModel: model } });
    await writeAudit({ workspaceId, actorId: savedBy, action: "ai.default_moved", entityType: "workspace", entityId: workspaceId, meta: { from: w.model.id, to: model, why: `${stands.by} turns this workspace away` } });
    await writingLeft(workspaceId, w.provider);
    return { label: modelLabel(model), by: stands.by, state: "moved" };
  }
  // A membership's trial runs on our keys where there is no own one; those end with the first payment (lib/own-key.ts).
  const ours = !!ws?.trialEndsAt && ws.signupSource === "website" && !(await getOwnApiKey(w.provider, workspaceId));
  return { label: w.model.label, state: ours ? "trial" : "other" };
}

/** Why the workspace's own key can't write, for the first-day list; null when it can. */
export async function keyTrouble(workspaceId: string, ownOnly: boolean): Promise<string | null> {
  const off = (await providerRefusals(workspaceId)).filter(stuck);
  if (!off.length) return null;
  // On its own keys, only the one its model runs on counts: a second good key writes nothing while the first is asked.
  if (ownOnly) { const w = await writerNow(workspaceId); return w?.refusal ? describeRefusal(w.refusal) : null; }
  const own = await Promise.all((["anthropic", "google", "openrouter"] as const).map(async (p) => ((await getOwnApiKey(p, workspaceId)) ? p : null)));
  const bad = own.flatMap((p) => off.find((r) => r.provider === p) ?? []);
  return bad.length && bad.length === own.filter(Boolean).length ? describeRefusal(bad[0]) : null;
}
