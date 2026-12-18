// Roadmap step 3 against a real database (2026-12-18): the engine publishes only inside the publishing hours (a person's
// time still goes), the second writer takes a refused call on the workspace's OWN key and never the platform's, the
// Inbox's record of it, and the Made with AI label reaching Zernio's request on a real send.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/step3-db-eval.mts   (npm run eval:step3-db)
//
// ⚠ It writes and deletes its own workspaces — never point it at production. It refuses a URL that isn't localhost.
// Anthropic, OpenRouter and Zernio are a stand-in for fetch: nothing leaves this machine. Keys are made up. Made-up data only.

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}

// ── The stand-in: Anthropic refuses (or not), OpenRouter answers (or refuses), Zernio takes the post ──
type Call = { url: string; body: Record<string, unknown> | null };
const calls: Call[] = [];
let anthropicAnswer: () => Response = () => Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low to access the Anthropic API." } }, { status: 402 });
let openrouterAnswer: (stream: boolean) => Response = (stream) =>
  stream
    ? new Response(new ReadableStream({ start(c) { const e = new TextEncoder(); c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "Streamed by " } }] })}\n\n`)); c.enqueue(e.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "the second writer." } }] })}\n\ndata: [DONE]\n\n`)); c.close(); } }), { headers: { "content-type": "text/event-stream" } })
    : Response.json({ choices: [{ message: { content: "Written by the second writer." }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 6, cost: 0.0001 } });
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  let body: Record<string, unknown> | null = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
  if (u.startsWith("https://api.anthropic.com/")) { calls.push({ url: u, body }); return anthropicAnswer(); }
  if (u.startsWith("https://openrouter.ai/")) { calls.push({ url: u, body }); return openrouterAnswer(body?.stream === true); }
  if (u.startsWith("https://zernio.com/") || u.startsWith("https://upload.example/")) {
    calls.push({ url: u, body });
    if (u.endsWith("/media/presign")) return Response.json({ uploadUrl: "https://upload.example/put/1", publicUrl: "https://cdn.example/1.png" });
    if (u.startsWith("https://upload.example/")) return new Response("", { status: 200 });
    if (u.endsWith("/posts")) return Response.json({ post: { _id: "zp-1", status: "scheduled", platforms: [] } }, { status: 201 });
    return Response.json({});
  }
  return realFetch(input as string, init);
}) as typeof fetch;
const to = (host: string) => calls.filter((c) => c.url.includes(host));

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, setPlatformSetting, getOwnSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { publishCandidates } = await import("../src/lib/sweep-plan");
const { llm, secondWriterChoices, secondWriterProblem } = await import("../src/lib/llm");
const { __setOpenRouterModelsForTests } = await import("../src/lib/llm/openrouter");
const { providerRefusals } = await import("../src/lib/llm/provider-health");
const { SECOND_WRITER_KEY, coverNote, lastCover, readSecondWriter } = await import("../src/lib/llm/second-writer");
const { modelLabel } = await import("../src/lib/llm/models");
const { publishSocialPost } = await import("../src/lib/social/publish");
const { storage } = await import("../src/lib/storage");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

const SECOND = "openrouter:example/writer-two";
__setOpenRouterModelsForTests([{ slug: "example/writer-two", name: "Example: Writer Two", created: 1_765_000_000, contextLength: 200_000, promptPerMillion: 1, completionPerMillion: 2, supportedParameters: ["tools", "response_format", "structured_outputs", "max_tokens"], supportedEfforts: [] }]);

