/** Statements with no source in stored articles, against a THROWAWAY database: `DATABASE_URL=… npm run eval:unsourced-db`. No AI and no web: any call out fails the run. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
let out = 0;
globalThis.fetch = (async () => { out++; return new Response("not in this test", { status: 503 }); }) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { backedTitle, settleUnsourced, unsourcedArticles } = await import("../src/lib/unsourced");
const { syncMarkerRows } = await import("../src/lib/citation-rows");
const { linkMarkerForClaim, linkVerifiedMarkers, removeMarkerForClaim } = await import("../src/lib/blog-autoreview");
const { getInboxLists } = await import("../src/lib/inbox");
const { writeAudit } = await import("../src/lib/governance");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Unsourced ${Date.now()}` } });
const user = await db.user.create({ data: { email: `unsourced-${Date.now()}@example.com`, name: "Ed" } });
try {
  await setWorkspaceSetting(ws.id, "social:frame_website", "www.acme.example");
  invalidateSettingsCache();
  await db.orgProfile.create({ data: { workspaceId: ws.id, description: "Acme makes grants software." } });
  const body = "<p>Viewers retain 95% of a message in a video.</p><p>About 40% of schools lose a renewal each year.</p><p>We serve 45,000 members.</p><p>Say you award $500 to each student.</p>";
  const make = (status: string, title: string, o: object = {}) => db.blogPost.create({ data: { workspaceId: ws.id, title, status, body, ...o } });
  const live = await make("published", "Live");
  const last = await make("final_approval", "Final");
  await make("drafting", "Being written");
  const before = live.updatedAt.getTime();

  let list = await unsourcedArticles(ws.id);
  check("the one nearest to going out is first; one being written isn't listed", list.map((p) => p.title).join() === "Final,Live", list.map((p) => p.title));
  check("each figure nobody backs, and not the example", list[0].claims.length === 3, list[0].claims);
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: "45,000 members use our software" } });
  await db.blogFinding.create({ data: { workspaceId: ws.id, postId: live.id, source: "eeat", kind: "knowledge", title: "Q", fingerprint: "q", status: "applied", answers: JSON.stringify(["Our 2025 count: about 40% of schools lose a renewal each year."]) } });
  list = await unsourcedArticles(ws.id);
  check("a figure put on Brand leaves every list; an answer backs its own article only", list.map((p) => p.claims.length).join() === "2,1" && list[1].claims[0].includes("95%"), list);

  check("⚠ only what is on the list can be settled", (await settleUnsourced(ws.id, last.id, ["Something else entirely, 12% of it."], true, user.id)) === 0 && !(await db.blogCitation.count({ where: { postId: last.id } })));
  const other = await db.workspace.create({ data: { name: "Other" } });
  check("⚠ nor another workspace's article", (await settleUnsourced(other.id, last.id, list[0].claims, true, user.id)) === 0);
  await db.workspace.delete({ where: { id: other.id } });

  const [video, schools] = list[0].claims;
  check("one is asked for: a claim of its own, and gone from the list", (await settleUnsourced(ws.id, last.id, [schools], true, user.id)) === 1 && (await db.blogCitation.findMany({ where: { postId: last.id } })).map((c) => c.claim).join() === schools && (await unsourcedArticles(ws.id, last.id))[0].claims.join() === video);
  check("pressed twice, it is there once", (await settleUnsourced(ws.id, last.id, [schools], true, user.id)) === 0 && (await db.blogCitation.count({ where: { postId: last.id } })) === 1);
  const inbox = await getInboxLists(ws.id, { admin: true, userId: user.id });
  check("⚠ a claim listed on an article at final approval reaches the Inbox, where it can be sourced", inbox.citations.some((c) => c.claim === schools), inbox.citations);
  check("the other is fine: not listed again, and no claim is made", (await settleUnsourced(ws.id, last.id, [video], false, user.id)) === 1 && !(await unsourcedArticles(ws.id, last.id)).length && (await db.blogCitation.count({ where: { postId: last.id } })) === 1);

  // A headline that states what the text doesn't.
  const head = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Why 60% of Forms Come Late", metaTitle: "Forms on time", status: "draft_review", body: "<p>Plan early.</p>" } });
  const [h] = await unsourcedArticles(ws.id, head.id);
  check("a headline's figure is listed, and says where it stands", h?.fields.length === 1 && h.fields[0].where === "title" && h.claims[0] === head.title, h);
  check("⚠ and vouches for no post about the article", (await backedTitle(ws.id, head)) === "" && (await backedTitle(ws.id, { ...head, title: head.title })) === "");
  check("asked for: a claim, still no proof", (await settleUnsourced(ws.id, head.id, [head.title], true, user.id)) === 1 && !(await unsourcedArticles(ws.id, head.id)).length && (await backedTitle(ws.id, head)) === "");
  await db.blogCitation.updateMany({ where: { postId: head.id }, data: { verified: true, sourceUrl: "https://nces.example/r" } });
  check("verified: posts may quote it", (await backedTitle(ws.id, head)) === head.title);
  await db.blogPost.delete({ where: { id: head.id } });

  // A claim with no marker beside another claim's marker: neither may end up with the other's.
  const marked = "<p>About 40% of schools lose a renewal.</p><p>The federal rate is 15%. [NEEDS SOURCE]</p>";
  const both = await make("draft_review", "Both", { body: marked });
  await syncMarkerRows(both.id);
  const text = async () => (await db.blogPost.findUniqueOrThrow({ where: { id: both.id } })).body!;
  await settleUnsourced(ws.id, both.id, (await unsourcedArticles(ws.id, both.id))[0].claims, true, user.id);
  await removeMarkerForClaim(both.id, "About 40% of schools lose a renewal.");
  check("⚠ dropping a claim with no marker leaves another claim's marker alone", (await text()) === marked, await text());
  await removeMarkerForClaim(both.id, "A sentence that was taken out, 12% of it.");
  check("⚠ so does one whose sentence is gone", (await text()) === marked, await text());
  check("⚠ its source goes after its own sentence, never to the marker that is left", (await linkMarkerForClaim(both.id, "About 40% of schools lose a renewal.", "https://nces.example/r")) && (await text()) === marked.replace("renewal.<", 'renewal. <a href="https://nces.example/r">(source)</a><'), await text());
  check("a claim with a marker still gets the link in its place", (await linkMarkerForClaim(both.id, "The federal rate is 15%.", "https://irs.example/r")) && !(await text()).includes("NEEDS SOURCE") && (await text()).includes('15%. <a href="https://irs.example/r">(source)</a>'), await text());
  await db.blogCitation.updateMany({ where: { postId: both.id }, data: { verified: true, sourceUrl: "https://nces.example/r" } });
  const settledText = await text();
  await linkVerifiedMarkers(both.id);
  check("the repair of old markers adds no links of its own", (await text()) === settledText);

  await writeAudit({ workspaceId: ws.id, actorId: user.id, action: "blog.citation_dropped", entityType: "blog_post", entityId: live.id, meta: { claim: video, fineClaims: [video.slice(-240)] } });
  check("⚠ a claim somebody dropped doesn't come back", !(await unsourcedArticles(ws.id, live.id)).length);
  const same = await db.blogPost.findUniqueOrThrow({ where: { id: live.id } });
  check("⚠ the articles are only read", same.body === body && same.updatedAt.getTime() === before && (await db.blogPostVersion.count({ where: { postId: live.id } })) === 0);
  check("nothing left this machine", out === 0, out);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `unsourced-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
