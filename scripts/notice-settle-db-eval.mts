/** Notices closing themselves, against a THROWAWAY database: `DATABASE_URL=… npm run eval:notice-settle-db`. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
globalThis.fetch = (async () => new Response("not in this test", { status: 503 })) as typeof fetch;
const { db } = await import("../src/lib/db");
const { notify, unreadCount } = await import("../src/lib/notify");
const { IMPORT_BATCH, importBatchId, settleAllNotices, settleNotices } = await import("../src/lib/notice-settle-run");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const ws = await db.workspace.create({ data: { name: `Notices ${tag}` } }), other = await db.workspace.create({ data: { name: `Other ${tag}` } });
const [ann, bob] = await Promise.all(["ann", "bob"].map((x) => db.user.create({ data: { email: `${x}-${tag}@example.com`, name: x } })));
for (const [workspaceId, userId] of [[ws.id, ann.id], [ws.id, bob.id], [other.id, ann.id]]) await db.membership.create({ data: { workspaceId, userId, role: "ADMIN", status: "active" } });
const rows = (userId: string, entityId?: string) => db.notification.findMany({ where: { workspaceId: ws.id, userId, ...(entityId ? { entityId } : {}) }, orderBy: { createdAt: "asc" } });
const age = (id: string, days: number) => db.notification.updateMany({ where: { entityId: id }, data: { createdAt: new Date(Date.now() - days * 86_400_000) } });
try {
  const post = await db.socialPost.create({ data: { workspaceId: ws.id, text: "Plan early.", status: "draft", approval: "pending" } });
  const ask = () => notify({ workspaceId: ws.id, kind: "approval_needed", title: "A social post is waiting for approval", path: `/social/approvals?open=${post.id}`, entityType: "social_post", entityId: post.id });
  await ask();
  await settleNotices(ws.id);
  check("⚠ a post still waiting stays unread for both", (await unreadCount(ws.id, ann.id)) === 1 && (await unreadCount(ws.id, bob.id)) === 1);
  await db.socialPost.update({ where: { id: post.id }, data: { approval: "approved", approvedById: bob.id } });
  check("one person's look closes only theirs", (await settleNotices(ws.id, ann.id)) === 1 && (await unreadCount(ws.id, ann.id)) === 0 && (await unreadCount(ws.id, bob.id)) === 1);
  await settleAllNotices();
  const [mine] = await rows(bob.id, post.id);
  check("the sweep closes the rest, with why, and keeps the notice", !!mine.readAt && mine.settled === "The post was approved.", mine);
  await db.socialPost.update({ where: { id: post.id }, data: { approval: "pending" } });
  await ask();
  check("⚠ asked for again the same day: it opens again, as one notice", (await rows(bob.id, post.id)).length === 1 && (await unreadCount(ws.id, bob.id)) === 1 && (await rows(bob.id, post.id))[0].settled === null);
  await db.notification.updateMany({ where: { workspaceId: ws.id, userId: ann.id }, data: { readAt: new Date(), settled: null } });
  await ask();
  check("one a person read isn't opened again", (await unreadCount(ws.id, ann.id)) === 0);

  const article = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Guide", status: "draft_review", body: "<p>Plan early.</p>" } });
  const cit = await db.blogCitation.create({ data: { postId: article.id, claim: "About 40% are late." } });
  const miss = (id: string) => notify({ workspaceId: ws.id, kind: "generation_failed", title: 'No source found for a claim in "Guide"', path: `/blog/${article.id}`, entityType: "blog_post", entityId: id, userIds: [ann.id] });
  await miss(cit.id); await age(cit.id, 5); await miss(cit.id); await age(cit.id, 3); await miss(cit.id);
  await settleNotices(ws.id);
  const said = await rows(ann.id, cit.id);
  check("said every day: the newest stays, the others give way to it", said.length === 3 && said.filter((r) => !r.readAt).length === 1 && !said[2].readAt && said[0].settled === "A newer notice says the same.", said.map((r) => [r.createdAt, r.settled]));
  await db.blogCitation.update({ where: { id: cit.id }, data: { verified: true } });
  await settleNotices(ws.id);
  check("sourced: the last one closes too", (await rows(ann.id, cit.id))[2].settled === "The claim has a source.");

  const theirs = await db.socialPost.create({ data: { workspaceId: other.id, text: "Theirs", status: "posted", approval: "approved" } });
  await notify({ workspaceId: other.id, kind: "publish_failed", title: "A social post didn't go out on facebook", path: "/social", entityType: "social_post", entityId: theirs.id });
  await settleNotices(ws.id);
  check("another workspace's notices are its own", (await unreadCount(other.id, ann.id)) === 1);
  await settleAllNotices();
  check("the sweep reaches every workspace", (await unreadCount(other.id, ann.id)) === 0);

  await notify({ workspaceId: ws.id, kind: "comment", title: 'New comment on "Guide"', path: `/blog/${article.id}`, entityType: "blog_post", entityId: article.id, userIds: [bob.id] });
  await notify({ workspaceId: ws.id, kind: "account_broken", title: "Instagram can't publish", path: "/admin/connections", entityType: "zernioAccount", userIds: [bob.id] });
  const acc = await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `a${tag}`, platform: "instagram", needsReconnection: true, healthCheckedAt: new Date(Date.now() + 60_000) } });
  await settleNotices(ws.id);
  const open = (await rows(bob.id)).filter((r) => !r.readAt).map((r) => r.kind).sort().join();
  check("⚠ a comment and a broken account stay", open === "account_broken,approval_needed,comment", open);
  await db.zernioAccount.update({ where: { id: acc.id }, data: { needsReconnection: false } });
  await db.socialPost.delete({ where: { id: post.id } });
  await settleNotices(ws.id);
  check("reconnected, and deleted", (await rows(bob.id)).filter((r) => !r.readAt).map((r) => r.kind).join() === "comment");
  check("nothing left to do, nothing done", (await settleNotices(ws.id)) === 0);
  // One lost connection is one notice, whatever order the legs come back in, and names the networks as people do.
  const { alertSendFailure } = await import("../src/lib/social/send-alerts");
  const lost = "Creating the post failed (HTTP 404): One or more accounts do not belong to this user";
  for (const order of [["twitter", "facebook"], ["facebook", "twitter"]]) {
    const p = await db.socialPost.create({ data: { workspaceId: ws.id, text: "Plan early.", status: "failed", targets: { create: order.map((provider, i) => ({ provider, accountId: `x${i}`, status: "failed", error: lost })) } } });
    await alertSendFailure(p.id);
  }
  const broke = (await rows(bob.id)).filter((r) => r.entityType === "social_account");
  check("one lost connection, one notice, in the networks' own names", broke.length === 1 && broke[0].title === "Facebook and X (Twitter) need reconnecting" && broke[0].body!.includes("this user. Reconnect the accounts"), broke.map((r) => [r.title, r.entityId]));
  check("…and the posts' own notices name them too", (await rows(bob.id)).filter((r) => r.kind === "publish_failed").every((r) => r.title === "A social post didn't go out on Facebook and X (Twitter)"), (await rows(bob.id)).filter((r) => r.kind === "publish_failed").map((r) => r.title));
  await db.notification.deleteMany({ where: { workspaceId: ws.id, userId: bob.id, kind: { not: "comment" } } });
  // Posts held in one go: each notice follows its own posts, whatever else waits.
  const held = (text: string, source: string) => db.socialPost.create({ data: { workspaceId: ws.id, text, status: "draft", approval: "pending", source, createdById: ann.id } });
  const other1 = await held("An old one nobody decided", "manual"), sheet = [await held("Row 1", "import"), await held("Row 2", "import")], cap = await held("A caption", "captions"), fed = await held("From a feed", "rss");
  const cb = await db.captionBatch.create({ data: { workspaceId: ws.id, scenario: "campaign", title: "B", input: "{}", items: JSON.stringify([{ postId: null }, { postId: cap.id }]) } });
  const feed = await db.rssFeed.create({ data: { workspaceId: ws.id, url: `https://example.com/${tag}`, items: { create: { guid: "g", title: "T", postId: fed.id } } } });
  const said3 = (entityType: string, entityId: string) => notify({ workspaceId: ws.id, kind: "approval_needed", title: `${entityType} waiting`, path: "/social/approvals", entityType, entityId, userIds: [bob.id] });
  await said3(IMPORT_BATCH, importBatchId(ann.id, sheet[0].createdAt, sheet[1].createdAt)); await said3("caption_batch", cb.id); await said3("rss_feed", feed.id);
  const waiting = async () => { await settleNotices(ws.id); return (await rows(bob.id)).filter((r) => !r.readAt && r.kind === "approval_needed").map((r) => r.entityType).sort().join(); };
  const yes = (id: string) => db.socialPost.update({ where: { id }, data: { approval: "approved" } });
  const all = await waiting();
  await yes(sheet[0].id);
  const half = await waiting();
  await yes(sheet[1].id);
  const noSheet = await waiting();
  await yes(cap.id); await db.socialPost.delete({ where: { id: fed.id } });
  check("⚠ a spreadsheet, captions and a feed each close with their own posts, whatever older one still waits", all === "caption_batch,rss_feed,social_import" && half === all && noSheet === "caption_batch,rss_feed" && (await waiting()) === "" && (await db.socialPost.count({ where: { id: other1.id, approval: "pending" } })) === 1, [all, half, noSheet]);
  await db.notification.deleteMany({ where: { workspaceId: ws.id, userId: bob.id, kind: { not: "comment" } } });
  await db.workspace.update({ where: { id: ws.id }, data: { deletedAt: new Date() } });
  await db.blogPost.delete({ where: { id: article.id } });
  await settleAllNotices();
  check("a deleted workspace is left as it was", (await unreadCount(ws.id, bob.id)) === 1);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [ann.id, bob.id] } } });
}
console.log(bad ? `${bad} of ${n} failed` : `notice-settle-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
