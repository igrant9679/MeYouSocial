// The brand check and Find a source against a real database (2026-12-26): a post that breaks a rule waits instead of going
// out, whoever or whatever sends it; a fixed one goes back to its time; a refused AI holds nothing; an admin's yes stands;
// and a claim's search keeps what the pages really say, verifying nothing.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/brand-source-db-eval.mts   (npm run eval:brand-source-db)
//
// ⚠ It writes and deletes its own workspace — never point it at production. It refuses a URL that isn't localhost.
// The AI, the web and Zernio are stand-ins for fetch: nothing leaves this machine. Keys and posts are made up.

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
let sends = 0, checks = 0, articleChecks = 0;
let aiDown = false, searchDown = false;
const text = (t: string) => Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: t }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 } });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (u.startsWith("https://api.anthropic.com/")) {
    if (aiDown) return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
    if (raw.includes("You check an article against")) {
      articleChecks++;
      const article = raw.slice(raw.indexOf("What readers will see"));
      return text(JSON.stringify({ broken: /sure to win/i.test(article) ? [{ rule: 1, words: "sure to win", why: "It promises an award." }] : [] }));
    }
    if (raw.includes("company's own rules before it goes out")) {
      checks++;
      const post = raw.slice(raw.indexOf("What readers will see"));
      return text(JSON.stringify({ broken: /leverage/i.test(post) ? [{ rule: 1, words: "leverage", why: "It uses the banned word." }] : [] }));
    }
    if (raw.includes("You write web searches")) return text('{"queries":["community foundation grants 2023 total","foundation giving report 2023"]}');
    if (raw.includes("web pages back a factual claim")) return text(JSON.stringify({ pages: [
      { page: 1, verdict: "supports", passage: "In 2023, community foundations gave $13.1 billion in grants.", why: "States it." },
      { page: 2, verdict: "supports", passage: "words that are on no page at all", why: "Made up." }] }));
    return text("ok");
  }
  if (u.startsWith("https://api.tavily.com/")) {
    if (searchDown) return new Response("no", { status: 432 });
    return Response.json({ results: [{ title: "Report", url: "https://example.com/report", content: "x" }, { title: "News", url: "https://example.org/news", content: "x" }] });
  }
  if (u.includes("r.jina.ai")) {
    const page = u.includes("example.com") ? "In 2023, community foundations gave $13.1 billion in grants. " : "Community foundations are local charities. ";
    const body = page.repeat(12);
    return new Response(JSON.stringify({ code: 200, data: { title: "A page", url: "https://example.com/report", content: body } }), { headers: { "content-type": "application/json" } });
  }
  if (u.startsWith("https://zernio.com/")) {
    if (u.endsWith("/posts")) { sends++; return Response.json({ post: { _id: `z${sends}`, status: "published", platforms: (JSON.parse(raw).platforms as object[]).map((p) => ({ ...p, status: "published" })) } }, { status: 201 }); }
    return Response.json({});
  }
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { publishSocialPost, publishDueSocialPosts } = await import("../src/lib/social/publish");
const { approvePost, requestChanges } = await import("../src/lib/social/review");
const { brandReason, checkUpcomingPosts, holdNew, withinRules } = await import("../src/lib/social/brand-hold");
const { withPictures } = await import("../src/lib/social/picture-words-data");
const { readBrandCheck } = await import("../src/lib/social/brand-check");
const { findSourceForClaim } = await import("../src/lib/find-source-run");
const { readFound } = await import("../src/lib/find-source");
const { getInboxLists } = await import("../src/lib/inbox");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got).slice(0, 600)}`}`); }
};
const stamp = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Brand eval ${stamp}`, defaultModel: "claude-sonnet", zernioProfileId: "prof-eval" } });
const admin = await db.user.create({ data: { email: `brand-${stamp}@example.com`, name: "Admin" } });
await db.membership.create({ data: { workspaceId: ws.id, userId: admin.id, role: "ADMIN", status: "active" } });
const FAKE = (p: string) => `${p}-${"x".repeat(40)}-${stamp}`;
await setWorkspaceSetting(ws.id, "api_key:anthropic", FAKE("sk-ant"));
await setWorkspaceSetting(ws.id, "zernio:api_key", `sk_${"0".repeat(64)}`);
await setWorkspaceSetting(ws.id, "api_key:tavily", FAKE("tvly"));
invalidateSettingsCache();

const hour = 3_600_000;
const make = (words: string, more: object = {}) => db.socialPost.create({ data: { workspaceId: ws.id, text: words, status: "scheduled", scheduledAt: new Date(Date.now() + hour), targets: { create: [{ provider: "linkedin", accountId: "li", accountName: "Us" }] }, ...more } });
const get = (id: string) => db.socialPost.findUniqueOrThrow({ where: { id } });
const setRules = (t: string | null) => db.brandKit.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, toneGuardrails: t }, update: { toneGuardrails: t } });

try {
  // ── No rules, nothing to check ──────────────────────────────────────────────
  await setRules(null);
  const free = await make("We leverage grants.");
  await publishSocialPost(free.id);
  check("no rules written: it goes out and no model is asked", (await get(free.id)).status === "posted" && checks === 0, { s: (await get(free.id)).status, checks });

  // ── Ahead of time ───────────────────────────────────────────────────────────
  await setRules('Never use "leverage"\nBritish spelling');
  const bad = await make("We leverage grants for good.");
  const good = await make("We use grants for good.");
  const before = (await get(good.id)).updatedAt.getTime();
  const r = await checkUpcomingPosts();
  const held = await get(bad.id);
  check("the minute pass holds the one that breaks a rule, keeping its time", held.approval === "pending" && held.status === "draft" && held.scheduledAt?.getTime() === bad.scheduledAt?.getTime(), held);
  check("…and says which rule and which words", brandReason({ ...held, targets: [] })?.breaks[0]?.quote === "leverage");
  check("the other is read and left as it was, unedited", r.read === 2 && r.held === 1 && (await get(good.id)).status === "scheduled" && (await get(good.id)).updatedAt.getTime() === before, r);
  check("an admin is told", (await db.notification.count({ where: { workspaceId: ws.id, kind: "approval_needed", entityId: bad.id } })) > 0);
  check("the Inbox carries the reason", (await getInboxLists(ws.id, { admin: true })).socialPosts.find((p) => p.id === bad.id)?.brand?.breaks[0]?.rule === 'Never use "leverage"');
  const n = checks;
  await checkUpcomingPosts();
  check("nothing changed: nothing is read again", checks === n, checks - n);

  // ── The words on its pictures ───────────────────────────────────────────────
  const pic = `slide-${stamp}.jpg`;
  await db.storedObject.create({ data: { key: pic, workspaceId: ws.id, contentType: "image/jpeg", altText: "We leverage grants." } });
  const drawn = await make("Our five steps.", { mediaKeys: JSON.stringify([pic]) });
  await checkUpcomingPosts();
  const heldPic = await get(drawn.id);
  const asRead = (await withPictures(ws.id, [{ ...heldPic, targets: [] }]))[0];
  check("a rule broken only by the words on a picture holds the post, and says which", heldPic.approval === "pending" && brandReason(asRead)?.breaks[0]?.quote === "leverage", heldPic.brandCheck);
  check("…in the Inbox too", (await getInboxLists(ws.id, { admin: true })).socialPosts.find((p) => p.id === drawn.id)?.brand?.breaks[0]?.quote === "leverage");
  await db.storedObject.update({ where: { key: pic }, data: { altText: "We use grants." } });
  await checkUpcomingPosts();
  check("other words on it: read again, and back to its time", (await get(drawn.id)).status === "scheduled", (await get(drawn.id)).brandCheck);
  await db.socialPost.delete({ where: { id: drawn.id } });
  await db.storedObject.delete({ where: { key: pic } });

  // ── Fixed, or approved ──────────────────────────────────────────────────────
  await db.socialPost.update({ where: { id: bad.id }, data: { text: "We put grants to work for good." } });
  await checkUpcomingPosts();
  check("the words fixed: back on its time by itself", (await get(bad.id)).status === "scheduled" && (await get(bad.id)).approval === null, await get(bad.id));
  const bad2 = await make("Leverage it.");
  await checkUpcomingPosts();
  await requestChanges(ws.id, admin.id, bad2.id, "No.");
  await db.socialPost.update({ where: { id: bad2.id }, data: { text: "Use it.", approval: "pending" } });
  await checkUpcomingPosts();
  check("after a person asked for changes, a fixed text still waits for them", (await get(bad2.id)).approval === "pending", await get(bad2.id));
  const bad3 = await make("Leverage this.");
  await checkUpcomingPosts();
  await setWorkspaceSetting(ws.id, "social:require_approval", "true"); invalidateSettingsCache();
  await db.socialPost.update({ where: { id: bad3.id }, data: { text: "Use this." } });
  await checkUpcomingPosts();
  check("with the approval workflow on, a fixed text still waits for an admin", (await get(bad3.id)).approval === "pending");
  await setWorkspaceSetting(ws.id, "social:require_approval", "false"); invalidateSettingsCache();

  const bad4 = await make("Leverage that.");
  await checkUpcomingPosts();
  const ok = await approvePost(ws.id, admin.id, bad4.id);
  await checkUpcomingPosts();
  check("an admin approves it as it is: it is scheduled and stays so", ok.ok && (await get(bad4.id)).status === "scheduled" && readBrandCheck((await get(bad4.id)).brandCheck)?.approved === true, await get(bad4.id));
  await db.socialPost.update({ where: { id: bad4.id }, data: { scheduledAt: new Date(Date.now() - 1000) } });
  await publishDueSocialPosts();
  check("…and it goes out at its time", (await get(bad4.id)).status === "posted", (await get(bad4.id)).status);

  // ── At the send ─────────────────────────────────────────────────────────────
  const s0 = sends;
  const due = await make("Leverage now.", { scheduledAt: new Date(Date.now() - 1000) });
  await publishDueSocialPosts();
  check("due before it was read: read at the send and held, nothing sent", (await get(due.id)).approval === "pending" && (await get(due.id)).status === "draft" && sends === s0, await get(due.id));
  const now = await make("Leverage by hand.", { status: "draft", scheduledAt: null });
  await publishSocialPost(now.id);
  check("an editor's Post now is held too", (await get(now.id)).approval === "pending" && sends === s0);
  const mine = await make("Leverage by an admin.", { status: "draft", scheduledAt: null });
  await publishSocialPost(mine.id, { decided: true });
  check("an admin's own Post now goes out", (await get(mine.id)).status === "posted" && sends === s0 + 1);

  // ── The model refuses ───────────────────────────────────────────────────────
  aiDown = true;
  const dark = await make("Leverage in the dark.", { scheduledAt: new Date(Date.now() - 1000) });
  await publishDueSocialPosts();
  check("no AI answered: it goes out, and the record says it went unread", (await get(dark.id)).status === "posted" && (await db.auditLog.count({ where: { workspaceId: ws.id, action: "social.brand_unread", entityId: dark.id } })) === 1, (await get(dark.id)).status);
  check("…never marked as read", (await get(dark.id)).brandCheck === null);
  aiDown = false;
  await setWorkspaceSetting(ws.id, "social:brand_check", "off"); invalidateSettingsCache();
  const off = await make("Leverage with it off.", { scheduledAt: new Date(Date.now() - 1000) });
  await publishDueSocialPosts();
  check("turned off: it goes out", (await get(off.id)).status === "posted");
  await setWorkspaceSetting(ws.id, "social:brand_check", "on"); invalidateSettingsCache();

  // ── The engine's writers ────────────────────────────────────────────────────
  const tg = [{ provider: "linkedin" }];
  const w = await withinRules({ workspaceId: ws.id, text: "We leverage.", targets: () => tg, rewrite: async () => "We help." });
  check("a post that breaks a rule is rewritten once and kept when it passes", w.text === "We help." && w.rewritten && w.check?.breaks.length === 0, w);
  const w2 = await withinRules({ workspaceId: ws.id, text: "We leverage.", targets: () => tg, rewrite: async () => "Still leverage." });
  check("still breaking: the first text, with its reason", w2.text === "We leverage." && !w2.rewritten && w2.check?.breaks.length === 1, w2);
  const eng = await make(w2.text, { brandCheck: JSON.stringify(w2.check), approval: "approved" });
  check("…stored, it is held even where Draft now approved it unseen", (await holdNew(eng.id)) && (await get(eng.id)).approval === "pending");

  // ── Articles ────────────────────────────────────────────────────────────────
  {
    const { checkWaitingArticles, readArticleNow } = await import("../src/lib/article-brand-read");
    const { publishHold, overrideGateCore } = await import("../src/lib/blog-gates");
    const old = () => new Date(Date.now() - hour);
    const article = (body: string, over = {}) => db.blogPost.create({ data: { workspaceId: ws.id, title: "Grant tips", slug: `tips-${Math.random().toString(36).slice(2)}`, status: "draft_review", body, updatedAt: old(), ...over } });
    const row = (id: string) => db.blogPost.findUniqueOrThrow({ where: { id } });
    const holds = async (id: string) => (await publishHold(ws.id, id))!.stops.some((c) => c.id === "brand-rules");
    const bad = await article("<p>Apply early. You are <b>sure to win</b> the grant.</p>");
    const fine = await article("<p>Apply early.</p>");
    const typing = await article("<p>You are sure to win.</p>", { updatedAt: new Date() });
    const drafting = await article("<p>You are sure to win.</p>", { status: "drafting" });
    check("unread, an article isn't held", !(await holds(bad.id)));
    const before = (await row(bad.id)).updatedAt.getTime();
    await checkWaitingArticles();
    check("articles in review are read; one still being typed, or not in review, isn't", articleChecks === 2 && !!(await row(bad.id)).brandCheck && !!(await row(fine.id)).brandCheck && !(await row(typing.id)).brandCheck && !(await row(drafting.id)).brandCheck, articleChecks);
    check("the one that breaks a rule won't publish; the other isn't held for it", (await holds(bad.id)) && !(await holds(fine.id)));
    check("reading it doesn't count as an edit", (await row(bad.id)).updatedAt.getTime() === before);
    await checkWaitingArticles();
    check("nothing changed: nothing is read again", articleChecks === 2, articleChecks);
    const inbox = await getInboxLists(ws.id, { admin: true, userId: admin.id });
    check("the Inbox names the check", inbox.articles.some((a) => a.id === bad.id && a.failing.includes("Keeps to your brand rules")), inbox.articles.map((a) => a.failing));
    await overrideGateCore(ws.id, bad.id, admin.id, "Our lawyer agreed.");
    check("an admin's override lets it through as it is", !(await holds(bad.id)));
    await db.blogPost.update({ where: { id: bad.id }, data: { body: "<p>Now you are sure to win it.</p>" } });
    check("the text changed after: held again", await holds(bad.id));
    await db.blogPost.update({ where: { id: bad.id }, data: { body: "<p>We help you apply.</p>" } });
    check("the words gone: no longer held", !(await holds(bad.id)));
    check("asked for before publishing: read there and then", (await readArticleNow(ws.id, typing.id)) === "read" && (await holds(typing.id)));
    aiDown = true;
    const dark = await article("<p>You are sure to win in the dark.</p>");
    check("no AI answered: unread, not held, not marked as read", (await readArticleNow(ws.id, dark.id)) === "unread" && !(await holds(dark.id)) && (await row(dark.id)).brandCheck === null);
    aiDown = false;
    await setWorkspaceSetting(ws.id, "social:brand_check", "off"); invalidateSettingsCache();
    check("the switch turns it off for articles too", !(await holds(typing.id)) && (await readArticleNow(ws.id, dark.id)) === "none");
    await setWorkspaceSetting(ws.id, "social:brand_check", "on"); invalidateSettingsCache();
    await db.blogPost.deleteMany({ where: { workspaceId: ws.id } });
  }

  // ── Find a source ───────────────────────────────────────────────────────────
  const claim = "In 2023, community foundations gave $13.1 billion in grants.";
  const art = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Giving", slug: `giving-${stamp}`, status: "draft_review", body: `<p>${claim} [NEEDS SOURCE]</p>` } });
  const cit = await db.blogCitation.create({ data: { postId: art.id, claim } });
  const f = await findSourceForClaim(ws.id, cit.id, admin.id);
  const row = await db.blogCitation.findUniqueOrThrow({ where: { id: cit.id } });
  check("the page that says it is offered; the made-up passage isn't", f?.candidates.length === 1 && f.candidates[0].site === "example.com" && f.candidates[0].verdict === "supports", f);
  check("it is kept on the claim, which is still not verified", readFound(row.found)?.candidates.length === 1 && !row.verified && !row.sourceUrl, row);
  check("the article's marker is untouched", (await db.blogPost.findUniqueOrThrow({ where: { id: art.id } })).body?.includes("[NEEDS SOURCE]") === true);
  aiDown = true;
  const f2 = await findSourceForClaim(ws.id, cit.id, admin.id);
  check("no AI: it says so, and offers nothing", f2?.candidates.length === 0 && !!f2.problem?.includes("no AI model answered"), f2);
  aiDown = false; searchDown = true;
  const f3 = await findSourceForClaim(ws.id, cit.id, admin.id);
  check("no search answered: it says so, never 'none backs it'", f3?.read === 0 && !!f3.problem?.includes("didn't answer"), f3);
  check("another workspace's claim isn't found", (await findSourceForClaim("nope", cit.id, admin.id)) === null);
} finally {
  await db.workspace.deleteMany({ where: { id: ws.id } });
  await db.user.deleteMany({ where: { id: admin.id } });
}
console.log(`brand check and sources on a database: ${pass} passed, ${fail} failed`);
await db.$disconnect();
process.exit(fail ? 1 : 0);
