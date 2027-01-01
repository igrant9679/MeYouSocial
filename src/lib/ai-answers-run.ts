import { db } from "@/lib/db";
import { ANSWER_KEPT, ASSISTANTS, NAMES_SYSTEM, QUESTIONS_KEY, QUESTIONS_SYSTEM, ROUNDS_KEPT, SILENT, WEEKLY_KEY, answered, namesAsk, namesRead, namesUs, ownOf, questionsFrom, readAsked, readNames, readSources, sourcesFrom, type Asked, type Assistant, type Own, type Row, type Source } from "@/lib/ai-answers";
import { jsonList } from "@/lib/find-answers";
import { ownSites } from "@/lib/find-answers-run";
import { jobs } from "@/lib/jobs";
import { llm } from "@/lib/llm";
import { claudeModel } from "@/lib/llm/anthropic";
import { getApiKey } from "@/lib/llm/keys";
import { refusalKind } from "@/lib/llm/provider-health";
import { aiStop } from "@/lib/press-says";
import { getSetting } from "@/lib/settings";
import { companyFacts } from "@/lib/unsourced";
import { geminiTokens, meterAi } from "@/lib/usage-meter";
import { onFreeTrial } from "@/lib/video";

/** Asks the assistants (lib/ai-answers.ts). Each call costs the key's owner an answer and its web searches, so nothing asks by itself unless an admin ticked "every week". */
const JOB = "ai.answers";
const refId = (workspaceId: string) => `ai-answers:${workspaceId}`;
const ANSWER_MS = 90_000;
const WEEK_MS = 7 * 86_400_000;

export type Reply = { text: string; sources: Source[] };
export type Ask = (assistant: Assistant, key: string, question: string, workspaceId: string) => Promise<Reply>;

const MODEL: Record<Assistant, string> = {
  google: process.env.GOOGLE_ANSWER_MODEL ?? "gemini-flash-latest",
  anthropic: claudeModel("claude-sonnet"),
  openai: process.env.OPENAI_ANSWER_MODEL ?? "gpt-4o-mini",
};

/** One question, word for word, with that assistant's own web search. ⚠ No instructions of ours go along: they would change who is named. */
const askLive: Ask = async (assistant, key, question, workspaceId) => {
  const model = MODEL[assistant];
  const meter = (inputTokens?: number | null, outputTokens?: number | null) => meterAi({ workspaceId, action: "ai.text", provider: assistant, model, inputTokens, outputTokens, purpose: "answers.ask" });
  if (assistant === "google") {
    const { GoogleGenAI } = await import("@google/genai");
    const res = await new GoogleGenAI({ apiKey: key }).models.generateContent({
      model, contents: question, config: { tools: [{ googleSearch: {} }], maxOutputTokens: 8192, httpOptions: { timeout: ANSWER_MS } },
    });
    const used = geminiTokens(res.usageMetadata);
    await meter(used.inputTokens, used.outputTokens);
    return { text: res.text ?? "", sources: sourcesFrom((res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []).map((c) => ({ url: c.web?.uri, title: c.web?.title }))) };
  }
  if (assistant === "anthropic") {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const res = await new Anthropic({ apiKey: key, timeout: ANSWER_MS, maxRetries: 1 }).messages.create({
      model, max_tokens: 8192, output_config: { effort: "low" }, messages: [{ role: "user", content: question }],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
    });
    await meter(res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), res.usage.output_tokens);
    // What it says before its last search is "let me look that up".
    const from = res.content.findLastIndex((b) => b.type === "web_search_tool_result") + 1;
    return {
      text: res.content.slice(from).map((b) => (b.type === "text" ? b.text : "")).join("").trim(),
      sources: sourcesFrom(res.content.flatMap((b) => (b.type === "web_search_tool_result" && Array.isArray(b.content) ? b.content.map((r) => ({ url: r.url, title: r.title })) : []))),
    };
  }
  const res = await fetch("https://api.openai.com/v1/responses", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(ANSWER_MS),
    body: JSON.stringify({ model, input: question, tools: [{ type: "web_search" }] }),
  });
  if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json = (await res.json()) as { output?: { type: string; content?: { type: string; text?: string; annotations?: { type: string; url?: string; title?: string }[] }[] }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  await meter(json.usage?.input_tokens, json.usage?.output_tokens);
  const said = (json.output ?? []).filter((o) => o.type === "message").flatMap((o) => o.content ?? []).filter((c) => c.type === "output_text");
  return { text: said.map((c) => c.text ?? "").join("\n").trim(), sources: sourcesFrom(said.flatMap((c) => c.annotations ?? []).filter((a) => a.type === "url_citation")) };
};

