/** The engine's posts lead to the website, against a THROWAWAY database: `DATABASE_URL=… npm run eval:lead-to-db`. AI and website are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const site = new Map<string, { status: number; title?: string }>();
const opened: string[] = [];
// A post that repeats a recent one isn't stored, so each says something else.
const SAYS = ["Rye takes a night.", "Ovens like a slow morning.", "Salt goes in last.", "Flour keeps its secrets in summer.", "Crust sings when it cools.", "Seeds want toasting first.", "Water decides the crumb.", "Knead less than you think.", "Butter waits for the second slice.", "A starter forgives a holiday.", "Steam makes the shine.", "Old loaves make good soup.", "Weigh everything twice.", "Neighbours follow the smell.", "Tins are for sandwiches."];
let turn = 0;
let brandReads = 0, breaks = false, rulePrompt = "";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (u.startsWith("https://api.anthropic.com/")) {
    const rules = raw.includes("No slang") && !raw.includes("You write ONE social media post");
    if (rules) { brandReads++; rulePrompt = raw; }
    const text = rules ? JSON.stringify({ broken: breaks ? [{ rule: 1, words: "Start it before bed", why: "It is slang." }] : [] }) : `${SAYS[turn++ % SAYS.length]}\n\nStart it before bed.\n\n#bread`;
    return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
  }
  const page = site.get(u);
  if (!page) return new Response("not in this test", { status: 503 });
  opened.push(u);
  return new Response(`<html><head><title>${page.title ?? ""}</title></head><body>x</body></html>`, { status: page.status, headers: { "content-type": "text/html" } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { getSetting, setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { leadPages, leadTo, offerLeads, saveLeadTo } = await import("../src/lib/social/lead-to-data");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
const { generateSocialPostForWorkspace } = await import("../src/lib/social/autogen");
const { readTargetOptions } = await import("../src/lib/social/platform-options");
const { brandReason } = await import("../src/lib/social/brand-hold");
const { needsCheck, checkKey, partsOf } = await import("../src/lib/social/brand-check");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const U = "https://example.com";
const ws = await db.workspace.create({ data: { name: `Leads ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Other ${Date.now()}` } });
const user = await db.user.create({ data: { email: `leads-${Date.now()}@example.com`, name: "Ed" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
try {
  await set("api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await set("social:autogen", "true"); await set("social:autogen_weekly", "50"); await set("social:auto_image", "false"); await set("ideas:listen", "off");
  for (const p of ["linkedin", "threads", "twitter"]) await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `${p}-${Date.now()}`, platform: p, displayName: "Example", status: "connected" } });
  const bread = await db.topic.create({ data: { workspaceId: ws.id, name: "Rye bread", keywords: "[]", priority: 90 } });
  const cake = await db.topic.create({ data: { workspaceId: ws.id, name: "Birthday cakes", keywords: "[]", priority: 10 } });
  const draft = async (hook: string, over = {}) => {
    const idea = await db.socialIdea.create({ data: { workspaceId: ws.id, topicId: bread.id, hook, status: "approved", source: "manual", ...over } });
    const r = await draftSocialIdeaNow(ws.id, idea.id, { id: user.id, role: "ADMIN" });
    const row = await db.socialIdea.findUniqueOrThrow({ where: { id: idea.id }, select: { socialPostId: true } });
    const post = row.socialPostId ? await db.socialPost.findUniqueOrThrow({ where: { id: row.socialPostId }, include: { targets: true } }) : null;
    return { r, post, leg: (p: string) => post?.targets.find((t) => t.provider === p) };
  };
  const pages = (page: string, topics: Record<string, string> = {}, on = true, x = false) => saveLeadTo(ws.id, { on, x, page, topics }).then((r) => { invalidateSettingsCache(); return r; });

  // ── Off until someone sets it ──
  const plain = await draft("Before");
  check("unset: a post as before", !!plain.post && plain.post.targets.every((t) => !t.firstComment && !t.text && !t.options) && !opened.length, plain.r);

  // ── Saving ──
  site.set(`${U}/`, { status: 200, title: "Home | Example Bakery" }); site.set(`${U}/rye`, { status: 200, title: "Rye bread, baked slowly | Example Bakery" }); site.set(`${U}/old`, { status: 404 }); site.set(`${U}/shy`, { status: 403 });
  const none = await pages("");
  check("on with no page is refused", !none.ok && /at least one page/.test(none.message) && !(await leadTo(ws.id)).on);
  const words = await pages("example.com", { [bread.id]: "our rye page" });
  check("words that aren't an address are refused, naming the Topic", !words.ok && /“our rye page”, for the Topic “Rye bread”/.test(words.message), words);
  const missing = await pages(`${U}/`, { [cake.id]: `${U}/old` });
  check("a page that isn't there is refused, and nothing changes", !missing.ok && /404/.test(missing.message) && (await getSetting("social:lead_to", ws.id)) === "", missing);
  const ok = await pages("example.com", { [bread.id]: `${U}/rye`, [cake.id]: "", nobody: `${U}/old` });
  check("saved with each page's own name; a Topic that isn't ours is ignored", ok.ok && ok.to.page?.title === "Example Bakery" && ok.to.topics[bread.id].title === "Rye bread, baked slowly" && Object.keys(ok.to.topics).length === 1, ok);
  opened.length = 0;
  await pages(`${U}/`, { [bread.id]: `${U}/rye`, [cake.id]: `${U}/shy` });
  check("only a new address is opened; one that turns programs away is kept, without a name", opened.join() === `${U}/shy` && (await leadTo(ws.id)).topics[cake.id].title === null, opened);
  check("Compose offers them, each once", (await leadPages(ws.id)).map((p) => p.url).join() === `${U}/,${U}/rye,${U}/shy`, await leadPages(ws.id));
  check("another workspace has none", !(await leadTo(other.id)).on && !(await leadPages(other.id)).length);

  // ── On the posts ──
  const a = await draft("With a page");
  check("LinkedIn: in the first comment", a.leg("linkedin")?.firstComment === `Rye bread, baked slowly\n${U}/rye` && a.leg("linkedin")?.text === null, a.post?.targets);
  check("Threads: in its text, above the tags; the post's own text has none", !!a.leg("threads")?.text?.includes(`\n\n${U}/rye\n\n#bread`) && !a.post!.text.includes("http"), a.leg("threads"));
  check("X: nothing, it costs more", !a.leg("twitter")?.text);
  await pages(`${U}/`, { [bread.id]: `${U}/rye` }, true, true);
  check("X once ticked", !!(await draft("On X")).leg("twitter")?.text?.includes(`${U}/rye`));
  check("no Topic: the page for the rest", (await draft("No topic", { topicId: null })).leg("linkedin")?.firstComment === `Example Bakery\n${U}/`);
  const feed = await draft("From a feed", { sourceUrl: `${U}/feed-item` });
  check("a post with a link of its own gets no second one", !!feed.post && feed.post.targets.every((t) => !t.firstComment), feed.r);
  check("the weekly generator too", await generateSocialPostForWorkspace(ws.id) && !!(await db.socialPost.findFirst({ where: { workspaceId: ws.id, createdById: null }, orderBy: { createdAt: "desc" }, include: { targets: true } }))?.targets.find((t) => t.provider === "linkedin")?.firstComment);

  // ── A page that goes away ──
  site.set(`${U}/rye`, { status: 404 });
  check("gone: the page for the rest stands in", (await draft("Page gone")).leg("linkedin")?.firstComment === `Example Bakery\n${U}/`);
  invalidateSettingsCache();
  check("and it is kept as gone, for Settings", !!(await leadTo(ws.id)).topics[bread.id].gone && !(await leadPages(ws.id)).some((p) => p.url.endsWith("/rye")));
  const again = await pages(`${U}/`, { [bread.id]: `${U}/rye` });
  check("saving it again opens it again and keeps it as gone: a page that went away never blocks a save", again.ok && !!again.to.topics[bread.id].gone && opened.at(-1) === `${U}/rye`, again);
  const offNow = await pages(`${U}/`, { [bread.id]: `${U}/rye` }, false);
  check("so the link can be turned off while a page is gone", offNow.ok && !offNow.to.on);
  const spread = await pages(`${U}/`, { [bread.id]: `${U}/rye`, [cake.id]: `${U}/rye` });
  check("but a gone page is refused for another Topic", !spread.ok && /404/.test(spread.message) && !(await leadTo(ws.id)).on, spread);
  await db.topic.update({ where: { id: bread.id }, data: { status: "paused" } });
  const paused = await pages(`${U}/`, {});
  check("a paused Topic's page waits for it", paused.ok && paused.to.topics[bread.id]?.url === `${U}/rye`, paused);
  await db.topic.update({ where: { id: bread.id }, data: { status: "active" } });
  await pages(`${U}/`, { [bread.id]: `${U}/rye` });
  site.set(`${U}/`, { status: 404 });
  const bare = await draft("All gone");
  check("both gone: the post still goes, without a link", !!bare.post && bare.post.targets.every((t) => !t.firstComment), bare.r);
  site.set(`${U}/rye`, { status: 200, title: "Rye" }); site.set(`${U}/`, { status: 200 });
  const back = await draft("Back");
  invalidateSettingsCache();
  check("back: it is used and no longer marked", !!back.leg("linkedin")?.firstComment?.endsWith("/rye") && !(await leadTo(ws.id)).topics[bread.id].gone, back.leg("linkedin"));
  site.delete(`${U}/rye`);
  check("a site that gives no proper answer isn't held against the page", !!(await draft("Site down")).leg("linkedin")?.firstComment?.endsWith("/rye"));

  // ── The company's rules are read with the link on ──
  await db.brandKit.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, toneGuardrails: "No slang." }, update: { toneGuardrails: "No slang." } });
  brandReads = 0;
  const ruled = await draft("Ruled");
  const stored = ruled.post!;
  const key = JSON.parse(stored.brandCheck ?? "{}").key as string | undefined;
  check("read once, comment and all, so nobody reads it a second time", brandReads === 1 && /first comment/i.test(rulePrompt) && key === checkKey(["No slang"], partsOf(stored)) && !needsCheck(stored, key!), { brandReads, key });
  breaks = true;
  const held = await draft("Held");
  check("one that breaks a rule waits on Approvals, its link kept", held.post?.approval === "pending" && !!brandReason(held.post!) && !!held.leg("linkedin")?.firstComment, held.post?.approval);
  breaks = false;

  // ── Off again ──
  await pages(`${U}/`, { [bread.id]: `${U}/rye` }, false);
  check("off keeps the pages for later and links nothing", Object.keys((await leadTo(ws.id)).topics).length === 1 && (await draft("Off")).post!.targets.every((t) => !t.firstComment));
  await pages("", {}, false);
  check("emptied: no row left", !(await db.workspaceSetting.findFirst({ where: { workspaceId: ws.id, key: "social:lead_to" } })));
  check("a pin's own options are read back", readTargetOptions(null).pinterest === undefined);

  // ── Suggesting ──
  check("no website known: says so", (await offerLeads(other.id)).home === null);
} finally {
  for (const id of [ws.id, other.id]) await db.workspace.delete({ where: { id } }).catch((e) => console.error("clean-up:", e instanceof Error ? e.message : e));
  await db.user.delete({ where: { id: user.id } }).catch(() => {});
}
console.log(`lead-to-db: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
