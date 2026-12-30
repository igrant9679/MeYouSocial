// Web searches on the platform's keys have a monthly number for signed-up workspaces (2026-12-30) — run before any deploy
// that touches src/lib/search-allowance.ts, lib/search or lib/reach/web.ts, against a THROWAWAY schema whose name ends in
// "verify":
//
//   DATABASE_URL="…?schema=<name>verify" npx tsx scripts/search-allowance-eval.mts      (npm run eval:search-allowance)
//
// fetch is a stand-in that notes which key each call carried: nothing leaves this machine. Makes its own rows, deletes them.

import { randomBytes } from "node:crypto";

const schema = (() => { try { return new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? ""; } catch { return ""; } })();
if (!schema.endsWith("verify")) {
  console.error(`Refusing to run: DATABASE_URL's schema is "${schema || "(none)"}" — it must be a throwaway whose name ends in "verify".`);
  process.exit(1);
}
process.env.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString("base64");
process.env.USE_MOCK_SEARCH = "false";
process.env.TAVILY_API_KEY = "ours-tavily";
process.env.SERPER_API_KEY = "";
process.env.EXA_API_KEY = "ours-exa";

/** "tavily:<key>", "serper:<key>", "exa:<key>", "exa-free" for each search that went out. */
const sent: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const h = new Headers(init?.headers);
  const hit = { title: "T", url: "https://example.org/a", content: "c", text: "Enough words to be a page that somebody could read.", highlights: ["x"] };
  if (url.includes("tavily")) { sent.push(`tavily:${h.get("authorization")?.slice(7)}`); return Response.json({ results: [hit] }); }
  if (url.includes("serper")) { sent.push(`serper:${h.get("x-api-key")}`); return Response.json({ organic: [{ title: "T", link: hit.url, snippet: "s" }] }); }
  if (url.includes("api.exa.ai")) { sent.push(`exa:${h.get("x-api-key")}`); return Response.json({ results: [hit] }); }
  if (url.includes("mcp.exa.ai")) {
    sent.push("exa-free");
    const id = (JSON.parse(String(init?.body ?? "{}")) as { id?: number }).id ?? 1;
    return Response.json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Title: T\nURL: https://example.org/a\nText:\nEnough words." }] } });
  }
  return new Response("", { status: 404 });
}) as typeof fetch;

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 400)}`}`); }
};