const WHY: Record<NonNullable<ReturnType<typeof refusalKind>>, string> = {
  credits: "its account has no credit left",
  quota: "it is over its limit for now, or its plan has no web searches",
  key: "it turned the key down, or the key isn't allowed to search the web",
  model: "it no longer serves the version Publisher asks",
};

export async function askedFor(workspaceId: string): Promise<{ asked: Asked; own: Own; weekly: boolean }> {
  const [raw, weekly, ws, sites] = await Promise.all([
    getSetting(QUESTIONS_KEY, workspaceId).catch(() => ""), getSetting(WEEKLY_KEY, workspaceId).catch(() => ""),
    db.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { name: true } }), ownSites(workspaceId).catch(() => []),
  ]);
  const asked = readAsked(raw);
  return { asked, own: ownOf(ws.name, sites, asked.also), weekly: weekly === "on" };
}

/** The assistants this workspace has a key for. */
export async function assistantsFor(workspaceId: string): Promise<Assistant[]> {
  const keys = await Promise.all(ASSISTANTS.map((a) => getApiKey(a, workspaceId).catch(() => "")));
  return ASSISTANTS.filter((_, i) => keys[i]);
}

/** The round being asked now: its answers come in one by one, so a page shows the one before it. */
export async function liveRound(workspaceId: string): Promise<{ round: string } | null> {
  const job = await db.job.findFirst({ where: { name: JOB, refId: refId(workspaceId), state: { in: ["queued", "running"] } }, select: { payload: true } });
  return job && { round: String((JSON.parse(job.payload) as { round?: string }).round ?? "") };
}

export type Round = { at: Date; rows: Row[] };
/** ⚠ With `got`, only rounds in which somebody answered: one that every assistant refused says nothing about the company. */
export async function roundsOf(workspaceId: string, take = 2, opts: { got?: boolean; not?: string } = {}): Promise<Round[]> {
  const times = await db.aiAnswer.findMany({
    where: { workspaceId, ...(opts.got ? { problem: null } : {}), ...(opts.not ? { round: { not: new Date(opts.not) } } : {}) },
    distinct: ["round"], orderBy: { round: "desc" }, take, select: { round: true },
  });
  const rows = await db.aiAnswer.findMany({ where: { workspaceId, round: { in: times.map((t) => t.round) } }, orderBy: { createdAt: "asc" } });
  return times.map(({ round }) => ({ at: round, rows: rows.filter((r) => +r.round === +round).map((r) => ({ ...r, names: readNames(r.names), sources: readSources(r.sources) })) }));
}

/**
 * What the page shows: the last round with answers in it, the one before that, and the round since in which nobody gave one. The
 * round being asked now is none of them: its answers come in one by one.
 */
export async function shownRounds(workspaceId: string, live: { round: string } | null): Promise<{ shown: Round | null; prior: Round | null; failed: Round | null }> {
  const not = live?.round;
  const [[last], [shown, prior = null]] = await Promise.all([roundsOf(workspaceId, 1, { not }), roundsOf(workspaceId, 2, { got: true, not })]);
  if (!shown) return { shown: last ?? null, prior: null, failed: null };
  return { shown, prior, failed: +last.at > +shown.at ? last : null };
}

/** Why nothing can be asked now, in a sentence; null when it can. */
export async function askStop(workspaceId: string): Promise<string | null> {
  const stop = await aiStop(workspaceId);
  if (stop) return stop;
  if (await onFreeTrial(workspaceId)) return "Asking AI assistants isn't part of the free trial: each answer costs a web search.";
  if (!(await askedFor(workspaceId)).asked.questions.length) return "Write at least one question first.";
  if (!(await assistantsFor(workspaceId)).length) return "No AI key is saved for this workspace. An admin adds one under Settings → Keys.";
  return null;
}

