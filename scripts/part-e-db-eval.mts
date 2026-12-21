// Get found, part E against a real database (2026-12-21): the month's cap holds (two presses at once can't both take the
// last lookup, a full cap spends nothing), the questions and difficulties land on their keywords, the outline writer
// reads the kept questions, and a hard keyword scores under an easy one.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/part-e-db-eval.mts   (npm run eval:part-e-db)
//
// ⚠ It writes and deletes its own workspace — never point it at production. It refuses a URL that isn't localhost.
// SerpApi (2026-12-21): asked before DataForSEO, for the questions only, on the same cap, its key never in an error.
// DataForSEO and SerpApi are a stand-in for fetch: nothing leaves this machine. Keys and data are made up.

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}

const calls: string[] = [];
let refuse = false;
const okAnswer = (result: unknown) => Response.json({ status_code: 20000, tasks: [{ status_code: 20000, result: [result] }] });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (u.startsWith("https://serpapi.com/search.json?")) {
    calls.push(u);
    const key = new URL(u).searchParams.get("api_key");
    if (refuse) return Response.json({ error: `Invalid API key ${key}.` }, { status: 401 });
    return Response.json({ search_metadata: { status: "Success" }, related_questions: [{ question: "What do grant reviewers look for?", link: "https://example.org/r" }] });
  }
  if (!u.startsWith("https://api.dataforseo.com/")) throw new Error(`unexpected request to ${u}`);
  calls.push(u);
  if (refuse) return Response.json({ status_code: 40200, status_message: "Payment Required." });
  const task = (JSON.parse(String(init?.body)) as Array<{ keywords?: string[] }>)[0]!;
  if (u.includes("bulk_keyword_difficulty")) {
    return okAnswer({ items: [...task.keywords!].reverse().map((k) => ({ keyword: k, keyword_difficulty: k.startsWith("hard") ? 80 : k.startsWith("easy") ? 10 : null })) });
  }
  if (u.includes("/serp/")) {
    return okAnswer({ items: [{ type: "people_also_ask", items: [{ title: "How are grants reviewed?" }, { title: "Who reviews a grant?" }] }] });
  }
  return okAnswer({});
}) as typeof fetch;

