/** Who hears about a direct message, against a THROWAWAY database: `DATABASE_URL=… npm run eval:message-notices-db`. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
const out: string[] = [];
globalThis.fetch = (async (u: string | URL | Request) => { out.push(String(u instanceof Request ? u.url : u)); return new Response("not in this test", { status: 503 }); }) as typeof fetch;
const { db } = await import("../src/lib/db");
const { recordInbox } = await import("../src/lib/zernio/notices-apply");
const { markAnswered, remindAboutMessages, tellAboutArrival } = await import("../src/lib/social/message-notices-run");
const { placeComments } = await import("../src/lib/social/comment-place");
const { watchReviews } = await import("../src/lib/social/review-watch");
const { settleNotices } = await import("../src/lib/notice-settle-run");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const ws = await db.workspace.create({ data: { name: `Messages ${tag}` } });
const [ann, bob, vic] = await Promise.all(["ann", "bob", "vic"].map((x) => db.user.create({ data: { email: `${x}-${tag}@example.com`, name: x } })));
for (const [userId, role] of [[ann.id, "ADMIN"], [bob.id, "EDITOR"], [vic.id, "VIEWER"]] as const) await db.membership.create({ data: { workspaceId: ws.id, userId, role, status: "active" } });
const rows = (userId?: string) => db.notification.findMany({ where: { workspaceId: ws.id, ...(userId ? { userId } : {}) }, orderBy: { createdAt: "asc" } });
let seq = 0;
const arrive = (o: object = {}) => recordInbox(ws.id, `m${tag}-${++seq}`, { kind: "message", platform: "Facebook", accountId: "acc", threadId: "t_1", authorName: "Jo Baker", preview: `Hello ${seq}`, ...o }, false);
const age = (threadId: string, hours: number) => db.socialInboxEvent.updateMany({ where: { workspaceId: ws.id, threadId }, data: { receivedAt: new Date(Date.now() - hours * 3_600_000) } });
try {
  await arrive(); await arrive();
  let all = await rows();
  check("⚠ two lines in a row are one notice each, for those who can answer", all.length === 2 && !all.some((r) => r.userId === vic.id), all.map((r) => r.title));
  check("…with its words, opening the thread", all.every((r) => r.body?.startsWith("“Hello 2”") && r.url === "/social/engage?dm=t_1&acct=acc"), all[0]);
  check("nobody is emailed about it", all.every((r) => !r.emailedAt) && out.length === 0, out);
  await arrive();
  all = await rows();
  check("another message while it is unread changes its words, and adds none", all.length === 2 && all.every((r) => r.body?.startsWith("“Hello 3”")));
  const again = await recordInbox(ws.id, `m${tag}-${seq}`, { kind: "message", platform: "facebook", accountId: "acc", threadId: "t_1", authorName: "Jo Baker", preview: "Hello again" }, false);
  check("⚠ a redelivery tells nobody", again.body.ignored === "already recorded" && (await rows()).length === 2);
  await db.notification.updateMany({ where: { workspaceId: ws.id, userId: bob.id }, data: { readAt: new Date() } });
  await arrive();
  check("who has looked hears about the next one; who hasn't has one still", (await rows(bob.id)).length === 2 && (await rows(ann.id)).length === 1);
  check("still waiting: nothing closes", (await settleNotices(ws.id)) === 0);
  // Bob's first notice was read; Ann still has hers. Two days on, Jo writes again.
  const old = async (kind: string) => db.notification.updateMany({ where: { workspaceId: ws.id, kind, readAt: null }, data: { createdAt: new Date(Date.now() - 48 * 3_600_000) } });
  await old("message"); await arrive();
  const anns = await rows(ann.id);
  check("⚠ days later it is news again: a new notice on top, the old one closed", anns.length === 2 && anns[0].settled === "A newer notice says the same." && !anns[1].readAt && anns[1].body?.startsWith(`“Hello ${seq}”`) === true && Date.now() - anns[1].createdAt.getTime() < 60_000, anns.map((r) => [r.title, r.settled]));
  await db.notification.deleteMany({ where: { workspaceId: ws.id, settled: "A newer notice says the same." } });
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: "acc", platform: "facebook", status: "connected", username: "ourpage", displayName: "Our Page" } });
  const own = await Promise.all(["Our Page", "@OurPage"].map((authorName) => arrive({ kind: "comment", threadId: "post0", authorName })));
  check("⚠ our own comment under our post tells nobody", own.every((r) => r.body.ignored === "our own comment") && !(await rows()).some((r) => r.entityId === "post0"), own);
  await arrive({ kind: "comment", threadId: "post1" });
  const under = async (id = ann.id) => (await rows(id)).filter((r) => r.kind === "post_comment");
  check("a comment is a notice of its own, opening the post", (await rows()).length === 5 && (await under())[0]?.title === "Jo Baker commented on your Facebook post" && (await under())[0].url === "/social/engage?post=post1&acct=acc", await under());
  await arrive({ kind: "comment", threadId: "post1", authorName: "Lee" });
  check("⚠ a second one under the same post is counted, not added", (await under()).length === 1 && (await under())[0].title === "2 comments are waiting on your Facebook post", await under());
  await markAnswered(ws.id, "post1", "Jo Baker");
  check("⚠ one of two answered: the notice stays", (await settleNotices(ws.id)) === 0);
  check("answering one person's comment leaves another's waiting", (await db.socialInboxEvent.findMany({ where: { workspaceId: ws.id, threadId: "post1", readAt: null } })).map((x) => x.authorName).join() === "Lee");
  await markAnswered(ws.id, "t_1");
  check("⚠ a reply clears what had arrived in its thread, and no other", (await db.socialInboxEvent.count({ where: { workspaceId: ws.id, readAt: null } })) === 1);
  await markAnswered(ws.id, "post1", "Lee");
  await settleNotices(ws.id);
  check("…and the notices close, with why", (await rows()).every((r) => r.readAt) && (await rows(ann.id))[0].settled === "Somebody answered it or marked it as read.");

  // Marked at 10:05 on a page drawn at 10:00: what came at 10:04 was never seen.
  await arrive({ threadId: "t_late" });
  const drawn = new Date();
  await db.socialInboxEvent.updateMany({ where: { workspaceId: ws.id, threadId: "t_late" }, data: { receivedAt: new Date(drawn.getTime() - 60_000) } });
  await new Promise((r) => setTimeout(r, 20));
  await arrive({ threadId: "t_late", preview: "One more thing" });
  await markAnswered(ws.id, "t_late", undefined, drawn);
  const unseen = await db.socialInboxEvent.findMany({ where: { workspaceId: ws.id, threadId: "t_late", readAt: null } });
  check("⚠ a message that came after the page was drawn stays waiting", unseen.length === 1 && unseen[0].preview === "One more thing" && (await settleNotices(ws.id)) === 0, unseen);
  await db.socialInboxEvent.deleteMany({ where: { workspaceId: ws.id, threadId: "t_late" } });
  await db.notification.deleteMany({ where: { workspaceId: ws.id, entityId: "t_late" } });

  await arrive({ kind: "review", platform: "googlebusiness", threadId: "rev/1", preview: "★☆☆☆☆ 1/5 — Nobody came." });
  const rated = (await rows()).filter((r) => r.kind === "customer_review");
  check("a review tells who can answer, once each, and emails nobody", rated.length === 2 && rated[0].title === "New review from Jo Baker on Google" && rated[0].url === "/social/engage?review=rev%2F1" && !rated.some((r) => r.emailedAt), rated);
  // The hourly look: Google's list holds the one a notice brought, a new one, and another company's.
  await db.workspace.update({ where: { id: ws.id }, data: { zernioProfileId: `prof${tag}` } });
  await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: "goog", platform: "googlebusiness", status: "connected" } });
  const g = (id: string, o: object = {}) => ({ id, platform: "googlebusiness", accountId: "goog", accountUsername: null, reviewerName: "Kim", text: `About ${id}`, created: new Date(Date.now() - 3_600_000).toISOString(), rating: 2, hasReply: false, replyText: null, reviewUrl: null, locationName: null, ...o });
  let reviews = [g("g1"), g("theirs", { accountId: "another-company" })];
  const asked: string[] = [];
  const read = (async (q: { workspaceId: string }) => { asked.push(q.workspaceId); return q.workspaceId === ws.id ? reviews : []; }) as unknown as Parameters<typeof watchReviews>[1];
  const about = async (id: string) => (await rows(ann.id)).filter((r) => r.entityId === id);
  check("⚠ a review nobody announced is found, and another company's isn't ours", (await watchReviews(new Date(), read)) === 1 && (await about("g1"))[0]?.body?.startsWith("★★☆☆☆ 2/5 — About g1") === true && !(await about("theirs")).length, { asked, a: await about("g1") });
  check("found once", (await watchReviews(new Date(), read)) === 0 && (await about("g1")).length === 1);
  const late = await recordInbox(ws.id, `late${tag}`, { kind: "review", platform: "googlebusiness", accountId: "goog", threadId: "accounts/1/reviews/g1", authorName: "Kim", preview: "★★☆☆☆ 2/5 — About g1" }, true);
  check("⚠ a notice that comes after it, under another id, is the same review", late.body.ignored !== undefined && (await rows(ann.id)).filter((r) => r.kind === "customer_review").length === 2, late);
  // A notice names a review one way, the list another: Engage knows the list's name.
  await recordInbox(ws.id, `other${tag}`, { kind: "review", platform: "googlebusiness", accountId: "goog", threadId: "accounts/1/reviews/g2", authorName: "Kim", preview: "★★☆☆☆ 2/5 — About g2" }, false);
  await db.socialInboxItemState.create({ data: { workspaceId: ws.id, kind: "review", targetId: "g3", state: "aside", actorId: ann.id } });
  reviews = [g("g1"), g("g2"), g("g3")];
  const more = await watchReviews(new Date(), read);
  const named = await about("g2");
  check("⚠ a review told under another name takes the list's, so its notice opens it and can close", more === 0 && named.length === 1 && named[0].url === "/social/engage?review=g2" && !(await about("accounts/1/reviews/g2")).length, { more, named });
  check("⚠ one somebody already set aside in Engage is not announced after it", !(await about("g3")).length);
  await markAnswered(ws.id, "g2"); await settleNotices(ws.id);
  check("…and closes when it is answered", !!(await about("g2"))[0].settled);
  reviews = [g("g1", { hasReply: true })];
  await watchReviews(new Date(), read); await settleNotices(ws.id);
  check("answered on Google itself: its notice closes", !!(await about("g1"))[0].settled);
  check("a list that can't be read harms nothing", (await watchReviews(new Date(), (async () => { throw new Error("503"); }) as unknown as typeof read)) === 0);

  {
    // LinkedIn has several ids for one post: the notice used one, the list another.
    await arrive({ kind: "comment", platform: "linkedin", accountId: "li", threadId: "urn:li:activity:1", authorName: "Kay", preview: "Good to  see\nthis" });
    await arrive({ kind: "comment", platform: "linkedin", accountId: "li", threadId: "urn:li:activity:9", authorName: "Kay", preview: "Not there any more" });
    const p = (id: string, accountId: string, commentCount = 1) => ({ id, accountId, commentCount }), read: string[] = [];
    const deps = {
      posts: async () => ({ rows: [p("urn:li:share:0", "li", 0), p("urn:li:share:7", "li"), p("urn:li:share:8", "li"), p("other", "theirs")], failed: [] }),
      comments: async (q: { postId: string }) => { read.push(q.postId); return [{ authorName: q.postId.endsWith("7") ? "Someone else" : "Kay", authorUsername: null, message: "Good to see this", replies: [] }]; },
    } as unknown as Parameters<typeof placeComments>[1];
    const moved = await placeComments(ws.id, deps), of = async (id: string) => (await rows()).filter((r) => r.kind === "post_comment" && r.entityId === id);
    const here = await of("urn:li:share:8");
    check("⚠ a comment told under another id of its post is filed under the list's, by who wrote it and what", moved.get("urn:li:activity:1") === "urn:li:share:8" && moved.size === 1 && here.length > 0 && here.every((r) => r.url === "/social/engage?post=urn%3Ali%3Ashare%3A8&acct=li") && !(await of("urn:li:activity:1")).length, { moved: [...moved], here });
    check("⚠ …one that stands nowhere stays as it was, and no other company's post is read", (await of("urn:li:activity:9")).length > 0 && !read.includes("other") && !read.includes("urn:li:share:0"), read);
    await markAnswered(ws.id, "urn:li:share:8"); await markAnswered(ws.id, "urn:li:activity:9"); await settleNotices(ws.id);
    check("…and its notice closes when it is dealt with", (await of("urn:li:share:8")).every((r) => r.settled));
  }

  await db.engageAssignment.create({ data: { workspaceId: ws.id, kind: "comment", targetId: "post2", assigneeId: bob.id } });
  await Promise.all(Array.from({ length: 12 }, (_, i) => arrive({ kind: "comment", threadId: "post2", authorName: `P${i}` })));
  const busy = (await rows()).filter((r) => r.entityId === "post2");
  check("⚠ twelve at once under a post given to Bob: one notice, his, counting them all", busy.length === 1 && busy[0].userId === bob.id && busy[0].title === "12 comments are waiting on your Facebook post", busy.map((r) => [r.userId === bob.id, r.title]));
  await markAnswered(ws.id, "rev/1");
  await db.socialInboxEvent.updateMany({ where: { workspaceId: ws.id, threadId: "post2" }, data: { readAt: new Date() } });
  await settleNotices(ws.id);
  check("answered and marked: both close", (await rows()).filter((r) => r.kind !== "message").every((r) => r.settled));

  await db.engageAssignment.create({ data: { workspaceId: ws.id, kind: "conversation", targetId: "t_2", assigneeId: bob.id } });
  await arrive({ threadId: "t_2" });
  const mine = async (id: string, thread: string) => (await rows(id)).filter((r) => r.entityId === thread);
  check("a thread given to someone tells only them", (await mine(bob.id, "t_2")).length === 1 && (await mine(ann.id, "t_2")).length === 0);
  await db.membership.updateMany({ where: { workspaceId: ws.id, userId: bob.id }, data: { status: "revoked" } });
  await arrive({ threadId: "t_2" });
  check("⚠ …and everybody once they have left", (await mine(ann.id, "t_2")).length === 1);
  await db.membership.updateMany({ where: { workspaceId: ws.id, userId: bob.id }, data: { status: "active" } });
  await db.engageAssignment.deleteMany({ where: { workspaceId: ws.id } });
  await Promise.all([1, 2, 3].map(() => tellAboutArrival(ws.id, { kind: "message", platform: "facebook", accountId: "acc", threadId: "t_3", authorName: "Sam", preview: "Hi" })));
  check("three at the same moment: one notice each", (await mine(ann.id, "t_3")).length === 1);
  const pair = ["One", "Two"].map((preview, i) => ({ kind: "message", platform: "facebook", accountId: "acc", threadId: "t_4", authorName: "Sam", preview, eventId: `two${tag}-${i}`, receivedAt: new Date(Date.now() - 50 + i * 20) }));
  await db.socialInboxEvent.createMany({ data: pair.map((x) => ({ workspaceId: ws.id, ...x })) });
  // The later one has its turn first.
  for (const x of [...pair].reverse()) await tellAboutArrival(ws.id, x);
  check("⚠ of two at once the later one's words are kept", (await mine(ann.id, "t_4"))[0].body?.startsWith("“Two”") === true, (await mine(ann.id, "t_4"))[0]);

  // ── The last call ──
  await db.notification.deleteMany({ where: { workspaceId: ws.id } });
  await db.socialInboxEvent.deleteMany({ where: { workspaceId: ws.id } });
  await arrive({ threadId: "fb" }); await arrive({ threadId: "li", platform: "linkedin" }); await arrive({ threadId: "old" }); await arrive({ threadId: "seen" }); await arrive({ threadId: "c", kind: "comment" });
  check("just arrived: no last call", (await remindAboutMessages()) === 0);
  for (const t of ["fb", "li", "seen", "c"]) await age(t, 22);
  await age("old", 25);
  await db.socialInboxEvent.updateMany({ where: { workspaceId: ws.id, threadId: "seen" }, data: { readAt: new Date() } });
  const [one, two] = await Promise.all([remindAboutMessages(), remindAboutMessages()]);
  const fb = await mine(ann.id, "fb");
  check("⚠ one last call, for the one still waiting on Facebook, even from two servers", one + two === 1 && fb.length === 2 && fb[1].title === "About 2 hours left to answer Jo Baker on Facebook", { one, two, t: fb.map((r) => r.title) });
  check("it takes the first notice's place", fb[0].settled === "A newer notice says the same." && !fb[1].readAt);
  check("said once", (await remindAboutMessages()) === 0);
  await arrive({ threadId: "fb" });
  await age("fb", 22);
  check("they wrote again: the time runs from there, and there is one more call", (await remindAboutMessages()) === 1);
  await arrive({ threadId: "fb2" });
  await age("fb2", 22);
  const answered = (async () => [{ direction: "outgoing", createdAt: new Date(Date.now() - 3_600_000).toISOString(), isDeleted: false }]) as unknown as Parameters<typeof remindAboutMessages>[1];
  check("⚠ answered in Facebook's own app: no last call, and it no longer waits", (await remindAboutMessages(new Date(), answered)) === 0 && (await db.socialInboxEvent.count({ where: { workspaceId: ws.id, threadId: "fb2", readAt: null } })) === 0);
  await arrive({ threadId: "fb" });
  await age("fb", 22);
  await db.workspace.update({ where: { id: ws.id }, data: { deletedAt: new Date() } });
  await db.webhookReceipt.deleteMany({ where: { source: "reply-reminder" } });
  check("a deleted workspace is told nothing", (await remindAboutMessages()) === 0);
  const told = await db.notification.count({ where: { workspaceId: ws.id } });
  await arrive({ threadId: "t_gone" });
  check("⚠ …nor about what arrives in it, which is kept for a restore", (await db.notification.count({ where: { workspaceId: ws.id } })) === told && (await db.socialInboxEvent.count({ where: { workspaceId: ws.id, threadId: "t_gone" } })) === 1);
  check("nothing left this machine", out.length === 0, out);
} finally {
  await db.webhookReceipt.deleteMany({ where: { source: "reply-reminder" } });
  await db.workspace.deleteMany({ where: { id: ws.id } });
  await db.user.deleteMany({ where: { id: { in: [ann.id, bob.id, vic.id] } } });
}
console.log(bad ? `${bad} of ${n} failed` : `message-notices-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
