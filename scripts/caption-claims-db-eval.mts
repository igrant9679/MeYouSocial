/** Caption Studio's batches, against a THROWAWAY database: `DATABASE_URL=… npm run eval:caption-claims-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let reply = "[]", asked = "";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  asked = input instanceof Request ? await input.clone().text() : String(init?.body ?? "");
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: reply }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { flagBatch, generateCaptions } = await import("../src/lib/caption-studio/generate");
const { companyFacts } = await import("../src/lib/unsourced");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Captions ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: "Other bakery" } });
const claims = (f: { code: string; text: string }[]) => f.filter((x) => x.code === "claim");
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-eval-000000000000000000000000");
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: "We bake 4,000 loaves a week for local schools" } });
  await db.brandFact.create({ data: { workspaceId: other.id, kind: "differentiator", title: "We deliver 9,500 rolls a day to village shops" } });
  invalidateSettingsCache();

  const cap = (body: string) => ({ item: "x", header: "Warm bread for all", body: `${body} Come and see how the morning loaves are made, and say hello to the team at the counter.`, hashtags: ["#Bread", "#Local"], x: "Come by today. #Bread #Local" });
  reply = JSON.stringify([cap("2.2 billion people live without safe water."), cap("Every week we bake 4,000 loaves for local schools."), cap("We deliver 9,500 rolls a day to village shops."), cap("Take 20% off every rye loaf.")]);
  const input = { scenario: "special_days" as const, days: [{ name: "Water Day", date: "2027-03-22" }, { name: "School Day", date: "2027-04-01" }, { name: "Shop Day", date: "2027-04-02" }, { name: "Rye Day", date: "2027-04-03", note: "20% off rye" }], notes: null };
  const res = await generateCaptions(ws.id, input, null);
  if (!res.ok) throw new Error(res.error);
  check("⚠ a statistic from memory is flagged, first of all", res.flags[0][0]?.code === "claim" && res.flags[0][0].text.includes("2.2 billion"), res.flags[0]);
  check("what Brand says isn't", !claims(res.flags[1]).length, res.flags[1]);
  check("⚠ another workspace's figure is", claims(res.flags[2]).length === 1);
  check("nor what the day's note says", !claims(res.flags[3]).length, res.flags[3]);
  check("the caption itself is left as it was written", res.items[0].body.startsWith("2.2 billion"));
  check("the house rules are still checked", res.flags.every((f) => f.some((x) => x.code === "repeat-opening" || x.code === "similar")) || res.flags.flat().length > 2);
  const row = await db.auditLog.findFirst({ where: { workspaceId: ws.id, action: "captions.generated" } });
  check("the record says how many", /"claims":2/.test(JSON.stringify(row?.meta).replace(/\\/g, "")), row?.meta);

  const company = await companyFacts(ws.id);
  const settled = res.items.map((it, i) => ({ ...it, fine: i === 0 ? ["2.2 billion people live without safe water."] : [] }));
  check("what a person said is true isn't flagged again", !claims(flagBatch(input, settled, company)[0]).length);
  check("a batch whose input can't be read still gets the house rules", flagBatch(null, res.items, company).length === 4 && !flagBatch(null, res.items, company).some((f) => claims(f).length));

  reply = JSON.stringify([cap("Clean water makes good bread.")]);
  await generateCaptions(ws.id, { ...input, days: [input.days[0]], notes: 'leave it out: "2.2 billion people live without safe water."' }, null);
  check("the next writing is told what to leave out", asked.includes("2.2 billion"));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
}
console.log(bad ? `${bad} of ${n} failed` : `caption-claims-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
