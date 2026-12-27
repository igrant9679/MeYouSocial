// Roadmap step 5 against a real database (2026-12-26): the articles API with real tokens, a draft written in the
// background, and signed notices from the real publish code to a stand-in tool.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/step5-db-eval.mts   (npm run eval:step5-db)
//
// ⚠ It writes and deletes its own workspaces — never point it at production. It refuses a URL that isn't localhost.
// WordPress, the AI and the other tool are stand-ins for fetch: nothing leaves this machine. Everything is made up.

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.APP_URL = "https://publisher.test";
process.env.TOKEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString("base64");
process.env.ANTHROPIC_API_KEY = "sk-ant-made-up-key-for-a-local-check";
for (const k of ["GOOGLE_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY"]) process.env[k] = "";

type Seen = { headers: Headers; body: string; json: { id: string; type: string; workspace: { name: string }; data: Record<string, never> } };
let told: Seen[] = [];
let toolSays = 200;
let aiSays = 200;
let wpSays = 201;
let aiCalls = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  if (u.hostname === "example.com") {
    const body = String(init?.body);
    told.push({ headers: new Headers(init?.headers), body, json: JSON.parse(body) });
    return new Response("ok", { status: toolSays });
  }
  if (u.hostname === "api.anthropic.com") {
    aiCalls++;
    if (aiSays !== 200) return Response.json({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, { status: aiSays });
    return Response.json({ id: "m", type: "message", role: "assistant", model: "claude", stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: "text", text: "<h2>How it works</h2><p>A first draft about grants.</p>" }] });
  }
  if (u.hostname === "site.test") {
    if (init?.method === "POST" && u.pathname.endsWith("/posts") && wpSays !== 201) return Response.json({ code: "rest_cannot_create", message: "Sorry, you are not allowed to create posts." }, { status: wpSays });
    if (u.pathname.includes("/wp/v2/posts")) return Response.json(u.search.includes("slug=") ? [] : { id: 9, link: "https://site.test/a/", status: "publish", meta: {}, categories: [], tags: [], featured_media: 0, title: { raw: "x" }, content: { raw: "" } });
    return Response.json([]);
  }
  throw new Error(`unexpected request to ${u}`);
}) as typeof fetch;

