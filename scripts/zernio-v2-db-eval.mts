// Version 2 of Zernio's API against a real database (2026-12-26): a send never reaches anyone twice — whatever Zernio
// answers, or doesn't — its notices count once while both versions deliver, and the switches leave everything else alone.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/zernio-v2-db-eval.mts   (npm run eval:zernio-v2-db)
//
// ⚠ It writes and deletes its own workspaces and the platform's version 2 settings — never point it at production. It
// refuses a URL that isn't localhost. Zernio is a stand-in for fetch: nothing leaves this machine.

import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.ZERNIO_BASE_URL = "https://zernio.test/api/v1";
process.env.ZERNIO_API_KEY = "sk_" + "e".repeat(64);
process.env.AUTOPILOT = "off";
process.env.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

// ── The stand-in ────────────────────────────────────────────────────────────
type Rec = Record<string, unknown>;
type ZLeg = { id: string; platform: string; accountId: string; status: string; platformPostUrl: string | null; publishedAt: string | null; error: Rec | null };
type ZPost = { id: string; status: string; content: string; externalId: string | null; createdAt: string; platforms: ZLeg[] };
const posts = new Map<string, ZPost>();
const keys = new Map<string, { body: string; status: number; answer: Rec }>();
const calls: { method: string; path: string; body: Rec | null; key: string | null }[] = [];
const webhooks: Rec[] = [];
let n = 0;
/** What happens to the next POST /posts, in turn: `lost` makes the post and never answers. */
type Act = "ok" | "lost" | "silent" | "500" | "502-stored" | "400" | "409";
let acts: Act[] = [];
let settleAs: (l: ZLeg) => string = () => "published";
let readsToSettle = 1;                     // how many GETs before the legs settle
let lookup: "ok" | "down" = "ok";
let duplicate: { postId: string; accountId: string } | null = null;
const POST_KEYS = new Set(["content", "platforms", "mediaItems", "publishNow", "externalId"]);
const reads = new Map<string, number>();
const never = (signal?: AbortSignal | null) => new Promise<Response>((_, no) => signal?.addEventListener("abort", () => no(signal.reason)));
const err = (status: number, code: string, message: string, details?: Rec) => Response.json({ error: { code, message, details: details ?? null } }, { status });
let accounts: Rec[] = [], comments: Rec[] = [];
const page = (rows: Rec[], q: URLSearchParams) => {
  // Short pages, with an empty one in the middle, as version 2 may answer.
  const from = Number(q.get("cursor") ?? 0), take = from === 1 ? 0 : 1;
  const at = from === 0 ? 0 : from - 1;
  const data = rows.slice(at, at + take), next = from + 1, more = at + take < rows.length;
  return Response.json({ data, pagination: { nextCursor: more ? String(next) : null, hasMore: more }, meta: { failedAccounts: [] } });
};
/** Zernio publishing on its own: the legs settle once the post has been read often enough. */
const advance = (p: ZPost): ZLeg[] => {
  const seen = (reads.get(p.id) ?? 0) + 1;
  reads.set(p.id, seen);
  if (seen >= readsToSettle) for (const l of p.platforms) if (l.status === "pending") {
    l.status = settleAs(l);
    if (l.status === "published") { l.platformPostUrl = `https://net.test/${l.id}`; l.publishedAt = new Date().toISOString(); }
    if (l.status === "failed") l.error = { message: "The network refused it" };
  }
  return p.platforms;
};
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  const method = init?.method ?? "GET";
  if (u.hostname === "upload.test") return new Response("", { status: 200 });
  if (u.hostname !== "zernio.test") throw new Error(`unexpected request to ${u}`);
  const head = new Headers(init?.headers);
  const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Rec) : null;
  const path = u.pathname;
  calls.push({ method, path: path + u.search, body, key: head.get("Idempotency-Key") });
  if (path.startsWith("/api/v1/")) {
    if (method === "POST" && path === "/api/v1/posts") {
      const p = (body!.platforms as Rec[]).map((x) => ({ platform: x.platform, accountId: x.accountId, status: "published" }));
      return Response.json({ post: { _id: `one-${++n}`, status: "published", platforms: p } }, { status: 201 });
    }
    if (path === "/api/v1/accounts") return Response.json({ accounts: accounts.map((a) => ({ ...a, _id: a.id })) });
    if (path === "/api/v1/accounts/follower-stats") return Response.json({ stats: { ac1: [{ date: "2026-12-01", followers: 50 }] } });
    if (path === "/api/v1/analytics") return Response.json({ posts: [] });
    const v1One = /^\/api\/v1\/posts\/([^/]+)$/.exec(path);
    if (v1One && method === "GET") {
      const p = posts.get(v1One[1]);
      if (!p) return err(404, "x", "no such post");
      return Response.json({ post: { _id: p.id, status: p.status, platforms: advance(p).map((l) => ({ ...l, errorMessage: l.error ? l.error.message : undefined })) } });
    }
    if (path === "/api/v1/posts") return Response.json({ posts: [...posts.values()].map((p) => ({ ...p, _id: p.id })) });
    return err(404, "x", `v1 ${method} ${path}`);
  }
  const r = path.replace("/v2", "");
  if (method === "POST" && r === "/posts") {
    const act = acts.shift() ?? "ok";
    const key = head.get("Idempotency-Key");
    if (!key) return err(400, "missing_required_field", "Idempotency-Key is required");
    for (const k of Object.keys(body!)) if (!POST_KEYS.has(k)) return err(400, "unknown_field", `Unknown field ${k}`);
    if (act === "silent") return never(init?.signal);
    const was = keys.get(key);
    if (was) {
      if (was.body !== JSON.stringify(body)) return err(422, "idempotency_key_reused", "The key was used with another body");
      return Response.json(was.answer, { status: was.status, headers: { "Idempotent-Replayed": "true" } });
    }
    if (act === "400") return err(400, "invalid_field_value", "The caption is too long");
    if (act === "500") return err(500, "internal_error", "Something broke");
    if (act === "502-stored") {
      const answer = { error: { code: "platform_api_error", message: "The network is down" } };
      keys.set(key, { body: JSON.stringify(body), status: 502, answer });
      return Response.json(answer, { status: 502 });
    }
    if (act === "409") return err(409, "duplicate_content", "Already posted in the last 24 hours", { existingPostId: duplicate!.postId, accountId: duplicate!.accountId });
    const id = `z${++n}`;
    const post: ZPost = {
      id, status: "publishing", content: String(body!.content), externalId: String(body!.externalId), createdAt: new Date().toISOString(),
      platforms: (body!.platforms as Rec[]).map((p, i) => ({ id: `${id}-${i}`, platform: String(p.platform), accountId: String(p.accountId), status: "pending", platformPostUrl: null, publishedAt: null, error: null })),
    };
    posts.set(id, post);
    keys.set(key, { body: JSON.stringify(body), status: 202, answer: structuredClone(post) as unknown as Rec });
    if (act === "lost") return never(init?.signal);
    return Response.json(post, { status: 202 });
  }
  if (r === "/posts") {
    if (lookup === "down") return err(503, "service_unavailable", "Try later");
    const x = u.searchParams.get("externalId");
    return page([...posts.values()].reverse().filter((p) => !x || p.externalId === x) as unknown as Rec[], u.searchParams);
  }
  const one = /^\/posts\/([^/]+)$/.exec(r);
  if (one) {
    const p = posts.get(one[1]);
    if (!p) return err(404, "post_not_found", "No such post");
    advance(p);
    return Response.json(p);
  }
  if (r === "/media/uploads") return Response.json({ uploadUrl: "https://upload.test/1", url: `https://cdn.test/${++n}.png` });
  if (r === "/accounts") return page(accounts, u.searchParams);
  if (r === "/metrics/posts") return page([], u.searchParams);
  if (r === "/metrics/accounts") return page([{ date: "2026-12-01", accountId: "ac1", metrics: { followers: 50 } }, { date: "2026-12-01", accountId: "ac2", metrics: { followers: null } }], u.searchParams);
  if (r === "/comments" && method === "GET") return page(comments, u.searchParams);
  if (r === "/webhooks" && method === "GET") return page(webhooks, u.searchParams);
  if (r === "/webhooks") { const w = { ...body!, id: `wh${++n}`, payloadVersion: 2 }; webhooks.push(w); return Response.json(w, { status: 201 }); }
  const wh = /^\/webhooks\/([^/]+)(\/credentials|\/tests)?$/.exec(r);
  if (wh) {
    const w = webhooks.find((x) => x.id === wh[1])!;
    if (wh[2] === "/credentials") return Response.json({ secret: w.secret ?? null, customHeaders: {} });
    if (wh[2] === "/tests") {
      const res = await deliver({ id: `t${++n}`, type: "post.published", test: true, data: { object: { id: "sample" } } }, String(w.secret));
      return Response.json({ delivered: res.status === 200, errorMessage: res.status === 200 ? null : `Webhook endpoint returned ${res.status}` });
    }
    Object.assign(w, body);
    return Response.json(w);
  }
  if (method === "POST" || method === "DELETE") return Response.json({ id: "done" }, { status: 201 });
  return err(404, "not_found", `v2 ${method} ${path}`);
}) as typeof fetch;
// Our own time limit, short here: what follows it is what's being checked.
const limit = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = (ms: number) => limit(Math.min(ms, 150));
// Its timer doesn't hold the process open; a request that never answers would end the run.
const awake = setInterval(() => {}, 1_000);

