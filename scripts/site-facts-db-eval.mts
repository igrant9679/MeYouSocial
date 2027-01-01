/** Figures from the company's website, against a THROWAWAY database: `DATABASE_URL=… npm run eval:site-facts-db`. The web is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const read: string[] = [];
let ai = 0, down = false, many = false, draft = "";
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const u = String(input instanceof Request ? input.url : input);
  if (/anthropic|googleapis/.test(u)) ai++;
  if (u.startsWith("https://api.anthropic.com/") && draft) return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: draft }] });
  if (down) return new Response("down", { status: 503 });
  if (u === "https://example.org/") return new Response(null, { status: 301, headers: { location: "https://www.example.com/" } });
  if (many && u.endsWith("/sitemap.xml")) return new Response(`<sitemapindex>${[...Array.from({ length: 8 }, (_, i) => `post-sitemap${i + 1}`), "page-sitemap"].map((f) => `<sitemap><loc>https://www.example.com/${f}.xml</loc></sitemap>`).join("")}</sitemapindex>`, { headers: { "content-type": "application/xml" } });
  if (many && /(post|page)-sitemap\d*\.xml$/.test(u)) return new Response(`<urlset>${(u.includes("page-") ? ["about", "features"] : ["a-post", "our-services-helped"]).map((p) => `<url><loc>https://www.example.com/${p}/</loc></url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml" } });
  if (u.endsWith("/sitemap.xml")) return new Response(`<urlset>${["", "about", "features", "blog/ours", "blog/one"].map((p) => `<url><loc>https://www.example.com/${p}</loc></url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml" } });
  if (u.includes("blocked.example.net")) return new Response("no robots", { status: 403 });
  if (u.includes("r.jina.ai")) {
    read.push(u);
    const says = u.includes("about") ? "165M+Applications processed\n\nMore than 200 organizations run on Example." : u.includes("features") ? "$2.48M awarded of $12.1M allocated.\n\nWe have paid out more than $569 million in awards." : "Welcome.\n\nWe answered over 9,000 letters last year.";
    return new Response(`Title: A page\n\nURL Source: ${u}\n\nMarkdown Content:\n${says}\n\n${"We are here to help people every day of the week. ".repeat(4)}`);
  }
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { findSiteFacts } = await import("../src/lib/site-facts-run");
const { siteSays } = await import("../src/lib/site-says");
const { ownSite, ownSites } = await import("../src/lib/find-answers-run");
const { draftField } = await import("../src/lib/assist/draft");
let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: "Example Inc." } });
try {
  const none = await findSiteFacts(ws.id, ws.name, null);
  check("no website: said", !none.ok && /doesn't know your website/.test(none.line) && !read.length, none);
  // A company that doesn't publish through WordPress still has a website: the one an admin typed on Brand.
  await setWorkspaceSetting(ws.id, "social:frame_website", "www.example.com");
  invalidateSettingsCache();
  const typed = await findSiteFacts(ws.id, ws.name, null);
  check("the address typed on Brand is enough", typed.ok && typed.facts.length > 0, typed);
  read.length = 0;
  await db.auditLog.deleteMany({ where: { workspaceId: ws.id } });
  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://www.example.com", username: "u", encAppPassword: "p" } });
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Ours", status: "published", publishedUrl: "https://example.com/blog/ours/", body: "<p>We answered over 9,000 letters last year.</p>" } });
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: "165M+ applications processed" } });
  const r = await findSiteFacts(ws.id, ws.name, null);
  check("the site's own figures, not what Brand has, nor sample data, nor our own article's words", JSON.stringify(r.facts.map((f) => f.text).sort()) === JSON.stringify(["More than 200 organizations run on Example.", "We have paid out more than $569 million in awards."]), r);
  check("each with its page", r.facts.find((f) => f.text.includes("569"))?.url === "https://www.example.com/features", r.facts);
  check("⚠ no post is read", read.length === 3 && !read.some((u) => u.includes("blog")), read);
  check("⚠ nothing is saved, and no AI is asked", (await db.brandFact.count({ where: { workspaceId: ws.id } })) === 1 && ai === 0, ai);
  check("the line and the audit row", /^Read 3 pages of example\.com: 2 figures/.test(r.line) && (await db.auditLog.count({ where: { workspaceId: ws.id, action: "brand.site_read" } })) === 1, r.line);
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: r.facts[0].text } });
  check("one that was added isn't offered again", (await findSiteFacts(ws.id, ws.name, null)).facts.length === 1);

  // Brand's description, drafted from the same pages.
  const says = async (typed?: string) => { const s = await siteSays(ws.id, typed); return s && { site: s.site, at: s.pages.map((p) => new URL(p.url).pathname) }; };
  check("the description is drafted from the site's pages, never from a post", JSON.stringify((await says())?.at) === JSON.stringify(["/", "/about", "/features"]), await says());
  many = true;
  const deep = await says();
  check("⚠ a site with many lists of posts: its own pages are still reached", ["/about/", "/features/"].every((p) => deep?.at.includes(p)) && !deep?.at.some((p) => /post|services/.test(p)), deep);
  many = false;
  const moved = await says("example.org");
  check("⚠ an address that sends everybody to another one: read there", moved?.site === "example.com" && moved.at.length === 3, moved);
  const ours = await db.blogPost.create({ data: { workspaceId: ws.id, title: "About", status: "published", publishedUrl: "https://example.com/about/", body: "<p>x</p>" } });
  check("⚠ an article published from here says nothing about the company", !(await says())?.at.includes("/about"));
  await db.blogPost.delete({ where: { id: ours.id } });
  await setWorkspaceSetting(ws.id, "social:frame_website", "old.example.net");
  invalidateSettingsCache();
  check("the typed address comes first, and the connected one is the company's too", (await ownSites(ws.id)).join() === "https://old.example.net/,https://www.example.com/", await ownSites(ws.id));
  check("⚠ an address emptied in the box no longer counts", (await ownSite(ws.id, "")) === "https://www.example.com/");
  check("a page of links isn't the website while another is known", (await ownSite(ws.id, "linktr.ee/example")) === "https://www.example.com/");
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  invalidateSettingsCache();
  draft = "Example has paid out more than $569 million in awards. It serves 4,812 cities every year.";
  const field = (site: string) => draftField(ws, { field: "workspace.description", siblings: { "Your website": site } });
  const d = await field("www.example.com");
  check("⚠ what the website states was given; what it doesn't is named", d.ok && d.adds.length === 1 && d.adds[0].includes("4,812") && /^Written from 3 pages of example\.com\./.test(d.from ?? ""), d);
  const before = ai;
  const wrong = await field("acme");
  check("⚠ something that is no address: said, and nothing is asked", !wrong.ok && /isn't a web address/.test(wrong.error) && ai === before, wrong);
  await db.orgProfile.create({ data: { workspaceId: ws.id, industry: "Baking" } });
  const blind = await field("blocked.example.net");
  check("⚠ a site that can't be read: the draft says it wasn't written from it", blind.ok && /^None of the pages of blocked\.example\.net could be read/.test(blind.from ?? ""), blind);
  down = true;
  const off = await findSiteFacts(ws.id, ws.name, null);
  check("a site that can't be read: said", !off.ok && /could be read/.test(off.line) && !off.facts.length, off);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `site-facts-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