const { NextRequest } = await import("next/server");
const { db } = await import("../src/lib/db");
const { newApiToken } = await import("../src/lib/api-auth");
const { verifySignature } = await import("../src/lib/membership/signature");
const { invalidateSettingsCache, setWorkspaceSetting } = await import("../src/lib/settings");
const { hookKey, HOOK_EVENTS } = await import("../src/lib/outgoing/events");
const S = await import("../src/lib/outgoing/send");
const { jobs, registerAllJobs } = await import("../src/lib/jobs");
const list = await import("../src/app/api/v1/articles/route");
const one = await import("../src/app/api/v1/articles/[id]/route");
const { alertSendFailure } = await import("../src/lib/social/send-alerts");
await registerAllJobs();

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 700)}`}`); }
};
const until = async (f: () => Promise<boolean>, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
const idle = () => until(async () => (await db.job.count({ where: { state: "running" } })) === 0 && (await db.job.count({ where: { state: "queued", runAfter: null } })) === 0);

const email = `step5-${Date.now()}@example.test`;
const user = await db.user.create({ data: { email, name: "Step Five" } });
const ws = await db.workspace.create({ data: { name: "Step 5 eval" } });
const other = await db.workspace.create({ data: { name: "Step 5 other" } });
await db.membership.create({ data: { workspaceId: ws.id, userId: user.id, role: "ADMIN", status: "active" } });
try {
  const token = async (workspaceId: string, scope: "read" | "write", owner: string | null = user.id) => {
    const t = newApiToken();
    await db.apiToken.create({ data: { workspaceId, name: scope, prefix: t.prefix, tokenHash: t.hash, scope, createdById: owner } });
    return t.raw;
  };
  const [rw, ro, theirs] = [await token(ws.id, "write"), await token(ws.id, "read"), await token(other.id, "write")];
  const req = (path: string, t: string, body?: unknown) => new NextRequest(`https://publisher.test/api/v1/articles${path}`, { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = async (r: Response): Promise<{ status: number; b: any }> => ({ status: r.status, b: await r.json() });
  const GET = async (path: string, t = ro) => read(await list.GET(req(path, t)));
  const POST = async (body: unknown, t = rw) => read(await list.POST(req("", t, body)));
  const ONE = async (id: string, t = ro) => read(await one.GET(req(`/${id}`, t), { params: Promise.resolve({ id }) }));

  // ── List and read ─────────────────────────────────────────────────────────
  const rows = [];
  for (let i = 0; i < 5; i++) rows.push(await db.blogPost.create({ data: { workspaceId: ws.id, title: `Article ${i}`, status: i === 4 ? "published" : "draft_review", body: i === 0 ? "<p>One in five [NEEDS SOURCE].</p>" : "<p>Text</p>", tags: '["a"]', createdAt: new Date(Date.now() - i * 1000) } }));
  const hidden = await db.blogPost.create({ data: { workspaceId: other.id, title: "Article elsewhere", body: "<p>no</p>" } });
  const all = await GET("");
  check("lists this workspace's articles, newest first", all.status === 200 && all.b.articles.map((a: { title: string }) => a.title).join() === "Article 0,Article 1,Article 2,Article 3,Article 4" && all.b.next === null, all);
  check("…without their text", !("html" in all.b.articles[0]) && all.b.articles[0].link === `https://publisher.test/blog/${rows[0].id}`, all.b.articles[0]);
  const p1 = await GET("?limit=2");
  const p2 = await GET(`?limit=2&after=${p1.b.next}`);
  const p3 = await GET(`?limit=2&after=${p2.b.next}`);
  check("pages meet: none twice, none left out", [p1, p2, p3].flatMap((p) => p.b.articles.map((a: { id: string }) => a.id)).join() === rows.map((r) => r.id).join() && p3.b.next === null);
  check("filters", (await GET("?status=published")).b.articles.length === 1 && (await GET("?q=article%203")).b.articles.length === 1 && (await GET("?status=nope")).status === 400);
  check("another workspace's article can't be a page mark", (await GET(`?after=${hidden.id}`)).status === 400);
  const got = await ONE(rows[0].id);
  check("one article, with its text and what holds it", got.status === 200 && got.b.article.html.includes("NEEDS SOURCE") && got.b.article.heldBy.length > 0 && got.b.article.tags.join() === "a", got);
  check("a live one is held by nothing", (await ONE(rows[4].id)).b.article.heldBy.length === 0);
  check("another workspace's article isn't there", (await ONE(hidden.id)).status === 404 && (await ONE(rows[0].id, theirs)).status === 404);

  // ── Start a draft ─────────────────────────────────────────────────────────
  check("a read-only token can't start one", (await POST({ title: "x" }, ro)).status === 403);
  check("nor can one whose maker is gone", (await POST({ title: "x" }, await token(ws.id, "write", null))).status === 403);
  check("no title, no draft", (await POST({})).status === 400);
  const started = await POST({ title: "How a grant is scored", keyword: "grant scoring", angle: "from a reviewer" });
  check("answers at once: it is being written", started.status === 202 && ["writing", "ready"].includes(started.b.draft.state) && started.b.check.endsWith(`?ideaId=${started.b.draft.ideaId}`), started);
  const ideaId = started.b.draft.ideaId as string;
  const ready = await until(async () => (await GET(`?ideaId=${ideaId}`)).b.draft.state === "ready");
  const draft = (await GET(`?ideaId=${ideaId}`)).b.draft;
  check("then it is ready, with its article", ready && draft.article?.title === "How a grant is scored" && draft.article.keyword === "grant scoring" && draft.article.status !== "published", draft);
  const again = await POST({ title: "how a GRANT is scored" });
  check("the same title again is the same article", again.status === 200 && again.b.draft.article.id === draft.article.id && (await db.blogIdea.count({ where: { workspaceId: ws.id } })) === 1, again);
  check("its maker is on it", (await db.blogPost.findUnique({ where: { id: draft.article.id } }))?.createdById === user.id);
  check("another workspace can't follow it", (await GET(`?ideaId=${ideaId}`, theirs)).status === 404 && (await POST({ ideaId }, theirs)).status === 404);
  const no = await db.blogIdea.create({ data: { workspaceId: ws.id, title: "Not this one", status: "rejected" } });
  check("one a person rejected isn't brought back", (await POST({ title: "Not this one" })).status === 409 && (await POST({ ideaId: no.id })).status === 409);
  check("a change to the live site isn't an article", (await POST({ title: "Retire: an old page" })).status === 409);
  await db.automationState.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, globalPause: true }, update: { globalPause: true } });
  check("paused: refused, and said", /paused/.test((await POST({ title: "While paused" })).b.error));
  await db.automationState.update({ where: { workspaceId: ws.id }, data: { globalPause: false } });
  await setWorkspaceSetting(ws.id, "autonomy:full", "true"); invalidateSettingsCache();
  const auto = await POST({ title: "Under full autonomy" });
  check("full autonomy: refused, or nobody would see it first", auto.status === 409 && /without a person/.test(auto.b.error) && !(await db.blogIdea.count({ where: { title: "Under full autonomy" } })), auto);
  await setWorkspaceSetting(ws.id, "autonomy:full", ""); invalidateSettingsCache();
  await idle();
  aiSays = 401;
  const lost = await POST({ title: "The writer is out" });
  await until(async () => !!(await db.job.findFirst({ where: { refId: lost.b.draft.ideaId, error: { not: null } } })));
  const trying = (await GET(`?ideaId=${lost.b.draft.ideaId}`)).b.draft;
  check("the writer didn't answer: still trying, and why", trying.state === "writing" && !!trying.why && trying.article === null, trying);
  await db.job.updateMany({ where: { refId: lost.b.draft.ideaId }, data: { state: "failed" } });
  const dead = (await GET(`?ideaId=${lost.b.draft.ideaId}`)).b.draft;
  check("given up: failed, no empty article left", dead.state === "failed" && !(await db.blogPost.count({ where: { title: "The writer is out" } })), dead);
  aiSays = 200;

  // ── Notices ───────────────────────────────────────────────────────────────
  const secret = "mys_whsec_eval";
  const add = async (id: string, events: readonly string[], on = true) => {
    await setWorkspaceSetting(ws.id, hookKey(id, "webhook_url"), `https://example.com/${id}`);
    await setWorkspaceSetting(ws.id, hookKey(id, "webhook_secret"), secret);
    await S.saveAbout(ws.id, id, { name: id, events: events as never, on, at: new Date().toISOString() });
  };
  await add("alltold000", HOOK_EVENTS);
  await add("onlyfails0", ["article.failed"]);
  await add("turnedoff0", HOOK_EVENTS, false);
  const raw = await db.$queryRaw<Array<{ value: string }>>`SELECT value FROM "WorkspaceSetting" WHERE "workspaceId" = ${ws.id} AND key LIKE 'hook.alltold000:webhook%'`;
  check("address and secret are encrypted in the database", raw.length === 2 && raw.every((r) => r.value.startsWith("enc:v1:")), raw);
  check("…and read back", (await S.loadHooks(ws.id)).length === 3 && (await S.loadHooks(ws.id))[0].secret === secret);

  const { seal } = await import("../src/lib/keyring");
  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://site.test", username: "u", encAppPassword: JSON.stringify(seal("p")) } });
  const { publishCore } = await import("../src/lib/blog-autopilot");
  const approved = async (title: string) => {
    const body = "<h2>A</h2><p>Text.</p>";
    const { createHash } = await import("node:crypto");
    return db.blogPost.create({ data: { workspaceId: ws.id, title, slug: title.toLowerCase().replace(/ /g, "-"), body, status: "final_approval", gateOverrideAt: new Date(), gateOverrideHash: createHash("md5").update(body).digest("hex") } });
  };
  // A pause stops the engine, not the telling: a person can still publish.
  await db.automationState.update({ where: { workspaceId: ws.id }, data: { globalPause: true } });
  const a = await approved("Goes out");
  told = [];
  check("a real publish", await publishCore(ws.id, a.id));
  await until(async () => told.length >= 1); await idle();
  const first = told[0];
  check("…is told once, to the address that takes it, paused or not", told.length === 1 && first.json.type === "article.published", told.map((t) => t.json.type));
  check("…signed", verifySignature([secret], first.headers.get("x-meyousocial-signature"), first.body).ok);
  const art = (first.json.data as unknown as { article: { url: string; title: string; link: string }; updated: boolean });
  check("…with its public address", art.article.url === "https://site.test/a/" && art.article.title === "Goes out" && art.updated === false && art.article.link === `https://publisher.test/blog/${a.id}` && first.json.workspace.name === "Step 5 eval", first.json);
  told = [];
  check("an update to a live one", await publishCore(ws.id, a.id, { update: true }));
  await until(async () => told.length >= 1); await idle();
  check("…is told as an update", told.length === 1 && (told[0].json.data as unknown as { updated: boolean }).updated === true, told.map((t) => t.json));
  await db.automationState.update({ where: { workspaceId: ws.id }, data: { globalPause: false } });

  wpSays = 403;
  const b = await approved("Refused");
  told = [];
  const threw = await publishCore(ws.id, b.id).then(() => false, () => true);
  await until(async () => told.length >= 2); await idle();
  check("WordPress refuses: both addresses hear, with the reason", threw && told.length === 2 && told.every((t) => t.json.type === "article.failed" && /not allowed/.test((t.json.data as unknown as { reason: string }).reason)), told.map((t) => t.json));
  check("…the same event id at both", told[0]?.json.id === told[1]?.json.id);
  check("…and the article is still waiting", (await db.blogPost.findUnique({ where: { id: b.id } }))?.status === "final_approval");
  told = [];
  await publishCore(ws.id, b.id).catch(() => {});
  await idle();
  check("the same failure next hour isn't said again", told.length === 0, told.map((t) => t.json.type));
  wpSays = 201;

  // ── A social post ─────────────────────────────────────────────────────────
  const sp = await db.socialPost.create({ data: { workspaceId: ws.id, text: "Hello", status: "partial", targets: { create: [{ provider: "linkedin", accountId: "acc-secret", accountName: "Us", status: "posted", platformPostUrl: "https://l.test/1" }, { provider: "twitter", accountId: "acc-2", status: "failed", error: "duplicate" }] } }, include: { targets: true } });
  told = [];
  await S.tellPostSettled(sp.id);
  await alertSendFailure(sp.id);
  await S.tellPostSettled(sp.id);
  await until(async () => told.length >= 2); await idle();
  check("part out: one of each, however often it settles", told.map((t) => t.json.type).sort().join() === "post.failed,post.published", told.map((t) => t.json.type));
  check("…no account ids in it", told.every((t) => !t.body.includes("acc-")));
  await db.socialPostTarget.updateMany({ where: { postId: sp.id }, data: { status: "posted", error: null } });
  await db.socialPost.update({ where: { id: sp.id }, data: { status: "posted" } });
  told = [];
  await S.tellPostSettled(sp.id);
  await until(async () => told.length >= 1); await idle();
  check("the other account gets there later: told", told.length === 1 && told[0].json.type === "post.published", told.map((t) => t.json.type));

  // ── An address that doesn't answer well ───────────────────────────────────
  toolSays = 500; told = [];
  const c = await approved("Tool is down");
  check("a tool that is down doesn't stop the publish", await publishCore(ws.id, c.id));
  await until(async () => !!(await db.job.findFirst({ where: { workspaceId: ws.id, name: "hook.deliver", state: "queued", error: { not: null } } })));
  const [late] = (await S.recentDeliveries(ws.id, ["alltold000"])).alltold000;
  check("…it waits for another try, and says why", late.state === "waiting" && /answered 500/.test(late.note ?? "") && !!late.nextTry, late);
  toolSays = 200;
  const idBefore = told[0]?.json.id;
  await db.job.updateMany({ where: { workspaceId: ws.id, name: "hook.deliver", state: "queued" }, data: { runAfter: new Date(Date.now() - 1000) } });
  await jobs.sweep();
  check("…then it gets there, the same event", told.length === 2 && told[1].json.id === idBefore && (await S.recentDeliveries(ws.id, ["alltold000"])).alltold000[0].state === "sent");
  toolSays = 410; told = [];
  const d = await approved("Tool has gone");
  await publishCore(ws.id, d.id);
  await until(async () => (await S.loadHooks(ws.id)).find((h) => h.id === "alltold000")?.about.on === false);
  check("410 turns the address off", (await S.loadHooks(ws.id)).find((h) => h.id === "alltold000")?.about.on === false);
  toolSays = 200; told = [];
  await publishCore(ws.id, (await approved("Nobody listens")).id);
  await idle();
  check("…and nothing more goes there", told.length === 0);
  check("another workspace has none of it", (await S.loadHooks(other.id)).length === 0);
  check("the writer was really asked", aiCalls > 0);
} finally {
  await idle();
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: user.id } });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
