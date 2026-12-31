/** Found on your website, against a THROWAWAY database and a made-up website: `DATABASE_URL=… npm run eval:seen-live-db`. */
if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const { db } = await import("../src/lib/db");
const { bodyHash } = await import("../src/lib/blog-gates");
const { getInboxLists } = await import("../src/lib/inbox");
const { lookNow, lookOnWebsite, seenFor, watchWebsites, SEEN_KEY } = await import("../src/lib/seen-live-run");
const { makeApprovalLink } = await import("../src/lib/share-links");
const { FRAME_WEBSITE_KEY } = await import("../src/lib/social/frame");
const { invalidateSettingsCache } = await import("../src/lib/settings");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now(), SITE = `https://bakery${tag}.example`;
const text = (w: string) => ["needs less water than people think it does", "should be weighed every single time you bake", "goes into the oven only once it is really hot", "has to cool all the way before you cut it", "keeps for four days in a paper bag"].map((l) => `<p>${w} ${l}.</p>`).join("");

// The made-up website. What isn't listed answers 404.
const pages: Record<string, string> = {};
const asked: string[] = [];
const deps = {
  vet: async () => {},
  fetch: async (url: string) => {
    asked.push(url);
    const at = url.startsWith(SITE) ? pages[new URL(url).pathname.replace(/(.)\/$/, "$1")] : undefined;
    return at === undefined ? new Response("no", { status: 404 }) : new Response(at, { status: 200, headers: { "content-type": at.startsWith("<?xml") ? "application/xml" : "text/html" } });
  },
};
const html = (b: string) => `<html><head><title>x</title></head><body>${b}</body></html>`;