const stamp = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Step 3 eval ${stamp}`, defaultModel: "claude-sonnet", zernioProfileId: "prof-eval" } });
const giver = await db.workspace.create({ data: { name: `Step 3 giver ${stamp}` } });
const FAKE = (p: string) => `${p}-${"x".repeat(40)}-${stamp}`;
const storedKeys: string[] = [];
const ask = { messages: [{ role: "user" as const, content: "Say ready." }], workspaceId: ws.id, purpose: "assistant", model: "" };

try {
  // ── 3a: the engine publishes inside the hours; a person's time still goes ─────────────────
  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://site.example", username: "eval", encAppPassword: "{}" } });
  await setWorkspaceSetting(ws.id, "social:timezone", "America/New_York");
  await setWorkspaceSetting(ws.id, "autopilot:publish_day", "4"); // Thursday
  invalidateSettingsCache();
  const unscheduled = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Approved, no time", status: "final_approval" } });
  const personTimed = await db.blogPost.create({ data: { workspaceId: ws.id, title: "A person set 06:00", status: "final_approval", scheduledAt: new Date("2026-12-24T11:00:00Z") } });
  const ids = async (iso: string) => (await publishCandidates(ws.id, "auto", new Date(iso))).candidates.map((c) => c.id);
  let at = await ids("2026-12-24T11:30:00Z"); // Thursday 06:30 New York
  check("Thursday 06:30: the unscheduled article waits (hours unset = 08:00 to 17:00)", !at.includes(unscheduled.id), at);
  check("…the article a person gave 06:00 goes at its time", at.includes(personTimed.id), at);
  const early = await publishCandidates(ws.id, "auto", new Date("2026-12-24T11:30:00Z"));
  check("…and the plan says when it next opens: 08:00 that day", early.window?.open === false && early.window.opens.toISOString() === "2026-12-24T13:00:00.000Z", early.window);
  at = await ids("2026-12-24T15:00:00Z"); // 10:00
  check("Thursday 10:00: it goes", at.includes(unscheduled.id), at);
  at = await ids("2026-12-24T22:30:00Z"); // 17:30
  check("Thursday 17:30: it waits for next Thursday", !at.includes(unscheduled.id), at);
  await setWorkspaceSetting(ws.id, "autopilot:publish_hours", "any");
  invalidateSettingsCache();
  at = await ids("2026-12-24T22:30:00Z");
  check("hours set to any time: 17:30 is fine", at.includes(unscheduled.id), at);
  await setWorkspaceSetting(ws.id, "autopilot:publish_hours", "9-12");
  invalidateSettingsCache();
  at = await ids("2026-12-24T16:30:00Z"); // 11:30
  check("09:00 to 12:00: 11:30 goes", at.includes(unscheduled.id));
  at = await ids("2026-12-24T17:30:00Z"); // 12:30
  check("…12:30 waits", !at.includes(unscheduled.id));
  at = await ids("2026-12-23T15:00:00Z"); // Wednesday 10:00
  check("not the publish day: waits, as before", !at.includes(unscheduled.id));
  const assisted = (await publishCandidates(ws.id, "assisted", new Date("2026-12-24T11:30:00Z"))).candidates.map((c) => c.id);
  check("at the time set (assisted): only due times, hours don't apply", assisted.includes(personTimed.id) && !assisted.includes(unscheduled.id), assisted);
  await db.blogPost.deleteMany({ where: { workspaceId: ws.id } });

  // ── 3b: keys of the workspace's own, never the platform's ─────────────────────────────────
  await setPlatformSetting("api_key:openrouter", FAKE("sk-or-platform"));
  invalidateSettingsCache();
  check("a platform key is not the workspace's own", (await getOwnSetting(ws.id, "api_key:openrouter")) === "");
  check("…so the second writer's picker offers no OpenRouter models on it", !(await secondWriterChoices(ws.id)).some((m) => m.provider === "openrouter"));
  check("…and refuses an OpenRouter pick, in words", /no OpenRouter key of its own/.test((await secondWriterProblem(SECOND, ws.id, "")) ?? ""), await secondWriterProblem(SECOND, ws.id, ""));
  await setPlatformSetting(SECOND_WRITER_KEY, SECOND);
  invalidateSettingsCache();
  check("a platform row never names a workspace's second writer", (await readSecondWriter(ws.id)) === "");

  await setWorkspaceSetting(ws.id, "api_key:anthropic", FAKE("sk-ant-api03"));
  await setWorkspaceSetting(ws.id, SECOND_WRITER_KEY, SECOND);
  invalidateSettingsCache();
  calls.length = 0;
  let res = await llm.complete({ ...ask });
  check("second writer named, but only the platform has an OpenRouter key: the placeholder, as before", res.provider === "mock" && to("openrouter.ai").length === 0, { provider: res.provider, or: to("openrouter.ai").length });
  check("…Anthropic was asked first, once", to("api.anthropic.com").length === 1, to("api.anthropic.com").length);

  // A key another of the admin's workspaces shares counts as the workspace's own.
  await setWorkspaceSetting(giver.id, "api_key:openrouter", FAKE("sk-or-v1-giver"));
  await db.keyShare.create({ data: { key: "api_key:openrouter", fromWorkspaceId: giver.id, toWorkspaceId: ws.id } });
  invalidateSettingsCache();
  check("a shared key is the workspace's own", (await getOwnSetting(ws.id, "api_key:openrouter")).startsWith("sk-or-v1-giver"));
  check("…the picker offers OpenRouter's models now", (await secondWriterChoices(ws.id)).some((m) => m.id === SECOND && m.keyed));
  check("…and the pick is allowed", (await secondWriterProblem(SECOND, ws.id, "")) === null);

  // ── 3b: Anthropic refuses; the second writes ─────────────────────────────────────────────
  calls.length = 0;
  res = await llm.complete({ ...ask });
  check("Anthropic out of credits: the second writer answers", res.provider === "openrouter" && res.content === "Written by the second writer.", { provider: res.provider, content: res.content });
  check("…named as itself", res.model === SECOND && res.standIn?.for === "anthropic" && res.standIn.model === SECOND, { model: res.model, standIn: res.standIn });
  check("…sent the same request to the second model", to("openrouter.ai/api/v1/chat").length === 1 && to("openrouter.ai/api/v1/chat")[0].body?.model === "example/writer-two" && JSON.stringify(to("openrouter.ai/api/v1/chat")[0].body?.messages).includes("Say ready."), to("openrouter.ai")[0]?.body);
  invalidateSettingsCache();
  const refusals = await providerRefusals(ws.id);
  check("the Inbox still has Anthropic's refusal, and why", refusals.some((r) => r.provider === "anthropic" && r.kind === "credits"), refusals);
  const cover = await lastCover(ws.id, "anthropic");
  check("…and the record that the second wrote in its place", cover?.model === SECOND, cover);
  const note = coverNote(refusals.find((r) => r.provider === "anthropic")!, cover, modelLabel);
  check("…which the Inbox card says", note === "Your second writer, Writer Two (Example) via OpenRouter, is writing in its place, so the work goes on.", note);
  const meter = await db.usageLog.findFirst({ where: { workspaceId: ws.id, action: "ai.text", purpose: "assistant" }, orderBy: { createdAt: "desc" } });
  check("the call is metered as the second: its provider, its model", meter?.provider === "openrouter" && meter.model === SECOND, { provider: meter?.provider, model: meter?.model });

  // Streaming, before the first word.
  calls.length = 0;
  const by: { provider: string; model?: string } = { provider: "" };
  let streamed = "";
  for await (const chunk of llm.stream({ ...ask, answeredBy: by })) streamed += chunk;
  check("a stream refused before its first word: the second streams instead", streamed === "Streamed by the second writer." && by.provider === "openrouter" && by.model === SECOND, { streamed, by });
  const streamMeter = await db.usageLog.findFirst({ where: { workspaceId: ws.id, action: "ai.text" }, orderBy: { createdAt: "desc" } });
  check("…metered as the second", streamMeter?.provider === "openrouter" && streamMeter.model === SECOND, { provider: streamMeter?.provider, model: streamMeter?.model });

  // A one-off error is not a refusal: nobody takes over.
  anthropicAnswer = () => Response.json({ type: "error", error: { type: "invalid_request_error", message: "Something odd about this one request." } }, { status: 400 });
  calls.length = 0;
  res = await llm.complete({ ...ask });
  check("an error that isn't a refusal: the placeholder, the second not asked", res.provider === "mock" && to("openrouter.ai/api/v1/chat").length === 0, { provider: res.provider, or: to("openrouter.ai").length });

  // The second refuses too: the placeholder, and its refusal is recorded as well.
  anthropicAnswer = () => Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  openrouterAnswer = () => Response.json({ error: { code: 402, message: "Insufficient credits" } }, { status: 402 });
  calls.length = 0;
  res = await llm.complete({ ...ask });
  invalidateSettingsCache();
  check("both refused: the placeholder", res.provider === "mock", res.provider);
  check("…and both refusals are on record", (await providerRefusals(ws.id)).some((r) => r.provider === "openrouter" && r.kind === "credits"));

  // Same provider: out of credits on Anthropic, a second from Anthropic would be refused alike.
  await setWorkspaceSetting(ws.id, SECOND_WRITER_KEY, "claude-haiku");
  invalidateSettingsCache();
  calls.length = 0;
  res = await llm.complete({ ...ask });
  check("a second from the same provider isn't asked when the provider refuses", res.provider === "mock" && to("api.anthropic.com").length === 1, to("api.anthropic.com").length);
  await setWorkspaceSetting(ws.id, SECOND_WRITER_KEY, "");

  // ── 3c: Made with AI reaches Zernio on a real send ───────────────────────────────────────
  await setWorkspaceSetting(ws.id, "zernio:api_key", `sk_${"0".repeat(64)}`);
  invalidateSettingsCache();
  const sharp = (await import("sharp")).default;
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 200, g: 80, b: 60 } } }).png().toBuffer();
  const file = await storage.put(`step3-eval-${stamp}.png`, png, "image/png", ws.id);
  storedKeys.push(file.key);
  const makePost = async (source: string | null, extra: Record<string, unknown> = {}) =>
    db.socialPost.create({
      data: {
        workspaceId: ws.id, text: "A post for the eval.", status: "scheduled", scheduledAt: new Date(), source, mediaKeys: JSON.stringify([file.key]), ...extra,
        targets: { create: [{ provider: "twitter", accountId: "acc-x" }, { provider: "linkedin", accountId: "acc-li" }, { provider: "instagram", accountId: "acc-ig" }] },
      },
    });
  const sentLegs = async (postId: string) => {
    calls.length = 0;
    await publishSocialPost(postId);
    const sent = to("zernio.com/api/v1/posts").at(-1)?.body as { platforms?: Array<{ platform: string; platformSpecificData?: Record<string, unknown> }> } | undefined;
    return Object.fromEntries((sent?.platforms ?? []).map((p) => [p.platform, p.platformSpecificData ?? null]));
  };
  let legs = await sentLegs((await makePost("engine")).id);
  check("unset dial, a post the engine wrote: X and Instagram carry their labels", (legs.twitter as Record<string, unknown> | null)?.madeWithAi === true && (legs.instagram as Record<string, unknown> | null)?.isAiGenerated === true, legs);
  check("…LinkedIn gets nothing (no field to set)", legs.linkedin === null, legs.linkedin);
  legs = await sentLegs((await makePost("manual")).id);
  check("a person's post: no label", legs.twitter === null && legs.instagram === null, legs);
  const original = await makePost("assistant", { status: "posted" });
  legs = await sentLegs((await makePost("evergreen", { recycledFromId: original.id })).id);
  check("an evergreen repost of Elsie's post: labelled, like the original", (legs.instagram as Record<string, unknown> | null)?.isAiGenerated === true, legs);
  await setWorkspaceSetting(ws.id, "social:made_with_ai", "all");
  invalidateSettingsCache();
  legs = await sentLegs((await makePost("manual")).id);
  check("dial on every post: a person's post is labelled too", (legs.twitter as Record<string, unknown> | null)?.madeWithAi === true, legs);
  await setWorkspaceSetting(ws.id, "social:made_with_ai", "off");
  invalidateSettingsCache();
  legs = await sentLegs((await makePost("engine")).id);
  check("dial off: not even the engine's", legs.twitter === null && legs.instagram === null, legs);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, giver.id] } } });
  await db.setting.deleteMany({ where: { key: { in: ["api_key:openrouter", SECOND_WRITER_KEY] } } });
  for (const k of storedKeys) await storage.remove(k).catch(() => false);
  globalThis.fetch = realFetch;
}

console.log(`${pass} passed, ${fail} failed`);
await db.$disconnect();
process.exit(fail ? 1 : 0);
