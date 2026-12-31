/** Search descriptions written, found and mended, against a THROWAWAY database: `DATABASE_URL=… npm run eval:search-text-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
let replies: string[] = [], asked: string[] = [], during: (() => Promise<unknown>) | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  asked.push(input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "");
  await during?.();
  const reply = replies.shift() ?? "down";
  if (reply === "down") return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: reply }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { generateSeoMetaCore } = await import("../src/lib/blog-seo");
const { brokenDescriptions, keepWhole, writeDescription } = await import("../src/lib/broken-descriptions");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Search text ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: "Other" } });
const user = await db.user.create({ data: { email: `search-text-${Date.now()}@example.com`, name: "Ed" } });
const long = "Plan every renewal before the spring rush starts. Remind people twice and keep one list. Your team gets its evenings back, and nobody loses an award they earned because of a missing form.";
const cut = long.slice(0, 155), whole = "Plan every renewal before the spring rush starts. Remind people twice and keep one list.";
const meta = (d: string, o: object = {}) => JSON.stringify({ metaTitle: "Renewals on time", metaDescription: d, slug: "renewals-on-time", ...o });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  invalidateSettingsCache();
  const make = (o: object = {}) => db.blogPost.create({ data: { workspaceId: ws.id, title: "Renewals", status: "draft_review", body: "<p>Plan early, and remind people twice.</p>", ...o } });
  const get = (id: string) => db.blogPost.findUniqueOrThrow({ where: { id } });
  const run = async (list: string[], o: object = {}, opts?: object) => { replies = list; asked = []; const p = await make(o); const r = await generateSeoMetaCore(ws.id, p.id, opts); return { r, p: await get(p.id), calls: asked.length }; };

  const good = await run([meta("Plan early, and get your evenings back.")]);
  check("one that fits is kept, in one call", good.p.metaDescription === "Plan early, and get your evenings back." && good.calls === 1, good);
  const twice = await run([meta(long), meta("Plan early, and get your evenings back.")]);
  check("a long one is asked for again", twice.p.metaDescription === "Plan early, and get your evenings back." && twice.calls === 2 && asked[1].includes(`${long.length} characters`), twice);
  const stub = await run([meta(long), meta(long)]);
  check("still long: its whole sentences, never half a word", stub.p.metaDescription === whole && stub.calls === 2, stub.p.metaDescription);
  const down = await run([meta(long)]);
  check("⚠ no second answer: the first, whole, and no placeholder", down.p.metaDescription === whole && down.p.metaTitle === "Renewals on time", down.p.metaDescription);
  const made = await run([meta("About 40% of renewals are lost each year. Plan yours early and remind people twice before the date."), meta("About 45% of renewals are lost each year. Plan yours early and remind people twice before the date.")]);
  check("⚠ a figure nobody gave it isn't kept", made.p.metaDescription === "Plan yours early and remind people twice before the date." && asked[1].includes("40%"), made.p.metaDescription);
  const live = await run([meta("Plan early.")], { status: "published", slug: "renewals", publishedUrl: "https://www.acme.example/renewals" });
  check("⚠ a live article keeps its address", live.p.slug === "renewals" && live.p.metaDescription === "Plan early.", live.p.slug);
  const fill = await run([meta("Plan early.")], { metaDescription: "Mine." }, { onlyFillEmpty: true });
  check("a person's own is never written over", fill.p.metaDescription === "Mine." && fill.p.slug === "renewals-on-time");
  await db.blogPost.deleteMany({ where: { workspaceId: ws.id } });

  const last = await make({ status: "final_approval", metaDescription: cut }), endless = await make({ metaDescription: "word ".repeat(31).trim() });
  const wp = await make({ status: "published", wpPostId: 7, metaDescription: cut }), byHand = await make({ status: "published", metaDescription: cut });
  await make({ status: "drafting", metaDescription: cut }); await make({ metaDescription: long.slice(0, 88) });
  const list = await brokenDescriptions(ws.id);
  check("those that break off, nearest to going out first; none being written", list.map((b) => b.id).join() === [last.id, endless.id, ...list.filter((b) => b.status === "published").map((b) => b.id)].join() && list.length === 4, list);
  check("each with its whole sentences, or none", list[0].whole === whole && list[1].whole === null && list.find((b) => b.id === wp.id)!.onWordPress && !list.find((b) => b.id === byHand.id)!.onWordPress);
  check("another workspace sees and changes nothing", !(await brokenDescriptions(other.id)).length && !(await keepWhole(other.id, [{ id: last.id, was: cut }], user.id)) && "problem" in (await writeDescription(other.id, last.id, cut, user.id)));
  check("⚠ one that changed since is left alone", (await keepWhole(ws.id, [{ id: last.id, was: `${cut}x` }], user.id)) === 0 && (await get(last.id)).metaDescription === cut);
  check("kept: whole, and only where there is something to keep", (await keepWhole(ws.id, [{ id: last.id, was: cut }, { id: endless.id, was: endless.metaDescription! }, { id: byHand.id, was: cut }], user.id)) === 2 && (await get(last.id)).metaDescription === whole);
  check("an approved article is read again; one published by hand stays published", (await get(last.id)).status === "draft_review" && (await get(byHand.id)).status === "published");
  check("what it said is in the audit log", JSON.parse((await db.auditLog.findFirstOrThrow({ where: { workspaceId: ws.id, action: "blog.description_mended", entityId: last.id } })).meta).was === cut);
  check("pressed twice, nothing happens", (await keepWhole(ws.id, [{ id: last.id, was: cut }], user.id)) === 0);
  replies = [meta("Plan early, and get your evenings back.", { metaTitle: "Other", slug: "other" })];
  check("a new one is written, and nothing else", JSON.stringify(await writeDescription(ws.id, endless.id, endless.metaDescription!, user.id)) === JSON.stringify({ title: endless.title, now: "Plan early, and get your evenings back." }) && (await get(endless.id)).metaDescription === "Plan early, and get your evenings back." && (await get(endless.id)).metaTitle === null && (await get(endless.id)).slug === null);
  replies = [];
  const lines = await make({ metaDescription: cut.replace(" ", "\n") });
  check("⚠ a line break comes back from the browser as another one: still the same text", (await keepWhole(ws.id, [{ id: lines.id, was: lines.metaDescription!.replace(/\n/g, "\r\n") }], user.id)) === 1);
  await make({ metaDescription: "word ".repeat(28).trim() });
  check("somebody's own phrase without a full stop isn't listed", !(await brokenDescriptions(ws.id)).some((b) => b.now.length < 150));
  const no = await writeDescription(ws.id, wp.id, cut, user.id);
  check("⚠ no AI: said, and the text stays", "problem" in no && no.problem.includes("as it was") && (await get(wp.id)).metaDescription === cut, no);
  replies = [meta("Plan early.")];
  during = () => db.blogPost.update({ where: { id: wp.id }, data: { metaDescription: "Mine, typed meanwhile." } });
  const race = await writeDescription(ws.id, wp.id, cut, user.id); during = null;
  check("⚠ somebody typed one meanwhile: theirs stays", "problem" in race && (await get(wp.id)).metaDescription === "Mine, typed meanwhile.", race);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(bad ? `${bad} of ${n} failed` : `search-text-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