const admin = await db.user.create({ data: { email: `seen-${tag}@example.com`, name: "Ana Admin" } });
const eddie = await db.user.create({ data: { email: `seen2-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Seen ${tag}`, memberships: { create: [{ userId: admin.id, role: "ADMIN" }, { userId: eddie.id, role: "EDITOR" }] } } });
const finished = (title: string, slug: string, body: string, more = {}) => db.blogPost.create({ data: { workspaceId: ws.id, title, slug, status: "final_approval", body, metaDescription: "About bread", gateOverrideAt: new Date(), gateOverrideHash: bodyHash(body), ...more } });
const listed = async () => (await getInboxLists(ws.id, { admin: true, editor: true, userId: admin.id })).website;
const notices = () => db.notification.findMany({ where: { workspaceId: ws.id }, orderBy: { createdAt: "asc" } });
try {
  const rye = await finished("How to bake rye bread", "how-to-bake-rye-bread", text("Rye"));
  let r = await lookOnWebsite(ws.id, rye.id, deps);
  check("no website known: it says where to set it, and asks nobody", /doesn't know your website/.test(r.lines.get(rye.id) ?? "") && !asked.length, r.lines);

  await db.workspaceSetting.create({ data: { workspaceId: ws.id, key: FRAME_WEBSITE_KEY, value: SITE.replace("https://", "") } });
  invalidateSettingsCache();
  r = await lookOnWebsite(ws.id, rye.id, deps);
  check("a site that doesn't answer is named, not called empty", /couldn't be read/.test(r.lines.get(rye.id) ?? ""), r.lines);

  pages["/"] = html(`<a href="/journal">Journal</a><a href="/about">About us</a><a href="https://elsewhere.example/how-to-bake-rye-bread">Rye</a>`);
  pages["/journal"] = html(`<a href="/journal/white">White bread</a>`);
  r = await lookOnWebsite(ws.id, rye.id, deps);
  check("not there yet", /Not found on/.test(r.lines.get(rye.id) ?? "") && !r.seen.size && (await listed())[0]?.seen === null, r.lines);
  check("⚠ no other site is asked", asked.every((u) => u.startsWith(SITE)));

  pages["/journal"] = html(`<a href="/p/76">How to bake rye bread</a>`);
  r = await lookOnWebsite(ws.id, rye.id, deps);
  check("⚠ a link to a page that isn't up says not yet, not that the site can't be read", /Not found on/.test(r.lines.get(rye.id) ?? ""), r.lines);

  // The name alone, with a few lines and "read more".
  pages["/journal"] += html(`<a href="/p/77">How to bake rye bread</a>`);
  pages["/p/77"] = html(`<h1>How to bake rye bread</h1><p>Rye needs less water than people think it does.</p><p>Read more soon</p>`);
  r = await lookOnWebsite(ws.id, rye.id, deps);
  check("⚠ a page with its name and other text isn't it", !r.seen.size && /similar name was opened/.test(r.lines.get(rye.id) ?? ""), r.lines);

  pages["/p/77"] = html(`<h1>How to bake rye bread</h1>${text("Rye").replace("four days", "a week")}`);
  check("the background look finds it", (await watchWebsites(deps)) >= 1);
  const item = (await listed())[0];
  check("…and the Inbox has the address and what differs", item?.seen?.url === `${SITE}/p/77` && item.seen.there === 4 && item.seen.of === 5 && /four days/.test(item.seen.missing ?? ""), item?.seen);
  check("⚠ nothing is published by it", (await db.blogPost.findUniqueOrThrow({ where: { id: rye.id } })).status === "final_approval");
  let told = await notices();
  check("the admin is told, the editor isn't", told.length === 1 && told[0].kind === "published" && told[0].userId === admin.id && told[0].body!.includes("/p/77"), told);
  await watchWebsites(deps);
  check("once, not every few hours", (await notices()).length === 1);

  // It slides off the blog's page, and the site is slow once: it is still there, and no news.
  const journal = pages["/journal"], there = pages["/p/77"];
  pages["/journal"] = html("<p>Newer posts only</p>");
  await watchWebsites(deps);
  check("⚠ a page nothing links to any more is still found where it was", (await listed())[0]?.seen?.url === `${SITE}/p/77`);
  await watchWebsites({ ...deps, fetch: async (url: string) => { if (url.includes("/p/77")) throw new Error("timeout"); return deps.fetch(url); } });
  check("⚠ no answer once isn't gone", (await listed())[0]?.seen?.url === `${SITE}/p/77`);
  await db.notification.updateMany({ where: { workspaceId: ws.id }, data: { createdAt: new Date(Date.now() - 48 * 3_600_000) } });
  await watchWebsites(deps);
  check("…and the next look is no second notice", (await notices()).length === 1, (await notices()).map((x) => x.title));
  delete pages["/p/77"];
  await watchWebsites(deps);
  check("taken down: it isn't said to be there", (await listed())[0]?.seen === null);
  pages["/p/77"] = there; pages["/journal"] = journal;
  await lookNow(ws.id, rye.id, true, deps);
  check("an admin's own find is no notice to them", (await notices()).length === 1);

  await db.blogPost.update({ where: { id: rye.id }, data: { body: text("Rye") + "<p>And one more sentence that nobody has put up yet.</p>" } });
  const edited = await db.blogPost.findUniqueOrThrow({ where: { id: rye.id } });
  check("⚠ after an edit here the old comparison isn't shown", !(await seenFor(ws.id, [edited])).size);
  await db.blogPost.update({ where: { id: rye.id }, data: { gateOverrideHash: bodyHash(edited.body!) } });
  pages["/p/77"] = html(text("Rye"));
  await watchWebsites(deps);
  check("…the next look compares again, without a second notice", (await listed())[0]?.seen?.of === 6 && (await notices()).length === 1);

  // Somebody was sent a link and said where it is: theirs counts, and nobody looks.
  const link = await makeApprovalLink({ workspaceId: ws.id, kind: "article-handoff", targetKey: rye.id, label: "Kira", days: 14, userId: admin.id });
  await db.shareLink.update({ where: { id: link.id }, data: { revokedAt: new Date(), answer: "live", answeredAt: new Date(), answerNote: JSON.stringify({ url: `${SITE}/other`, text: "" }) } });
  const theirs = (await listed())[0];
  check("a person's answer comes before what was found", theirs?.handoff?.live?.url === `${SITE}/other` && theirs.seen === null, theirs);

  // Published: another article never gets that page, and what was kept goes.
  await db.blogPost.update({ where: { id: rye.id }, data: { status: "published", publishedAt: new Date(), publishedUrl: `${SITE}/p/77` } });
  const copy = await finished("How to bake rye bread", "how-to-bake-rye-bread-2", text("Rye"));
  r = await lookOnWebsite(ws.id, copy.id, deps);
  check("⚠ another article's own page is not offered", !r.seen.size, r.lines);
  const kept = JSON.parse((await db.workspaceSetting.findUniqueOrThrow({ where: { workspaceId_key: { workspaceId: ws.id, key: SEEN_KEY } } })).value) as object;
  check("what was found for a published article is dropped", !(rye.id in kept), kept);
  await db.blogPost.delete({ where: { id: copy.id } });

  // Beside the other articles, linked from nowhere.
  pages["/p/spelt"] = html(text("Spelt"));
  const spelt = await finished("Spelt for beginners", "spelt", text("Spelt"));
  r = await lookNow(ws.id, spelt.id, false, deps);
  check("⚠ found by an editor's press: the admins are told", (await notices()).some((x) => x.userId === admin.id && x.title.includes("Spelt")));
  check("an address nobody links to is found beside the others", r.seen.get(spelt.id)?.url === `${SITE}/p/spelt`, r.lines);

  // A sitemap, and a page drawn by scripts.
  pages["/sitemap.xml"] = `<?xml version="1.0"?><urlset><url><loc>${SITE}/x/oat-loaf-guide-for-winter</loc></url></urlset>`;
  pages["/x/oat-loaf-guide-for-winter"] = html(`<div id="root"></div>`);
  const oat = await finished("The oat loaf: a guide for winter", "oat", text("Oat"));
  r = await lookOnWebsite(ws.id, oat.id, { ...deps, drawn: async () => `# Oat\n\n${text("Oat").replace(/<[^>]+>/g, "\n")}` });
  check("a page drawn by scripts is read by the reader that runs them", r.seen.get(oat.id)?.url === `${SITE}/x/oat-loaf-guide-for-winter`, r.lines);
  check("looking for one leaves what was found for another", (await seenFor(ws.id, [await db.blogPost.findUniqueOrThrow({ where: { id: spelt.id } })])).size === 1);

  // A new version of the page.
  const rev = await finished("Barley bread", "barley", text("Barley") + "<p>This sentence is new in the second version of it.</p>", { publishedUrl: `${SITE}/p/barley`, refreshStartedAt: new Date(), publishedAt: new Date(0) });
  pages["/p/barley"] = html(text("Barley"));
  r = await lookOnWebsite(ws.id, rev.id, deps);
  check("⚠ the old version on the page isn't the new one", !r.seen.size && /still has the older text/.test(r.lines.get(rev.id) ?? ""), r.lines);
  pages["/p/barley"] = html(rev.body!);
  r = await lookOnWebsite(ws.id, rev.id, deps);
  check("…and once replaced, it is", r.seen.get(rev.id)?.url === `${SITE}/p/barley`, r.lines);
  told = await notices();
  await watchWebsites(deps);
  check("each article is told about once, also one a person looked for", (await notices()).length === told.length, (await notices()).map((x) => x.title));

  // A website is connected: Publisher puts new articles there itself.
  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: SITE, username: "a", encAppPassword: "x" } });
  asked.length = 0;
  r = await lookOnWebsite(ws.id, spelt.id, deps);
  check("with a website connected there is nothing to look for", !r.lines.size && !asked.length, r.lines);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.user.deleteMany({ where: { id: { in: [admin.id, eddie.id] } } });
}
if (bad) { console.error(`seen-live-db: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`seen-live-db: all ${n} passed`);
process.exit(0);
