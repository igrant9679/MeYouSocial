/** Put it on the website, against a THROWAWAY database: `DATABASE_URL=… npm run eval:web-handoff-db`. */
if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const { db } = await import("../src/lib/db");
const { shareToken, makeApprovalLink } = await import("../src/lib/share-links");
const { bodyHash, lostDay, returnToReviewAfterEdit } = await import("../src/lib/blog-gates");
const { cantHandOff, handedPage, handoffPage, handoffsFor, takeLive, tellDaysThatCame, textOf } = await import("../src/lib/web-handoff-data");
const { HANDOFF_KIND } = await import("../src/lib/web-handoff");
const { getInboxLists } = await import("../src/lib/inbox");
const { askedPage } = await import("../src/lib/ask-expert-data");
const { articleFile, textPictures } = await import("../src/lib/article-file");
const { NextRequest } = await import("next/server");
const files = await import("../src/app/api/article-handoff/[token]/route");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `hand-${tag}@example.com`, name: "Ana Admin" } });
const second = await db.user.create({ data: { email: `hand2-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Hand ${tag}`, memberships: { create: [{ userId: user.id, role: "ADMIN" }, { userId: second.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Hand other ${tag}` } });
const BODY = "<h1>Grant forms</h1><h2>Forms</h2><p>Text for the site.</p><script>alert(1)</script>";
// An admin's override covers this text, so nothing holds it.
const finished = (title: string, body = BODY, workspaceId = ws.id) =>
  db.blogPost.create({ data: { workspaceId, title, slug: "Grant Forms!", status: "final_approval", body, metaDescription: "About forms", gateOverrideAt: new Date(), gateOverrideHash: bodyHash(body) } });
const again = (id: string) => db.blogPost.findUniqueOrThrow({ where: { id } });
try {
  const post = await finished("Grant forms");
  const held = await finished("Held", "<p>Forty percent [NEEDS SOURCE].</p>");
  const review = await db.blogPost.create({ data: { workspaceId: ws.id, title: "In review", status: "draft_review", body: BODY } });
  const live = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Older", status: "published", body: BODY, publishedUrl: "https://example.org/blog/older" } });
  const theirs = await finished("Not yours", BODY, other.id);
  const make = (postId = post.id, days = 14, kind: "article-handoff" | "article-questions" = HANDOFF_KIND) => makeApprovalLink({ workspaceId: ws.id, kind, targetKey: postId, label: "Kira", days, userId: user.id });
  const get = async (token: string, as: string) => files.GET(new NextRequest(`http://localhost/api/article-handoff/x?as=${as}`), { params: Promise.resolve({ token }) });

  check("a finished article can be handed over", (await cantHandOff(ws.id, await again(post.id))) === null, await cantHandOff(ws.id, await again(post.id)));
  for (const [what, p, why] of [["one held by a marker", held, /can't go out yet/], ["one in review", review, /isn't at final approval/], ["a live one", live, /already published/]] as const) {
    const said = await cantHandOff(ws.id, await again(p.id));
    check(`…${what} can't, and says why`, !!said && why.test(said), said);
  }

  const lists = () => getInboxLists(ws.id, { admin: true, editor: true, userId: user.id });
  let inbox = await lists();
  check("the Inbox lists the finished article, not the held one, and counts it", inbox.website.map((w) => w.id).join() === post.id && inbox.articles.some((a) => a.id === held.id) && inbox.counts.website === 1, inbox.website);
  await db.inboxSnooze.createMany({ data: [user.id, second.id].map((userId) => ({ workspaceId: ws.id, userId, itemKey: `article:${post.id}`, until: new Date(Date.now() + 86_400_000) })) });
  inbox = await lists();
  check("set aside, it leaves the list and the count", inbox.website.length === 0 && inbox.counts.website === 0 && inbox.snoozed[0]?.label === "Article: Grant forms");

  const first = await make();
  const token = shareToken((await make()).id);
  check("a new link turns the older off", (await handoffPage(shareToken(first.id))) === null);
  check("who has it shows, and not to another workspace", (await handoffsFor(ws.id, [post.id])).get(post.id)?.name === "Kira" && (await handoffsFor(other.id, [post.id])).size === 0);
  const page = await handoffPage(token);
  check("the page is ready, and says who asks", page?.state === "ready" && page.senderName === "Ana Admin" && page.post.id === post.id);
  check("another signature opens nothing", (await handoffPage(`${token.split(".")[0]}.${token.split(".")[1].split("").reverse().join("")}`)) === null);
  const ask = shareToken((await make(post.id, 14, "article-questions")).id);
  check("another kind of link opens nothing here, nor this one there", (await handoffPage(ask)) === null && (await askedPage(token)) === null && (await get(ask, "body")).status === 404);
  check("an expired link opens nothing", (await handoffPage(shareToken((await make(live.id, -1)).id))) === null);

  const body = await get(token, "body");
  const text = await body.text();
  check("the text to paste: no title, no script, and nothing of it runs on our address", body.status === 200 && text.includes("Text for the site.") && !/<h1|<script/.test(text) && body.headers.get("content-type")!.startsWith("text/plain"), text);
  const file = await get(token, "file");
  check("the file: title, description and a safe name", file.headers.get("content-disposition") === 'attachment; filename="grant-forms.html"' && /<h1>Grant forms<\/h1>/.test(await file.text()) && (await articleFile(ws, post.id))!.html.includes('content="About forms"'));
  check("the pictures inside the text: ours, once each, in order, with their words", JSON.stringify(textPictures('<p><img alt="A &amp; B" src="/uploads/a.png"><img src="https://cdn.example.org/x.png"><img src="/api/files/gdrive%3Ax"/><img src="/uploads/a.png"></p>')) === JSON.stringify([{ url: "/uploads/a.png", alt: "A & B" }, { url: "/api/files/gdrive%3Ax", alt: "" }]));
  check("no picture, or an unknown ask: nothing", (await get(token, "picture")).status === 404 && (await get(token, "all")).status === 404);
  check("another workspace's article never comes out of this one", (await articleFile(ws, theirs.id)) === null);

  // The team takes the article back while the link is out.
  await db.blogPost.update({ where: { id: post.id }, data: { status: "draft_review" } });
  check("changed again: the page waits and gives no text", (await handoffPage(token))?.state === "wait" && (await get(token, "body")).status === 404 && (await get(token, "file")).status === 404);
  await db.blogPost.update({ where: { id: post.id }, data: { status: "final_approval" } });

  check("a wrong address is refused and the link stays open", !(await takeLive(token, "https://example.org/")).ok && !(await takeLive(token, "https://www.example.org/blog/older/")).ok && !(await takeLive(token, "javascript:alert(1)")).ok && (await handoffPage(token)) !== null);
  // They copied it days ago; the team then edits it, and they come back to say where it went live.
  await get(token, "body");
  const later = BODY.replace("Text for", "Later text for");
  await db.blogPost.update({ where: { id: post.id }, data: { body: later, gateOverrideHash: bodyHash(later) } });
  const back = await handoffPage(token);
  check("changed since they copied it: the page asks them to copy it again", back?.state === "ready" && back.older === true && back.copied === textOf({ title: post.title, body: BODY }));
  check("…and which text it was isn't an answer", (await handoffsFor(ws.id, [post.id])).get(post.id)?.live === null && (await handedPage(token)) === null);
  await db.blogPost.update({ where: { id: post.id }, data: { body: BODY, gateOverrideHash: bodyHash(BODY) } });
  check("…put back as it was: nothing to copy again", (await handoffPage(token))?.older === false);

  const approve = await makeApprovalLink({ workspaceId: ws.id, kind: "article-approval", targetKey: post.id, label: "Client", days: 7, userId: user.id });
  check("while a client is reading it, it can't be handed over and the page waits", /client/i.test((await cantHandOff(ws.id, await again(post.id))) ?? "") && (await handoffPage(token))?.state === "wait" && (await get(token, "body")).status === 404);
  await db.shareLink.update({ where: { id: approve.id }, data: { revokedAt: new Date() } });
  const race = await Promise.all([takeLive(token, "https://example.org/blog/forms"), takeLive(token, "https://example.org/blog/forms")]);
  check("two presses give one answer", race.filter((r) => r.ok).length === 1, race);
  const after = await again(post.id);
  check("⚠ it publishes nothing by itself", after.status === "final_approval" && after.publishedUrl === null && after.publishedAt === null && (await db.job.count({ where: { workspaceId: ws.id } })) === 0);
  check("the link is spent, and says it was sent", (await handoffPage(token)) === null && (await handedPage(token))?.url === "https://example.org/blog/forms" && (await handedPage(ask)) === null);
  const told = await db.notification.findMany({ where: { workspaceId: ws.id } });
  check("the admin who sent it is told, once, and nobody else", told.length === 1 && told[0].userId === user.id && told[0].title.startsWith("Kira says") && /example\.org\/blog\/forms/.test(told[0].body ?? ""), told);
  check("…and gets it back from Set aside, nobody else's is touched", JSON.stringify((await db.inboxSnooze.findMany({ where: { workspaceId: ws.id } })).map((r) => r.userId)) === JSON.stringify([second.id]));
  inbox = await lists();
  check("the Inbox brings it back with the address", inbox.website[0]?.handoff?.live?.url === "https://example.org/blog/forms" && inbox.website[0].handoff.live.changed === false);

  const redo = await make();
  check("a new link shows as open again", (await handoffsFor(ws.id, [post.id])).get(post.id)?.live === null);
  await db.shareLink.update({ where: { id: redo.id }, data: { revokedAt: new Date() } });
  check("…and turned off, it doesn't hide where they said it is live", (await handoffsFor(ws.id, [post.id])).get(post.id)?.live?.url === "https://example.org/blog/forms");

  const edited = BODY.replace("Text for", "New text for");
  await db.blogPost.update({ where: { id: post.id }, data: { body: edited, gateOverrideHash: bodyHash(edited) } });
  check("changed after they copied it: said", (await handoffsFor(ws.id, [post.id])).get(post.id)?.live?.changed === true);
  await db.blogPost.update({ where: { id: post.id }, data: { status: "published", publishedUrl: "https://example.org/blog/forms", publishedAt: new Date() } });
  check("published: out of the Inbox", (await lists()).website.length === 0);
  const over = shareToken((await make()).id);
  check("…and a link still out says there is nothing left to do", (await handoffPage(over))?.state === "live" && !(await takeLive(over, "https://example.org/x")).ok);

  await db.blogPost.update({ where: { id: post.id }, data: { status: "final_approval", refreshStartedAt: new Date(Date.now() + 1000) } });
  await db.shareLink.updateMany({ where: { workspaceId: ws.id, targetKey: post.id }, data: { revokedAt: new Date(), answeredAt: new Date(), answerNote: '{"url":"https://example.org/blog/forms","text":""}' } });
  check("a new version: an old answer says nothing about it, and the page it replaces is named", (await handoffsFor(ws.id, [post.id])).size === 0 && (await lists()).website[0]?.replaces === "https://example.org/blog/forms");

  // The article's day (31 December 2026): nobody was told, and nothing happened, where no website is connected.
  await db.blogPost.update({ where: { id: post.id }, data: { status: "published" } });
  const dayNow = new Date(), ago = (h: number) => new Date(dayNow.getTime() - h * 3_600_000);
  const due = await finished("Due today"), old = await finished("Long ago"), ahead = await finished("Next week"), heldDue = await finished("Held on its day", "<p>Forty percent [NEEDS SOURCE].</p>"), said = await finished("Said already");
  const set = (id: string, scheduledAt: Date) => db.blogPost.update({ where: { id }, data: { scheduledAt } });
  await Promise.all([set(due.id, ago(1)), set(old.id, ago(24 * 9)), set(ahead.id, ago(-24 * 7)), set(heldDue.id, ago(2)), set(said.id, ago(1))]);
  await takeLive(shareToken((await make(said.id)).id), "https://example.org/blog/said");
  await make(due.id);
  const days = () => db.notification.findMany({ where: { workspaceId: ws.id, kind: "scheduled" }, orderBy: { title: "asc" } });
  await tellDaysThatCame(dayNow);
  const came = await days();
  check("its day has come: the admin is told, with who has the link, and only of what is due", came.length === 2 && came.every((x) => x.userId === user.id) && /^“Due today” is due/.test(came[0].title) && /Kira has the link/.test(came[0].body!), came.map((x) => [x.title, x.body]));
  check("…and what holds one is said", /a check holds it/.test(came[1]?.body ?? ""), came[1]?.body);
  await tellDaysThatCame(dayNow); await tellDaysThatCame(dayNow);
  check("⚠ once for each day, however often it looks", (await days()).length === 2);
  await set(heldDue.id, ago(0.5));
  await tellDaysThatCame(dayNow);
  check("a new day is a new matter", (await db.webhookReceipt.count({ where: { source: "article-day", eventId: { startsWith: heldDue.id } } })) === 2);
  check("⚠ the day publishes nothing", (await again(due.id)).status === "final_approval");

  const week = (await again(ahead.id)).scheduledAt!;
  check("an edit takes the day off with the approval", (await returnToReviewAfterEdit(ws.id, ahead.id, "edit", user.id)) === "review" && (await again(ahead.id)).scheduledAt === null);
  check("…and the article still knows which day it was", (await lostDay(ws.id, ahead.id))?.getTime() === week.getTime());
  check("…a second edit, without a day, doesn't forget it", (await db.blogPost.update({ where: { id: ahead.id }, data: { status: "final_approval" } })) && (await returnToReviewAfterEdit(ws.id, ahead.id, "edit", user.id)) === "review" && (await lostDay(ws.id, ahead.id))?.getTime() === week.getTime());
  check("a day that is over isn't offered", (await lostDay(ws.id, ahead.id, new Date(week.getTime() + 1))) === null && (await lostDay(ws.id, due.id)) === null);
  await db.auditLog.create({ data: { workspaceId: ws.id, action: "blog.unscheduled", entityType: "blog_post", entityId: ahead.id } });
  check("somebody decided about it since: not offered", (await lostDay(ws.id, ahead.id)) === null);
  await db.blogPost.deleteMany({ where: { id: { in: [due.id, old.id, ahead.id, heldDue.id, said.id] } } });
  await db.blogPost.update({ where: { id: post.id }, data: { status: "final_approval" } });

  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://example.org", username: "u", encAppPassword: "x", status: "connected" } });
  const fresh = await finished("Goes by itself");
  await set(fresh.id, ago(1));
  await tellDaysThatCame(dayNow);
  check("⚠ where a website is connected nobody is asked to do it", (await db.webhookReceipt.count({ where: { source: "article-day", eventId: { startsWith: fresh.id } } })) === 0);
  const late = shareToken((await make(fresh.id)).id);
  check("a website connected while a link is out: the page says there is nothing to do, and takes no address", (await handoffPage(late))?.state === "own" && !(await takeLive(late, "https://example.org/blog/fresh")).ok && (await get(late, "body")).status === 404);
  check("a website is connected: only the by-hand page's new version stays a person's", (await lists()).website.map((w) => w.id).join() === post.id && /connected/.test((await cantHandOff(ws.id, await again(fresh.id))) ?? ""), (await lists()).website);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [user.id, second.id] } } });
}
console.log(bad ? `✗ ${bad} of ${n} failed` : `✓ ${n} checks`);
process.exit(bad ? 1 : 0);
