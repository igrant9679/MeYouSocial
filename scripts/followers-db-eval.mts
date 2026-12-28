// Follower counts against a real database (2026-12-28): what Zernio is asked, on either version, what is kept, and that a
// read that fails keeps nothing false.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/followers-db-eval.mts   (npm run eval:followers-db)
//
// ⚠ It writes and deletes its own workspaces and the platform's version 2 setting — never point it at production. It
// refuses a URL that isn't localhost. Zernio is a stand-in for fetch: nothing leaves this machine.
import { randomBytes } from "node:crypto";

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.ZERNIO_BASE_URL = "https://zernio.test/api/v1";
process.env.ZERNIO_API_KEY = "sk_" + "e".repeat(64);
process.env.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

const DAY = 86_400_000;
const NOW = new Date();
const today = Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate());
const key = (daysAgo: number) => new Date(today - daysAgo * DAY).toISOString().slice(0, 10);

/** Zernio's own store: account id → day → count. */
const counts = new Map<string, Map<string, number | null>>();
const calls: URL[] = [];
let fail: "" | "403" | "page2" | "no-stats" = "";
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  if (u.hostname !== "zernio.test") throw new Error(`unexpected request to ${u}`);
  calls.push(u);
  const ids = (u.searchParams.get("accountIds") ?? u.searchParams.get("accountId") ?? "").split(",");
  const from = u.searchParams.get("fromDate")!, to = u.searchParams.get("toDate")!;
  if (Date.parse(to) - Date.parse(from) > 365 * DAY) return Response.json({ error: "too long" }, { status: 400 });
  if (fail === "403") return Response.json({ message: "Follower stats tracking requires the Analytics add-on.", error: { code: "insufficient_permissions", message: "Follower stats tracking requires the Analytics add-on." } }, { status: 403 });
  const days = (id: string) => [...(counts.get(id) ?? [])].filter(([d]) => d >= from && d <= to).sort(([a], [b]) => a.localeCompare(b));
  if (u.pathname === "/api/v1/accounts/follower-stats") {
    if (fail === "no-stats") return Response.json({ accounts: [] });
    // An account that was not asked for is in the answer too: it must not be kept as anyone's.
    return Response.json({ accounts: [], stats: { ...Object.fromEntries(ids.map((id) => [id, days(id).filter(([, n]) => n !== null).map(([date, followers]) => ({ date, followers }))])), stranger: [{ date: to, followers: 9 }] }, granularity: "daily" });
  }
  if (u.pathname === "/v2/metrics/accounts") {
    const rows = ids.flatMap((id) => days(id).map(([date, followers]) => ({ date, accountId: id, platform: "x", profileId: "p", username: null, metrics: { followers } })));
    const at = Number(u.searchParams.get("cursor") ?? 0), size = Number(u.searchParams.get("limit"));
    if (at > 0 && fail === "page2") return Response.json({ error: { code: "service_unavailable", message: "Try later" } }, { status: 503 });
    return Response.json({ data: rows.slice(at, at + size), pagination: { nextCursor: at + size < rows.length ? String(at + size) : null, hasMore: at + size < rows.length }, meta: {} });
  }
  return Response.json({ error: "x" }, { status: 404 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setPlatformSetting } = await import("../src/lib/settings");
const { ZERNIO_V2_KEY } = await import("../src/lib/zernio/version");
const { followerSummary, syncAllFollowers, syncFollowers } = await import("../src/lib/social/followers");
const { reportContent } = await import("../src/lib/report-pdf");

let pass = 0, bad = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { bad++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 600)}`}`); }
};
const tag = randomBytes(4).toString("hex");
const fill = (id: string, back: number, start: number, step: number) => counts.set(id, new Map(Array.from({ length: back + 1 }, (_, i) => [key(back - i), start + step * i])));
const had = await db.setting.findUnique({ where: { key: ZERNIO_V2_KEY } });
if (had) { console.log("Refusing: this database already has a version 2 setting."); process.exit(2); }