const { db } = await import("../src/lib/db");
const { setPlatformSetting, setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { getSearchProvider } = await import("../src/lib/search");
const { webSearch } = await import("../src/lib/reach/web");
const a = await import("../src/lib/search-allowance");

check("a cap as typed", a.readSearchCap(" 1,000 ") === "1000" && a.readSearchCap("") === "" && a.readSearchCap("0") === "0" && a.readSearchCap("ten") === null && a.readSearchCap("100001") === null && a.readSearchCap("-3") === null);
check("blank or broken is the default", a.searchCapOf("") === 500 && a.searchCapOf(null) === 500 && a.searchCapOf("x") === 500 && a.searchCapOf("0") === 0);
const jan = new Date("2027-01-01T00:00:00Z");
check("a new month starts at none", a.searchesIn('{"month":"2026-12","n":9}', jan) === 0 && a.searchesIn('{"month":"2027-01","n":9}', jan) === 9 && a.searchesIn("{", jan) === 0);

const ours = await db.workspace.create({ data: { name: "Search eval: ours" } });
const member = await db.workspace.create({ data: { name: "Search eval: member", signupSource: "website" } });
const other = await db.workspace.create({ data: { name: "Search eval: another member", signupSource: "app" } });
const run = async (ws: string) => { sent.length = 0; const s = await getSearchProvider(ws); const r = await s.provider.search("grants", 3).catch((e: Error) => e.message); return { vendor: s.vendor, real: s.real, r, sent: [...sent] }; };
const fresh = () => { invalidateSettingsCache(); a.forgetSearchAllowance(); };
const count = async (ws: string) => (await a.searchAllowance(ws))?.used ?? null;
try {
  await setPlatformSetting(a.SEARCH_CAP_KEY, "5");
  fresh();
  for (let i = 0; i < 7; i++) await run(ours.id);
  check("the operator's own workspace is never counted or stopped", (await run(ours.id)).sent.join() === "tavily:ours-tavily" && (await count(ours.id)) === null && !(await db.workspaceSetting.count({ where: { workspaceId: ours.id } })));

  const one = await run(member.id);
  check("a member's search goes out on our key and is counted", one.vendor === "tavily" && one.sent.join() === "tavily:ours-tavily" && (await count(member.id)) === 1, one);
  check("asking which service answers counts nothing", (await getSearchProvider(member.id), await count(member.id)) === 1);
  // Four at once, as an idea round starts them, with four left.
  sent.length = 0;
  const { provider } = await getSearchProvider(member.id);
  await Promise.all(Array.from({ length: 6 }, () => provider.search("x", 3)));
  check("six at once with four left: four on our key, two on the free service", sent.filter((s) => s === "tavily:ours-tavily").length === 4 && sent.filter((s) => s === "exa-free").length >= 2 && !sent.some((s) => s === "exa:ours-exa") && (await count(member.id)) === 5, sent);
  const past = await run(member.id);
  check("past the number the free service answers, for real", past.real && past.sent.every((s) => s === "exa-free") && past.sent.length > 0 && Array.isArray(past.r) && past.r.length === 1, past);
  sent.length = 0;
  const w = await webSearch(member.id, "threads", { sites: ["example.org"] });
  check("so do the idea searches", w.via === "exa" && !sent.includes("exa:ours-exa"), { w, sent });
  check("another member has its own count", (await run(other.id)).sent.join() === "tavily:ours-tavily" && (await count(other.id)) === 1 && (await count(member.id)) === 5);
  sent.length = 0;
  await webSearch(other.id, "threads", {});
  check("a search on our Exa key counts too", sent.join() === "exa:ours-exa" && (await count(other.id)) === 2, sent);
  const by = await a.searchesByWorkspace([ours.id, member.id, other.id]);
  check("the operator's list has each count", by.get(member.id) === 5 && by.get(other.id) === 2 && !by.has(ours.id));
  check("the Keys page says it, to a counted workspace only", JSON.stringify(await a.searchAllowanceHere(member.id)) === '{"used":5,"cap":5}' && (await a.searchAllowanceHere(ours.id)) === null);

  await setWorkspaceSetting(member.id, "reach:free", "off");
  fresh();
  const off = await run(member.id);
  check("with free search off it says why, never placeholders", !off.real && off.vendor === "limit" && /5 searches on Publisher's own keys are used/.test(String(off.r)) && off.sent.length === 0, off);
  process.env.TAVILY_API_KEY = "";
  const { env } = await import("../src/lib/env");
  (env as { TAVILY_API_KEY: string }).TAVILY_API_KEY = "";
  const exaOnly = await run(member.id);
  check("…the same where Exa is our only key", exaOnly.vendor === "limit" && !exaOnly.real && exaOnly.sent.length === 0, exaOnly);
  (env as { TAVILY_API_KEY: string }).TAVILY_API_KEY = "ours-tavily";
  await setWorkspaceSetting(member.id, "reach:free", "on");

  await setWorkspaceSetting(member.id, "api_key:exa", "theirs-exa-0123456789012345");
  fresh();
  const own = await run(member.id);
  check("its own Exa key comes before ours, with no limit", own.vendor === "exa" && own.sent.join() === "exa:theirs-exa-0123456789012345" && (await count(member.id)) === 5, own);
  check("…and the Keys page stops counting", (await a.searchAllowanceHere(member.id)) === null);
  await setWorkspaceSetting(member.id, "api_key:tavily", "tvly-theirs-0123456789012345");
  fresh();
  check("so does its own Tavily key", (await run(member.id)).sent.join() === "tavily:tvly-theirs-0123456789012345" && (await count(member.id)) === 5);

  await setPlatformSetting(a.SEARCH_CAP_KEY, "0");
  fresh();
  check("0 means none on our keys", (await run(other.id)).sent.every((s) => s === "exa-free") && (await count(other.id)) === 2);
  check("the count is no one's changed setting", (await db.auditLog.count({ where: { workspaceId: other.id, meta: { contains: a.SEARCHES_KEY } } })) === 0);
} finally {
  await setPlatformSetting(a.SEARCH_CAP_KEY, "").catch(() => {});
  await db.workspace.deleteMany({ where: { id: { in: [ours.id, member.id, other.id] } } });
}
console.log(`search allowance: ${pass} passed, ${fail} failed`);
await db.$disconnect();
process.exit(fail ? 1 : 0);
