// One workspace posts to an account another one lends, against a real database (2026-12-31): who may start and end a
// share, whose Zernio connection each leg goes through, where comments land, and that an ended share sends nothing.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/account-shares-db-eval.mts   (npm run eval:account-shares-db)
//
// ⚠ It writes and deletes its own workspaces and people — never point it at production. It refuses a URL that isn't
// localhost. Zernio is a stand-in for fetch that refuses an account outside the key's own profile, as the real one does.
import { createHmac, randomBytes } from "node:crypto";

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
process.env.ZERNIO_BASE_URL = "https://zernio.test/api/v1";
process.env.ZERNIO_API_KEY = "";
process.env.TOKEN_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
process.env.AUTH_SECRET ??= randomBytes(32).toString("base64");
process.env.AUTOPILOT = "off";

const tag = randomBytes(4).toString("hex");
type Acc = { _id: string; platform: string; username: string; displayName: string; isActive: boolean; profileId: string };
/** Zernio's side: whose key it is, its profile, and that profile's accounts. */
const users = new Map<string, { profile: string; accounts: Acc[] }>();
const posts = new Map<string, { key: string; platforms: Record<string, unknown>[]; content: string }>();
const sends: { key: string; profileId: unknown; accounts: string[] }[] = [];
const asked: { key: string; path: string }[] = [];
let n = 0, deaf = false;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  if (u.hostname !== "zernio.test") throw new Error(`unexpected request to ${u}`);
  const key = new Headers(init?.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
  const path = u.pathname.replace("/api/v1", "");
  asked.push({ key, path });
  const user = users.get(key);
  if (!user) return Response.json({ error: "bad key" }, { status: 401 });
  if (path === "/accounts") return Response.json({ accounts: user.accounts.filter((a) => a.profileId === u.searchParams.get("profileId")) });
  if (path === "/accounts/follower-stats") {
    const ids = (u.searchParams.get("accountIds") ?? "").split(",").filter((id) => user.accounts.some((a) => a._id === id));
    return Response.json({ accounts: [], stats: Object.fromEntries(ids.map((id) => [id, [{ date: new Date().toISOString().slice(0, 10), followers: 120 }]])) });
  }
  // One key's inbox, as the real one answers: every account the key reaches, unless a profile is named (and some
  // deployments ignored the name, `deaf`).
  const named = u.searchParams.get("profileId");
  const reach = user.accounts.filter((a) => deaf || !named || a.profileId === named);
  const talk = (a: Acc) => ({ accountId: a._id, platform: a.platform, accountUsername: a.username });
  if (path === "/inbox/conversations") return Response.json({ data: reach.map((a) => ({ id: `dm-${a._id}`, ...talk(a), participantName: "Kim Lane", lastMessage: "Hi" })) });
  if (path === "/inbox/comments") return Response.json({ data: reach.map((a) => ({ id: `post-${a._id}`, ...talk(a), content: "A post", commentCount: 1 })) });
  if (path === "/inbox/reviews") return Response.json({ data: reach.map((a) => ({ id: `rev-${a._id}`, ...talk(a), reviewer: { name: "Lee Park" }, rating: 4, text: "Good" })) });
  if (/^\/inbox\/(conversations|comments)\/./.test(path)) return Response.json({ messages: [{ id: "m1", message: "Hi" }], comments: [{ id: "c1", message: "Hi" }] });
  if (path === "/analytics") {
    const mine = [...posts].filter(([, p]) => p.key === key);
    return Response.json({ posts: mine.map(([id, p]) => ({ _id: id, platformAnalytics: p.platforms.map((l) => ({ ...l, analytics: { likes: 7, comments: 1, impressions: 90 } })) })), pagination: { page: 1, pages: 1 } });
  }
  if (path === "/posts" && init?.method === "POST") {
    const b = JSON.parse(String(init.body)) as { content: string; profileId?: string; platforms: { platform: string; accountId: string }[] };
    sends.push({ key, profileId: b.profileId, accounts: b.platforms.map((p) => p.accountId) });
    if (b.platforms.some((p) => !user.accounts.some((a) => a._id === p.accountId && a.profileId === b.profileId))) return Response.json({ error: "accounts do not belong to this user" }, { status: 403 });
    const id = `zp-${tag}-${++n}`;
    const platforms = b.platforms.map((p) => ({ ...p, status: "published", platformPostUrl: `https://example.test/${p.accountId}` }));
    posts.set(id, { key, platforms, content: b.content });
    return Response.json({ post: { _id: id, status: "published", platforms } }, { status: 201 });
  }
  return Response.json({ error: `unexpected ${path}` }, { status: 404 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const S = await import("../src/lib/social/account-shares");
const { publishSocialPost } = await import("../src/lib/social/publish");
const { syncZernioAccounts, resolveSocialAccount } = await import("../src/lib/zernio/accounts");
const { syncWorkspaceSocialPerformance } = await import("../src/lib/social/performance");
const { syncFollowers } = await import("../src/lib/social/followers");
const { softDeleteWorkspace, restoreWorkspace } = await import("../src/lib/workspace-lifecycle");
const { POST: webhook } = await import("../src/app/api/zernio/webhook/route");
const { NextRequest } = await import("next/server");
const { DELETABLE } = await import("../src/lib/deletable").then((m) => ({ DELETABLE: (m as Record<string, unknown>).DELETABLE ?? (m as Record<string, unknown>).REGISTRY }));

let pass = 0, bad = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { bad++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)?.slice(0, 700)}`}`); }
};