const ws = await db.workspace.create({ data: { name: "Followers check", zernioProfileId: `p1-${tag}` } });
const two = await db.workspace.create({ data: { name: "On version 2", zernioProfileId: `p2-${tag}` } });
const gone = await db.workspace.create({ data: { name: "Deleted", zernioProfileId: `p3-${tag}`, deletedAt: new Date() } });
const mk = (workspaceId: string, accountId: string, platform: string, status = "connected") => db.zernioAccount.create({ data: { workspaceId, accountId: `${accountId}-${tag}`, platform, username: accountId, status } });
const id = (s: string) => `${s}-${tag}`;
const kept = (accountId: string) => db.followerReading.count({ where: { accountId } });
const span = (u: URL) => Math.round((Date.parse(u.searchParams.get("toDate")!) - Date.parse(u.searchParams.get("fromDate")!)) / DAY);
try {
  const li = await mk(ws.id, "li", "linkedin"), th = await mk(ws.id, "th", "threads");
  const off = await mk(ws.id, "off", "facebook", "disconnected"), ga = await mk(ws.id, "ga", "google-analytics");
  fill(id("li"), 500, 1000, 1); fill(id("off"), 40, 70, 0);

  // ── Version 1 ──
  const first = await syncFollowers(ws.id);
  check("the first read goes a year back, no further", calls.length === 1 && span(calls[0]) === 364 && calls[0].pathname.startsWith("/api/v1/"), calls.map(String));
  check("only connected accounts on a network are asked about", calls[0].searchParams.get("accountIds")!.split(",").sort().join() === [id("li"), id("th")].sort().join(), calls[0].searchParams.get("accountIds"));
  check("a year of days is kept", (await kept(li.id)) === 365 && first.ok && first.accounts === 1 && first.days === 365, { first, n: await kept(li.id) });
  check("a network with no count keeps nothing, and was asked", (await kept(th.id)) === 0 && !!(await db.zernioAccount.findUnique({ where: { id: th.id } }))?.followersReadAt);
  check("nothing is kept for the disconnected one or the website's", (await kept(off.id)) + (await kept(ga.id)) === 0);
  const again = await syncFollowers(ws.id);
  check("asked again the same day: nothing is asked of Zernio", calls.length === 1 && again.ok && again.message === "", again);
  counts.get(id("li"))!.set(key(2), 5_000); // corrected late
  counts.get(id("li"))!.delete(key(5));     // gone from Zernio, still ours
  const forced = await syncFollowers(ws.id, { force: true });
  check("a person's press asks at once, a month back", calls.length === 2 && span(calls[1]) === 30, span(calls.at(-1)!));
  check("a corrected day is corrected, not doubled, and no day is lost", (await kept(li.id)) === 365 && forced.ok && (await db.followerReading.findFirst({ where: { accountId: li.id, day: new Date(today - 2 * DAY) } }))?.followers === 5_000);
  await db.zernioAccount.update({ where: { id: li.id }, data: { followersReadAt: new Date(Date.now() - 60 * DAY) } });
  await mk(ws.id, "tk", "tiktok");
  fill(id("tk"), 9, 300, 2);
  await syncFollowers(ws.id);
  check("after two months off the gap is read, and a new account a year back", calls.slice(2).map(span).sort((a, b) => a - b).join() === "64,364", calls.slice(2).map(span));

  // ── A read that fails ──
  const before = await kept(li.id);
  for (const how of ["403", "no-stats"] as const) {
    fail = how;
    const r = await syncFollowers(ws.id, { force: true });
    check(`${how}: said, and nothing kept is touched`, !r.ok && /couldn't be read/.test(r.message) && (await kept(li.id)) === before, r);
  }
  check("the reason Zernio gave is in it", await (async () => { fail = "403"; return (await syncFollowers(ws.id, { force: true })).message.includes("Analytics add-on"); })());
  fail = "";

  // ── What a period says ──
  const s = await followerSummary(ws.id, { since: new Date(NOW.getTime() - 28 * DAY) }, NOW);
  const row = (p: string) => s.accounts.find((a) => a.provider === p)!;
  check("LinkedIn: 28 days of one a day", row("linkedin").growth === 28 && row("linkedin").whole, row("linkedin"));
  check("TikTok: only since its first count", row("tiktok").growth === 18 && !row("tiktok").whole, row("tiktok"));
  check("Threads: no count, and why", row("threads").value === null && row("threads").reason === "No count from the network yet", row("threads"));
  check("the disconnected account and the website's are not listed", s.accounts.length === 3, s.accounts.map((a) => a.provider));
  check("together", s.total.value === row("linkedin").value! + row("tiktok").value! && s.total.growth === 46 && s.total.uncounted === 1, s.total);

  // ── The report a client reads ──
  const asked = calls.length;
  const text = (await reportContent(ws.id, ws.name, "social", { weeks: 4 }))!.sections.flatMap((x) => [x.title, ...x.lines.map((l) => l.text)]);
  check("the report has the counts", text.includes("Followers — change over the last 4 weeks") && text.some((l) => /^LinkedIn \(li\): 1,500 followers, up 28 \(1\.9%\)$/.test(l)) && text.includes("Threads (th): not measured"), text);
  check("a client opening it asks Zernio nothing", calls.length === asked);
  check("another workspace's report has none of it", !JSON.stringify(await reportContent(two.id, two.name, "social")).includes("LinkedIn"));

  // ── Version 2, for the workspace whose switch is on ──
  await setPlatformSetting(ZERNIO_V2_KEY, JSON.stringify({ reads: [two.id] }));
  const many = await Promise.all(Array.from({ length: 6 }, (_, i) => mk(two.id, `m${i}`, "bluesky")));
  many.forEach((_, i) => fill(id(`m${i}`), 400, 10 * (i + 1), 1));
  counts.get(id("m0"))!.set(key(1), null); // nobody counted that day
  fail = "page2";
  const half = await syncFollowers(two.id);
  check("a year that couldn't be read whole is not kept in part", !half.ok && (await db.followerReading.count({ where: { account: { workspaceId: two.id } } })) === 0, half);
  check("…and will be asked for again, a year back", (await db.zernioAccount.count({ where: { workspaceId: two.id, followersReadAt: null } })) === 6);
  fail = "";
  calls.length = 0;
  const all = await syncAllFollowers();
  check("the sweep reads it on version 2, five accounts at a time, to the end", all.workspaces >= 1 && calls.length > 0 && calls.every((u) => u.pathname === "/v2/metrics/accounts" && u.searchParams.get("accountId")!.split(",").length <= 5), calls.length);
  check("every day of every account, less the one nobody counted", (await kept(many[0].id)) === 364 && (await kept(many[5].id)) === 365, [await kept(many[0].id), await kept(many[5].id)]);
  check("the sweep leaves a deleted workspace alone", (await db.zernioAccount.count({ where: { workspaceId: gone.id } })) === 0);
  await db.zernioAccount.delete({ where: { id: many[0].id } });
  check("removing an account takes its counts with it", (await kept(many[0].id)) === 0 && (await kept(many[1].id)) === 365);
} catch (e) {
  bad++; console.log("✗ it stopped:", e);
} finally {
  await db.setting.deleteMany({ where: { key: ZERNIO_V2_KEY } });
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, two.id, gone.id] } } });
}
console.log(`${pass} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
