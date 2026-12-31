/** Who hears about a direct message, against a THROWAWAY database: `DATABASE_URL=… npm run eval:message-notices-db`. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
const out: string[] = [];
globalThis.fetch = (async (u: string | URL | Request) => { out.push(String(u instanceof Request ? u.url : u)); return new Response("not in this test", { status: 503 }); }) as typeof fetch;
const { db } = await import("../src/lib/db");
const { recordInbox } = await import("../src/lib/zernio/notices-apply");
const { markAnswered, remindAboutMessages, tellAboutMessage } = await import("../src/lib/social/message-notices-run");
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
  await arrive({ kind: "comment", threadId: "post1" });
  check("a comment isn't a message", (await rows()).length === 3);
  await arrive({ kind: "comment", threadId: "post1", authorName: "Lee" });
  await markAnswered(ws.id, "post1", "Jo Baker");
  check("answering one person's comment leaves another's waiting", (await db.socialInboxEvent.findMany({ where: { workspaceId: ws.id, threadId: "post1", readAt: null } })).map((x) => x.authorName).join() === "Lee");
  await markAnswered(ws.id, "t_1");
  check("⚠ a reply clears what had arrived in its thread, and no other", (await db.socialInboxEvent.count({ where: { workspaceId: ws.id, readAt: null } })) === 1);
  await settleNotices(ws.id);
  check("…and the notices close, with why", (await rows()).every((r) => r.readAt) && (await rows(ann.id))[0].settled === "Somebody answered it or marked it as read.");

  await db.engageAssignment.create({ data: { workspaceId: ws.id, kind: "conversation", targetId: "t_2", assigneeId: bob.id } });
  await arrive({ threadId: "t_2" });
  const mine = async (id: string, thread: string) => (await rows(id)).filter((r) => r.entityId === thread);
  check("a thread given to someone tells only them", (await mine(bob.id, "t_2")).length === 1 && (await mine(ann.id, "t_2")).length === 0);
  await db.membership.updateMany({ where: { workspaceId: ws.id, userId: bob.id }, data: { status: "revoked" } });
  await arrive({ threadId: "t_2" });
  check("⚠ …and everybody once they have left", (await mine(ann.id, "t_2")).length === 1);
  await db.membership.updateMany({ where: { workspaceId: ws.id, userId: bob.id }, data: { status: "active" } });
  await db.engageAssignment.deleteMany({ where: { workspaceId: ws.id } });
  await Promise.all([1, 2, 3].map(() => tellAboutMessage(ws.id, { platform: "facebook", accountId: "acc", threadId: "t_3", authorName: "Sam", preview: "Hi" })));
  check("three at the same moment: one notice each", (await mine(ann.id, "t_3")).length === 1);
  await Promise.all(["One", "Two"].map((preview) => tellAboutMessage(ws.id, { platform: "facebook", accountId: "acc", threadId: "t_4", authorName: "Sam", preview })));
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
  check("nothing left this machine", out.length === 0, out);
} finally {
  await db.webhookReceipt.deleteMany({ where: { source: "reply-reminder" } });
  await db.workspace.deleteMany({ where: { id: ws.id } });
  await db.user.deleteMany({ where: { id: { in: [ann.id, bob.id, vic.id] } } });
}
console.log(bad ? `${bad} of ${n} failed` : `message-notices-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
