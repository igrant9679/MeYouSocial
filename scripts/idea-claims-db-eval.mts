/** Ideas read for statements with no source, against a THROWAWAY database: `DATABASE_URL=… npm run eval:idea-claims-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
process.env.JOB_BACKEND = "memory";

let reply = "", asked = "", calls = 0, during: (() => Promise<unknown>) | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  asked = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  calls++;
  await during?.();
  if (reply === "down") return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: reply }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { changeIdea, ideaFine, ideaPage, ideaSaysOne, ideasSay, ideaWithout, rowOf } = await import("../src/lib/idea-claims-run");
const { loadIdeasBoard } = await import("../src/lib/ideas-board");
const { discoverIdeasCore, generateDraftCore } = await import("../src/lib/blog-autopilot");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
const { scriptSays } = await import("../src/lib/script-claims-run");
const { unsourcedArticles } = await import("../src/lib/unsourced");
const { TOOLS } = await import("../src/lib/assistant/tools");
const { discoverSocialIdeasCore } = await import("../src/lib/social/ideation");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Idea claims ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: "Other" } });
const user = await db.user.create({ data: { email: `idea-claims-${Date.now()}@example.com`, name: "Ed" } });
const T = "Why 40% of Renewals Are Lost";
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await setWorkspaceSetting(ws.id, "ideas:listen", "off");
  invalidateSettingsCache();
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: "52,000 members use our software" } });
  const topic = await db.topic.create({ data: { workspaceId: ws.id, name: "Renewals", description: "About 15% of awards are renewed." } });
  const channel = await db.channel.create({ data: { workspaceId: ws.id, name: "Acme", nicheDescription: "We track 1,200 programs.", differentiation: "Plain talk" } as never });
  const art = (title: string, o: object = {}) => db.blogIdea.create({ data: { workspaceId: ws.id, title, source: "ai", ...o } });
  const soc = (hook: string, o: object = {}) => db.socialIdea.create({ data: { workspaceId: ws.id, hook, source: "discovered", ...o } });
  const vid = (title: string, o: object = {}) => db.idea.create({ data: { channelId: channel.id, title, ...o } });
  const board = async () => { const b = await loadIdeasBoard(ws.id, { sort: "newest" }); return ideasSay(ws.id, b.cards.flatMap((c) => rowOf(c) ?? [])); };

  const a = await art(T), fromFacts = await art("What 52,000 Members Taught Us"), typed = await art(T, { source: "manual" }), done = await art(T, { status: "drafted" });
  const plain = await art("7 Ways to Plan a Budget"), byTopic = await art("Only 15% of Awards Are Renewed", { topicId: topic.id });
  const heard = await art("60% of Teams Miss a Date", { evidence: JSON.stringify([{ title: "60% of teams miss a date, survey says", url: "https://example.com/a", source: "web" }]) });
  const v = await vid("Inside a $74M Program", { strategy: "It's timely. About 30% of awards go unclaimed." }), v2 = await vid("How We Track 1,200 Programs");
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Live", status: "published", body: "<p>A state report found 35% of files arrive late (<a href=\"https://example.gov/r\">source</a>).</p><p>About 45% of schools lose a renewal each year.</p>" } });
  const s1 = await soc("35% of files arrive late", { source: "article", sourceBlogPostId: post.id }), s2 = await soc("45% of schools lose a renewal", { source: "article", sourceBlogPostId: post.id });

  const says = await board();
  check("the board marks the ones nobody can back, and no others", [...says.keys()].sort().join() === [`article:${a.id}`, `video:${v.id}`, `social:${s2.id}`].sort().join(), [...says.keys()].map((k) => k + " " + [a, fromFacts, typed, done, plain, byTopic, heard, v, v2, s1, s2].findIndex((x) => k.endsWith(x.id))));
  check("a video idea: title and reason", says.get(`video:${v.id}`)?.title === true && says.get(`video:${v.id}`)?.why.join() === "About 30% of awards go unclaimed.");
  check("nothing called the AI", calls === 0);
  check("another workspace sees nothing", (await ideaSaysOne(other.id, "article", a.id)) === null && !(await ideaFine(other.id, "article", a.id, user.id)).ok && !(await ideaWithout(other.id, "video", v.id, user.id)).ok && !(await changeIdea(other.id, "article", a.id, T, { title: "Mine", why: "" }, user.id)).ok);
  check("its page", (await ideaPage(ws.id, "video", v.id)) === `/channels/${channel.id}/ideas/${v.id}` && (await ideaPage(other.id, "video", v.id)) === "/ideas");

  // Say it without this
  reply = "Why Renewals Are Lost";
  let r = await ideaWithout(ws.id, "article", a.id, user.id);
  const now = await db.blogIdea.findUniqueOrThrow({ where: { id: a.id } });
  check("the title without it", r.ok && now.title === "Why Renewals Are Lost" && now.status === "discovered" && asked.includes("40%"), [r, now.title]);
  check("the old title is in its history", (await db.auditLog.findFirst({ where: { workspaceId: ws.id, action: "ideas.reworded", entityId: a.id } }))?.meta?.includes(T) === true);
  check("it isn't marked any more", (await ideaSaysOne(ws.id, "article", a.id)) === null);
  reply = "Inside a $90M Program";
  r = await ideaWithout(ws.id, "video", v.id, user.id);
  check("an answer with another figure changes nothing", !r.ok && (await db.idea.findUniqueOrThrow({ where: { id: v.id } })).title === "Inside a $74M Program", r);
  reply = "down";
  r = await ideaWithout(ws.id, "video", v.id, user.id);
  check("a refusing AI changes nothing and is named", !r.ok && r.said.length > 20 && (await db.idea.findUniqueOrThrow({ where: { id: v.id } })).title === "Inside a $74M Program", r);
  reply = "Inside a Scholarship Program"; during = () => db.idea.update({ where: { id: v.id }, data: { title: "A Person's $74M Title" } });
  r = await ideaWithout(ws.id, "video", v.id, user.id); during = null;
  check("somebody's edit meanwhile is kept", !r.ok && (await db.idea.findUniqueOrThrow({ where: { id: v.id } })).title === "A Person's $74M Title", r);
  r = await ideaWithout(ws.id, "video", v.id, user.id);
  const vNow = await db.idea.findUniqueOrThrow({ where: { id: v.id } });
  check("title and reason together", r.ok && vNow.title === "Inside a Scholarship Program" && vNow.strategy === "It's timely.", [r, vNow]);
  const w = await vid("Renewals", { strategy: "Plan early. About 30% of awards go unclaimed." }), was = calls;
  r = await ideaWithout(ws.id, "video", w.id, user.id);
  check("only the reason: no AI", r.ok && calls === was && (await db.idea.findUniqueOrThrow({ where: { id: w.id } })).strategy === "Plan early.");

  // It's fine
  r = await ideaFine(ws.id, "social", s2.id, user.id);
  check("fine is remembered", r.ok && (await ideaSaysOne(ws.id, "social", s2.id)) === null && !(await ideaFine(ws.id, "social", s2.id, user.id)).ok);

  // A person's own words
  r = await changeIdea(ws.id, "social", s2.id, "45% of schools lose a renewal", { title: "Half of schools? 70% lose a renewal", why: "It is timely." }, user.id);
  const sNow = await db.socialIdea.findUniqueOrThrow({ where: { id: s2.id } });
  check("saved, and still says so", r.ok && /still states/.test(r.said) && sNow.hook.includes("70%") && sNow.angle === "It is timely.", r);
  check("over an older screen: refused", !(await changeIdea(ws.id, "social", s2.id, "45% of schools lose a renewal", { title: "Old", why: "" }, user.id)).ok);
  check("an empty title: refused", !(await changeIdea(ws.id, "social", s2.id, sNow.hook, { title: "  ", why: "" }, user.id)).ok);
  check("a drafted idea: refused", !(await changeIdea(ws.id, "article", done.id, T, { title: "New", why: "" }, user.id)).ok);

  // What a person called fine is told to whoever writes from the idea.
  const ideaFineOnPost = (id: string) => db.auditLog.create({ data: { workspaceId: ws.id, actorId: user.id, action: "blog.claim_fine", entityType: "blog_post", entityId: id, meta: JSON.stringify({ fineClaims: ["Why 60% of Late Files Miss One Date"] }) } });
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `acc-${Date.now()}`, platform: "linkedin", displayName: "Example", status: "connected" } });
  const post1 = async (o: object, fine: boolean) => {
    const i = await soc("80% of late files miss one date", { status: "approved", ...o });
    if (fine) await ideaFine(ws.id, "social", i.id, user.id);
    reply = "80% of late files miss one date. Set yours today.";
    return draftSocialIdeaNow(ws.id, i.id, { id: user.id, role: "ADMIN" });
  };
  const said = await post1({}, true);
  check("a post may say what a person called fine on its idea", said.ok, said);
  check("⚠ and not what nobody did", !(await post1({}, false)).ok && !(await post1({ source: "research" }, false)).ok);
  const artFine = await art("80% of Late Files Miss One Date"), page = async (ideaId: string) => {
    const p = await db.blogPost.create({ data: { workspaceId: ws.id, title: "80% of Late Files Miss One Date", status: "drafting" } });
    await db.blogIdea.update({ where: { id: ideaId }, data: { postId: p.id, status: "drafted" } });
    reply = "<p>About 80% of late files miss one date. Set yours.</p>";
    await generateDraftCore(ws.id, p.id);
    await db.blogPost.update({ where: { id: p.id }, data: { status: "draft_review" } });
    return { body: (await db.blogPost.findUniqueOrThrow({ where: { id: p.id } })).body!, listed: (await unsourcedArticles(ws.id, p.id)).length };
  };
  await ideaFine(ws.id, "article", artFine.id, user.id);
  const okPage = await page(artFine.id), badPage = await page((await art("80% of Late Files Miss One Date")).id);
  check("nor is an article asked for its source again", !okPage.body.includes("NEEDS SOURCE") && okPage.listed === 0, okPage);
  check("⚠ an article whose idea nobody settled is", badPage.body.includes("NEEDS SOURCE"), badPage);
  const lone = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Why 60% of Late Files Miss One Date", status: "drafting" } });
  reply = "<p>Most late files miss one date. Set yours early.</p>";
  await generateDraftCore(ws.id, lone.id);
  const held = await db.blogCitation.findMany({ where: { postId: lone.id } });
  check("⚠ a fresh draft whose headline alone states the figure gets a claim", held.length === 1 && held[0].claim === lone.title && !held[0].verified, held);
  await ideaFineOnPost(lone.id);
  await generateDraftCore(ws.id, lone.id);
  check("and not again once a person has called it fine", !(await db.blogCitation.count({ where: { postId: lone.id } })), await db.blogCitation.findMany({ where: { postId: lone.id } }));
  const vf = await vid("80% of Late Files Miss One Date");
  await ideaFine(ws.id, "video", vf.id, user.id);
  const script = async (ideaId: string) => scriptSays(ws.id, (await db.script.create({ data: { channelId: channel.id, authorId: user.id, ideaId, title: "80% of Late Files Miss One Date", body: "About 80% of late files miss one date." } as never })).id);
  const sOk = await script(vf.id), sBad = await script((await vid("80% of Late Files Miss One Date")).id);
  check("nor is a script", sOk.title === null && !sOk.claims.length && sBad.title !== null && sBad.claims.length === 1, [sOk, sBad]);
  await TOOLS.find((t) => t.name === "add_idea")!.run({ title: "Why 70% of Files Come Late" }, { workspaceId: ws.id, userId: user.id, role: "ADMIN" } as never);
  const viaElsie = await db.blogIdea.findFirstOrThrow({ where: { workspaceId: ws.id, title: "Why 70% of Files Come Late" } });
  check("an idea an AI worded is read, not taken as a person's", (await ideaSaysOne(ws.id, "article", viaElsie.id))?.says.title === true);

  // Discovery
  await db.blogIdea.deleteMany({ where: { workspaceId: ws.id } }); await db.socialIdea.deleteMany({ where: { workspaceId: ws.id } });
  reply = JSON.stringify([{ title: "Why 40% of Files Fail" }, { title: "What 52,000 Members Taught Us", angle: "It helps. About 30% of awards go unclaimed." }, { title: "Plan a Renewal" }]);
  await discoverIdeasCore(ws.id, topic.id, 4);
  const found = await db.blogIdea.findMany({ where: { workspaceId: ws.id }, orderBy: { title: "asc" } });
  check("article discovery keeps what the company can back", found.map((f) => `${f.title}:${f.angle}`).join("|") === "Plan a Renewal:null|What 52,000 Members Taught Us:It helps.", found.map((f) => [f.title, f.angle]));
  reply = JSON.stringify([{ hook: "40% of files fail in spring" }, { hook: "A renewal starts with one date", angle: "Studies show 30% forget." }]);
  await discoverSocialIdeasCore(ws.id, topic.id, 4);
  const posts = await db.socialIdea.findMany({ where: { workspaceId: ws.id } });
  check("and so does social discovery", posts.length === 1 && posts[0].hook.startsWith("A renewal") && posts[0].angle === null, posts.map((p) => [p.hook, p.angle]));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `idea-claims-db: ${n} checks passed`);
process.exit(bad ? 1 : 0);
