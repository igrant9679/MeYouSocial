/** Failed tries are kept, rested and shown, against a THROWAWAY database: `DATABASE_URL=… npm run eval:idea-tries-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let calls = 0, ideas = "[]";
/** Which post text comes back, by the idea in the prompt. */
const says = new Map<string, string>();
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  calls++;
  const text = raw.includes("You write ONE social media post") ? [...says].find(([k]) => raw.includes(`The post's idea: ${k}`))?.[1] ?? "Plan early." : raw.includes("post IDEAS") ? ideas : "ok";
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { articlesToAsk, dryCells, notResting, recordTry, stoppedIdeas, triedIdeas } = await import("../src/lib/idea-tries-run");
const { draftSocialIdeaNow, draftSocialIdeasForWorkspace } = await import("../src/lib/social/drafting");
const { generationsToday } = await import("../src/lib/blog-autopilot");
const { discoverSocialIdeasCore, socialIdeasFromArticle } = await import("../src/lib/social/ideation");
const { runIdeation } = await import("../src/lib/ideation");
const { ideasToDraft } = await import("../src/lib/sweep-plan");
const { ideaHistory } = await import("../src/lib/idea-history");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Tries ${Date.now()}`, defaultModel: "claude-sonnet" } });
const user = await db.user.create({ data: { email: `tries-${Date.now()}@example.com`, name: "Ed" } });
const who = { id: user.id, role: "EDITOR" };
/** Every try so far happened this many days earlier. */
const age = async (days: number) => { for (const r of await db.auditLog.findMany({ where: { workspaceId: ws.id } })) await db.auditLog.update({ where: { id: r.id }, data: { createdAt: new Date(r.createdAt.getTime() - days * 86_400_000) } }); };
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  for (const [k, v] of [["ideas:listen", "off"], ["social:autogen", "true"], ["social:autogen_weekly", "50"]]) await setWorkspaceSetting(ws.id, k, v);
  invalidateSettingsCache();
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `acc-${Date.now()}`, platform: "linkedin", displayName: "Example", status: "connected" } });
  const topic = await db.topic.create({ data: { workspaceId: ws.id, name: "Bread", keywords: "[]" } });
  const idea = async (hook: string, priority: number, reply: string, status = "approved") => { says.set(hook, reply); return db.socialIdea.create({ data: { workspaceId: ws.id, topicId: topic.id, hook, status, source: "discovered", priority } }); };
  const as = (i: { id: string; hook: string; angle: string | null }) => ({ id: i.id, title: i.hook, why: i.angle });
  const tried = async (id: string) => { const i = await db.socialIdea.findUniqueOrThrow({ where: { id } }); return (await triedIdeas(ws.id, [as(i)])).get(id); };

  // ── The old fault: three ideas that can't be written block the ones behind them ──
  const stuck = [];
  for (const [i, h] of ["Ovens and savings", "Loaves and savings", "Crumbs and savings", "Crusts and savings"].entries()) stuck.push(await idea(h, 90 - i, "Our customers saved 73% last year."));
  const good = await idea("Rye takes a night", 5, "Rye takes a night. Start it before bed.");
  check("the first sweep tries three, and none can be used", !(await draftSocialIdeasForWorkspace(ws.id)));
  const t0 = await tried(stuck[0].id);
  check("each keeps why, and rests a day", t0?.times === 1 && /73%/.test(t0.reason) && !/Nothing was saved|Try again/.test(t0.reason) && !!t0.next, t0);
  check("a failed try counts as an AI run of the engine's", (await generationsToday(ws.id)) === 3, await generationsToday(ws.id));
  calls = 0;
  check("the next sweep goes on to the ones behind them", await draftSocialIdeasForWorkspace(ws.id) && (await db.socialIdea.findUniqueOrThrow({ where: { id: good.id } })).status === "drafted");
  calls = 0;
  check("with all of them resting, a sweep spends nothing", !(await draftSocialIdeasForWorkspace(ws.id)) && calls === 0, calls);

  // ── A day, three days, then no more ──
  await age(1.1); await draftSocialIdeasForWorkspace(ws.id);
  const t1 = await tried(stuck[0].id);
  check("tried again after a day; now it rests three", t1?.times === 2 && t1.next!.getTime() - t1.last.getTime() === 3 * 86_400_000, t1);
  await age(1.1); calls = 0; await draftSocialIdeasForWorkspace(ws.id);
  check("not after one more day", (await tried(stuck[0].id))?.times === 2);
  await age(2); await draftSocialIdeasForWorkspace(ws.id); await draftSocialIdeasForWorkspace(ws.id);
  const t2 = await tried(stuck[0].id);
  check("the third failure is the last", t2?.times === 3 && t2.next === null, t2);
  await age(40); calls = 0; await draftSocialIdeasForWorkspace(ws.id);
  check("a month later the engine still leaves it alone", (await tried(stuck[0].id))?.times === 3);
  check("and they are counted for the Inbox", (await stoppedIdeas(ws.id)) >= 3, await stoppedIdeas(ws.id));
  check("its history says so", (await ideaHistory(ws.id, "social_idea", stuck[0].id)).filter((r) => r.label.startsWith("Tried, not used. The post kept stating")).length === 3);

  // ── What starts it again ──
  await db.socialIdea.update({ where: { id: stuck[0].id }, data: { hook: "Ovens that stay warm" } });
  check("new words", (await tried(stuck[0].id)) === undefined);
  await db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action: "social.idea_approved", entityType: "social_idea", entityId: stuck[1].id } });
  check("a fresh yes", (await tried(stuck[1].id)) === undefined);
  await db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action: "ideas.claim_fine", entityType: "social_idea", entityId: stuck[2].id, meta: "{}" } });
  check("It's fine", (await tried(stuck[2].id)) === undefined);
  says.set("Crusts and savings", "Good crust needs steam. Add a cup of water.");
  const now = await draftSocialIdeaNow(ws.id, stuck[3].id, who);
  check("Draft now works however often it failed", now.ok, now);

  // ── A person's own press ──
  const mine = await idea("Yeast and savings", 1, "Our customers saved 73% last year.", "discovered");
  const before = await generationsToday(ws.id);
  const r = await draftSocialIdeaNow(ws.id, mine.id, who);
  check("a refused Draft now says why, saved nothing, and is kept", !r.ok && /Nothing was saved\. Try again/.test(r.message) && (await tried(mine.id))?.times === 1, r);
  check("and isn't the engine's run", (await generationsToday(ws.id)) === before);

  // ── No provider: nobody's fault but the key's ──
  await db.socialIdea.updateMany({ where: { workspaceId: ws.id, status: "approved" }, data: { status: "rejected" } });
  const plain = await idea("Salt matters", 50, " ");
  await draftSocialIdeasForWorkspace(ws.id);
  check("no answer from the AI isn't held against the idea", (await tried(plain.id)) === undefined);

  // ── Article ideas ──
  const a = await db.blogIdea.create({ data: { workspaceId: ws.id, title: "How ovens work", status: "approved", priority: 90 } });
  const b = await db.blogIdea.create({ data: { workspaceId: ws.id, title: "How yeast works", status: "approved", priority: 10 } });
  await recordTry(ws.id, "article", { id: a.id, title: a.title, why: a.angle }, "Drafting failed (timeout).", null);
  const plan = await ideasToDraft(ws.id);
  check("the drafting step and its preview pass over a resting idea and say so", plan.ideas.map((i) => i.id).join() === b.id && plan.resting === 1 && plan.waitingForPerson === 0, plan.resting);
  check("only within its own workspace", (await notResting("elsewhere", [a], (i) => ({ id: i.id, title: i.title, why: i.angle }))).length === 1);

  // ── Discovery that keeps nothing ──
  await db.socialIdea.deleteMany({ where: { workspaceId: ws.id } });
  ideas = JSON.stringify([{ hook: "Bakers saved 73% with our oven", angle: "Money" }]);
  check("a run whose every idea is made up keeps none", (await discoverSocialIdeasCore(ws.id, topic.id, 3)) === 0 && (await dryCells(ws.id)).has(`social:${topic.id}`));
  calls = 0;
  const sweep = await runIdeation(ws.id, { formats: ["social"], maxCells: 2, floor: 2 });
  check("the sweep leaves that Topic alone for a day", sweep.cells.length === 0 && calls === 0, sweep);
  ideas = JSON.stringify([{ hook: "Rye bread likes a slow night", angle: "Patience" }]);
  check("a person's press still runs", (await runIdeation(ws.id, { formats: ["social"], actorId: user.id })).created === 1);
  await age(1.1);
  check("and after a day it is asked again", !(await dryCells(ws.id)).size);

  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Rye", body: "<p>Rye is slow.</p>", status: "published", publishedAt: new Date() } });
  ideas = JSON.stringify([{ hook: "Bakers saved 73% with our oven" }]);
  check("an article that gave no idea waits a day too", (await articlesToAsk(ws.id, [post])).length === 1 && (await socialIdeasFromArticle(ws.id, post.id)) === 0 && (await articlesToAsk(ws.id, [post])).length === 0);
  await age(1.1);
  check("then it is asked again", (await articlesToAsk(ws.id, [post])).length === 1);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(`${n - bad}/${n} passed`);
process.exit(bad ? 1 : 0);