const { db } = await import("../src/lib/db");
delete process.env.DATAFORSEO_AUTH;
delete process.env.KEYWORDS_EVERYWHERE_API_KEY;
delete process.env.SERPAPI_API_KEY;
const { setWorkspaceSetting } = await import("../src/lib/settings");
const W = await import("../src/lib/what-to-write");
const D = await import("../src/lib/what-to-write-data");
const S = await import("../src/lib/search-data");
const { connectionRows } = await import("../src/lib/setup-status");
const { loadScoringContext, scoreIdea } = await import("../src/lib/blog-idea-scoring");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`);
  }
}

const ws = await db.workspace.create({ data: { name: "Part E eval" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:dataforseo", "made-up-login:made-up-password");
  const add = (phrase: string) => db.keyword.create({ data: { workspaceId: ws.id, phrase, tier: 3 } });
  const easy = await add("easy grants");
  const hard = await add("hard grants");
  const plain = await add("plain grants");
  const caps = (questions: number, difficulty: number) => setWorkspaceSetting(ws.id, W.LOOKUP_CAP_KEY, JSON.stringify({ questions, difficulty }));

  // The last lookup, asked for five times at once.
  await caps(1, 2);
  const at = await Promise.all(Array.from({ length: 5 }, () => D.reserveLookups(ws.id, "questions", 1).catch(() => ({ granted: 0 }))));
  check("five at once: one is granted", at.reduce((n, r) => n + r.granted, 0) === 1, at.map((r) => r.granted));
  check("five at once: one is counted", (await D.readLookups(ws.id)).usage.questions === 1);
  const over = await D.fetchQuestions(ws.id, easy.id);
  check("at the cap: refused, with the cap's sentence", !over.ok && over.reason.includes("question lookup"), over);
  check("at the cap: nothing was sent", calls.length === 0, calls);

  // Difficulty, two of three within the cap.
  const d = await D.syncKeywordDifficulty(ws.id);
  check("difficulty: two asked, one left over", d.ok && d.measured + d.noData === 2 && d.skipped === 1, d);
  await caps(5, 100);
  const d2 = await D.syncKeywordDifficulty(ws.id);
  check("difficulty: all three next", d2.ok && d2.measured === 2 && d2.noData === 1 && d2.skipped === 0, d2);
  const kept = new Map((await db.keyword.findMany({ where: { workspaceId: ws.id } })).map((k) => [k.phrase, k]));
  check("difficulty: each on its own keyword", kept.get("easy grants")?.difficulty === 10 && kept.get("hard grants")?.difficulty === 80);
  check("difficulty: none given stays blank, and dated", kept.get("plain grants")?.difficulty === null && !!kept.get("plain grants")?.difficultyAt);
  const ctx = await loadScoringContext(ws.id);
  const score = (keyword: string) => scoreIdea({ id: "x", title: "A title nobody else has", angle: null, keyword, tier: null, targetPage: null, seasonalHook: null, source: "manual" }, ctx).priority;
  check("scores: easy over plain over hard, ten apart", score("easy grants") - score("plain grants") === 10 && score("plain grants") - score("hard grants") === 10, [score("easy grants"), score("plain grants"), score("hard grants")]);

  // Questions.
  const q = await D.fetchQuestions(ws.id, easy.id);
  check("questions: two kept", q.ok && q.fresh && q.count === 2, q);
  const sent = calls.length;
  const again = await D.fetchQuestions(ws.id, easy.id);
  check("questions: a fresh list isn't fetched again", again.ok && !again.fresh && calls.length === sent, again);
  check("outline: reads them, by the first phrase", (await D.askedQuestionsFor(ws.id, "Easy Grants, something else")).length === 2);
  check("outline: another workspace's keyword is not read", (await D.askedQuestionsFor("nobody", "easy grants")).length === 0);
  refuse = true;
  const no = await D.fetchQuestions(ws.id, hard.id);
  check("a refusal is said in the vendor's words", !no.ok && no.reason.includes("Payment Required"), no);
  check("a refusal leaves the keyword unasked", (await db.keyword.findUnique({ where: { id: hard.id } }))?.questionsAt === null);
  refuse = false;
  await caps(0, 0);
  const off = await D.fetchQuestions(ws.id, plain.id);
  check("a cap of 0 is off", !off.ok && off.reason.includes("turned off"), off);
  check("the counter is no one's changed dial", (await db.auditLog.count({ where: { workspaceId: ws.id, action: "setting.changed", entityId: W.LOOKUPS_KEY } })) === 0);

  // SerpApi: first in line for the questions, and for nothing else.
  const SECRET = "made-up-serpapi-key-0123456789abcdef";
  await caps(10, 100);
  check("serpapi: DataForSEO answers without it", (await S.getQuestionsSource(ws.id))?.vendor === "dataforseo");
  await setWorkspaceSetting(ws.id, "api_key:serpapi", SECRET);
  check("serpapi: asked first when both have a key", (await S.getQuestionsSource(ws.id))?.vendor === "serpapi");
  check("serpapi: volume and difficulty stay with DataForSEO", (await S.getSearchDataProvider(ws.id))?.vendor === "dataforseo");
  refuse = true;
  calls.length = 0;
  const bad = await D.fetchQuestions(ws.id, hard.id);
  check("serpapi: its refusal is never sent to DataForSEO", calls.length === 1 && calls[0]!.includes("serpapi.com"), calls.length);
  check("serpapi: a refusal is said, without the key", !bad.ok && bad.reason.startsWith("SerpApi: Invalid API key") && !bad.reason.includes(SECRET), bad);
  const logged = await db.auditLog.findMany({ where: { workspaceId: ws.id } });
  check("serpapi: the key is in no audit row", logged.length > 0 && !logged.some((r) => JSON.stringify(r).includes(SECRET)));
  refuse = false;
  calls.length = 0;
  const before = (await D.readLookups(ws.id)).usage.questions;
  const s = await D.fetchQuestions(ws.id, hard.id);
  check("serpapi: the questions are kept", s.ok && s.fresh && s.count === 1 && s.vendor === "SerpApi", s);
  const p = new URL(calls[0] ?? "https://x.invalid").searchParams;
  check("serpapi: one search, for the workspace's country", calls.length === 1 && p.get("q") === "hard grants" && p.get("gl") === "us" && p.get("location") === "United States", calls.length);
  check("serpapi: counted on the same cap", (await D.readLookups(ws.id)).usage.questions === before + 1);
  check("serpapi: the source is on the keyword", (await db.keyword.findUnique({ where: { id: hard.id } }))?.questionsSource === "SerpApi · us");
  await setWorkspaceSetting(ws.id, "api_key:dataforseo", "");
  check("serpapi: it is no volume provider", (await S.getSearchDataProvider(ws.id)) === null && !(await D.syncKeywordDifficulty(ws.id)).ok);
  const row = (await connectionRows(ws.id)).find((r) => r.key === "search-data");
  check("serpapi: Keyword volume still reads missing, and says what it gives", row?.state === "missing" && row.detail.includes("SerpApi"), row);
  await setWorkspaceSetting(ws.id, "api_key:serpapi", "");
  const none = await D.fetchQuestions(ws.id, plain.id);
  check("no key at all: says which to add", !none.ok && none.reason.includes("SerpApi") && none.reason.includes("DataForSEO"), none);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
}
console.log(`\npart E on a database: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
