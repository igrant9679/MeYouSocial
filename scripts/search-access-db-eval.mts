/** Search Console refused, offered and let in, against a THROWAWAY database: `DATABASE_URL=… npm run eval:search-access-db`. Google is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
process.env.TOKEN_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");

let listed: Array<{ siteUrl: string; permissionLevel: string }> = [];
const read: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const u = decodeURIComponent(String(input instanceof Request ? input.url : input));
  if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "t", expires_in: 3600 });
  if (u.endsWith("/webmasters/v3/sites")) return Response.json({ siteEntry: listed });
  const site = /\/sites\/(.+)\/searchAnalytics\/query$/.exec(u)?.[1];
  if (u.includes(":runReport")) return Response.json({ rows: [] });
  if (!site) return new Response("not in this test", { status: 503 });
  read.push(site);
  if (!listed.some((p) => p.siteUrl === site && p.permissionLevel !== "siteUnverifiedUser")) return Response.json({ error: { message: `User does not have sufficient permission for site '${site}'.` } }, { status: 403 });
  return Response.json({ rows: [] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { encryptSecret } = await import("../src/lib/blog-crypto");
const { setWorkspaceSetting, getSetting } = await import("../src/lib/settings");
const { GSC_HISTORY_KEY, BACKFILL_SETTING, readSyncStatus, runAnalyticsBackfill, searchAccess, sourceChanged, syncWorkspaceAnalytics } = await import("../src/lib/analytics/sync");
const { gscSiteWarning } = await import("../src/lib/analytics/site-check");
const { gscVerify, otherProperty } = await import("../src/lib/analytics/gsc");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Access ${Date.now()}` } });
const pulls = () => db.job.count({ where: { name: "analytics.backfill", workspaceId: ws.id } });
const settled = async () => { for (let i = 0; i < 100 && await db.job.count({ where: { name: "analytics.backfill", workspaceId: ws.id, state: { in: ["queued", "running"] } } }); i++) await new Promise((r) => setTimeout(r, 200)); };
try {
  for (const [k, v] of [["youtube_oauth:client_id", "id"], ["youtube_oauth:client_secret", "secret"], ["ganalytics_oauth:refresh_token", JSON.stringify(encryptSecret("r"))], ["ganalytics_oauth:account", "ana@bakery.example"], ["gsc:site_url", "https://www.bakery.example"]]) await setWorkspaceSetting(ws.id, k, v);
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Rye", status: "published", publishedUrl: "https://www.bakery.example/rye" } });
  // GA4's history ran while Google refused the searches.
  await setWorkspaceSetting(ws.id, BACKFILL_SETTING, new Date().toISOString());

  check("set up but never read says so", (await searchAccess(ws.id)) === "waiting");
  await syncWorkspaceAnalytics(ws.id);
  check("a refusal is known as one, with nothing to offer", (await searchAccess(ws.id)) === "refused" && !(await readSyncStatus(ws.id)).gsc?.offer);

  listed = [{ siteUrl: "https://www.bakery.example/", permissionLevel: "siteUnverifiedUser" }];
  check("⚠ a site the account was never confirmed on isn't called connected", !(await gscVerify(ws.id)).ok);

  listed.push({ siteUrl: "sc-domain:bakery.example", permissionLevel: "siteRestrictedUser" });
  await syncWorkspaceAnalytics(ws.id);
  const st = (await readSyncStatus(ws.id)).gsc;
  check("the same website under another name is offered", st?.offer === "sc-domain:bakery.example" && st.failures === 2, st);
  check("⚠ and never taken by itself", (await getSetting("gsc:site_url", ws.id)) === "https://www.bakery.example" && !read.includes("sc-domain:bakery.example"));
  check("Save & verify names it too", (await gscVerify(ws.id)).message.includes("sc-domain:bakery.example"));
  check("nothing was pulled while refused", (await pulls()) === 0);

  await setWorkspaceSetting(ws.id, "gsc:site_url", "sc-domain:bakery.example");
  const out = await syncWorkspaceAnalytics(ws.id);
  check("let in: it is read, and the offer is gone", out.gscOk === true && (await searchAccess(ws.id)) === "ok" && !(await readSyncStatus(ws.id)).gsc?.offer && (await otherProperty(ws.id)) === null);
  check("⚠ and the history is pulled, though GA4's was before", (await pulls()) === 1);
  await settled();
  check("the pull is marked as one that read the searches", !!(await getSetting(GSC_HISTORY_KEY, ws.id)));
  await syncWorkspaceAnalytics(ws.id);
  check("the next sync pulls nothing more", (await pulls()) === 1);

  listed = [];
  await setWorkspaceSetting(ws.id, GSC_HISTORY_KEY, "");
  await runAnalyticsBackfill(ws.id);
  check("⚠ a pull in which Google refused isn't marked", !(await getSetting(GSC_HISTORY_KEY, ws.id)));

  // The history knows whose it is.
  listed = [{ siteUrl: "sc-domain:bakery.example", permissionLevel: "siteFullUser" }, { siteUrl: "http://bakery.example/", permissionLevel: "siteOwner" }, { siteUrl: "https://new.example/", permissionLevel: "siteOwner" }];
  const post = await db.blogPost.findFirstOrThrow({ where: { workspaceId: ws.id } });
  const far = new Date(new Date().toISOString().slice(0, 10)); far.setUTCDate(far.getUTCDate() - 200);
  const old = () => db.blogSnapshot.count({ where: { postId: post.id, capturedAt: far } });
  await setWorkspaceSetting(ws.id, "analytics:history_of", "");
  await setWorkspaceSetting(ws.id, "ga4:property_id", "1000001");
  await runAnalyticsBackfill(ws.id);
  await db.blogSnapshot.create({ data: { postId: post.id, capturedAt: far, sessions: 7, clicks: 3, source: "sync" } });
  let had = await pulls();
  await syncWorkspaceAnalytics(ws.id);
  check("the same site and property: nothing is pulled again", (await pulls()) === had && (await old()) === 1);

  await sourceChanged(ws.id, { ga4: "1000001" }, ["ga4"]);
  await setWorkspaceSetting(ws.id, "ga4:property_id", "1000002");
  check("⚠ what Google said of the old property is forgotten, and Search Console's stays", !(await readSyncStatus(ws.id)).ga4 && !!(await readSyncStatus(ws.id)).gsc);
  await syncWorkspaceAnalytics(ws.id);
  check("another property: the history is pulled anew", (await pulls()) === had + 1);
  await settled();
  check("⚠ and the old property's visits are gone from it", (await old()) === 0);
  had = await pulls();
  await syncWorkspaceAnalytics(ws.id);
  check("once", (await pulls()) === had);

  await sourceChanged(ws.id, { gsc: "sc-domain:bakery.example" }, ["gsc"]);
  await setWorkspaceSetting(ws.id, "gsc:site_url", "https://new.example/");
  await syncWorkspaceAnalytics(ws.id);
  check("another site: pulled anew too", (await pulls()) === had + 1);
  await settled();

  await setWorkspaceSetting(ws.id, "analytics:history_of", JSON.stringify({ gsc: "unfinished", ga4: "1000002" }));
  await syncWorkspaceAnalytics(ws.id);
  check("⚠ a pull that was cut short is begun again", (await pulls()) === had + 2);
  await settled();

  // The account owns the old address only.
  listed = [{ siteUrl: "http://bakery.example/", permissionLevel: "siteOwner" }];
  await setWorkspaceSetting(ws.id, "gsc:site_url", "https://bakery.example/");
  await syncWorkspaceAnalytics(ws.id);
  const now = (await readSyncStatus(ws.id)).gsc;
  check("an owner of the http:// address is told, and it isn't offered", now?.old === "http://bakery.example/" && !now.offer, now);
  const said = await gscVerify(ws.id);
  check("⚠ Save & verify doesn't send anybody to the http:// address", !said.ok && !/Copy the identifier/.test(said.message) && /next to nothing/.test(said.message), said.message);
  check("⚠ an http:// site is questioned where the articles are on https", !!(await gscSiteWarning(ws.id, "http://www.bakery.example/"))?.includes("https://www.bakery.example/") && (await gscSiteWarning(ws.id, "https://www.bakery.example/")) === null);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
}
console.log(bad ? `search-access-db: ${bad} of ${n} FAILED` : `search-access-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
