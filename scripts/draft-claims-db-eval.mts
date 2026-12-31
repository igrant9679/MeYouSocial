/** A fresh draft is checked before it is kept, against a THROWAWAY database: `DATABASE_URL=… npm run eval:draft-claims-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const RAW = '<h2>Renewals</h2>\n<p>Renewals are easy to miss. One foundation cut its late forms by 70% in a year. Set a date for each.</p>\n<p>The federal rate is 15%.</p>\n<p>Our software cut review time by 40% for scholarship teams.</p>\n<ul><li>Keep receipts</li><li>Studies show that short forms work</li></ul>';
let draft = RAW, judge: "ok" | "down" = "ok", judged = 0, ideas = "", posts: string[] = [], asked = "", angles = "", variants = "", again: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  let text = draft;
  if (raw.includes("You generate blog topic ideas")) text = ideas;
  if (raw.includes("You propose social post IDEAS")) { asked = raw; text = angles; }
  if (raw.includes("You write social media copy promoting")) { asked = raw; text = variants; }
  if (raw.includes("You rewrite one social media post")) text = again.shift() ?? "";
  if (raw.includes("You write ONE social media post")) text = posts.shift() ?? "Plan early.";
  if (raw.includes("You check a draft article")) {
    judged++;
    if (judge === "down") return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
    text = JSON.stringify({ claims: [{ n: 1, is: "out" }, { n: 2, is: "source" }, { n: 3, is: "fine" }], changes: [{ part: 2, text: "Renewals are easy to miss. Set a date for each." }] });
  }
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { settleUnsourced } = await import("../src/lib/unsourced");
const { socialIdeasFromArticle } = await import("../src/lib/social/ideation");
const { discoverIdeasCore, generateDraftCore, generateVariantsCore } = await import("../src/lib/blog-autopilot");
const { syncMarkerRows } = await import("../src/lib/citation-rows");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
const { generateSocialPostForWorkspace } = await import("../src/lib/social/autogen");
const { takenOutOf } = await import("../src/lib/draft-claims");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Draft claims ${Date.now()}`, defaultModel: "claude-sonnet" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await setWorkspaceSetting(ws.id, "ideas:listen", "off");
  invalidateSettingsCache();
  await db.orgProfile.create({ data: { workspaceId: ws.id, description: "We make grants software. Our software cut review time by 40% for scholarship teams." } });
  const run = async (o: object = {}) => {
    const p = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Renewals", status: "drafting", ...o } });
    judged = 0;
    const ok = await generateDraftCore(ws.id, p.id);
    return { ok, judged, post: await db.blogPost.findUniqueOrThrow({ where: { id: p.id }, include: { citations: true, versions: { orderBy: { createdAt: "asc" } } } }), meta: (await db.auditLog.findFirst({ where: { workspaceId: ws.id, action: "blog.draft_generated", entityId: p.id } }))?.meta };
  };
  const a = await run();
  check("the made-up client story is gone and the rest reads on", a.ok && !a.post.body!.includes("70%") && a.post.body!.includes("easy to miss. Set a date"), a.post.body);
  check("what the company said about itself stays, unmarked", a.post.body!.includes("for scholarship teams.</p>"));
  check("⚠ a public rate and a nameless study are marked, whatever the AI says", a.post.body!.includes("rate is 15%. [NEEDS SOURCE]</p>") && a.post.body!.includes("short forms work [NEEDS SOURCE]</li>"), a.post.body);
  check("each has a claim of its own in the Inbox", a.post.citations.map((c) => c.claim).sort().join("|") === "Studies show that short forms work|The federal rate is 15%.", a.post.citations.map((c) => c.claim));
  check("the draft as written is kept beside the one that is used", a.post.versions.map((v) => v.label).join("|") === "AI draft, with what was taken out|AI draft" && a.post.versions[0].body === RAW && a.post.versions[1].body === a.post.body, a.post.versions.map((v) => v.label));
  check("the article can say what went", takenOutOf(a.meta).length === 1 && takenOutOf(a.meta)[0].includes("70%"), a.meta);
  check("looking for missing rows adds none", (await syncMarkerRows(a.post.id)) === 0);

  judge = "down";
  const b = await run();
  check("⚠ no answer to the check: the draft is kept, every claim marked, nothing taken out", b.ok && b.post.citations.length === 3 && b.post.body!.includes("70% in a year. [NEEDS SOURCE]") && !takenOutOf(b.meta).length, b.post.body);
  judge = "ok"; draft = "<h2>Plan</h2><p>Set a date for each renewal.</p>";
  const c = await run();
  check("a clean draft costs no second call and is stored as written", c.ok && c.judged === 0 && c.post.body === draft && c.post.versions.length === 1);

  ideas = JSON.stringify([{ title: "Why 40% of Renewals Are Lost to Paperwork", angle: "x" }, { title: "How to Plan a Renewal Calendar", angle: "x" }]);
  await discoverIdeasCore(ws.id, null, 4);
  const titles = (await db.blogIdea.findMany({ where: { workspaceId: ws.id } })).map((i) => i.title);
  check("an idea whose title rests on a made-up figure isn't kept", titles.join("|") === "How to Plan a Renewal Calendar", titles);

  // Posts: rewritten once, else not stored.
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `acc-${Date.now()}`, platform: "linkedin", displayName: "Example", status: "connected" } });
  const topic = await db.topic.create({ data: { workspaceId: ws.id, name: "Renewals" } });
  await setWorkspaceSetting(ws.id, "social:autogen", "true");
  invalidateSettingsCache();
  const write = async (replies: string[], o: object = {}) => {
    posts = replies;
    const idea = await db.socialIdea.create({ data: { workspaceId: ws.id, topicId: topic.id, hook: "Why 40% of renewals are lost", status: "approved", source: "discovered", ...o } });
    const res = await draftSocialIdeaNow(ws.id, idea.id, { id: "x", role: "ADMIN" });
    return { res, left: posts.length, text: res.ok ? (await db.socialPost.findUniqueOrThrow({ where: { id: res.postId } })).text : null, idea: await db.socialIdea.findUniqueOrThrow({ where: { id: idea.id } }) };
  };
  const p1 = await write(["Did you know 40% of renewals are lost?", "Renewals are easy to miss. Set a date."]);
  check("⚠ a figure from an idea the AI found is written out of the post", p1.res.ok && p1.text!.startsWith("Renewals are easy to miss.") && p1.left === 0, p1);
  const p2 = await write(["Did you know 40% of renewals are lost?", "Studies show 40% of renewals are lost."]);
  check("⚠ still made up: nothing stored, the idea waits, and the person is told which words", !p2.res.ok && /nobody gave the writer/.test(p2.res.message) && p2.idea.status === "approved" && p2.idea.socialPostId === null, p2);
  const p3 = await write(["Did you know 40% of renewals are lost?"], { source: "manual" });
  check("a person's own idea may say its figure", p3.res.ok && p3.text!.includes("40%"), p3);
  const RATE = "The state match rose to 15% of each award this year.";
  const art = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Rates", status: "published", body: `<p>Check the match first. ${RATE}</p>` } });
  angles = JSON.stringify([{ hook: "The match is 15% of each award", angle: "x" }, { hook: "Check the match before you write", angle: "Why 15% of each award matters" }]);
  await socialIdeasFromArticle(ws.id, art.id);
  const made = await db.socialIdea.findMany({ where: { workspaceId: ws.id, sourceBlogPostId: art.id } });
  check("⚠ the ideas' writer isn't shown what the article can't back", asked.includes("Check the match first.") && !asked.includes("15%"), asked);
  check("…and an idea that says it anyway isn't kept", made.length === 1 && made[0].hook === "Check the match before you write" && made[0].angle === null, made);

  variants = JSON.stringify({ linkedin: "The match is now 15% of each award. {{URL}}", x: "Check the match first. {{URL}}", instagram: "Studies show 60% of forms fail.", facebook: "Read this. {{URL}}" });
  again = ["Check the match before you write.", "Studies show 70% of forms fail."];
  const nv = await generateVariantsCore(ws.id, art.id);
  const vs = Object.fromEntries((await db.socialVariant.findMany({ where: { postId: art.id } })).map((v) => [v.platform, v.content]));
  check("⚠ the article's own posts: rewritten once with the link kept, else left out", nv === 3 && vs.linkedin === "Check the match before you write.\n\n{{URL}}" && !vs.instagram && vs.x.startsWith("Check") && !asked.includes("15%"), vs);
  variants = "sorry";
  check("⚠ a reply that can't be used leaves the ones that are there", (await generateVariantsCore(ws.id, art.id)) === 0 && (await db.socialVariant.count({ where: { postId: art.id } })) === 3);

  const p0 = await write(["The state match is now 15% of each award.", "Check the match first."], { source: "share", hook: "Rates", sourceBlogPostId: art.id });
  check("⚠ a share doesn't repeat what its article says with no source", p0.res.ok && !p0.text!.includes("15%") && p0.left === 0, p0);
  const person = await db.user.create({ data: { email: `dc-${Date.now()}@example.com` } });
  await settleUnsourced(ws.id, art.id, [RATE], false, person.id);
  await db.user.delete({ where: { id: person.id } });
  const p4 = await write(["The state match is now 15% of each award."], { source: "share", hook: "Rates", sourceBlogPostId: art.id });
  check("once somebody calls it fine, a share may say it", p4.res.ok && p4.text!.includes("15%"), p4);
  posts = ["One foundation cut its late forms by 70%.", "Another foundation cut its late forms by 60%."];
  const before = await db.socialPost.count({ where: { workspaceId: ws.id } });
  check("⚠ the engine's own post: made up twice, not stored", !(await generateSocialPostForWorkspace(ws.id)) && (await db.socialPost.count({ where: { workspaceId: ws.id } })) === before && posts.length === 0);
  posts = ["One foundation cut its late forms by 70%.", "Set a date for each renewal."];
  check("…made up once, rewritten and stored", (await generateSocialPostForWorkspace(ws.id)) && (await db.socialPost.count({ where: { workspaceId: ws.id, text: { startsWith: "Set a date" } } })) === 1);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `draft-claims-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
