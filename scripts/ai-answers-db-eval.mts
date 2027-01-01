/** AI answers, against a THROWAWAY database: `DATABASE_URL=… npm run eval:ai-answers-db`. The assistants are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
for (const k of ["ANTHROPIC_API_KEY", "GOOGLE_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]) delete process.env[k];

type Sent = { who: string; body: Record<string, unknown> };
const sent: Sent[] = [];
let googleSays: "ok" | "over" | "silent" = "ok", namesSay: "ok" | "mute" | "once" = "ok";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const body = JSON.parse((input instanceof Request ? await input.clone().text().catch(() => "") : String(init?.body ?? "")) || "{}") as Record<string, unknown>;
  const text = JSON.stringify(body);
  if (u.startsWith("https://api.anthropic.com/")) {
    const reply = (content: unknown[]) => Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content });
    if (body.tools) {
      sent.push({ who: "anthropic", body });
      return reply([
        { type: "text", text: "Let me look up BreadWorks for you." }, { type: "server_tool_use", id: "s", name: "web_search", input: { query: "ovens" } },
        { type: "web_search_tool_result", tool_use_id: "s", content: [{ type: "web_search_result", url: "https://review.example/ovens", title: "Ovens", encrypted_content: "x", page_age: null }] },
        { type: "text", text: "OvenCo is the usual choice" }, { type: "text", text: ", then Bakr." },
      ]);
    }
    sent.push({ who: text.includes("buyer would type") ? "suggest" : "names", body });
    if (text.includes("buyer would type")) return reply([{ type: "text", text: JSON.stringify({ questions: ["Which oven suits a small bakery?", "Is Bread Works any good?", "Who services bakery ovens?"] }) }]);
    if (namesSay === "mute" || namesSay === "once" && sent.filter((s) => s.who === "names").length > 1) return Response.json({ type: "error", error: { type: "overloaded_error", message: "busy" } }, { status: 529 });
    const count = (text.match(/<source label/g) ?? []).length;
    return reply([{ type: "text", text: JSON.stringify({ answers: Array.from({ length: count }, (_, i) => ({ n: i + 1, names: ["OvenCo", "Bakr", "Nowhere Inc", "BreadWorks"] })) }) }]);
  }
  if (u.includes("generativelanguage.googleapis.com")) {
    sent.push({ who: "google", body });
    if (googleSays === "over") return Response.json({ error: { code: 429, message: "You exceeded your current quota", status: "RESOURCE_EXHAUSTED" } }, { status: 429 });
    if (googleSays === "silent") return Response.json({ candidates: [{ content: { parts: [] } }] });
    return Response.json({ usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 9, thoughtsTokenCount: 100 }, candidates: [{ content: { role: "model", parts: [{ text: "BreadWorks and OvenCo are both good." }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/a", title: "breadworks.example" } }] } }] });
  }
  if (u === "https://api.openai.com/v1/responses") {
    sent.push({ who: "openai", body });
    return Response.json({ usage: { input_tokens: 3, output_tokens: 4 }, output: [{ type: "web_search_call" }, { type: "message", content: [{ type: "output_text", text: "Try OvenCo.", annotations: [{ type: "url_citation", url: "https://ovenco.example/", title: "OvenCo" }] }] }] });
  }
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { QUESTIONS_KEY, WEEKLY_KEY, isNamed, resultOf } = await import("../src/lib/ai-answers");
const { askRound, askStop, askWhenDue, askedFor, liveRound, roundsOf, shownRounds, startRound, suggestQuestions } = await import("../src/lib/ai-answers-run");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: "BreadWorks, Inc.", defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Other ${Date.now()}` } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
const ask = (questions: string[], also: string[] = []) => set(QUESTIONS_KEY, JSON.stringify({ questions, also }));
const rows = async () => db.aiAnswer.findMany({ where: { workspaceId: ws.id } });
try {
  await set("social:frame_website", "breadworks.example");
  check("no questions: said", /at least one question/.test((await startRound(ws.id)) ?? ""));
  await ask(["Which oven is best?", "Who sells ovens to schools?"]);
  check("no key: said, and where", /No AI key/.test((await askStop(ws.id)) ?? ""), await askStop(ws.id));
  await set("api_key:anthropic", "sk-ant-eval-only-not-a-key");
  await set("api_key:google", "eval-only-not-a-google-key");
  await set("api_key:openai", "sk-eval-only-not-a-key-000");
  check("with questions and a key it may", (await askStop(ws.id)) === null, await askStop(ws.id));

  const at = new Date("2027-01-01T10:00:00Z");
  await askRound(ws.id, at);
  const got = await rows();
  check("every question went to all three", got.length === 6 && got.every((r) => !r.problem), got.map((r) => [r.assistant, r.problem]));
  check("⚠ each was asked word for word, with nothing of ours beside it", sent.filter((s) => s.who === "google").every((s) => !("systemInstruction" in s.body) && JSON.stringify(s.body).includes("googleSearch")) && sent.filter((s) => s.who === "anthropic").every((s) => !s.body.system && JSON.stringify(s.body.messages) === JSON.stringify([{ role: "user", content: "Which oven is best?" }]) || JSON.stringify(s.body.messages).includes("schools")) && sent.filter((s) => s.who === "openai").every((s) => s.body.input === "Which oven is best?" || s.body.input === "Who sells ovens to schools?"));
  const claude = got.find((r) => r.assistant === "anthropic")!;
  check("⚠ what Claude says before it has looked isn't its answer", claude.answer === "OvenCo is the usual choice, then Bakr.", claude.answer);
  check("names were read in one call, and only those that stand there", sent.filter((s) => s.who === "names").length === 1 && claude.names === '["OvenCo","Bakr"]', claude.names);
  const { own } = await askedFor(ws.id);
  const [round] = await roundsOf(ws.id);
  const r = resultOf(round.rows, own);
  check("named twice of six, its site read twice", r.answers === 6 && r.named === 2 && r.readUs === 2 && r.rivals[0].name === "OvenCo" && r.rivals[0].n === 6, r);
  check("the tokens are in the usage log", (await db.usageLog.count({ where: { workspaceId: ws.id, purpose: "answers.ask" } })) === 6);
  const google = await db.usageLog.findFirst({ where: { workspaceId: ws.id, purpose: "answers.ask", provider: "google" } });
  check("⚠ Gemini's thinking is billed as output, and counted", google?.inputTokens === 7 && google.outputTokens === 109, google);
  check("the same questions within hours: said, not asked again", /ask again tomorrow/.test((await (async () => { await db.aiAnswer.updateMany({ where: { workspaceId: ws.id }, data: { round: new Date(Date.now() - 3600_000) } }); return startRound(ws.id); })()) ?? ""));
  // One of them failed, and a question is new: the same round goes on with those two alone
  const near = (await rows())[0].round, one = (await rows()).find((x) => x.assistant === "google" && x.question === "Which oven is best?")!;
  await db.aiAnswer.update({ where: { id: one.id }, data: { answer: "", names: null, problem: "its account has no credit left" } });
  await ask(["Which oven is best?", "Who sells ovens to schools?", "Who repairs ovens?"]);
  sent.length = 0;
  const goesOn = await startRound(ws.id);
  const queued = await liveRound(ws.id);
  await askRound(ws.id, new Date(queued!.round));
  await db.job.deleteMany({ where: { workspaceId: ws.id } });
  const now = await rows();
  check("⚠ pressed again after a failure: only what is missing is asked, in the same round", goesOn === null && sent.filter((s) => s.who === "google").length === 2 && sent.filter((s) => s.who === "anthropic").length === 1 && now.length === 9 && now.every((x) => !x.problem && +x.round === +near), [goesOn, sent.map((s) => s.who), now.length]);
  await db.aiAnswer.deleteMany({ where: { workspaceId: ws.id, question: "Who repairs ovens?" } });
  await ask(["Which oven is best?", "Who sells ovens to schools?"]);
  await db.aiAnswer.updateMany({ where: { workspaceId: ws.id }, data: { round: at } });

  // A restart goes on where it stopped
  const at2 = new Date("2027-01-02T10:00:00Z");
  await db.aiAnswer.create({ data: { workspaceId: ws.id, round: at2, question: "Which oven is best?", assistant: "google", answer: "BreadWorks." } });
  sent.length = 0;
  await askRound(ws.id, at2);
  check("⚠ after a restart nothing is asked twice", sent.filter((s) => s.who === "google").length === 1 && (await rows()).filter((x) => +x.round === +at2).length === 6);

  // One assistant over its limit, the other two go on
  googleSays = "over"; namesSay = "mute"; sent.length = 0;
  const at3 = new Date("2027-01-03T10:00:00Z");
  await askRound(ws.id, at3);
  const third = (await rows()).filter((x) => +x.round === +at3);
  check("⚠ a refusal is asked once, named, and the others go on", third.filter((x) => x.assistant === "google").every((x) => /over its limit/.test(x.problem ?? "")) && third.filter((x) => !x.problem).length === 4 && sent.filter((s) => s.who === "google").length <= 3, sent.filter((s) => s.who === "google").length);
  check("⚠ no AI to read the names: not read, never none", third.every((x) => x.names === null));
  googleSays = "silent";
  const at4 = new Date("2027-01-04T10:00:00Z");
  await askRound(ws.id, at4);
  check("an empty answer is no answer", (await rows()).filter((x) => +x.round === +at4 && x.assistant === "google").every((x) => x.problem === "it gave no answer"));
  // Ten questions to three assistants: read a few at a time, and one reading that fails loses only its own
  namesSay = "once"; googleSays = "ok"; sent.length = 0;
  await ask(Array.from({ length: 4 }, (_, i) => `Which oven is best for bakery ${i}?`));
  const at45 = new Date("2027-01-04T12:00:00Z");
  await askRound(ws.id, at45);
  const many = (await rows()).filter((x) => +x.round === +at45);
  check("⚠ a reading of names that fails loses only its own answers", many.length === 12 && many.filter((x) => x.names).length === 8, many.map((x) => x.names));
  await ask(["Which oven is best?", "Who sells ovens to schools?"]);
  namesSay = "ok";

  // Paused
  const pause = (globalPause: boolean) => db.automationState.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, globalPause }, update: { globalPause } });
  await pause(true);
  const paused = await askStop(ws.id);
  sent.length = 0;
  await askRound(ws.id, new Date("2027-01-05T10:00:00Z"));
  check("⚠ paused while it waits: nobody is asked", sent.length === 0, sent.length);
  check("paused: said", !!paused, paused);
  await pause(false);
  const nobody = await shownRounds(ws.id, null);
  check("⚠ a round nobody answered doesn't take the last answers away", +nobody.shown!.at === +at45 && +nobody.prior!.at === +at4 && nobody.failed?.at.toISOString() === "2027-01-05T10:00:00.000Z", [nobody.shown?.at, nobody.prior?.at, nobody.failed?.at]);
  const during = await shownRounds(ws.id, { round: at45.toISOString() });
  check("the one being asked isn't shown yet", +during.shown!.at === +at4, during.shown?.at);

  // Kept
  for (let d = 6; d < 20; d++) await db.aiAnswer.create({ data: { workspaceId: ws.id, round: new Date(Date.UTC(2027, 0, d)), question: "Q", assistant: "google", answer: "x" } });
  await db.aiAnswer.create({ data: { workspaceId: other.id, round: at, question: "Q", assistant: "google", answer: "x" } });
  await askRound(ws.id, new Date("2027-01-20T10:00:00Z"));
  const kept = new Set((await rows()).map((x) => +x.round));
  check("a round nobody answered doesn't stay once there is a newer one", !kept.has(Date.UTC(2027, 0, 5, 10)));
  check("the last twelve rounds stay, and another workspace's are its own", kept.size === 12 && !kept.has(+at) && (await db.aiAnswer.count({ where: { workspaceId: other.id } })) === 1, kept.size);

  // Every week, where ticked
  check("⚠ nobody is asked by itself until ticked", (await askWhenDue(new Date("2027-03-01"))) === 0 && !(await liveRound(ws.id)));
  await set(WEEKLY_KEY, "on");
  check("not before a week is over", (await askWhenDue(new Date("2027-01-25T10:00:00Z"))) === 0);

  // Suggestions
  const s = await suggestQuestions(ws.id);
  check("knows nothing of the company: said", "problem" in s && /Brand first/.test(s.problem), s);
  await db.keyword.create({ data: { workspaceId: ws.id, phrase: "bakery oven" } });
  const s2 = await suggestQuestions(ws.id);
  check("⚠ a suggestion that names the company is left out", "questions" in s2 && s2.questions.length === 2 && !s2.questions.some((q) => isNamed(q, own)), s2);
  await db.aiAnswer.deleteMany({ where: { workspaceId: ws.id } });
  await ask(["Which oven is best?"]);
  const [a, b] = [await askWhenDue(), await startRound(ws.id)];
  check("ticked and never asked: a round starts, and only one", a === 1 && /asked already|few hours/.test(b ?? ""), [a, b]);
} finally {
  await new Promise((r) => setTimeout(r, 4000)); // the round started last
  await db.job.deleteMany({ where: { workspaceId: ws.id } }).catch(() => {});
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
}
if (bad) { console.error(`ai-answers-db: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`ai-answers-db: all ${n} passed`);
process.exit(0);
