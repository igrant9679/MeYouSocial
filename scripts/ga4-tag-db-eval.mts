/** The website's tag against the connected GA4 property, on a THROWAWAY database: `DATABASE_URL=… npm run eval:ga4-tag-db`. Google and the website are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
process.env.TOKEN_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");

const OLD = "G-AAAAAAAAA1", LIVE = "G-BBBBBBBBB2";
let canSee = true, refuses = false, home = `<script>gtm('GTM-BAKERY1')</script>`, container = `"${LIVE}"`, siteReads = 0, lists = 0;
const answer = (u: string): Response => {
  if (u === "https://bakery.example/") { siteReads++; return new Response(home, { headers: { "content-type": "text/html" } }); }
  if (u.startsWith("https://www.googletagmanager.com/")) return container ? new Response(u.includes("gtm.js") ? container : "", { headers: { "content-type": "application/javascript" } }) : new Response("no", { status: 500 });
  if (u.includes("oauth2.googleapis.com")) return Response.json({ access_token: "t", expires_in: 3600 });
  if (u.includes("/accountSummaries")) { lists++; return Response.json({ accountSummaries: [{ propertySummaries: [{ property: "properties/1000001", displayName: "Old site" }, { property: "properties/1000003", displayName: "An app" }, ...(canSee ? [{ property: "properties/1000002", displayName: "Bakery site" }] : [])] }] }); }
  const streams = /properties\/(\d+)\/dataStreams/.exec(u)?.[1];
  if (streams === "1000003" && refuses) return new Response("busy", { status: 503 });
  if (streams) return Response.json({ dataStreams: streams === "1000003" ? [{ type: "ANDROID_APP_DATA_STREAM" }] : [{ type: "WEB_DATA_STREAM", displayName: "Web", webStreamData: { defaultUri: "https://www.bakery.example", measurementId: streams === "1000002" ? LIVE : OLD } }] });
  if (u.includes(":runReport")) return Response.json({ rows: [{ metricValues: [{ value: u.includes("1000002") ? "4210" : "1" }] }] });
  return new Response("not in this test", { status: 503 });
};
globalThis.fetch = (async (input: RequestInfo | URL) => answer(String(input instanceof Request ? input.url : input))) as typeof fetch;

const { db } = await import("../src/lib/db");
const { encryptSecret } = await import("../src/lib/blog-crypto");
const { setWorkspaceSetting } = await import("../src/lib/settings");
const { keyEventsReason } = await import("../src/lib/key-events");
const { wrongVisitsHere, connectedSiteHost, readGa4SiteCheck, readSiteTags, refreshGa4SiteCheck } = await import("../src/lib/analytics/ga4-site");
const { ga4SiteVerdict } = await import("../src/lib/get-found");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const deps = { fetch: (async (u: string) => answer(u)) as never, vet: async () => {} };
const ws = await db.workspace.create({ data: { name: `Tags ${Date.now()}` } });
const verdict = async () => ga4SiteVerdict(await readGa4SiteCheck(ws.id), await connectedSiteHost(ws.id));
try {
  check("a tag inside a container is found", (await readSiteTags("bakery.example", deps))?.join() === LIVE);
  container = "";
  check("⚠ a container that can't be read leaves it unknown, not 'none'", (await readSiteTags("bakery.example", deps)) === null);
  container = `"${LIVE}"`; home = "<p>Bread</p>";
  check("a page without a tag says none", (await readSiteTags("bakery.example", deps))?.length === 0);
  home = `<script>gtm('GTM-BAKERY1')</script>`;

  for (const [k, v] of [["youtube_oauth:client_id", "id"], ["youtube_oauth:client_secret", "secret"], ["ganalytics_oauth:refresh_token", JSON.stringify(encryptSecret("r"))], ["ganalytics_oauth:account", "ana@bakery.example"], ["ga4:property_id", "1000001"]]) await setWorkspaceSetting(ws.id, k, v);
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Rye", status: "published", publishedUrl: "https://bakery.example/rye" } });
  // The made-up host has no address, so the vetted reader refuses it: what the day's read found is put in as kept.
  const kept = async (over: object) => { await refreshGa4SiteCheck(ws.id, true); const c = (await readGa4SiteCheck(ws.id))!; await setWorkspaceSetting(ws.id, "ga4:site_check", JSON.stringify({ ...c, siteTags: [LIVE], tagsAt: new Date().toISOString(), tagsOf: "bakery.example", ...over })); return refreshGa4SiteCheck(ws.id); };
  await refreshGa4SiteCheck(ws.id, true);
  check("⚠ a website that couldn't be read accuses nobody", (await verdict()).kind === "quiet");

  const c = await kept({ offer: undefined });
  check("the property the website sends to is found and offered, with its visits", c?.offer?.id === "1000002" && c.offer.sessions28 === 4210 && c.offer.name === "Bakery site", c?.offer);
  check("the verdict names both tags", await verdict().then((v) => v.kind === "other-tag" && v.sends[0] === LIVE && v.measures[0] === OLD));
  check("⚠ and nothing was changed by itself", (await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId: ws.id, key: "ga4:property_id" } } }))?.value === "1000001");
  const why = await wrongVisitsHere(ws.id);
  check("the pages with visits are told why they aren't the website's", !!why && why.includes("another GA4 property"), why);
  check("a dash gives that reason, not the property's own set-up", keyEventsReason({ ga4: true, setup: { at: "", names: [], error: null }, measured: false, wrong: why }).startsWith("bakery.example sends its visits"));
  const before = [siteReads, lists].join();
  await refreshGa4SiteCheck(ws.id);
  check("the next sync asks neither the website nor for the list again", [siteReads, lists].join() === before);

  await kept({});
  await refreshGa4SiteCheck(ws.id, true);
  check("⚠ a website that is down for a moment doesn't clear the warning", (await verdict()).kind === "other-tag");
  await kept({ tagsAt: new Date(Date.now() - 8 * 86_400_000).toISOString() });
  check("⚠ but after a week unread it is not known any more", (await verdict()).kind === "quiet", await verdict());

  canSee = false;
  const none = await kept({ offer: undefined });
  refuses = true;
  const half = await kept({ offer: undefined });
  check("⚠ a look that missed one never says the account can't see it", half?.offer === undefined && (await verdict()).kind === "other-tag", half?.offer);
  refuses = false;
  check("and the next sync looks again", (await refreshGa4SiteCheck(ws.id))?.offer === null);
  check("one the account can't see isn't offered", none?.offer === null && (await verdict()).kind === "other-tag", none?.offer);

  canSee = true;
  check("⚠ let in since: the next sync offers it", (await refreshGa4SiteCheck(ws.id))?.offer?.id === "1000002");

  await setWorkspaceSetting(ws.id, "ga4:property_id", "1000002");
  check("⚠ a check of the old property says nothing about the new one", (await wrongVisitsHere(ws.id)) === null);
  const right = await refreshGa4SiteCheck(ws.id);
  check("with the right property it is fine, and the offer is gone", (await verdict()).kind === "ok" && right?.offer === undefined && (await wrongVisitsHere(ws.id)) === null, await verdict());
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
}
console.log(bad ? `ga4-tag-db: ${bad} of ${n} FAILED` : `ga4-tag-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
