// A paying member's workspace runs on its own AI keys (2026-12-29, the owner's "Build it") — run before any deploy that
// touches src/lib/own-key.ts, lib/llm/keys.ts, the LLM, picture or video routers, the engine's cycle, lib/jobs or
// lib/membership/process.ts, against a THROWAWAY schema (its name must end in "verify"):
//
//   DATABASE_URL="…?schema=<name>verify" npx tsx scripts/own-key-eval.mts      (npm run eval:own-key)
//
// On the local `npx prisma dev` Postgres add `&pgbouncer=true` to the URL.
//
// The platform's keys are all set here, and fetch is a stand-in that notes which key each call carried, so "the platform's
// key was never used" is measured. Nothing leaves this machine. It makes its own rows and deletes them; exit 1 on a failure.

import { randomBytes } from "node:crypto";

const schema = (() => { try { return new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? ""; } catch { return ""; } })();
if (!schema.endsWith("verify")) {
  console.error(`Refusing to run: DATABASE_URL's schema is "${schema || "(none)"}" — it must be a throwaway whose name ends in "verify".`);
  process.exit(1);
}
process.env.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString("base64");
// The platform's own keys, one per provider: every one says so.
for (const k of ["ANTHROPIC_API_KEY", "GOOGLE_GENAI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "DEEPSEEK_API_KEY", "ELEVENLABS_API_KEY", "HEYGEN_API_KEY", "YOUTUBE_API_KEY"]) process.env[k] = `PLATFORM-${k}-0123456789`;
for (const k of ["USE_MOCK_LLM", "USE_MOCK_IMAGES", "USE_MOCK_VIDEO"]) process.env[k] = "false";

/** Which keys outgoing calls carried. */
const sent: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const h = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((v, k) => h.set(k, v));
  const url = String(input instanceof Request ? input.url : input);
  sent.push([h.get("x-api-key"), h.get("x-goog-api-key"), h.get("authorization"), new URL(url).searchParams.get("key")].filter(Boolean).join(" "));
  if (url.includes("anthropic")) return Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "Real answer" }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 3 } });
  return Response.json({ error: { code: 400, message: "stand-in" } }, { status: 400 });
}) as typeof fetch;

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
}

const { OWN_KEY_SENTENCE, ownKeyDigest, ownKeyKindOf, payingMember } = await import("../src/lib/own-key-words");
const own = await import("../src/lib/own-key");
const { db } = await import("../src/lib/db");
const { getApiKey, invalidateKeyCache } = await import("../src/lib/llm/keys");
const { llm } = await import("../src/lib/llm");
const { images, imageKeyStop, resolveImageProviderName } = await import("../src/lib/images");
const { getVideoProvider, videoKeyStop } = await import("../src/lib/video");
const { setWorkspaceSetting, setPlatformSetting } = await import("../src/lib/settings");
const { isGloballyPaused, GenerationPausedError } = await import("../src/lib/governance");
const { runAutopilotCycle } = await import("../src/lib/blog-autopilot");
const { heartbeatNote } = await import("../src/lib/heartbeat-note");
const { timeline } = await import("../src/lib/engine-timeline");
const { jobs } = await import("../src/lib/jobs");
const { handleMembershipCall } = await import("../src/lib/membership/process");
const { signBody, SECRET_KEY } = await import("../src/lib/membership/signature");
const { savePlans, readPlans } = await import("../src/lib/membership/plans");
const { forgetHold } = await import("../src/lib/workspace-hold");

/** Everything cached for 30 s is read afresh, as after a save or half a minute. */
const fresh = () => { llm.invalidateKeyCache(); invalidateKeyCache(); own.forgetOwnKeyRule(); forgetHold(); };
const thrown = async (run: () => Promise<unknown>): Promise<Error | null> => { try { await run(); return null; } catch (e) { return e as Error; } };
const ask = (workspaceId: string, extra: Record<string, unknown> = {}) => llm.complete({ purpose: "assistant", model: "", messages: [{ role: "user", content: "hi" }], workspaceId, maxTokens: 50, ...extra });

// ── 1. Words and the rule (pure) ─────────────────────────────────────────────
check("rule: an active plan and no trial pays", payingMember({ trialEndsAt: null, ownPlans: 1 }));
check("rule: on the trial, not yet", !payingMember({ trialEndsAt: new Date(), ownPlans: 1 }));
check("rule: no plan, never", !payingMember({ trialEndsAt: null, ownPlans: 0 }));
check("digest: read back, with Next's own code after it too", ownKeyKindOf(ownKeyDigest("image")) === "image" && ownKeyKindOf(`${ownKeyDigest("text")}@E12`) === "text");
check("digest: any other error is not ours", ownKeyKindOf("2338741") === null && ownKeyKindOf(undefined) === null && ownKeyKindOf("OWN_KEY_NEEDED:toString") === null);

