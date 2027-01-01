/** Posts from the company's own website, against a THROWAWAY database: `DATABASE_URL=… npm run eval:site-posts-db`. AI and website are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const PAGES: Record<string, string> = {
  "/": "Welcome to the bakery. We have baked in Leeds since 1998 and open at seven every morning.",
  "/rye-bread": "We rest the dough for 24 hours. It makes the crust sing.\n\nEvery loaf is shaped by hand on a wooden board, then baked on stone.",
  "/cakes": "Every birthday cake is baked the same morning it is eaten. Order two days ahead and tell us the name for the icing.",
};
const gone = new Set<string>(), read: string[] = [];
const post = "Let the dough rest for 24 hours and the crust starts to sing.\n\n#bread";
let ideas: unknown[] = [], prompts: string[] = [], silent = false;
const html = { headers: { "content-type": "text/html" } };
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (u.startsWith("https://api.anthropic.com/")) {
    prompts.push(raw);
    if (silent) return Response.json({ type: "error", error: { type: "authentication_error", message: "no" } }, { status: 401 });
    const text = raw.includes("You propose social media post IDEAS") ? JSON.stringify({ ideas }) : raw.includes("fuller version") ? "The dough rests for 24 hours here, and every loaf is shaped by hand on a wooden board before it is baked on stone. ".repeat(4) : post;
    return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
  }
  if (u.endsWith("/sitemap.xml")) return new Response(`<urlset>${[...Object.keys(PAGES), "/blog/ours", "/terms", "/blocked"].map((p) => `<url><loc>https://www.example.com${p}</loc></url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml" } });
  const path = Object.keys(PAGES).find((p) => p !== "/" && u.endsWith(`example.com${p}`)) ?? (/example\.com\/?$/.test(u) ? "/" : null);
  if (path && u.includes("r.jina.ai")) { read.push(path); return new Response(`Title: The ${path} page\n\nURL Source: ${u}\n\nMarkdown Content:\n${PAGES[path]}`); }
  if (path && u.startsWith("https://www.example.com")) return gone.has(path) ? new Response("gone", { status: 404, ...html }) : new Response(`<html><head><title>${path === "/rye-bread" ? "Rye bread | Bakery" : "Bakery"}</title></head><body><p>${PAGES[path]}</p></body></html>`, html);
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { addSiteIdeas, sitePages, suggestFromPages } = await import("../src/lib/site-posts-run");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const U = "https://www.example.com";
const ws = await db.workspace.create({ data: { name: `Bakery ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Other ${Date.now()}` } });
const user = await db.user.create({ data: { email: `site-${Date.now()}@example.com`, name: "Ed" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
const good = { page: 1, hook: "Why a loaf that rests for 24 hours tastes better", passage: "We rest the dough for 24 hours. It makes the crust sing.", topic: 1 };
try {
  check("no website known: none, and no error", (await sitePages(ws.id)).site === null);
  await set("social:frame_website", "www.example.com"); await set("api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await set("social:autogen_weekly", "5"); await set("social:auto_image", "false");
  const rye = await db.topic.create({ data: { workspaceId: ws.id, name: "Rye bread", keywords: "[]" } });
  const foreign = await db.topic.create({ data: { workspaceId: other.id, name: "Theirs", keywords: "[]" } });
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Ours", status: "published", publishedUrl: `${U}/blog/ours`, body: "<p>x</p>" } });
  const list = await sitePages(ws.id);
  check("the site's own pages, without our article and the terms; the Topic's page first and ticked", list.site === "example.com" && list.pages.map((p) => p.url.slice(U.length)).sort().join() === "/,/blocked,/cakes,/rye-bread" && list.ticked.join() === `${U}/rye-bread` && list.pages[0].url === `${U}/rye-bread`, list);

  await db.socialIdea.create({ data: { workspaceId: ws.id, hook: "Why every birthday cake is baked the same morning", status: "approved", source: "manual" } });
  ideas = [good, { ...good, hook: "A crust that sings in 48 hours", passage: "We rest the dough for 48 hours." }, { page: 2, hook: "Every birthday cake is baked the same morning", passage: "Every birthday cake is baked the same morning it is eaten.", topic: 0 }];
  const r = await suggestFromPages(ws.id, [`${U}/rye-bread`, `${U}/cakes`, `${U}/blocked`, "https://evil.example.net/x"], user.id);
  check("what stands on the page is offered; the invented one and the one on the board aren't", r.ok && r.offers.length === 1 && r.offers[0].hook === good.hook && r.offers[0].topicId === rye.id, r);
  check("⚠ an address of somebody else is never read", !read.some((p) => p.includes("evil")) && read.sort().join() === "/cakes,/rye-bread", read);
  check("a page that couldn't be read is named", /\/blocked couldn't be read/.test(r.line), r.line);
  check("the writer sees the pages as quoted material, and the ideas there are", prompts[0].includes("<source label") && prompts[0].includes("birthday cake is baked the same morning"));
  check("⚠ nothing is stored by asking", (await db.socialIdea.count({ where: { workspaceId: ws.id } })) === 1);
  check("no page of ours ticked: said, and no AI asked", (prompts.length = 0) === 0 && !(await suggestFromPages(ws.id, ["https://evil.example.net/x"], user.id)).ok && !prompts.length);
  silent = true;
  const mute = await suggestFromPages(ws.id, [`${U}/rye-bread`], user.id);
  check("⚠ no answer from the AI: a sentence, never the stand-in's text", !mute.ok && !mute.offers.length && /^No posts were suggested\./.test(mute.line), mute);
  silent = false;
  await db.automationState.create({ data: { workspaceId: ws.id, globalPause: true } });
  const asked = prompts.length;
  check("everything paused: said, and no AI asked", /paused/.test((await suggestFromPages(ws.id, [`${U}/rye-bread`], user.id)).line) && prompts.length === asked);
  await db.automationState.update({ where: { workspaceId: ws.id }, data: { globalPause: false } });
  const offer = r.offers[0];
  const a = await addSiteIdeas(ws.id, [offer, { ...offer, hook: "Somebody else's page", url: "https://evil.example.net/x" }, { ...offer, hook: "With a Topic that isn't ours", topicId: foreign.id }, { ...offer, hook: " " }, null], user.id);
  const rows = await db.socialIdea.findMany({ where: { workspaceId: ws.id, source: "website" }, orderBy: { approvedAt: "asc" } });
  check("what a person approved is stored approved, with its page and sentence; nothing of somebody else's site, Topic, or without words", a.added === 2 && rows.length === 2 && rows.every((i) => i.status === "approved" && i.approvedAt && i.sourceUrl === `${U}/rye-bread` && i.createdById === user.id && i.angle === `From the page: “${good.passage}”`) && rows[0].topicId === rye.id && rows[1].topicId === null, [a, rows]);
  check("the yes is in the history", (await db.auditLog.count({ where: { workspaceId: ws.id, action: "social.idea_approved", actorId: user.id } })) === 2);
  check("it says what happens next", /^2 post ideas are approved\. ./.test(a.line), a.line);
  check("a second press adds nothing twice", (await addSiteIdeas(ws.id, [offer], user.id)).added === 0 && (await db.socialIdea.count({ where: { workspaceId: ws.id, source: "website" } })) === 2);
  check("the list shows how often a page was used", (await sitePages(ws.id)).pages.find((p) => p.url === `${U}/rye-bread`)?.made === 2);

  // ── The post ──
  for (const p of ["linkedin", "threads", "twitter"]) await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `${p}-${Date.now()}`, platform: p, displayName: "Bakery", status: "connected" } });
  prompts = [];
  await set("social:fuller_on", "linkedin");
  const d = await draftSocialIdeaNow(ws.id, rows[0].id, { id: user.id, role: "ADMIN" });
  const made = d.ok ? await db.socialPost.findUniqueOrThrow({ where: { id: d.postId }, include: { targets: true } }) : null;
  const leg = (p: string) => made?.targets.find((t) => t.provider === p);
  check("the writer reads the page as it is now, and is told of no feed", prompts[0]?.includes("wooden board") && !prompts[0].includes("from a feed the company follows") && prompts[0].includes("no links"), d);
  check("⚠ the page is in LinkedIn's first comment and Threads' text, and X gets no link, though Where posts lead is off", leg("linkedin")?.firstComment === `Rye bread\n${U}/rye-bread` && !!leg("threads")?.text?.includes(`${U}/rye-bread`) && !leg("twitter")?.text && !leg("twitter")?.firstComment && !made!.text.includes("http"), made?.targets);
  check("the longer text may lean on the page", !!leg("linkedin")?.text && leg("linkedin")!.text!.includes("wooden board"), leg("linkedin"));
  gone.add("/rye-bread");
  const late = await draftSocialIdeaNow(ws.id, rows[1].id, { id: user.id, role: "ADMIN" });
  check("⚠ a page that is gone: no post, and why", !late.ok && /gone from your website/.test(late.message) && !(await db.socialIdea.findUniqueOrThrow({ where: { id: rows[1].id } })).socialPostId, late);
  check("another workspace sees nothing of it", (await sitePages(other.id)).site === null);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(bad ? `${bad} of ${n} failed` : `site-posts-db: ${n} checks passed`);
process.exit(bad ? 1 : 0);
