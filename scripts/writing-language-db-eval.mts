// The writing language against a real database (2026-12-30): what the AI is actually sent. src/lib/llm/index.ts `inItsLanguage`.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/writing-language-db-eval.mts   (npm run eval:writing-language-db)
//
// ⚠ It writes and deletes its own workspace. It refuses a URL that isn't localhost. Anthropic is a stand-in for fetch:
// nothing leaves this machine, and the key is made up.
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
const sent: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return realFetch(input as string, init);
  const raw = input instanceof Request ? await input.clone().text() : String(init?.body ?? "");
  sent.push(JSON.stringify((JSON.parse(raw) as { system?: unknown }).system ?? ""));
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: "Listo." }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { forgetWritingLanguage, llm } = await import("../src/lib/llm");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 400)}`}`);
}
const ws = await db.workspace.create({ data: { name: `Language eval ${Date.now().toString(36)}`, defaultModel: "claude-sonnet" } });
const ask = async (purpose: string, forReaders?: boolean) => {
  sent.length = 0;
  const out = await llm.complete({ purpose, forReaders, model: "", system: "Write one line.", messages: [{ role: "user", content: "Go." }], workspaceId: ws.id });
  return { system: sent[0] ?? "NOT SENT", provider: out.provider };
};
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", `sk-ant-${"x".repeat(40)}`);
  invalidateSettingsCache();
  llm.invalidateKeyCache();
  const en = await ask("social.draft");
  check("the stand-in answered", en.provider === "anthropic", en);
  check("English: the prompt is as it was", en.system.includes("Write one line.") && !en.system.includes("Language:"), en.system);
  await db.workspace.update({ where: { id: ws.id }, data: { defaultLanguage: "es" } });
  forgetWritingLanguage(ws.id);
  const es = await ask("social.draft");
  check("Spanish: a post's writer is told", es.system.includes("Write one line.") && es.system.includes("in Spanish"), es.system);
  check("…Elsie isn't", !(await ask("assistant")).system.includes("Spanish"));
  check("…the reviewer isn't", !(await ask("article.review")).system.includes("Spanish"));
  check("…a team field isn't, the post box is", !(await ask("assist", false)).system.includes("Spanish") && (await ask("assist", true)).system.includes("in Spanish"));
  await db.workspace.update({ where: { id: ws.id }, data: { defaultLanguage: "en" } });
  forgetWritingLanguage(ws.id);
  check("back to English: nothing is added", !(await ask("social.draft")).system.includes("Language:"));
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.$disconnect();
}
console.log(`writing language (database): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
