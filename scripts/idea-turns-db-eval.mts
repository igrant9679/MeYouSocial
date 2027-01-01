/** The engine's own line against a THROWAWAY database: `DATABASE_URL=… npm run eval:idea-turns-db`. No AI, nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
globalThis.fetch = (async () => new Response("not in this test", { status: 503 })) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { draftingBlockers, isHeld } = await import("../src/lib/idea-blockers");
const { ideaLines, stuckIdeas, turnWords } = await import("../src/lib/idea-turns-run");
const { ideasToDraft, previewNextSweep } = await import("../src/lib/sweep-plan");
const { recordTry } = await import("../src/lib/idea-tries-run");
const { exampleIdeas } = await import("../src/lib/social/example-post");
const { getHomeData } = await import("../src/lib/home");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const DAY = 86_400_000, ago = (d: number) => new Date(Date.now() - d * DAY);
const ws = await db.workspace.create({ data: { name: `Turns ${Date.now()}`, defaultModel: "claude-sonnet" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
const setMode = (fn: string, mode: string) => db.functionMode.upsert({ where: { workspaceId_function: { workspaceId: ws.id, function: fn } }, create: { workspaceId: ws.id, function: fn, mode }, update: { mode } });
const wrote = (action: string, d: number) => db.auditLog.create({ data: { workspaceId: ws.id, entityType: "test", action, createdAt: ago(d) } });
const lines = async () => ideaLines(ws.id, await draftingBlockers(ws.id));
const inDays = (d: Date | null | undefined) => (d ? Math.round((d.getTime() - Date.now()) / DAY) : null);
const inbox = async () => (await getHomeData(ws.id)).decisions.find((d) => d.kind === "ideas-approved-stuck");
try {
  await set("api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await set("social:autogen", "true"); await set("social:autogen_weekly", "2");
  await setMode("social", "auto"); await setMode("blog_drafting", "auto");
  invalidateSettingsCache();
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `acc-${Date.now()}`, platform: "linkedin", displayName: "Example", status: "connected" } });
  const post = (hook: string, approved: number, over = {}) => db.socialIdea.create({ data: { workspaceId: ws.id, hook, status: "approved", source: "manual", approvedAt: ago(approved), ...over } });
  const posts = [];
  for (let i = 0; i < 5; i++) posts.push(await post(`Bread idea ${i}`, 20 - i));
  await post("Shares an article", 30, { source: "share" });
  await post("Not decided", 30, { status: "discovered" });
  await wrote("social.post_generated", 2); await wrote("social.post_generated", 6);

  let b = await draftingBlockers(ws.id);
  check("this week's number reached is the engine's pace", !!b.social?.pace && !isHeld(b.social) && inDays(b.social.pace.from) === 1, b.social);
  let l = await lines();
  check("the longest-approved is next; a share and an undecided one aren't in line", l.social.turns.size === 5 && l.social.turns.get(posts[0].id)?.place === 1 && l.social.turns.get(posts[4].id)?.place === 5);
  check("their days: tomorrow, 5, 8, 12, 15", posts.map((p) => inDays(l.social.turns.get(p.id)?.at)).join() === "1,5,8,12,15", posts.map((p) => inDays(l.social.turns.get(p.id)?.at)));
  check("weeks old and only waiting: nothing is stuck", (await stuckIdeas(ws.id)) === null, await stuckIdeas(ws.id));
  check("and the Inbox doesn't warn", !(await inbox()));

  // ── "Next sweep will…" names the post, or why none (2027-01-01: it said nothing of posts, and "no approved idea is waiting" with twelve in line) ──
  let sweep = (await previewNextSweep(ws.id)).social;
  check("this week's posts are written: why, and whose turn is next", sweep.pace && /This week's 2 social posts are written/.test(sweep.why ?? "") && sweep.next?.id === posts[0].id && inDays(sweep.next.at) === 1 && sweep.resting === 0, sweep);
  await set("social:autogen_weekly", "3");
  sweep = (await previewNextSweep(ws.id)).social;
  check("room this week: the post it writes", sweep.why === null && sweep.next?.hook === "Bread idea 0", sweep);
  await set("social:autogen_weekly", "2");

  // ── One that can't be written has no place; one the engine gave up on is said ──
  const as = { id: posts[0].id, title: posts[0].hook, why: null };
  await recordTry(ws.id, "social", as, "It states a figure.", null);
  l = await lines();
  sweep = (await previewNextSweep(ws.id)).social;
  check("and the sweep's card says one rests", sweep.resting === 1 && sweep.next?.id === posts[1].id, sweep);
  check("a resting idea gives up its place", !l.social.turns.has(posts[0].id) && l.social.turns.get(posts[1].id)?.place === 1);
  check("resting is not stuck either", (await stuckIdeas(ws.id)) === null);
  await recordTry(ws.id, "social", as, "It states a figure.", null); await recordTry(ws.id, "social", as, "It states a figure.", null);
  check("given up on: one, not five", (await stuckIdeas(ws.id))?.n === 1 && /^1 approved idea isn't being made$/.test((await inbox())?.title ?? ""), await inbox());

  // ── A dial that is off holds them ──
  await setMode("social", "manual"); invalidateSettingsCache();
  b = await draftingBlockers(ws.id);
  l = await lines();
  const s = await stuckIdeas(ws.id);
  check("a manual dial is a hold, with no day promised", isHeld(b.social) && !l.social.running && [...l.social.turns.values()].every((t) => t.at === null));
  sweep = (await previewNextSweep(ws.id)).social;
  check("held: the card gives the reason, and it isn't the pace", !sweep.pace && /Social is manual/.test(sweep.why ?? ""), sweep);
  check("and every old one is stuck, with why", s?.n === 5 && /Social is manual/.test(s.why), s);
  await setMode("social", "auto"); invalidateSettingsCache();

  // ── The day's AI runs used up is pace; a switch that is off still isn't ──
  await db.auditLog.createMany({ data: Array.from({ length: 80 }, () => ({ workspaceId: ws.id, entityType: "test", action: "ideas.ai_discovery" })) });
  b = await draftingBlockers(ws.id);
  check("today's runs used: goes on tomorrow", !!b.social?.pace && !!b.article?.pace && b.social.pace.from.getTime() > Date.now() && b.social.pace.from.getTime() <= Date.now() + DAY + 60_000, b);
  await set("social:autogen", "false");
  check("but a switch that is off is still named", isHeld((await draftingBlockers(ws.id)).social));
  await set("social:autogen", "true");
  await db.auditLog.deleteMany({ where: { workspaceId: ws.id, action: "ideas.ai_discovery" } });

  // ── The Topics take turns, on the board, on the sweep's card and in the example alike ──
  const topic = (name: string) => db.topic.create({ data: { workspaceId: ws.id, name, keywords: "[]" } });
  const rye = await topic("Rye"), salt = await topic("Salt"), oven = await topic("Ovens");
  const aside = (await db.socialIdea.findMany({ where: { workspaceId: ws.id, status: "approved" }, select: { id: true } })).map((i) => i.id);
  await db.socialIdea.updateMany({ where: { id: { in: aside } }, data: { status: "rejected" } });
  const batch: { id: string; hook: string }[] = [];
  for (const [t, d] of [[rye, 9], [salt, 8], [oven, 7]] as const) for (const k of [1, 2]) batch.push(await post(`${t.name} ${k}`, d - k / 10, { topicId: t.id }));
  const names = async () => { const x = (await lines()).social.turns; return batch.slice().sort((p, q) => x.get(p.id)!.place - x.get(q.id)!.place).map((p) => p.hook).join(" · "); };
  check("nothing posted yet: one of each, in the order of approval", (await names()) === "Rye 1 · Salt 1 · Ovens 1 · Rye 2 · Salt 2 · Ovens 2", await names());
  const sent = (t: { id: string }, d: number, over = {}) => db.socialPost.create({ data: { workspaceId: ws.id, text: `Said ${d}`, status: "posted", topicId: t.id, mediaKeys: "[]", publishedAt: ago(d), createdAt: ago(d), ...over } });
  await sent(salt, 5); await sent(rye, 2); await sent(oven, 1, { status: "draft" });
  check("the latest posts count; a person's loose draft doesn't", (await names()) === "Ovens 1 · Salt 1 · Rye 1 · Ovens 2 · Salt 2 · Rye 2", await names());
  check("the sweep's card and the example say the same", (await previewNextSweep(ws.id)).social.next?.hook === "Ovens 1" && (await exampleIdeas(ws.id)).ideas.map((i) => i.title).join(" · ") === (await names()));
  await set("social:about_us", JSON.stringify({ every: 2, also: ["Ovens"] }));
  await sent(rye, 0, { text: "Ovens are ours." });
  check("with a share set, an idea for the reader still goes ahead", (await names()).startsWith("Salt 1 · Ovens 1 · Rye 1"), await names());
  await set("social:about_us", "");
  await db.socialIdea.deleteMany({ where: { id: { in: batch.map((b) => b.id) } } });
  await db.socialPost.deleteMany({ where: { workspaceId: ws.id } });
  await db.socialIdea.updateMany({ where: { id: { in: aside } }, data: { status: "approved" } });

  // ── Articles: the very order the engine drafts in ──
  const art = (title: string, priority: number | null, d: number, over = {}) => db.blogIdea.create({ data: { workspaceId: ws.id, title, status: "approved", source: "manual", priority, createdAt: ago(d), ...over } });
  const low = await art("Low", 10, 9), none = await art("Unscored", null, 30), high = await art("High", 90, 1), retire = await art("Retire: the old rye page", 99, 9);
  l = await lines();
  check("highest priority first, unscored last, a change on the site has no place", [high, low, none].map((i) => l.article.turns.get(i.id)?.place).join() === "1,2,3" && [...l.stops.keys()].join() === retire.id);
  check("with no weekly number no day is promised", [...l.article.turns.values()].every((t) => t.at === null) && l.article.perWeek === null);
  check("the engine takes the same two first", (await ideasToDraft(ws.id, { write: false })).ideas.map((i) => i.id).join() === [high.id, low.id].join());
  await set("autopilot:weekly_articles", "1"); await wrote("blog.draft_generated", 3);
  l = await lines();
  check("one a week: in 4 days, then a week apart", [high, low, none].map((i) => inDays(l.article.turns.get(i.id)?.at)).join() === "4,11,18", [high, low, none].map((i) => inDays(l.article.turns.get(i.id)?.at)));
  await db.$executeRaw`UPDATE "BlogIdea" SET "updatedAt" = ${ago(10)} WHERE "workspaceId" = ${ws.id}`;
  const withSite = await stuckIdeas(ws.id);
  check("a change on the site waits for a person", withSite?.n === 2 && /1 waits for a person/.test(withSite.why), withSite);
  await db.auditLog.deleteMany({ where: { workspaceId: ws.id, action: "blog.draft_generated" } });
  const silent = await stuckIdeas(ws.id);
  check("free to write and nothing written for a week: said", silent?.n === 5 && /no article for a week/.test(silent.why), silent);

  // ── Refreshes the app can't make must not hold the line up (2026-12-31): two at the front blocked everything behind them ──
  const article = (title: string, over = {}) => db.blogPost.create({ data: { workspaceId: ws.id, title, body: "<p>Rye</p>", status: "published", wpPostId: Math.floor(Math.random() * 1e9), ...over } });
  const kept = await article("Rye by hand", { protectedFromRewrite: true }), busy = await article("Rye by machine", { status: "draft_review" }); await article("Rye at home");
  const r1 = await art("Refresh: Rye by hand", 98, 9, { refreshPostId: kept.id, source: "refresh" }), r2 = await art("Refresh: Rye by machine", 97, 9, { refreshPostId: busy.id, source: "refresh" });
  const r3 = await art("Refresh: Rye at home", 96, 9);
  await set("autopilot:weekly_articles", "7");
  const plan = await ideasToDraft(ws.id, { write: false });
  check("the engine passes over them and takes the next ones", plan.ideas.map((i) => i.id).join() === [r3.id, high.id].join() && plan.waitingForPerson === 2, plan.ideas.map((i) => i.title));
  l = await lines();
  check("the line agrees; a refresh typed by its title finds its article", l.article.turns.get(r3.id)?.place === 1 && !l.article.turns.has(r1.id) && !l.article.turns.has(r2.id) && !l.stops.has(r3.id) && (await db.blogIdea.findUniqueOrThrow({ where: { id: r3.id } })).refreshPostId === null);
  check("each says why", l.stops.get(r1.id)?.reason === "protected" && l.stops.get(r2.id)?.waits === true);
  await db.blogPost.update({ where: { id: kept.id }, data: { protectedFromRewrite: false } });
  await db.blogPost.update({ where: { id: busy.id }, data: { status: "published" } });
  check("protection lifted, review done: they take their places again", (await lines()).article.turns.get(r1.id)?.place === 1 && (await lines()).article.turns.get(r2.id)?.place === 2);
  const words = await turnWords(ws.id, "article");
  check("the assistant can say it", / · next in line · written /.test(words(r1.id)) && /Waits for a person/.test(words(retire.id)) && words("none") === "", words(r1.id));
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.$disconnect();
}
console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