const SOON_MS = 6 * 60 * 60_000;
/** Starts a round in the background, or says why not. Within a few hours it goes on with the last one, and asks only what has no answer there. */
export async function startRound(workspaceId: string): Promise<string | null> {
  const stop = await askStop(workspaceId);
  if (stop) return stop;
  if (await liveRound(workspaceId)) return "They are being asked already. This page updates by itself.";
  const [[last], { asked }, assistants] = await Promise.all([roundsOf(workspaceId, 1), askedFor(workspaceId), assistantsFor(workspaceId)]);
  const soon = !!last && Date.now() - +last.at < SOON_MS;
  if (soon) {
    const there = (a: string, q: string) => last.rows.some((r) => r.assistant === a && r.question === q && answered(r));
    const unread = last.rows.some((r) => answered(r) && !r.names);
    if (!unread && assistants.every((a) => asked.questions.every((q) => there(a, q)))) return "These questions were asked within the last few hours. The answers change little in a day, and each one costs a search: ask again tomorrow.";
    await db.aiAnswer.deleteMany({ where: { workspaceId, round: last.at, problem: { not: null } } });
  }
  await jobs.enqueue(JOB, { workspaceId, round: (soon ? last.at : new Date()).toISOString() }, { refId: refId(workspaceId), workspaceId, maxAttempts: 2 });
  return null;
}

export async function askRound(workspaceId: string, round: Date, opts: { ask?: Ask; onProgress?: (f: number) => Promise<unknown> | void } = {}): Promise<number> {
  const ask = opts.ask ?? askLive;
  const [{ asked }, assistants, had] = await Promise.all([askedFor(workspaceId), assistantsFor(workspaceId), db.aiAnswer.findMany({ where: { workspaceId, round }, select: { question: true, assistant: true } })]);
  const total = asked.questions.length * assistants.length;
  let done = had.length;
  await Promise.all(assistants.map(async (assistant) => {
    const key = await getApiKey(assistant, workspaceId);
    let over = "", silent = 0;
    for (const question of asked.questions) {
      if (had.some((h) => h.question === question && h.assistant === assistant)) continue;
      let reply: Reply = { text: "", sources: [] }, problem = over || (await aiStop(workspaceId) ? "everything was paused meanwhile" : "");
      if (!problem) {
        try {
          reply = await ask(assistant, key, question, workspaceId);
          if (!reply.text.trim()) problem = SILENT;
        } catch (e) {
          const said = e instanceof Error ? e.message : String(e), kind = refusalKind(said);
          console.warn(`[ai-answers] ${workspaceId} ${assistant}: ${said.slice(0, 200)}`);
          problem = kind ? WHY[kind] : SILENT;
          // A refusal is the same for the next question; so, by then, is silence.
          if (kind || ++silent >= 2) over = problem;
        }
      }
      await db.aiAnswer.create({ data: { workspaceId, round, question, assistant, answer: reply.text.slice(0, ANSWER_KEPT), sources: JSON.stringify(reply.sources), problem: problem || null } });
      await opts.onProgress?.(Math.min(0.95, ++done / Math.max(1, total)));
    }
  }));
  await readWho(workspaceId, round);
  // Rounds nobody answered don't count among the twelve: weeks without credit would push out everything there is to compare with.
  const answeredIn = (await db.aiAnswer.findMany({ where: { workspaceId, problem: null }, distinct: ["round"], select: { round: true } })).map((r) => r.round);
  await db.aiAnswer.deleteMany({ where: { workspaceId, round: { notIn: [...answeredIn, round] } } });
  const old = await db.aiAnswer.findMany({ where: { workspaceId }, distinct: ["round"], orderBy: { round: "desc" }, skip: ROUNDS_KEPT, select: { round: true } });
  if (old.length) await db.aiAnswer.deleteMany({ where: { workspaceId, round: { in: old.map((o) => o.round) } } });
  return done;
}