const tag = randomBytes(4).toString("hex");
const plansBefore = await readPlans();
const made: string[] = [];
const ws = async (name: string, data: Record<string, unknown> = {}) => { const w = await db.workspace.create({ data: { name: `${name} ${tag}`, ...data } }); made.push(w.id); return w.id; };
const grant = (workspaceId: string, n: string, data: Record<string, unknown> = {}) =>
  db.membershipGrant.create({ data: { source: "meyousocial.com", externalMemberId: `${n}-${tag}`, externalPlanId: "9001", email: `${n}-${tag}@verify.test`, access: "workspace", status: "active", role: "ADMIN", workspaceId, lastEventAt: new Date(), ...data } });

try {
  const day = new Date(Date.now() + 5 * 86_400_000);
  const mine = await ws("Owner");
  const appTrial = await ws("App trial", { signupSource: "app", trialEndsAt: day });
  const seat = await ws("Seat"); await grant(seat, "seat", { access: "join" });
  const memberTrial = await ws("Member trial", { signupSource: "website", trialEndsAt: day }); await grant(memberTrial, "mt");
  const lapsed = await ws("Lapsed"); await grant(lapsed, "lapsed", { status: "lapsed" });
  const paid = await ws("Paid", { signupSource: "website" }); await grant(paid, "paid");
  fresh();

  // ── 2. Who the rule is for, and which key they get ─────────────────────────
  for (const [name, id] of [["the owner's workspace", mine], ["an app trial", appTrial], ["a workspace a member has a seat in", seat], ["a membership on its trial", memberTrial], ["a lapsed membership", lapsed]] as const) {
    check(`${name} keeps the platform's keys`, !(await own.needsOwnKey(id)) && (await getApiKey("anthropic", id)).startsWith("PLATFORM-") && !(await own.ownKeyMissing(id)));
  }
  check("a paying member needs their own", (await own.needsOwnKey(paid)) && (await own.ownKeyMissing(paid)) && (await own.ownKeyMissing(paid, "image")) && (await own.ownKeyMissing(paid, "video")));
  for (const p of ["anthropic", "google", "openai", "openrouter", "deepseek", "elevenlabs", "heygen"] as const) check(`paid: no platform ${p} key`, (await getApiKey(p, paid)) === "");
  await setPlatformSetting("api_key:google", "PLATFORM-row-0123456789"); fresh();
  check("paid: nor the platform's saved row", (await getApiKey("google", paid)) === "" && (await getApiKey("google", mine)) === "PLATFORM-row-0123456789");
  await setPlatformSetting("api_key:google", ""); 
  await setPlatformSetting("api_key:youtube", "PLATFORM-yt-0123456789"); fresh();
  check("paid: YouTube's public-data key stays shared", (await getApiKey("youtube", paid)) === "PLATFORM-yt-0123456789");
  await setPlatformSetting("api_key:youtube", ""); fresh();
  const list = await own.workspacesMissingOwnKey();
  check("the list names the paying member only", list.includes(paid) && ![mine, appTrial, seat, memberTrial, lapsed].some((id) => list.includes(id)));

  // ── 3. The routers refuse by name, and never call anyone ───────────────────
  sent.length = 0;
  const e1 = await thrown(() => ask(paid));
  check("text: refused with the sentence", e1 instanceof own.OwnKeyNeededError && e1 instanceof GenerationPausedError && e1.message === OWN_KEY_SENTENCE.text, e1?.message);
  check("text: Elsie too, though she runs while paused", (await thrown(() => ask(paid, { allowWhilePaused: true }))) instanceof own.OwnKeyNeededError);
  check("text: a stream too", (await thrown(async () => { for await (const c of llm.stream({ purpose: "scripts", model: "", messages: [{ role: "user", content: "hi" }], workspaceId: paid })) void c; })) instanceof own.OwnKeyNeededError);
  check("text: a named model too", (await thrown(() => ask(paid, { model: "claude-sonnet" }))) instanceof own.OwnKeyNeededError);
  const e2 = await thrown(() => images.generate({ prompt: "a desk", aspectRatio: "1:1", workspaceId: paid }));
  check("pictures: refused by name", e2?.message === OWN_KEY_SENTENCE.image, e2?.message);
  const e3 = await thrown(() => getVideoProvider(paid));
  check("video: refused by name", e3?.message === OWN_KEY_SENTENCE.video, e3?.message);
  check("nobody was called", sent.length === 0, sent);
  await setWorkspaceSetting(paid, "image:provider", "mock"); await setWorkspaceSetting(paid, "video:provider", "mock"); fresh();
  check("a placeholder an admin chose stays one", (await imageKeyStop(paid)) === null && (await videoKeyStop(paid)) === null && (await getVideoProvider(paid)).name === "mock");
  await setWorkspaceSetting(paid, "image:provider", ""); await setWorkspaceSetting(paid, "video:provider", ""); fresh();
  sent.length = 0;
  const r1 = await ask(mine);
  check("the owner's workspace still writes, on the platform's key", r1.provider === "anthropic" && sent.length > 0 && sent.every((s) => s.includes("PLATFORM-")), { p: r1.provider, sent });

  // ── 4. The engine: writing stops, publishing doesn't, and it says why ──────
  check("not a pause and not a hold", !(await isGloballyPaused(paid)));
  for (const id of [paid, mine]) await db.functionMode.createMany({ data: ["ideation", "blog_drafting", "social", "video_packaging", "video_rendering", "publishing"].map((f) => ({ workspaceId: id, function: f, mode: "auto" })) });
  const idea = await db.blogIdea.create({ data: { workspaceId: paid, title: `Own key ${tag}`, status: "approved", source: "manual" } });
  sent.length = 0;
  const cycle = await runAutopilotCycle(paid);
  check("cycle: ran, wrote nothing, named the key", !cycle.skipped && cycle.needsKey === true && cycle.drafted === 0 && cycle.ideasCreated === 0 && !cycle.failedSteps?.length, cycle);
  check("cycle: called nobody", sent.length === 0, sent);
  check("cycle: the idea still waits, approved", (await db.blogIdea.findUnique({ where: { id: idea.id } }))?.status === "approved");
  const row = await db.engineCycle.findFirst({ where: { workspaceId: paid }, orderBy: { at: "desc" } });
  check("timeline: a run with no key", !!row && timeline([row], 30)[0].kind === "nokey", row);
  const hb = JSON.parse((await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId: paid, key: "autopilot:heartbeat" } } }))!.value);
  check("check-in: says it", heartbeatNote(hb).includes("needs its own AI key"), heartbeatNote(hb));
  const { draftingBlockers } = await import("../src/lib/idea-blockers");
  check("Ideas: the Approved column says why", (await draftingBlockers(paid)).article?.href === "/admin/api-keys" && !(await draftingBlockers(mine)).article?.text.includes("own AI key"));
  const { previewNextSweep } = await import("../src/lib/sweep-plan");
  const plan = await previewNextSweep(paid);
  check("Next sweep: says why, drafts nothing", plan.needsKey === true && plan.drafting === null);
  const { draftIdeaCore } = await import("../src/lib/idea-drafting");
  const d = await draftIdeaCore(paid, idea.id, { from: ["approved"], finish: "job" });
  check("Draft now: refused in words, the idea unmoved", !d.ok && d.message.includes("own AI key") && (await db.blogIdea.findUnique({ where: { id: idea.id } }))?.status === "approved", d);

  // ── 5. What people are told ────────────────────────────────────────────────
  const { getHomeData } = await import("../src/lib/home");
  const inbox = async (id: string) => (await getHomeData(id)).decisions.filter((x) => x.kind === "own-ai-key-needed").length;
  check("Inbox: one item for the member, none for the owner", (await inbox(paid)) === 1 && (await inbox(mine)) === 0);
  const { whyNoAiReply } = await import("../src/lib/llm/provider-health");
  check("why no reply: the key", (await whyNoAiReply(paid)) === OWN_KEY_SENTENCE.text);
  const { connectionRows } = await import("../src/lib/setup-status");
  const llmRow = (await connectionRows(paid)).find((r) => r.key === "llm");
  check("Connections: writing is missing, not the platform's", llmRow?.state === "missing" && !llmRow.source, llmRow);

  // ── 6. Jobs that write wait; the rest run ──────────────────────────────────
  const ran: string[] = [];
  for (const n of ["blog.draftidea", "social.autoimage", "hook.deliver"]) jobs.register(n, async (p: { who: string }) => { ran.push(`${n}:${p.who}`); });
  for (const [n, who, id] of [["blog.draftidea", "paid", paid], ["social.autoimage", "paid", paid], ["blog.draftidea", "mine", mine], ["blog.draftidea", "nobody", null]] as const) {
    await db.job.create({ data: { name: n, payload: JSON.stringify({ who }), refId: `${tag}-${n}-${who}`, workspaceId: id, state: "queued", maxAttempts: 1 } });
  }
  await jobs.sweep();
  check("jobs: the member's writing waits, everything else ran", !ran.includes("blog.draftidea:paid") && ran.includes("social.autoimage:paid") && ran.includes("blog.draftidea:mine") && ran.includes("blog.draftidea:nobody"), ran);
  const waiting = await db.job.findFirst({ where: { refId: `${tag}-blog.draftidea-paid` } });
  check("jobs: it is still queued, no attempt spent", waiting?.state === "queued" && waiting.attempts === 0, waiting);

  // ── 7. A key of their own: everything goes again, on that key alone ────────
  await setWorkspaceSetting(paid, "api_key:anthropic", `OWN-${tag}-0123456789`); fresh();
  sent.length = 0;
  const r2 = await ask(paid);
  check("own key: writes on it, never the platform's", r2.provider === "anthropic" && sent.length > 0 && sent.every((s) => s.includes(`OWN-${tag}`)), { p: r2.provider, sent });
  check("own key: no longer listed, and the button is quiet", !(await own.workspacesMissingOwnKey()).includes(paid) && (await own.ownKeyStop(paid)) === null);
  await jobs.sweep();
  check("own key: the waiting job runs", ran.includes("blog.draftidea:paid"), ran);
  check("own key: pictures still need theirs, said so", (await imageKeyStop(paid)) === OWN_KEY_SENTENCE.image && (await resolveImageProviderName(paid)) === "mock");
  await setWorkspaceSetting(paid, "api_key:anthropic", ""); await setWorkspaceSetting(paid, "api_key:openai", `OWNAI-${tag}-0123456789`); fresh();
  check("an OpenAI key alone: pictures yes, writing no", (await imageKeyStop(paid)) === null && (await own.ownKeyMissing(paid)));
  await setWorkspaceSetting(paid, "api_key:openai", ""); 

  // ── 8. The operator covers a member by sharing a key ───────────────────────
  await setWorkspaceSetting(mine, "api_key:anthropic", `SHARED-${tag}-0123456789`);
  await db.keyShare.create({ data: { fromWorkspaceId: mine, toWorkspaceId: paid, key: "api_key:anthropic" } }); fresh();
  check("a shared key counts as their own", !(await own.ownKeyMissing(paid)) && (await getApiKey("anthropic", paid)) === `SHARED-${tag}-0123456789`);
  await db.keyShare.deleteMany({ where: { toWorkspaceId: paid } }); await setWorkspaceSetting(mine, "api_key:anthropic", ""); fresh();
  check("and stops when the share does", await own.ownKeyMissing(paid));

  // ── 8b. What a key means for the writing (lib/add-key-run.ts) ───────────────
  {
    const { keyTrouble, writesAfter, writesNow, writingLeft } = await import("../src/lib/add-key-run");
    const { recordProviderRefusal, clearProviderRefusal, providerRefusals } = await import("../src/lib/llm/provider-health");
    const model = async (id: string) => (await db.workspace.findUniqueOrThrow({ where: { id }, select: { defaultModel: true } })).defaultModel;
    const NO_CREDIT = "400 Your credit balance is too low to access the Anthropic API.";
    check("writing: a trial writes on the platform's key, a paid workspace without one doesn't", (await writesNow(memberTrial)) && !(await writesNow(paid)));
    await setWorkspaceSetting(paid, "api_key:anthropic", `OWN-${tag}-0123456789`); fresh();
    check("writing: an own key writes", await writesNow(paid));
    await recordProviderRefusal(paid, "anthropic", NO_CREDIT); fresh();
    check("⚠ writing: one without credit doesn't, and the first-day step says why", !(await writesNow(paid)) && /Anthropic.*no credit/.test((await keyTrouble(paid, true)) ?? ""));
    await setWorkspaceSetting(paid, "api_key:google", `GOOGLE-${tag}-0123456789`); fresh();
    check("⚠ a second good key writes nothing while the first is asked, and the step stays open", !!(await keyTrouble(paid, true)) && !(await writesNow(paid)));
    const looked = await writesAfter(paid, "google", null);
    check("⚠ checking that key only looks: the model stays", looked?.state === "stuck" && looked.by === "Anthropic" && (await model(paid)) === null, looked);
    const took = await writesAfter(paid, "google", "nobody"); fresh();
    check("saving it takes the writing over, and the step closes", took?.state === "moved" && (await model(paid))!.startsWith("gemini") && (await writesNow(paid)) && (await keyTrouble(paid, true)) === null, took);
    check("⚠ and the Inbox stops naming the company nothing asks any more", (await providerRefusals(paid)).length === 0);
    await db.workspace.update({ where: { id: paid }, data: { defaultModel: "claude-sonnet" } });
    await recordProviderRefusal(paid, "anthropic", NO_CREDIT); fresh(); await writingLeft(paid, "anthropic"); fresh();
    check("⚠ a company that still writes here keeps its refusal", (await providerRefusals(paid)).length === 1);
    check("⚠ a model somebody chose is never changed", (await writesAfter(paid, "google", "nobody"))?.state === "stuck" && (await model(paid)) === "claude-sonnet");
    await clearProviderRefusal(paid, "anthropic"); fresh();
    check("a working writer stays", (await writesAfter(paid, "google", "nobody"))?.state === "other" && (await writesAfter(paid, "anthropic", "nobody"))?.state === "here");
    await setWorkspaceSetting(memberTrial, "api_key:google", `GOOGLE-${tag}-0123456789`); fresh();
    check("a member's trial goes on with our AI and says so", (await writesAfter(memberTrial, "google", "nobody"))?.state === "trial" && (await keyTrouble(memberTrial, false)) === null);
    await recordProviderRefusal(memberTrial, "google", "429 quota"); fresh();
    check("over a limit is no trouble to fix", (await keyTrouble(memberTrial, false)) === null);
    for (const id of [paid, memberTrial]) for (const p of ["anthropic", "google"]) await setWorkspaceSetting(id, `api_key:${p}`, "");
    await db.workspace.update({ where: { id: paid }, data: { defaultModel: null } }); fresh();
  }

  // ── 9. The first payment is the moment, through the real front door ────────
  const secret = `mys_whsec_eval_${randomBytes(16).toString("hex")}`;
  await setPlatformSetting(SECRET_KEY, secret);
  await savePlans([{ id: "9001", label: "Eval", access: "workspace" }]);
  let seq = 0; let clock = Date.now() - 3_600_000;
  const send = async (type: string, extra: Record<string, unknown> = {}) => {
    clock += 60_000;
    const body = JSON.stringify({ id: `evt_ownkey_${tag}_${++seq}`, type, occurredAt: new Date(clock).toISOString(), member: { id: `flow-${tag}`, email: `flow-${tag}@verify.test`, name: "Flow" }, membership: { id: "9001", name: "Eval", ...extra } });
    return await handleMembershipCall({ rawBody: body, signature: signBody(secret, body), origin: "http://localhost:3999" });
  };
  const a = await send("membership.activated", { trial: true });
  const flow = a.body.workspace?.id ?? ""; if (flow) made.push(flow);
  check("trial: made, and on the platform's keys", a.body.outcome === "invited" && !(await own.needsOwnKey(flow)) && (await getApiKey("anthropic", flow)).startsWith("PLATFORM-"), a.body);
  const b = await send("membership.activated");
  check("first payment: at once their own key, with no wait for a cache", b.body.outcome === "upgraded" && (await own.needsOwnKey(flow)) && (await own.ownKeyMissing(flow)), b.body);
  check("first payment: the AI is refused by name from then on", (await thrown(() => ask(flow))) instanceof own.OwnKeyNeededError);
  await send("membership.deactivated");
  check("lapsed: held as before, not asked for a key", !(await own.needsOwnKey(flow)) && (await isGloballyPaused(flow)));
} finally {
  await savePlans(plansBefore).catch(() => {});
  await setPlatformSetting("membership:webhook_secret", "").catch(() => {});
  await db.job.deleteMany({ where: { refId: { startsWith: tag } } }).catch(() => {});
  await db.membershipGrant.deleteMany({ where: { externalMemberId: { endsWith: tag } } }).catch(() => {});
  await db.membershipEvent.deleteMany({ where: { eventId: { startsWith: `evt_ownkey_${tag}` } } }).catch(() => {});
  await db.invitation.deleteMany({ where: { workspaceId: { in: made } } }).catch(() => {});
  await db.workspace.deleteMany({ where: { id: { in: made } } }).catch(() => {});
  await db.$disconnect();
}

console.log(`${failed ? "✗" : "✓"} own key eval: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
