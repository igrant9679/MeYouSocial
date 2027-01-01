/** A share of the feed for the reader, against a THROWAWAY database: `DATABASE_URL=… npm run eval:about-us-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const SAYS = ["Rye takes a night.", "Ovens like a slow morning.", "Salt goes in last.", "Flour keeps secrets in summer.", "Crust sings when it cools.", "Seeds want toasting first.", "Water decides the crumb.", "Knead less than you think.", "Butter waits for the second slice.", "A starter forgives a holiday.", "Steam makes the shine.", "Old loaves make good soup."];
let turn = 0, tale = 0, stubborn = false, longSells = false;
const asked: { raw: string; kind: "post" | "fuller" | "ideas" }[] = [];
let ideas: { hook: string; angle: string }[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  const say = (text: string) => Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  if (raw.includes("fuller version of a company's short social post")) {
    asked.push({ raw, kind: "fuller" });
    const k = tale++;
    return say(`${Array.from({ length: 14 }, (_, i) => `Loaf ${k * 20 + i} ${["rests", "sings", "waits", "cools", "sours"][(i + k) % 5]} by ${["the window", "warm milk", "a slow fire", "grey stone", "cold iron", "wet linen", "blue glass"][(i * 3 + k) % 7]} tonight.`).join(" ")}${longSells ? "\n\nLoafly does it all." : ""}\n\n#bread`);
  }
  if (raw.includes("You propose social media post IDEAS")) { asked.push({ raw, kind: "ideas" }); return say(JSON.stringify(ideas.map((i) => ({ ...i, sources: [] })))); }
  if (raw.includes("You write ONE social media post")) {
    asked.push({ raw, kind: "post" });
    const plain = SAYS[turn++ % SAYS.length];
    return say(`${plain}${raw.includes("That post is about us again") ? (stubborn ? "\n\nLoafly helps." : "") : "\n\nLoafly helps."}\n\n#bread`);
  }
  return say(JSON.stringify({ broken: [] }));
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { draftSocialIdeaNow, draftSocialIdeasForWorkspace } = await import("../src/lib/social/drafting");
const { generateSocialPostForWorkspace } = await import("../src/lib/social/autogen");
const { discoverSocialIdeasCore } = await import("../src/lib/social/ideation");
const { aboutCard, namedLately, ownNames, shareFor } = await import("../src/lib/social/about-us-data");
const { ideaLines } = await import("../src/lib/idea-turns-run");
const { draftingBlockers } = await import("../src/lib/idea-blockers");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const stamp = Date.now();
const ws = await db.workspace.create({ data: { name: "Example Bakery, Inc.", defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Elsewhere ${stamp}` } });
const user = await db.user.create({ data: { email: `about-${stamp}@example.com`, name: "Ed" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
const mix = (every: number, also: string[] = []) => set("social:about_us", JSON.stringify({ every, also }));
let clock = Date.now() - 40 * 86_400_000;
const sent = (text: string, over = {}, workspaceId = ws.id) => db.socialPost.create({ data: { workspaceId, text, mediaKeys: "[]", status: "posted", publishedAt: new Date(clock += 3_600_000), createdAt: new Date(clock), ...over } });
try {
  await set("api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await set("social:autogen", "true"); await set("social:autogen_weekly", "50"); await set("social:auto_image", "false"); await set("ideas:listen", "off");
  for (const p of ["linkedin", "twitter"]) await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `${p}-${stamp}`, platform: p, displayName: "Example", status: "connected" } });
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "feature", title: "Weighs the flour", subject: "Loafly" } });
  const bread = await db.topic.create({ data: { workspaceId: ws.id, name: "Rye bread", keywords: "[]", priority: 90 } });
  const idea = (hook: string, over = {}) => db.socialIdea.create({ data: { workspaceId: ws.id, topicId: bread.id, hook, status: "approved", source: "manual", approvedAt: new Date(clock += 1000), ...over } });
  const postOf = async (id: string) => { const i = await db.socialIdea.findUniqueOrThrow({ where: { id } }); return i.socialPostId ? db.socialPost.findUniqueOrThrow({ where: { id: i.socialPostId }, include: { targets: true } }) : null; };
  const actor = { id: user.id, role: "ADMIN" };

  check("the names: the company without Inc. and the product on Brand", (await ownNames(ws.id)).names.join() === "Example Bakery,Loafly", await ownNames(ws.id));
  await sent("Loafly plans the week.");

  // ── Nobody counts ──
  const a = await idea("Weigh the flour");
  await draftSocialIdeaNow(ws.id, a.id, actor);
  check("nothing set: the writer isn't told, and the post stays as it came", (await shareFor(ws.id)) === null && !asked[0].raw.includes("This post is for the reader") && /Loafly/.test((await postOf(a.id))!.text) && asked.length === 1);

  // ── Every other ──
  await mix(2);
  await sent("Loafly again.", { createdAt: new Date() });
  check("the last one was about us: the reader's turn", (await shareFor(ws.id))?.readersTurn === true);
  const u1 = await idea("Loafly weighs it for you"), u2 = await idea("Why Loafly"), r1 = await idea("Salt goes in last");
  const line = async () => [...(await ideaLines(ws.id, await draftingBlockers(ws.id))).social.turns.entries()].sort((x, y) => x[1].place - y[1].place).map(([id]) => ({ [u1.id]: "u1", [u2.id]: "u2", [r1.id]: "r1" })[id]);
  check("the line on the board says the same: the reader's idea first", (await line()).join() === "r1,u1,u2", await line());
  asked.length = 0;
  check("the engine takes it", await draftSocialIdeasForWorkspace(ws.id) && !!(await postOf(r1.id)) && !(await postOf(u1.id)));
  const p1 = (await postOf(r1.id))!;
  check("told it is for the reader, written once more, and nothing of ours in it", asked[0].raw.includes("This post is for the reader") && asked.length === 2 && !/Loafly/.test(p1.text), [asked.length, p1.text]);
  check("its hashtags stay", p1.text.endsWith("#bread"), p1.text);
  check("then one about us has its turn, as it is", (await shareFor(ws.id))?.readersTurn === false && await draftSocialIdeasForWorkspace(ws.id) && /Loafly/.test((await postOf(u1.id))?.text ?? ""));
  asked.length = 0;
  check("only one about us left: it goes anyway, and isn't told otherwise", (await shareFor(ws.id))?.readersTurn === true && await draftSocialIdeasForWorkspace(ws.id) && !!(await postOf(u2.id)) && !asked[0].raw.includes("This post is for the reader"));
  stubborn = true;
  const s = await idea("Steam makes the shine");
  await draftSocialIdeaNow(ws.id, s.id, actor);
  check("still about us after asking: kept, never lost", /Loafly/.test((await postOf(s.id))?.text ?? ""));
  stubborn = false;

  // ── A post waiting for a yes counts, a loose draft doesn't; a person's own post counts too ──
  await sent("Weigh it.", { createdAt: new Date() });
  await sent("Loafly as a draft", { status: "draft", publishedAt: null, createdAt: new Date() });
  check("a draft nobody sent isn't in the feed", (await shareFor(ws.id))?.readersTurn === false);
  await sent("Example Bakery is hiring.", { createdAt: new Date(), createdById: user.id });
  check("what a person wrote counts", (await shareFor(ws.id))?.readersTurn === true);

  // ── The longer text ──
  await set("social:fuller_on", "linkedin");
  longSells = true;
  const f = await idea("Old loaves make soup");
  await draftSocialIdeaNow(ws.id, f.id, actor);
  const fp = (await postOf(f.id))!;
  check("a longer text that is about us isn't used: the short one goes there", asked.at(-1)!.kind === "fuller" && asked.at(-1)!.raw.includes("This post is for the reader") && !fp.targets.some((t) => t.text) && !/Loafly/.test(fp.text), fp.targets.map((t) => t.text));
  longSells = false;
  await sent("Loafly once more.", { createdAt: new Date() });
  const g = await idea("Butter waits");
  await draftSocialIdeaNow(ws.id, g.id, actor);
  check("one that isn't is", ((await postOf(g.id))!.targets.find((t) => t.provider === "linkedin")?.text?.length ?? 0) > 350);
  await set("social:fuller_on", "");

  // ── The weekly generator ──
  await sent("Loafly, loudly.", { createdAt: new Date() });
  const gen = await generateSocialPostForWorkspace(ws.id);
  const last = await db.socialPost.findFirst({ where: { workspaceId: ws.id, source: "engine" }, orderBy: { createdAt: "desc" } });
  check("the weekly generator too", gen && !/Loafly/.test(last!.text), last?.text);

  // ── Ideas ──
  ideas = [{ hook: "Loafly saves you a morning", angle: "a" }, { hook: "Loafly and your starter", angle: "b" }, { hook: "How to tell when rye is done", angle: "c" }, { hook: "Three ways to keep a crust", angle: "it leads to Loafly" }];
  await mix(3);
  check("new ideas: one in three about us, an angle counts", (await discoverSocialIdeasCore(ws.id, bread.id, 4)) === 2 && asked.at(-1)!.raw.includes("At most 1 of the 4"), await db.socialIdea.findMany({ where: { workspaceId: ws.id, source: "discovered" }, select: { hook: true } }));
  const log = await db.auditLog.findFirst({ where: { workspaceId: ws.id, action: "social.ideation" }, orderBy: { createdAt: "desc" } });
  check("what was left out is in the audit log", /"leftOutAboutUs":2/.test(log?.meta ?? ""), log?.meta);

  // ── The card and the Inbox ──
  await db.socialPost.deleteMany({ where: { workspaceId: ws.id } });
  clock = Date.now() - 8 * 86_400_000;
  for (const t of ["Crumbson Agents read it.", "Flour first. Crumbson decides.", "Ask it. Crumbson Copilot knows.", "Loafly weighs.", "Weigh twice."]) await sent(t);
  await sent("Loafly long ago.", { publishedAt: new Date(Date.now() - 60 * 86_400_000) });
  await sent("Loafly elsewhere.", {}, other.id);
  const card = await aboutCard(ws.id);
  check("counted over 30 days, this workspace only", card.share === "1 of the 5 posts of the last 30 days names you.", card.share);
  check("a name that looks like ours is offered", card.seen.map((x) => `${x.name} ${x.posts}`).join() === "Crumbson 3" && card.given.join() === "Example Bakery,Loafly", card);
  const lately = await namedLately(ws.id);
  check("the Inbox counts it too, and names it", lately.sent === 5 && lately.named === 4 && lately.names.join() === "Crumbson", lately);
  await mix(3, ["Crumbson"]);
  const after = await aboutCard(ws.id);
  check("ticked: it counts as ours and is no longer offered", after.share === "4 of the 5 posts of the last 30 days name you." && !after.seen.length && after.about.also.join() === "Crumbson", after);
  await db.workspace.update({ where: { id: ws.id }, data: { defaultLanguage: "de" } });
  await mix(3);
  check("in German a capital says nothing: nothing offered", !(await aboutCard(ws.id)).seen.length);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } }).catch((e) => console.error("clean-up:", e instanceof Error ? e.message : e));
  await db.user.delete({ where: { id: user.id } }).catch(() => {});
}
console.log(`about-us-db: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