const wsIds: string[] = [], userIds: string[] = [];
const workspace = async (name: string, accounts: [string, string][]) => {
  const key = `sk_${name.toLowerCase().replace(/\W/g, "")}_${tag}_${"k".repeat(30)}`, profile = `prof-${name}-${tag}`, secret = `whsec-${name}-${tag}`;
  const w = await db.workspace.create({ data: { name: `${name} ${tag}`, zernioProfileId: profile } });
  wsIds.push(w.id);
  await setWorkspaceSetting(w.id, "zernio:api_key", key);
  await setWorkspaceSetting(w.id, "zernio:webhook_secret", secret);
  users.set(key, { profile, accounts: accounts.map(([id, platform]) => ({ _id: `${id}-${tag}`, platform, username: id, displayName: `${name} ${platform}`, isActive: true, profileId: profile })) });
  return { id: w.id, name: w.name, key, profile, secret };
};
const person = async (roles: [string, string][]) => {
  const u = await db.user.create({ data: { email: `${randomBytes(5).toString("hex")}@example.test`, name: "Ann Example" } });
  userIds.push(u.id);
  for (const [workspaceId, role] of roles) await db.membership.create({ data: { userId: u.id, workspaceId, role, status: "active" } as never });
  return u.id;
};

try {
  const parent = await workspace("Parent", [["pfb", "facebook"], ["pli", "linkedin"]]);
  const product = await workspace("Product", [["xtw", "twitter"]]);
  const third = await workspace("Third", []);
  for (const w of [parent, product]) await syncZernioAccounts(w.id);
  const boss = await person([[parent.id, "ADMIN"], [product.id, "ADMIN"], [third.id, "ADMIN"]]);
  const half = await person([[parent.id, "ADMIN"], [product.id, "EDITOR"]]);
  const other = await person([[parent.id, "EDITOR"], [product.id, "ADMIN"]]);
  const row = (ws: string, id: string) => db.zernioAccount.findUnique({ where: { workspaceId_accountId: { workspaceId: ws, accountId: `${id}-${tag}` } } });
  const li = (await row(parent.id, "pli"))!, fb = (await row(parent.id, "pfb"))!, tw = (await row(product.id, "xtw"))!;
  const share = (rowIds: string[], actorId = boss, auto = false, to = product.id, from = parent.id) => S.shareAccounts({ fromWorkspaceId: from, toWorkspaceId: to, rowIds, auto, actorId });

  // ── Who may ──
  let r = await share([li.id], half);
  check("an admin of only the giving side can't", !r.ok && /admin too/.test(r.error), r);
  r = await share([li.id], other);
  check("an admin of only the taking side can't", !r.ok && /Only an admin of this workspace/.test(r.error), r);
  r = await share([tw.id]);
  check("another workspace's row can't be named", !r.ok && !(await row(product.id, "xtw"))!.sharedFromId, r);
  r = await share([li.id], boss, false, parent.id);
  check("not with itself", !r.ok);
  check("…and nothing was made", (await db.zernioAccount.count({ where: { sharedFromId: parent.id } })) === 0);
  r = await share([li.id]);
  check("an admin of both can", r.ok && r.shared.length === 1, r);
  let lent = (await row(product.id, "pli"))!;
  check("the borrower has it, connected and named as it is", lent.status === "connected" && lent.sharedFromId === parent.id && lent.displayName === "Parent linkedin" && !lent.isDefault, lent);
  r = await share([li.id]);
  check("a second time changes nothing and says so", r.ok && !r.shared.length && /can already use it/.test(r.skipped[0] ?? ""), r);
  r = await share([lent.id], boss, false, third.id, product.id);
  check("a borrowed account can't be passed on", !r.ok && /can't be passed on/.test(r.error), r);
  const logs = await db.auditLog.findMany({ where: { action: { startsWith: "social_account." } , workspaceId: { in: [parent.id, product.id] } }, select: { workspaceId: true, action: true } });
  check("both logs say it", logs.some((l) => l.workspaceId === parent.id && l.action === "social_account.shared") && logs.some((l) => l.workspaceId === product.id && l.action === "social_account.share_received"), logs);
  check("the other admins of each side are told", (await db.notification.count({ where: { workspaceId: parent.id, userId: half, title: { contains: "can now post to" } } })) === 1 && (await db.notification.count({ where: { workspaceId: product.id, userId: other, title: { contains: "now shares its" } } })) === 1);

  // ── The engine keeps its hands off, until an admin ticks it ──
  const pickable = async () => (await db.zernioAccount.findMany({ where: { workspaceId: product.id, status: "connected", ...S.PICKABLE } })).map((a) => a.platform).sort().join();
  check("Publisher doesn't pick it by itself", (await pickable()) === "twitter" && (await resolveSocialAccount(product.id, "linkedin")) === null);
  check("…until an admin there says so", (await S.setAccountForAuto(product.id, lent.id, true)) !== null && (await pickable()) === "linkedin,twitter" && !!(await resolveSocialAccount(product.id, "linkedin")));
  check("…which only that workspace can", (await S.setAccountForAuto(third.id, lent.id, false)) === null);
  await S.setAccountForAuto(product.id, lent.id, false);

  // ── Sending ──
  const post = async (legs: [string, string][], status = "draft") => (await db.socialPost.create({
    data: { workspaceId: product.id, text: `Hello ${randomBytes(3).toString("hex")}`, status, ...(status === "scheduled" ? { scheduledAt: new Date(Date.now() + 86_400_000) } : {}), targets: { create: legs.map(([provider, id]) => ({ provider, accountId: `${id}-${tag}`, accountName: id })) } },
  })).id;
  const read = (id: string) => db.socialPost.findUniqueOrThrow({ where: { id }, include: { targets: { orderBy: { provider: "asc" } } } });
  sends.length = 0;
  const p1 = await post([["twitter", "xtw"], ["linkedin", "pli"]]);
  await publishSocialPost(p1);
  let p = await read(p1);
  check("a post to an own and a borrowed account goes out on both", p.status === "posted" && p.targets.every((t) => t.status === "posted"), p);
  check("…each through its own connection", sends.length === 2
    && sends.some((s) => s.key === product.key && s.profileId === product.profile && s.accounts.join() === `xtw-${tag}`)
    && sends.some((s) => s.key === parent.key && s.profileId === parent.profile && s.accounts.join() === `pli-${tag}`), sends);
  check("…and the leg remembers which", p.targets.find((t) => t.provider === "linkedin")!.sentVia === parent.id && p.targets.find((t) => t.provider === "twitter")!.sentVia === null);

  // ── What came of it ──
  const perf = await syncWorkspaceSocialPerformance(product.id);
  check("engagement is read from both connections", perf.ok && perf.rowsWritten === 2, perf);
  await syncFollowers(product.id, { force: true });
  check("followers are read through the lender's", (await db.followerReading.count({ where: { accountId: lent.id, followers: 120 } })) === 1);
  const deliver = async (secret: string, body: Record<string, unknown>) => {
    const raw = JSON.stringify(body);
    const res = await webhook(new NextRequest("https://app.test/api/zernio/webhook", { method: "POST", body: raw, headers: { "x-zernio-signature": createHmac("sha256", secret).update(raw).digest("hex"), "x-forwarded-for": "10.1.1.1" } }));
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  };
  let got = await deliver(parent.secret, { id: `ev1-${tag}`, type: "comment.received", account: { id: `pli-${tag}`, platform: "linkedin" }, comment: { id: "c1", text: "Nice work", author: { name: "Omar Diaz" } }, post: { id: "urn:li:share:1" } });
  check("a comment under it goes to the lender, not the borrower", got.status === 200 && (await db.socialInboxEvent.count({ where: { workspaceId: parent.id, kind: "comment" } })) === 1 && (await db.socialInboxEvent.count({ where: { workspaceId: product.id } })) === 0, got);
  // A notice about the borrower's post is signed by the lender's Zernio account.
  const leg = p.targets.find((t) => t.provider === "linkedin")!;
  await db.socialPostTarget.update({ where: { id: leg.id }, data: { status: "pending", platformPostUrl: null } });
  got = await deliver(parent.secret, { id: `ev2-${tag}`, type: "post.published", data: { postId: leg.providerPostId, accountId: leg.accountId, platformPostUrl: "https://example.test/now" } });
  check("the lender's notice settles the borrower's leg", (await read(p1)).targets.find((t) => t.provider === "linkedin")!.platformPostUrl === "https://example.test/now", got);
  const own = p.targets.find((t) => t.provider === "twitter")!;
  await db.socialPostTarget.update({ where: { id: own.id }, data: { status: "pending" } });
  got = await deliver(parent.secret, { id: `ev3-${tag}`, type: "post.failed", data: { postId: own.providerPostId, accountId: own.accountId } });
  check("…and can't touch a leg that wasn't sent through it", got.body.ignored === "signed for another workspace" && (await read(p1)).targets.find((t) => t.provider === "twitter")!.status === "pending", got);

  // ── Its state is the lender's ──
  await syncZernioAccounts(product.id);
  check("the borrower's own refresh leaves it connected", (await row(product.id, "pli"))!.status === "connected");
  users.get(parent.key)!.accounts = users.get(parent.key)!.accounts.filter((a) => a.platform !== "linkedin");
  await syncZernioAccounts(parent.id);
  check("gone at the lender, it is disconnected at the borrower", (await row(product.id, "pli"))!.status === "disconnected");
  sends.length = 0;
  const p2 = await post([["linkedin", "pli"]]);
  await publishSocialPost(p2);
  p = await read(p2);
  check("…and a post to it stops with the reason, unsent", p.status === "failed" && /is disconnected in Parent/.test(p.targets[0].error ?? "") && sends.length === 0, p.targets[0]);
  users.get(parent.key)!.accounts.push({ _id: `pli-${tag}`, platform: "linkedin", username: "pli", displayName: "Parent linkedin", isActive: true, profileId: parent.profile });
  await db.socialPostTarget.updateMany({ where: { postId: p2 }, data: { retryOnReconnectAt: new Date(), retryOnReconnectBy: boss } });
  await syncZernioAccounts(parent.id);
  check("back at the lender, it is back here", (await row(product.id, "pli"))!.status === "connected");
  check("…and the leg that waited for it went", (await read(p2)).status === "posted", await read(p2));

  // ── A deleted lender ──
  await softDeleteWorkspace(parent.id, boss);
  check("a deleted lender's account reads as disconnected", (await row(product.id, "pli"))!.status === "disconnected");
  const p3 = await post([["linkedin", "pli"]]);
  sends.length = 0;
  await publishSocialPost(p3);
  check("…and nothing is sent through it", sends.length === 0 && /was deleted/.test((await read(p3)).targets[0].error ?? ""), (await read(p3)).targets[0]);
  await restoreWorkspace(parent.id);
  check("restored, it works again", (await row(product.id, "pli"))!.status === "connected");

  // ── Each side keeps clear of the other's posts on it (lib/social/next-door.ts) ──
  const { postsNextDoor } = await import("../src/lib/social/next-door-data");
  const { claimNextFreeSlot, nextFreeSlot, getQueue } = await import("../src/lib/social/slots");
  check("nothing scheduled, nothing next door", (await postsNextDoor(product.id)).length === 0);
  for (const w of [parent, product]) await db.postingSlot.createMany({ data: [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [540, 720].map((minute) => ({ workspaceId: w.id, weekday, minute }))) });
  const [s1, s2] = (await getQueue(product.id)).free;
  const due = async (ws: string, ids: string[], scheduledAt: Date, status = "scheduled") => (await db.socialPost.create({ data: { workspaceId: ws, text: "Words of a post that isn't out yet", status, scheduledAt, targets: { create: ids.map((id) => ({ provider: id === "pfb" ? "facebook" : id === "xtw" ? "twitter" : "linkedin", accountId: `${id}-${tag}` })) } } })).id;
  const theirs = await due(parent.id, ["pli", "pfb"], new Date(s1.at.getTime() + 20 * 60_000));
  await due(parent.id, ["pfb"], s2.at);
  await due(parent.id, ["pli"], s2.at, "draft");
  const seen = await postsNextDoor(product.id, boss);
  check("⚠ the borrower sees the lender's posts on that account, and no other", seen.length === 1 && seen[0].id === theirs && seen[0].accountIds.join() === `pli-${tag}` && seen[0].where === "LinkedIn (Parent linkedin)" && seen[0].who === parent.name, seen);
  const outsider = await person([[product.id, "EDITOR"]]);
  check("⚠ its words only for somebody in that workspace", !!seen[0].text && (await postsNextDoor(product.id, outsider))[0].text === null && (await postsNextDoor(product.id))[0].text === null);
  check("a workspace outside the share sees nothing", (await postsNextDoor(third.id, boss)).length === 0);
  const mine = await post([["linkedin", "pli"]]), plain = await post([["twitter", "xtw"]]);
  check("the queue keeps an hour away", (await nextFreeSlot(product.id, mine))?.getTime() === s2.at.getTime(), [s1, s2]);
  check("⚠ …and a post that goes elsewhere takes the first slot", (await nextFreeSlot(product.id, plain))?.getTime() === s1.at.getTime());
  const [, , s3, s4] = (await getQueue(product.id)).free;
  await due(product.id, ["pli"], s3.at);
  const back = await postsNextDoor(parent.id, half);
  check("the lender sees the borrower's too, named", back.length === 1 && back[0].who === product.name && !!back[0].text, back);
  for (const at of [s1.at, s2.at]) await due(parent.id, ["pfb"], at);
  const claim = await claimNextFreeSlot(parent.id, undefined, null, [`pli-${tag}`]);
  check("…and its queue keeps clear as well, before the post is stored", "at" in claim && claim.at.getTime() === s4.at.getTime(), [claim, s3, s4]);
  r = await share([li.id], boss, false, third.id);
  const fellow = await postsNextDoor(third.id, await person([[third.id, "EDITOR"]]));
  check("⚠ two that borrow from a third see each other's posts, not each other's names", fellow.some((f) => f.who === "Another workspace" && f.text === null) && fellow.some((f) => f.who === parent.name) && (await postsNextDoor(third.id, boss)).some((f) => f.who === product.name), fellow);
  await S.stopAccountShare({ rowId: (await row(third.id, "pli"))!.id, workspaceId: parent.id, actorId: boss });
  check("⚠ an ended share shows nothing", (await postsNextDoor(third.id, boss)).length === 0);
  await db.socialPost.deleteMany({ where: { text: "Words of a post that isn't out yet", workspaceId: { in: [parent.id, product.id] } } });

  // ── Ending it ──
  await post([["linkedin", "pli"]], "scheduled");
  let e = await S.stopAccountShare({ rowId: lent.id, workspaceId: third.id, actorId: boss });
  check("a third workspace can't end it", !e.ok);
  e = await S.stopAccountShare({ rowId: lent.id, workspaceId: parent.id, actorId: half });
  check("the giving side can, and hears what was still due", e.ok && e.side === "giver" && e.ahead === 1, e);
  lent = (await row(product.id, "pli"))!;
  check("the row stays for the record, disconnected", lent.status === "disconnected" && !!lent.shareEndedAt);
  const taken = await db.auditLog.findFirst({ where: { workspaceId: product.id, action: "social_account.share_stopped" }, select: { actorId: true } });
  const given = await db.auditLog.findFirst({ where: { workspaceId: parent.id, action: "social_account.share_stopped" }, orderBy: { createdAt: "desc" }, select: { actorId: true } });
  check("both logs say who, where they are a member", given?.actorId === half && taken?.actorId === half, { given, taken });
  sends.length = 0;
  const p4 = await post([["linkedin", "pli"], ["twitter", "xtw"]]);
  await publishSocialPost(p4);
  p = await read(p4);
  check("a post after that reaches only the own account", p.status === "partial" && /no longer shares/.test(p.targets.find((t) => t.provider === "linkedin")!.error ?? "") && sends.length === 1 && sends[0].key === product.key, { p, sends });
  await syncZernioAccounts(parent.id);
  check("the lender's refresh doesn't bring it back", (await row(product.id, "pli"))!.status === "disconnected");
  invalidateSettingsCache();
  await db.socialPostTarget.updateMany({ where: { id: leg.id }, data: { status: "pending", platformPostUrl: null } });
  await deliver(parent.secret, { id: `ev4-${tag}`, type: "post.published", data: { postId: leg.providerPostId, accountId: leg.accountId } });
  check("what was sent before is still settled after", (await read(p1)).targets.find((t) => t.provider === "linkedin")!.status === "posted");

  // ── Two workspaces on one Zernio key: each reads only its own inbox ──
  const inbox = await import("../src/lib/zernio/inbox");
  const twin = await db.workspace.create({ data: { name: `Twin ${tag}`, zernioProfileId: `prof-Twin-${tag}` } });
  wsIds.push(twin.id);
  await setWorkspaceSetting(twin.id, "zernio:api_key", parent.key);
  users.get(parent.key)!.accounts.push({ _id: `tfb-${tag}`, platform: "facebook", username: "tfb", displayName: "Twin facebook", isActive: true, profileId: `prof-Twin-${tag}` });
  await syncZernioAccounts(twin.id);
  for (deaf of [false, true]) {
    const reads = async (workspaceId: string) => [
      await inbox.listInboxConversations({ workspaceId }), (await inbox.listCommentablePosts({ workspaceId })).rows, await inbox.listInboxReviews({ workspaceId }),
    ].map((l) => l.map((x) => x.accountId).sort().join());
    const twins = await reads(twin.id), parents = await reads(parent.id);
    check(`one key, two workspaces: each list has its own accounts only${deaf ? ", even when the profile is ignored" : ""}`, twins.every((l) => l === `tfb-${tag}`) && parents.every((l) => l === [`pfb-${tag}`, `pli-${tag}`].join()), { twins, parents });
    check("…and a borrower reads none of the lender's", (await reads(product.id)).every((l) => l === `xtw-${tag}` ), await reads(product.id));
  }
  deaf = false;
  check("a workspace with no account of its own asks for nothing", (await inbox.listInboxConversations({ workspaceId: third.id })).length === 0);
  const before = asked.length;
  const peek = await Promise.allSettled([
    inbox.listInboxMessages({ workspaceId: twin.id, conversationId: `dm-pfb-${tag}`, accountId: `pfb-${tag}` }),
    inbox.listInboxComments({ workspaceId: twin.id, postId: `post-pfb-${tag}`, accountId: `pfb-${tag}` }),
    inbox.listInboxMessages({ workspaceId: product.id, conversationId: `dm-pli-${tag}`, accountId: `pli-${tag}` }),
  ]);
  check("another workspace's thread can't be opened by its address", peek.every((p) => p.status === "rejected") && asked.length === before, peek);
  check("its own can", (await inbox.listInboxMessages({ workspaceId: parent.id, conversationId: `dm-pfb-${tag}`, accountId: `pfb-${tag}` })).length === 1);

  // ── Again, and removed ──
  r = await share([li.id, fb.id], boss, true);
  lent = (await row(product.id, "pli"))!;
  check("it can be shared again, two at a time", r.ok && r.shared.length === 2 && lent.status === "connected" && !lent.shareEndedAt && lent.sharedForAuto, r);
  const entry = (DELETABLE as Record<string, { remove: (id: string, ws: string, by: string) => Promise<unknown> }> | undefined)?.zernioAccount;
  if (entry) await entry.remove(fb.id, parent.id, boss); else { await S.endSharesOfAccount(parent.id, fb.accountId, boss); await db.zernioAccount.delete({ where: { id: fb.id } }); }
  const gone = (await row(product.id, "pfb"))!;
  check("removing the account ends its shares", gone.status === "disconnected" && !!gone.shareEndedAt && !(await row(parent.id, "pfb")), gone);

  // ── Its own after all ──
  users.get(product.key)!.accounts.push({ _id: `pli-${tag}`, platform: "linkedin", username: "pli", displayName: "Own now", isActive: true, profileId: product.profile });
  await syncZernioAccounts(product.id);
  lent = (await row(product.id, "pli"))!;
  check("connected by the workspace itself, it becomes its own", lent.sharedFromId === null && lent.status === "connected" && lent.displayName === "Own now", lent);
  await syncZernioAccounts(parent.id);
  check("…and the former lender's refresh leaves it alone", (await row(product.id, "pli"))!.displayName === "Own now");
  r = await share([li.id]);
  check("…and it isn't lent over an own connection", r.ok && !r.shared.length && /its own connection/.test(r.skipped[0] ?? ""), r);
} finally {
  for (const id of wsIds) await db.workspace.delete({ where: { id } }).catch((e) => console.error("cleanup:", e instanceof Error ? e.message : e));
  for (const id of userIds) await db.user.delete({ where: { id } }).catch(() => null);
  await db.$disconnect();
}
console.log(`${pass} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