/** Answers read at once: each may be long, and a reply that lists the names of thirty is cut off. */
const NAMES_AT_ONCE = 8;
/** Who the answers name, a few answers at a time, and only names that stand in them. No AI answer = not read, and the page says so. */
async function readWho(workspaceId: string, round: Date): Promise<void> {
  const rows = (await db.aiAnswer.findMany({ where: { workspaceId, round, problem: null, names: null }, orderBy: { createdAt: "asc" } })).filter((r) => r.answer.trim());
  for (let at = 0; at < rows.length; at += NAMES_AT_ONCE) {
    const some = rows.slice(at, at + NAMES_AT_ONCE), texts = some.map((r) => r.answer);
    try {
      const res = await llm.complete({ purpose: "answers.names", model: "", workspaceId, system: NAMES_SYSTEM, temperature: 0, maxTokens: 3000, messages: [{ role: "user", content: namesAsk(texts) }] });
      const names = res.provider === "mock" ? null : namesRead(res.content, texts);
      if (!names) { console.warn(`[ai-answers] ${workspaceId}: who is named couldn't be read`); continue; }
      for (const [i, r] of some.entries()) await db.aiAnswer.update({ where: { id: r.id }, data: { names: JSON.stringify(names[i]) } });
    } catch (e) {
      console.warn(`[ai-answers] ${workspaceId}:`, e instanceof Error ? e.message : e);
    }
  }
}

/** Eight questions this company's buyers might ask, from what Brand, its Topics and its keywords say. A sentence when there are none. */
export async function suggestQuestions(workspaceId: string): Promise<{ questions: string[] } | { problem: string }> {
  const stop = await aiStop(workspaceId);
  if (stop) return { problem: stop };
  const [facts, topics, keywords, { own }] = await Promise.all([
    companyFacts(workspaceId), db.topic.findMany({ where: { workspaceId, status: "active" }, select: { name: true }, take: 12 }),
    db.keyword.findMany({ where: { workspaceId, status: "active" }, orderBy: [{ volume: { sort: "desc", nulls: "last" } }, { tier: "asc" }], select: { phrase: true }, take: 30 }), askedFor(workspaceId),
  ]);
  if (facts.trim().length < 80 && !keywords.length) return { problem: "Publisher doesn't know yet what this company sells. Describe it on Brand first, or type the questions yourself." };
  const { noAnswerSays } = await import("@/lib/press-says");
  const none = () => noAnswerSays(workspaceId, "No questions were suggested.");
  try {
    const res = await llm.complete({
      purpose: "answers.questions", model: "", workspaceId, system: QUESTIONS_SYSTEM, temperature: 0.7, maxTokens: 1200,
      messages: [{ role: "user", content: [`What the company says about itself:\n${facts.slice(0, 8000)}`, topics.length ? `What it writes about: ${topics.map((t) => t.name).join("; ")}` : "", keywords.length ? `What its buyers search for: ${keywords.map((k) => k.phrase).join("; ")}` : "", "Write the eight questions."].filter(Boolean).join("\n\n") }],
    });
    if (res.provider === "mock") return { problem: await none() };
    const list = questionsFrom((jsonList(res.content, "questions") ?? []).filter((q): q is string => typeof q === "string").join("\n"));
    const named = new Set(namesUs(list, own)), fit = list.filter((q) => !named.has(q)).slice(0, 8);
    return fit.length ? { questions: fit } : { problem: await none() };
  } catch {
    return { problem: await none() };
  }
}

/** Each week, where an admin ticked it. */
export async function askWhenDue(now = new Date()): Promise<number> {
  const on = await db.workspaceSetting.findMany({ where: { key: WEEKLY_KEY, value: "on", workspace: { deletedAt: null } }, select: { workspaceId: true } });
  let n = 0;
  for (const { workspaceId } of on) {
    try {
      const last = await db.aiAnswer.findFirst({ where: { workspaceId }, orderBy: { round: "desc" }, select: { round: true } });
      if (last && +now - +last.round < WEEK_MS - 2 * 60 * 60_000) continue;
      if (!(await startRound(workspaceId))) n++;
    } catch (e) {
      console.warn(`[ai-answers] ${workspaceId}:`, e instanceof Error ? e.message : e);
    }
  }
  return n;
}
