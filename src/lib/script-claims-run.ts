import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { inventedIn, takenOutOf } from "@/lib/draft-claims";
import { writeAudit } from "@/lib/governance";
import { countWords, durationSeconds, MAX_WORDS } from "@/lib/canvas/duration";
import { passStamp } from "@/lib/provenance";
import { replaceSaid, REWORD_SYSTEM, saidIn, scriptClaims, titleClaims } from "@/lib/script-claims";
import { spokenWords } from "@/lib/script-outline";
import { snapshotScript } from "@/lib/script-versions";
import { placeholderProblem, STUDIO_TIMEOUT_MS } from "@/lib/studio-ai";
import { parseEvidence } from "@/lib/idea-evidence";
import { sameWords } from "@/lib/sentences";
import { companyFacts, fineOnIdeas } from "@/lib/unsourced";

/** Reading a script's statements against what people really gave it, and a person's two answers (`lib/script-claims.ts` decides). `npm run eval:script-claims-db`. */

const FINE = "script.claim_fine";

const load = (workspaceId: string, scriptId: string) => db.script.findFirst({
  where: { id: scriptId, channel: { workspaceId } },
  include: { channel: { include: { memory: { select: { body: true } } } }, research: { select: { title: true, content: true } }, idea: { select: { evidence: true, workspaceTopic: { select: { description: true } } } } },
});
type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

/** What a channel's videos may say: Brand and the experts, and what a person wrote about the channel. */
export async function channelGiven(workspaceId: string, channel: { nicheDescription: string | null; differentiation: string | null; memory?: { body: string }[] }): Promise<string> {
  return [await companyFacts(workspaceId), channel.nicheDescription ?? "", channel.differentiation ?? "", ...(channel.memory ?? []).map((m) => m.body)].join("\n");
}

const fineOf = async (workspaceId: string, s: Loaded) => (s.ideaId ? (await fineOnIdeas(workspaceId, [s.ideaId])).get(s.ideaId) : null) ?? [];

type Typed = { frame?: Record<string, unknown>; payoffs?: unknown[]; research?: { items?: { title?: string; ref?: string }[] } };
/** …and a script's: its sources, and what a person typed in its plan or the builder. ⚠ Never the title, the outline or a hook the AI offered. */
async function given(workspaceId: string, s: Loaded): Promise<string> {
  const plan = readJson<{ questions?: Record<string, unknown> }>(s.outline ?? null, {}).questions ?? {};
  const typed = readJson<Typed>(s.builderSteps ?? null, {});
  // A Short says what its long script says, so what that one was given counts for it too.
  const long = s.cutFromId ? await db.researchSource.findMany({ where: { scriptId: s.cutFromId, channelId: s.channelId }, select: { title: true, content: true } }) : [];
  return [
    await channelGiven(workspaceId, s.channel),
    // What its idea rests on, and what a person called fine there.
    s.idea?.workspaceTopic?.description ?? "", ...parseEvidence(s.idea?.evidence).map((e) => e.title), ...(await fineOf(workspaceId, s)),
    ...[...s.research, ...long].map((r) => `${r.title ?? ""}\n${r.content ?? ""}`),
    ...[...Object.values(plan), ...Object.values(typed.frame ?? {}), ...(typed.payoffs ?? [])].filter((x): x is string => typeof x === "string"),
    ...(typed.research?.items ?? []).map((i) => `${i.title ?? ""}\n${i.ref ?? ""}`),
  ].join("\n");
}

async function read(workspaceId: string, scriptId: string) {
  const script = await load(workspaceId, scriptId);
  if (!script) return null;
  const [facts, rows] = await Promise.all([
    given(workspaceId, script),
    db.auditLog.findMany({ where: { workspaceId, action: FINE, entityId: { in: [scriptId, ...(script.cutFromId ? [script.cutFromId] : [])] } }, select: { meta: true } }), // a Short keeps what was said of its long script
  ]);
  const fine = [...rows.flatMap((r) => takenOutOf(r.meta, "fineClaims")), ...(await fineOf(workspaceId, script))].map((claim) => ({ claim }));
  return { script, facts, title: titleClaims(script.title, facts, fine), claims: scriptClaims(script.body ?? "", facts, fine) };
}

export type ScriptSays = { /** The title states one too. */ title: string | null; claims: string[] };

