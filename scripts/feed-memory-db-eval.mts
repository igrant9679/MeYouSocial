/** The post writer reads the company's own feed, against a THROWAWAY database: `DATABASE_URL=… npm run eval:feed-memory-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let posts: string[] = [], asked: string[] = [], ideas = "[]";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  asked.push(raw);
  const text = raw.includes("You write ONE social media post") ? posts.shift() ?? "Plan early." : raw.includes("post IDEAS") ? ideas : "ok";
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { feedMemory, setExample, workedPosts } = await import("../src/lib/social/feed-memory-data");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
const { generateSocialPostForWorkspace } = await import("../src/lib/social/autogen");
const { discoverSocialIdeasCore, socialIdeasFromArticle } = await import("../src/lib/social/ideation");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const DAY = 86_400_000;
const ws = await db.workspace.create({ data: { name: `Feed ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: "Other bakery" } });
const user = await db.user.create({ data: { email: `feed-${Date.now()}@example.com`, name: "Ed" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await setWorkspaceSetting(ws.id, "ideas:listen", "off");
  await setWorkspaceSetting(ws.id, "social:autogen", "true");
  invalidateSettingsCache();
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `acc-${Date.now()}`, platform: "linkedin", displayName: "Example", status: "connected" } });
  const topic = await db.topic.create({ data: { workspaceId: ws.id, name: "Bread", keywords: "[]" } });
  const sent = async (workspaceId: string, text: string, likes: number | null, daysAgo: number, o: object = {}) => {
    const at = new Date(Date.now() - daysAgo * DAY);
    const p = await db.socialPost.create({ data: { workspaceId, text, status: "posted", publishedAt: at, createdAt: at, ...o, targets: { create: { provider: "linkedin", accountId: "a", status: "posted", postedAt: at } } }, include: { targets: true } });
    // Lifetime totals, read twice: only the newest counts.
    if (likes !== null) for (const [d, v] of [[2, Math.floor(likes / 2)], [1, likes]]) await db.socialSnapshot.create({ data: { targetId: p.targets[0].id, capturedAt: new Date(Date.UTC(2026, 0, 10 - d)), likes: v, source: "zernio" } });
    return p;
  };
  const idea = (hook: string) => db.socialIdea.create({ data: { workspaceId: ws.id, topicId: topic.id, hook, status: "approved", source: "manual" } });
  const draft = async (hook: string, ...replies: string[]) => { posts = replies; asked = []; const i = await idea(hook); return { i, r: await draftSocialIdeaNow(ws.id, i.id, { id: user.id, role: "ADMIN" }) }; };
  const textOf = async (id: string) => (await db.socialPost.findUniqueOrThrow({ where: { id } })).text;

  // ── A new company: nothing to tell ──
  let d = await draft("Rye takes time", "Rye takes time. Start it tonight.");
  check("an empty feed says nothing and costs nothing more", d.r.ok && asked.length === 1 && !asked[0].includes("Our latest posts") && !asked[0].includes("earned far more"), asked.length);
  await db.socialPost.deleteMany({ where: { workspaceId: ws.id } });

  // ── A feed with results ──
  for (let i = 0; i < 12; i++) await sent(ws.id, `Usual loaf number ${i}. Bakers still make every call.`, 2, 30 + i, { topicId: topic.id });
  const best = await sent(ws.id, "Why did 70% of loaves sell before nine? The shop baked twice.", 9, 60, { topicId: topic.id });
  await sent(other.id, "A rival's secret crust recipe wins.", 500, 40);
  await sent(ws.id, "Fresh and loved already today.", 90, 1);
  const w = await workedPosts(ws.id);
  check("the example is the post that did well, by its newest reading, not one from yesterday", w.examples.map((e) => e.id).join() === best.id && w.usual === 2 && w.examples[0].engagement === 9, w);

  d = await draft("Rye takes time", "Rye takes time. Start it tonight.");
  check("the writer sees it, and the latest posts", d.r.ok && asked.length === 1 && asked[0].includes("The shop baked twice") && asked[0].includes("Fresh and loved already today"), asked.length);
  check("⚠ never another workspace's", !asked[0].includes("rival's secret"));

  d = await draft("Set a timer for spelt", "Set a timer for spelt. Bakers still make every call.", "Set a timer for spelt. Then trust your hands.");
  check("a stock line is written once more, and the new words are stored", d.r.ok && asked.length === 2 && asked[1].includes("Bakers still make every call") && (await textOf(d.r.postId)) === "Set a timer for spelt. Then trust your hands.", [asked.length, d.r]);

  d = await draft("A third thing", "Usual loaf number 4. Bakers still make every call.", "Usual loaf number 4. Bakers still make every call.");
  check("⚠ nearly the same post twice: nothing saved, said why, the idea is still there", !d.r.ok && /nearly the same/.test(d.r.message) && (await db.socialIdea.findUniqueOrThrow({ where: { id: d.i.id } })).status === "approved", d.r);
  await db.socialIdea.delete({ where: { id: d.i.id } });

  d = await draft("Bake twice", "70% of loaves sell before nine.", "70% of loaves sell before nine.");
  check("⚠ an example's figure is nobody's source: still refused", !d.r.ok && /nobody gave/.test(d.r.message), d.r);
  await db.socialIdea.delete({ where: { id: d.i.id } });

  // ── A person takes one out ──
  check("⚠ not another workspace's post", !(await setExample(ws.id, (await db.socialPost.findFirstOrThrow({ where: { workspaceId: other.id } })).id, false, user.id)));
  await setExample(ws.id, best.id, false, user.id); await setExample(ws.id, best.id, false, user.id);
  let left = await workedPosts(ws.id);
  check("left out: listed as such, told to nobody", !left.examples.length && left.leftOut.map((e) => e.id).join() === best.id && !(await feedMemory(ws.id, topic.id)).block.includes("baked twice"));
  check("the post itself is untouched", (await textOf(best.id)) === best.text && (await db.auditLog.count({ where: { workspaceId: ws.id, action: "social.example_left_out" } })) > 0);
  await setExample(ws.id, best.id, true, user.id);
  left = await workedPosts(ws.id);
  check("and back again", left.examples.length === 1 && !left.leftOut.length);

  // ── What will go out counts as said; what may never go out doesn't ──
  await db.socialPost.create({ data: { workspaceId: ws.id, text: "Queued for Friday: sourdough hours.", status: "scheduled" } });
  await db.socialPost.create({ data: { workspaceId: ws.id, text: "A loose draft nobody sent.", status: "draft" } });
  await db.socialPost.create({ data: { workspaceId: ws.id, text: "Waiting for a yes: oat flour.", status: "draft", approval: "pending" } });
  const m = await feedMemory(ws.id, null);
  check("queued and waiting posts are read, a loose draft isn't", m.recent.some((t) => t.includes("Friday")) && m.recent.some((t) => t.includes("oat flour")) && !m.recent.some((t) => t.includes("loose draft")) && m.recent.length === 12, m.recent);

  // ── The other writers ──
  asked = []; posts = ["Usual loaf number 0 again? Bakers still make every call.", "Steam first, colour later."];
  check("the engine's own rotation writes once more too", (await generateSocialPostForWorkspace(ws.id)) && asked.length === 2 && asked[0].includes("baked twice") && (await db.socialPost.count({ where: { workspaceId: ws.id, text: "Steam first, colour later." } })) === 1, asked.length);
  asked = []; ideas = '[{"hook":"Ask a baker about steam","angle":"It is a question people have."}]';
  check("new post ideas are proposed with the feed in view", (await discoverSocialIdeasCore(ws.id, topic.id, 1)) === 1 && asked.some((a) => a.includes("baked twice") && a.includes("Our latest posts")));
  const art = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Steam in the oven", status: "published", publishedAt: new Date(), body: "<p>Steam keeps a crust soft at first.</p>" } });
  asked = [];
  check("and an article's too", (await socialIdeasFromArticle(ws.id, art.id, 1)) === 1 && asked.some((a) => a.includes("baked twice")));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(bad ? `${bad} of ${n} failed` : `feed-memory-db: ${n} passed`);
process.exit(bad ? 1 : 0);