const { db } = await import("@/lib/db");
const { publishSocialPost, reconcileStuckSocialPosts } = await import("@/lib/social/publish");
const { lookUpUnanswered, NO_RECORD } = await import("@/lib/social/unanswered");
const { mayHavePosted } = await import("@/lib/social/unknown-outcome");
const { setPlatformSetting, setWorkspaceSetting, invalidateSettingsCache } = await import("@/lib/settings");
const { ZERNIO_V2_KEY } = await import("@/lib/zernio/version");
const { NOTICE_SECRET_KEY, LAST_NOTICE_KEY, noticeSignature, newNoticeSecret } = await import("@/lib/zernio/notices");
const { setUpNotices } = await import("@/lib/zernio/notice-setup");
const { compareVersions } = await import("@/lib/zernio/compare");
const { POST } = await import("@/app/api/zernio/webhook/route");
const { createHmac } = await import("node:crypto");
const { storage } = await import("@/lib/storage");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) pass++; else fail++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`);
};

const tag = randomBytes(4).toString("hex");
const ws = await db.workspace.create({ data: { name: `Zernio v2 eval ${tag}`, zernioProfileId: `prof-${tag}` } });
const other = await db.workspace.create({ data: { name: `Zernio v2 eval other ${tag}`, zernioProfileId: `prof-o-${tag}` } });
// Zernio's own account ids: 24 hex characters, which is how a comment's id is told from the network's.
const [FB, LI, OT] = [1, 2, 3].map(() => randomBytes(12).toString("hex"));
await db.zernioAccount.createMany({ data: [
  { workspaceId: ws.id, accountId: FB, platform: "facebook", status: "active" }, { workspaceId: ws.id, accountId: LI, platform: "linkedin", status: "active" },
  { workspaceId: other.id, accountId: OT, platform: "facebook", status: "active" },
] as never });
const setStages = (s: Rec) => setPlatformSetting(ZERNIO_V2_KEY, JSON.stringify(s));
const mk = async (text = `Eval ${randomBytes(4).toString("hex")}`, legs = ["FACEBOOK", "LINKEDIN"], more: Rec = {}) => {
  const p = await db.socialPost.create({ data: { workspaceId: ws.id, text, status: "draft", ...more } });
  for (const provider of legs) await db.socialPostTarget.create({ data: { postId: p.id, provider, accountId: provider === "FACEBOOK" ? FB : LI, status: "pending" } });
  return p.id;
};
const read = async (id: string) => {
  const p = await db.socialPost.findUniqueOrThrow({ where: { id }, include: { targets: { orderBy: { provider: "asc" } } } });
  return { status: p.status, fb: p.targets.find((t) => t.provider === "FACEBOOK")!, li: p.targets.find((t) => t.provider === "LINKEDIN")! };
};
const sent = (id: string) => [...posts.values()].filter((p) => p.externalId === id).length;
const creates = () => calls.filter((c) => c.method === "POST" && c.path === "/v2/posts");
const age = (id: string, seconds: number) => db.$executeRaw`UPDATE "SocialPost" SET "updatedAt" = NOW() - (${seconds} * INTERVAL '1 second') WHERE id = ${id}`;
/** Make a leg's last try look older than it is. */
const ageTry = async (id: string, minutes: number) => {
  for (const t of await db.socialPostTarget.findMany({ where: { postId: id } })) {
    if (!t.sendAttempt) continue;
    const a = JSON.parse(t.sendAttempt) as Rec;
    await db.socialPostTarget.update({ where: { id: t.id }, data: { sendAttempt: JSON.stringify({ ...a, at: new Date(Date.parse(String(a.at)) - minutes * 60_000).toISOString() }) } });
  }
};
let from = 0;
async function deliver(payload: Rec, secret: string, o: { t?: number; sig?: string } = {}) {
  const raw = JSON.stringify({ apiVersion: 2, createdAt: new Date().toISOString(), ...payload });
  const t = String(o.t ?? Math.floor(Date.now() / 1000)), id = String(payload.id);
  return POST(new NextRequest("https://app.test/api/zernio/webhook", { method: "POST", body: raw, headers: { "webhook-id": id, "webhook-timestamp": t, "webhook-signature": o.sig ?? noticeSignature(secret, id, t, raw), "x-forwarded-for": `10.0.${Math.floor(from / 200)}.${from++ % 200}` } }));
}
const V1_SECRET = `v1-${tag}`;
const deliverV1 = (payload: Rec, secret = V1_SECRET) => {
  const raw = JSON.stringify(payload);
  return POST(new NextRequest("https://app.test/api/zernio/webhook", { method: "POST", body: raw, headers: { "x-zernio-signature": createHmac("sha256", secret).update(raw).digest("hex"), "x-forwarded-for": `10.1.${Math.floor(from / 200)}.${from++ % 200}` } }));
};

try {
  // ── 1. Off, nothing goes to version 2 ─────────────────────────────────────
  await setPlatformSetting(ZERNIO_V2_KEY, "");
  const a = await mk();
  await publishSocialPost(a, { decided: true });
  let s = await read(a);
  check("with the switches off a post goes out on version 1 only", s.status === "posted" && calls.every((c) => c.path.startsWith("/api/v1/")), { s, calls: calls.map((c) => c.path) });

  // ── 2. An ordinary send ───────────────────────────────────────────────────
  await setStages({ sending: [ws.id] });
  calls.length = 0; readsToSettle = 2;
  const b = await mk();
  await publishSocialPost(b, { decided: true });
  s = await read(b);
  const c0 = creates()[0];
  check("a version 2 send is read back until it is out", s.status === "posted" && s.fb.status === "posted" && s.fb.platformPostUrl?.startsWith("https://net.test/") === true && s.li.providerPostId === s.fb.providerPostId, s);
  check("…it carries this app's post id and a key, and asks to publish now", c0?.body?.externalId === b && c0.body.publishNow === true && !!c0.key, c0);
  check("…and only version 2 was asked", calls.every((c) => c.path.startsWith("/v2/")), calls.map((c) => c.path));

  // A picture of its own travels too.
  const pic = `eval/${tag}.png`;
  const real = storage.get;
  (storage as unknown as { get: unknown }).get = async (k: string) => (k === pic ? Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") : real.call(storage, k));

  // ── 3. Still under way when the waiting ends ──────────────────────────────
  readsToSettle = 1e9;
  const c = await mk();
  await db.socialPost.update({ where: { id: c }, data: { status: "publishing" } });
  await publishSocialPost(c, { claimed: true, decided: true });
  s = await read(c);
  check("a leg still under way is “still being sent”, with Zernio's id", s.status === "publishing" && s.fb.status === "pending" && !!s.fb.providerPostId && !mayHavePosted(s.fb.error), s);
  readsToSettle = 1; settleAs = (l) => (l.platform === "linkedin" ? "failed" : "published");
  await age(c, 20); await reconcileStuckSocialPosts();
  check("the minute pass leaves it alone at first", (await read(c)).status === "publishing");
  await age(c, 60); await reconcileStuckSocialPosts();
  s = await read(c);
  check("…and settles it a minute later, each leg by its own outcome", s.status === "partial" && s.fb.status === "posted" && s.li.status === "failed" && /refused/.test(s.li.error ?? ""), s);

  // ── 4. A failure Zernio told, tried again ─────────────────────────────────
  settleAs = () => "published";
  const keysBefore = creates().map((x) => x.key);
  await publishSocialPost(c, { decided: true });
  s = await read(c);
  const retry = creates().at(-1)!;
  check("a told failure is a new send: a new key, and only that leg", s.status === "posted" && !keysBefore.includes(retry.key) && (retry.body!.platforms as Rec[]).length === 1 && sent(c) === 2, { s, retry });

  // ── 5. No answer in time ──────────────────────────────────────────────────
  acts = ["lost"];
  await db.storedObject.create({ data: { key: pic, workspaceId: ws.id, altText: "A loaf on a board" } });
  const d = await mk(undefined, undefined, { mediaKeys: JSON.stringify([pic]) });
  await publishSocialPost(d, { decided: true });
  s = await read(d);
  const two = creates().slice(-2);
  check("a send whose answer is lost is repeated once, word for word, and goes out once", s.status === "posted" && sent(d) === 1 && two[0].key === two[1].key && JSON.stringify(two[0].body) === JSON.stringify(two[1].body) && (two[0].body!.mediaItems as Rec[])[0].altText === "A loaf on a board", { s, n: sent(d) });

  acts = ["lost", "silent"];
  const e = await mk();
  await publishSocialPost(e, { decided: true });
  s = await read(e);
  check("two lost answers: the post is found by this app's id and read", s.status === "posted" && sent(e) === 1, s);

  acts = ["lost", "silent"]; lookup = "down";
  const f = await mk();
  await publishSocialPost(f, { decided: true });
  s = await read(f);
  check("when Zernio can't be asked either, the post “may have posted”", s.status === "failed" && mayHavePosted(s.fb.error) && !s.fb.providerPostId, s);
  let before = creates().length;
  await publishSocialPost(f, { decided: true });
  s = await read(f);
  check("Retry then sends nothing while it still can't be asked, and keeps the warning", creates().length === before && mayHavePosted(s.fb.error) && s.status === "failed", s);
  lookup = "ok";
  await publishSocialPost(f, { decided: true });
  s = await read(f);
  if (s.status === "publishing") { await age(f, 60); await reconcileStuckSocialPosts(); s = await read(f); }
  check("…and once it can, takes the first send's outcome instead of sending", creates().length === before && s.status === "posted" && sent(f) === 1, { s, n: sent(f) });

  // ── 6. It never arrived ───────────────────────────────────────────────────
  acts = ["silent", "silent"];
  const g = await mk(undefined, undefined, { mediaKeys: JSON.stringify([pic]) });
  await publishSocialPost(g, { decided: true });
  s = await read(g);
  const gKey = creates().at(-1)!;
  check("a request that never arrived still “may have posted”", s.status === "failed" && mayHavePosted(s.li.error) && sent(g) === 0, s);
  await publishSocialPost(g, { decided: true });
  s = await read(g);
  const g2 = creates().at(-1)!;
  check("Retry sends it once, under the same key and with the same files", s.status === "posted" && sent(g) === 1 && g2.key === gKey.key && JSON.stringify(g2.body) === JSON.stringify(gKey.body), { s, a: gKey.body, b: g2.body });

  acts = ["silent", "silent"];
  const g3 = await mk();
  await publishSocialPost(g3, { decided: true });
  const k3 = creates().at(-1)!.key;
  await db.socialPost.update({ where: { id: g3 }, data: { text: "Edited since" } });
  await publishSocialPost(g3, { decided: true });
  check("an edited post takes a new key", (await read(g3)).status === "posted" && creates().at(-1)!.key !== k3 && sent(g3) === 1);

  // ── 7. Errors ─────────────────────────────────────────────────────────────
  acts = ["500"];
  const h = await mk();
  await publishSocialPost(h, { decided: true });
  s = await read(h);
  check("a server error with nothing made is not called a plain failure", s.status === "failed" && mayHavePosted(s.fb.error), s);
  acts = ["400"];
  const i = await mk();
  await publishSocialPost(i, { decided: true });
  s = await read(i);
  check("a refusal is a plain failure, with Zernio's reason", s.status === "failed" && /caption is too long/.test(s.fb.error ?? "") && !mayHavePosted(s.fb.error), s);
  acts = ["502-stored"];
  const j = await mk();
  await publishSocialPost(j, { decided: true });
  before = creates().length;
  await publishSocialPost(j, { decided: true });
  s = await read(j);
  check("a stored error doesn't block the post for a day: a fresh key sends it, once", s.status === "posted" && sent(j) === 1 && creates().length === before + 2, { s, n: creates().length - before });

  // ── 8. Zernio already has it on one account ───────────────────────────────
  posts.set("dup1", { id: "dup1", status: "published", content: "Same words", externalId: "someone-else", createdAt: new Date().toISOString(), platforms: [{ id: "d-0", platform: "facebook", accountId: FB, status: "published", platformPostUrl: "https://net.test/dup", publishedAt: new Date().toISOString(), error: null }] });
  duplicate = { postId: "dup1", accountId: FB }; acts = ["409"];
  const k = await mk("Same words");
  await publishSocialPost(k, { decided: true });
  s = await read(k);
  check("a duplicate on one account is posted there, and the other is told nothing was sent", s.status === "partial" && s.fb.status === "posted" && s.fb.platformPostUrl === "https://net.test/dup" && s.li.status === "failed" && /Nothing was sent here/.test(s.li.error ?? "") && !mayHavePosted(s.li.error), s);

  // ── 9. Two people press at once ───────────────────────────────────────────
  const l = await mk();
  await Promise.all([publishSocialPost(l, { decided: true }), publishSocialPost(l, { decided: true }), publishSocialPost(l, { decided: true })]);
  check("three presses at once send one post", sent(l) === 1, sent(l));

  // ── 10. The switch moves while a send has no answer ───────────────────────
  acts = ["silent", "silent"];
  const m = await mk();
  await publishSocialPost(m, { decided: true });
  await setStages({});
  calls.length = 0;
  await publishSocialPost(m, { decided: true });
  check("an unanswered version 2 send is finished on version 2 with the switch off", (await read(m)).status === "posted" && calls.every((x) => x.path.startsWith("/v2/")), calls.map((x) => x.path));
  await setStages({ sending: "all" });
  const o = await mk();
  await db.socialPostTarget.updateMany({ where: { postId: o }, data: { status: "failed", error: "No answer from Zernio in time — this may have posted anyway. Check the network before retrying." } });
  await db.socialPost.update({ where: { id: o }, data: { status: "failed" } });
  calls.length = 0;
  await publishSocialPost(o, { decided: true });
  check("an unanswered version 1 send is finished on version 1 with the switch on", (await read(o)).status === "posted" && calls.filter((x) => x.method === "POST").every((x) => x.path.startsWith("/api/v1/")), calls.map((x) => `${x.method} ${x.path}`));

  // ── 11. The lookup by this app's id ───────────────────────────────────────
  acts = ["silent", "silent"];
  const p = await mk();
  await publishSocialPost(p, { decided: true });
  let v = await lookUpUnanswered(p);
  check("minutes after a send, “not there” isn't an answer yet", v.verdict === "unproven" && mayHavePosted((await read(p)).fb.error), v);
  await ageTry(p, 30);
  v = await lookUpUnanswered(p);
  s = await read(p);
  check("later, with a known post found the same way, it is: Retry is safe", v.verdict === "no_record" && s.fb.error === NO_RECORD, { v, s });
  acts = ["lost", "silent"]; lookup = "down";
  const q = await mk();
  await publishSocialPost(q, { decided: true });
  v = await lookUpUnanswered(q);
  check("a list that can't be read settles nothing", v.verdict === "error" && mayHavePosted((await read(q)).fb.error), v);
  lookup = "ok";
  const zq = [...posts.values()].find((x) => x.externalId === q)!;
  for (const x of zq.platforms) { x.status = "published"; x.publishedAt = new Date().toISOString(); }
  v = await lookUpUnanswered(q);
  check("one that is there is settled from its record", v.verdict === "settled" && v.posted === 2 && (await read(q)).status === "posted", v);

  // ── 12. Notices ───────────────────────────────────────────────────────────
  await setPlatformSetting("zernio:webhook_secret", V1_SECRET);
  await setStages({ sending: "all" });
  check("with no secret stored version 2's notices are refused", (await deliver({ id: "n0", type: "webhook.test", data: {} }, newNoticeSecret())).status === 503);
  let r = await setUpNotices("https://app.test", null);
  const secret = String(webhooks[0]?.secret);
  check("the button makes the webhook, keeps its secret and has it tested", r.ok && webhooks.length === 1 && webhooks[0].url === "https://app.test/api/zernio/webhook" && (await db.setting.findUnique({ where: { key: NOTICE_SECRET_KEY } }))?.value === secret && /"test":true/.test((await db.setting.findUnique({ where: { key: LAST_NOTICE_KEY } }))?.value ?? ""), { r, webhooks });
  const stored = await db.$queryRaw<{ value: string }[]>`SELECT value FROM "Setting" WHERE key = ${NOTICE_SECRET_KEY}`;
  check("…stored encrypted", !!stored[0] && !stored[0].value.includes(secret.slice(6, 20)));
  r = await setUpNotices("https://app.test", null);
  check("pressed again it takes over the one that is there", r.ok && webhooks.length === 1 && webhooks[0].secret === secret, r);
  check("a wrong signature and an old one are refused", (await deliver({ id: "n1", type: "webhook.test", data: {} }, newNoticeSecret())).status === 401 && (await deliver({ id: "n1", type: "webhook.test", data: {} }, secret, { t: Math.floor(Date.now() / 1000) - 900 })).status === 401);

  const inbox = () => db.socialInboxEvent.findMany({ where: { workspaceId: ws.id }, orderBy: { receivedAt: "asc" } });
  const said = (id: string, text: string, account = FB) => ({ id, type: "comment.received", data: { post: { platformPostId: "pp1" }, object: { id: `${account}:pp1:c-${text}`, message: text, from: { name: "Sam" }, platform: "facebook" } } });
  const saidV1 = (id: string, text: string) => ({ id, event: "comment.received", comment: { id: `c-${text}`, text, author: { name: "Sam" } }, post: { platformPostId: "pp1" }, account: { id: FB, platform: "facebook" } });
  const j1 = await (await deliver(said("c1", "One"), secret)).json();
  check("with the switch on version 1, a version 2 notice is put aside", !!j1.ignored && (await inbox()).length === 0, j1);
  await deliverV1(saidV1("v1-1", "One"));
  check("…and version 1's counts", (await inbox()).length === 1);

  await setStages({ sending: "all", notices: "all" });
  await deliver(said("c2", "Two"), secret); await deliver(said("c2", "Two"), secret); await deliverV1(saidV1("v1-2", "Two"));
  const rows = await inbox();
  check("switched on, one comment told three ways counts once", rows.filter((x) => x.preview === "Two").length === 1 && rows[1].threadId === "pp1" && rows[1].authorName === "Sam" && rows[1].platform === "facebook", rows);
  await deliver(said("c3", "One"), secret);
  check("one version 1 brought just before the switch isn't counted again", (await inbox()).filter((x) => x.preview === "One").length === 1);
  await setPlatformSetting(LAST_NOTICE_KEY, "");
  await deliverV1(saidV1("v1-3", "Three"));
  check("before version 2 has ever been heard, version 1 still counts", (await inbox()).some((x) => x.preview === "Three"));

  // What was set aside asks again once somebody writes (lib/social/item-state.ts).
  const { asideStill } = await import("../src/lib/social/item-state");
  const aside = async () => (await asideStill(ws.id)).map((x) => x.targetId).join();
  await db.socialInboxItemState.create({ data: { workspaceId: ws.id, kind: "comment", targetId: "pp1", state: "aside", createdAt: new Date() } });
  check("set aside after everything that arrived: it stays aside", (await aside()) === "pp1");
  await deliverV1({ id: "v1-own", event: "comment.received", comment: { id: "c-own", platformPostId: "pp1", text: "Thank you!", author: { name: "Us", isOwnAccount: true } }, post: { id: "zern1", platformPostId: "pp1" }, account: { id: FB, platform: "facebook" } });
  check("our own reply told back to us isn't new", !(await inbox()).some((x) => x.preview === "Thank you!") && (await aside()) === "pp1");
  await deliverV1({ id: "v1-4", event: "comment.received", comment: { id: "c-4", postId: "zern1", platformPostId: "pp1", text: "Four", author: { name: "Sam" } }, post: { id: "zern1", platformPostId: "pp1" }, account: { id: FB, platform: "facebook" } });
  check("a new comment brings it back, filed under the id Engage lists", (await inbox()).find((x) => x.preview === "Four")?.threadId === "pp1" && (await aside()) === "", await inbox());
  await deliverV1({ id: "v1-5", event: "message.received", message: { id: "zm", conversationId: "zconv", direction: "incoming", text: "Hello there", sender: { name: "Jo" } }, conversation: { id: "zconv", platformConversationId: "t_9" }, account: { id: FB, platform: "facebook" } });
  const jo = (await inbox()).find((x) => x.preview === "Hello there");
  check("a message too, with who wrote it", jo?.threadId === "t_9" && jo.authorName === "Jo", jo);

  // Posts
  readsToSettle = 1e9;
  const t = await mk();
  await db.socialPost.update({ where: { id: t }, data: { status: "publishing" } });
  await publishSocialPost(t, { claimed: true, decided: true });
  const zt = [...posts.values()].find((x) => x.externalId === t)!;
  const whole = (status: string, li: string) => ({ ...zt, status, platforms: zt.platforms.map((x) => ({ ...x, status: x.platform === "facebook" ? "published" : li, platformPostUrl: x.platform === "facebook" ? "https://net.test/t" : null, error: li === "failed" && x.platform !== "facebook" ? { message: "Refused by the network" } : null })) });
  await deliver({ id: "p1", type: "post.platform.published", data: { legId: zt.platforms[0].id, object: whole("publishing", "processing") } }, secret);
  s = await read(t);
  check("a leg's notice settles that leg and leaves the other under way", s.status === "publishing" && s.fb.status === "posted" && s.fb.platformPostUrl === "https://net.test/t" && s.li.status === "pending", s);
  await deliver({ id: "p2", type: "post.partial", data: { object: whole("partial", "failed") } }, secret);
  s = await read(t);
  check("the post's own notice settles the rest", s.status === "partial" && s.li.status === "failed" && /Refused/.test(s.li.error ?? ""), s);
  const once = await (await deliver({ id: "p2", type: "post.partial", data: { object: whole("published", "published") } }, secret)).json();
  check("the same notice again does nothing", once.ignored === "already handled" && (await read(t)).li.status === "failed", once);
  const cut = await mk(); readsToSettle = 1e9;
  await db.socialPost.update({ where: { id: cut }, data: { status: "publishing" } });
  await publishSocialPost(cut, { claimed: true, decided: true });
  const zc = [...posts.values()].find((x) => x.externalId === cut)!;
  for (const x of zc.platforms) x.status = "published";
  await deliver({ id: "p3", type: "post.published", dataTruncated: true, data: { object: { id: zc.id, type: "post" } } }, secret);
  check("one too large to send is read back from Zernio", (await read(cut)).status === "posted");
  acts = ["lost", "silent"]; lookup = "down";
  const w = await mk();
  await publishSocialPost(w, { decided: true });
  lookup = "ok";
  const zw = [...posts.values()].find((x) => x.externalId === w)!;
  for (const x of zw.platforms) x.status = "published";
  await deliver({ id: "p4", type: "post.published", data: { object: zw } }, secret);
  check("a notice about a send that got no answer settles it, by this app's id", (await read(w)).status === "posted", await read(w));
  await deliver({ id: "p5", type: "post.failed", data: { object: { ...zw, platforms: zw.platforms.map((x) => ({ ...x, status: "failed" })) } } }, secret);
  check("a leg that is out is never moved back", (await read(w)).status === "posted");

  // Accounts, and a workspace's own webhook
  await deliver({ id: "a1", type: "account.disconnected", data: { reason: { type: "intentional" }, object: { id: LI, profileId: ws.zernioProfileId, platform: "linkedin", isActive: false } } }, secret);
  const li = await db.zernioAccount.findFirstOrThrow({ where: { workspaceId: ws.id, accountId: LI } });
  check("a disconnect is stored with the day a person did it", li.status !== "active" && !!li.intentionalDisconnectAt, li);
  const ownSecret = newNoticeSecret();
  await setWorkspaceSetting(other.id, NOTICE_SECRET_KEY, ownSecret);
  const no = await (await deliver(said("c9", "Not yours"), ownSecret)).json();
  check("a workspace's own webhook can't write into another", !!no.ignored && !(await inbox()).some((x) => x.preview === "Not yours"), no);
  await deliver(said("c10", "Theirs", OT), ownSecret);
  check("…and writes into its own", (await db.socialInboxEvent.count({ where: { workspaceId: other.id, preview: "Theirs" } })) === 1);

  // ── 13. Reading and Engage ────────────────────────────────────────────────
  await setStages({ reads: "all", engage: "all" });
  const { listZernioAccounts } = await import("@/lib/zernio");
  accounts = [1, 2, 3].map((x) => ({ id: `ac${x}`, platform: "facebook", username: `u${x}`, profileId: ws.zernioProfileId, isActive: true, status: "connected" }));
  check("a list in short pages, one of them empty, is read to its end", (await listZernioAccounts({ profileId: ws.zernioProfileId!, workspaceId: ws.id })).length === 3);
  const inboxApi = await import("@/lib/zernio/inbox");
  comments = [{ id: `${FB}:pp1:c5`, platformCommentId: "c5", message: "Hi", createdTime: new Date().toISOString(), from: { name: "Sam" } }];
  const got = await inboxApi.listInboxComments({ workspaceId: ws.id, accountId: FB, postId: "pp1" } as never);
  check("comments are read on version 2", JSON.stringify(got).includes("c5") && calls.at(-1)!.path.startsWith("/v2/comments"), { got, path: calls.at(-1)!.path });
  readsToSettle = 1;
  const cmp = await compareVersions(ws.zernioProfileId!, ws.id);
  check("both versions are read and compared, whatever the switch says", /Accounts: 3 on both, the same/.test(cmp.text) && /Follower counts: 1 on both, the same/.test(cmp.text), cmp);
} catch (e) {
  fail++; console.log("FAIL it stopped:", e);
} finally {
  for (const key of [ZERNIO_V2_KEY, NOTICE_SECRET_KEY, LAST_NOTICE_KEY, "zernio:webhook_secret"]) await db.setting.deleteMany({ where: { key } });
  await db.webhookReceipt.deleteMany({ where: { source: { startsWith: "zernio" }, eventId: { in: ["p1", "p2", "p3", "p4", "p5"] } } });
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  invalidateSettingsCache();
  clearInterval(awake);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