/** What the script says and nobody gave it. */
export async function scriptSays(workspaceId: string, scriptId: string): Promise<ScriptSays> {
  const r = await read(workspaceId, scriptId);
  return { title: r?.title ? r.script.title : null, claims: r?.claims ?? [] };
}

/** What people gave a script's writer, for a suggestion that is read back before it is shown. */
export async function scriptGiven(workspaceId: string, scriptId: string): Promise<string> {
  const s = await load(workspaceId, scriptId);
  return s ? given(workspaceId, s) : "";
}

/**
 * The script as other texts may lean on it. ⚠ Everything written FROM a script (promotion posts, the blog version, the description, a Short) reads
 * this, never `body`: a figure nobody could back went on into the posts.
 */
export async function backedScript(workspaceId: string, scriptId: string): Promise<{ title: string; body: string }> {
  const r = await read(workspaceId, scriptId);
  if (!r) return { title: "", body: "" };
  return {
    title: r.title ? `${r.script.title} (a working title: nobody has backed what it states, so don't repeat its figure or claim)` : r.script.title,
    body: (r.claims.length ? replaceSaid(r.script.body ?? "", r.claims, "") : null) ?? r.script.body ?? "",
  };
}

/** A person's word that it is right as it is. Only what is still listed. */
export async function callFine(workspaceId: string, scriptId: string, claim: string, actorId: string): Promise<boolean> {
  const now = await scriptSays(workspaceId, scriptId);
  if (![now.title, ...now.claims].some((c) => c !== null && sameWords(c, claim))) return false;
  await writeAudit({ workspaceId, actorId, action: FINE, entityType: "script", entityId: scriptId, meta: { fineClaims: [claim.slice(-240)] } });
  return true;
}

export type Reworded = { ok: true; text: string } | { ok: false; reason: string };

/** One statement said without what nobody can back, on a person's press. The script as it was is a version. */
export async function reword(workspaceId: string, scriptId: string, claim: string, actorId: string): Promise<Reworded> {
  const r = await read(workspaceId, scriptId);
  if (!r || !r.claims.includes(claim)) return { ok: false, reason: "That isn't in the script any more, or somebody has dealt with it." };
  const { script } = r, body = script.body ?? "";
  if (await db.agentRun.count({ where: { scriptId, status: { in: ["queued", "running"] } } })) return { ok: false, reason: "An agent run is writing this script. Try again once it finishes." };
  const at = saidIn(body).find((s) => s.shown === claim)!.from;
  const { llm } = await import("@/lib/llm");
  const res = await llm.complete({
    purpose: "script.canvas", model: script.model ?? script.channel.defaultModel ?? "", workspaceId, timeoutMs: STUDIO_TIMEOUT_MS.short,
    system: REWORD_SYSTEM,
    messages: [{ role: "user", content: `The script around it:\n${body.slice(Math.max(0, at - 600), at + 900)}\n\nThe sentence to rewrite:\n${claim}` }],
  });
  const none = await placeholderProblem(res, "The script is unchanged.", workspaceId);
  if (none) return { ok: false, reason: none };
  const text = res.content.replace(/\s+/g, " ").trim();
  if (text.length > claim.length * 3 + 80 || inventedIn(text, r.facts).length) return { ok: false, reason: "The AI's sentence still stated something nobody gave it, so the script is unchanged. Edit the sentence yourself, or try again." };
  const next = replaceSaid(body, [claim], /<p[\s>]/i.test(body) ? text.replace(/&/g, "&amp;").replace(/</g, "&lt;") : text)!;
  await snapshotScript(script, "before taking out a claim");
  const words = countWords(next);
  // Only over the text that was read: someone may be typing.
  const { count } = await db.script.updateMany({
    where: { id: scriptId, body },
    data: { body: next, bodyBy: passStamp(res), wordCount: Math.min(words, MAX_WORDS), durationSeconds: durationSeconds(spokenWords(next)) },
  });
  if (!count) return { ok: false, reason: "The script was changed just now, so nothing was replaced. Press it again." };
  await writeAudit({ workspaceId, actorId, action: "script.claim_reworded", entityType: "script", entityId: scriptId, meta: { claim: claim.slice(0, 240), now: text.slice(0, 240) } });
  return { ok: true, text };
}
