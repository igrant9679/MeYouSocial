/** Customers' stories, against a THROWAWAY database: `DATABASE_URL=… npm run eval:customer-stories-db`. Nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
const { mkdtempSync, rmSync } = await import("node:fs");
const dir = mkdtempSync(`${(await import("node:os")).tmpdir()}/stories-`);
process.env.STORAGE_LOCAL_DIR = dir;
process.env.STORAGE_BACKEND = "local";
globalThis.fetch = (async () => new Response("nobody is asked here", { status: 503 })) as typeof fetch;

const { db } = await import("../src/lib/db");
const { makeApprovalLink, shareToken } = await import("../src/lib/share-links");
const { STORY_KIND, readSaid } = await import("../src/lib/customer-stories");
const R = await import("../src/lib/customer-stories-run");
const { storage } = await import("../src/lib/storage");
const { default: sharp } = await import("sharp");
const { brandContextBlock } = await import("../src/lib/motifs");
const { companyFacts } = await import("../src/lib/unsourced");
const { writtenDown } = await import("../src/lib/find-answers-run");
const { getInboxLists } = await import("../src/lib/inbox");
const { settleNotices } = await import("../src/lib/notice-settle-run");
const { DELETABLE } = await import("../src/lib/deletable");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const mk = (name: string) => db.user.create({ data: { email: `${name}-${tag}@example.com`, name } });
const [ana, bo, ed] = [await mk("Ana"), await mk("Bo"), await mk("Ed")];
const ws = await db.workspace.create({ data: { name: `Acme ${tag}`, memberships: { create: [{ userId: ana.id, role: "ADMIN" }, { userId: bo.id, role: "ADMIN" }, { userId: ed.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Other ${tag}` } });
const ask = (name: string, by = ana.id, company: string | null = null) => db.customerStory.create({ data: { workspaceId: ws.id, name, company, createdById: by } });
const link = (id: string, days = 30, kind: "customer-story" | "article-questions" = STORY_KIND) => makeApprovalLink({ workspaceId: ws.id, kind, targetKey: id, label: "x", days, userId: ana.id }).then((l) => shareToken(l.id));
const sent = (o: Record<string, string>) => (k: string) => o[k] ?? null;
const full = { a_1: "Reviews used to take us six weeks at Oak Trust. Now they take nine days.", a_3: "Ask them for the pilot first, it settled our board at once.", naming: "named", agreed: "1", name: "Dana Whitfield", role: "Programme lead", company: "Oak Trust" };
try {
  const s1 = await ask("Dana");
  const first = await link(s1.id), token = await link(s1.id);
  check("a new link turns the older off", (await R.storyPage(first)) === null && (await R.storyPage(token))?.story.id === s1.id);
  check("the page says who asks", (await R.storyPage(token))?.senderName === "Ana");
  check("another kind of link, an expired one and a changed one open nothing", (await R.storyPage(await link(s1.id, 30, "article-questions"))) === null && (await R.storyPage(`${token}x`)) === null);

  for (const [why, o] of [["nothing written", { ...full, a_1: " ", a_3: "" }], ["⚠ no choice about the name", { ...full, naming: "" }], ["⚠ no yes to publishing", { ...full, agreed: "" }]] as const)
    check(`refused, and the link stays open: ${why}`, !(await R.takeStory(token, sent(o))).ok && (await R.storyPage(token)) !== null);

  const both = await Promise.all([R.takeStory(token, sent(full)), R.takeStory(token, sent(full))]);
  check("two presses give one story", both.filter((r) => r.ok).length === 1, both);
  const row = await db.customerStory.findUniqueOrThrow({ where: { id: s1.id } });
  check("kept as sent: the two answers, the name, the yes in its words", row.status === "waiting" && readSaid(row.answers).length === 2 && row.name === "Dana Whitfield" && row.naming === "named" && !!row.agreed?.includes(ws.name) && !!row.agreedAt, row);
  check("the link is spent, and says thank you", (await R.storyPage(token)) === null && (await R.storySent(token)) === s1.id && (await R.storySent(first)) === null && !(await R.takeStory(token, sent(full))).ok);

  const told = await db.notification.findMany({ where: { workspaceId: ws.id } });
  check("whoever asked is told, and nobody else", told.length === 1 && told[0].userId === ana.id && told[0].title.startsWith("Dana Whitfield"), told.map((t) => t.userId));
  const inbox = (role: { admin: boolean; editor: boolean }) => getInboxLists(ws.id, { ...role, userId: ana.id });
  const mine = await inbox({ admin: true, editor: true });
  check("it waits in an admin's Inbox, and counts once", mine.stories.length === 1 && mine.counts.stories === 1 && mine.stories[0].words.includes("nine days"));
  check("⚠ an editor's Inbox doesn't show it", (await inbox({ admin: false, editor: true })).stories.length === 0);
  const everywhere = async () => [await brandContextBlock(ws.id), await companyFacts(ws.id), JSON.stringify(await writtenDown(ws.id, "How long do reviews take?"))].map((t) => (t ?? "").includes("nine days"));
  check("⚠ before an admin has read it no writer is told", (await everywhere()).every((x) => !x), await everywhere());
  await settleNotices(ws.id);
  check("the notice stays while it waits", (await db.notification.count({ where: { workspaceId: ws.id, readAt: null } })) === 1);

  await db.customerStory.update({ where: { id: s1.id }, data: { status: "inuse", decidedAt: new Date(), decidedById: bo.id } });
  check("in use: the writers, the claims check and the question finder have it", (await everywhere()).every(Boolean), await everywhere());
  check("…and another workspace doesn't", !(await companyFacts(other.id)).includes("nine days") && (await brandContextBlock(other.id)) === null);
  await settleNotices(ws.id);
  check("the notice closes itself", (await db.notification.count({ where: { workspaceId: ws.id, readAt: null } })) === 0);

  await db.customerStory.update({ where: { id: s1.id }, data: { kept: JSON.stringify([{ q: "x", a: "Ask them for the pilot first, it settled our board at once." }]) } });
  check("what was left out is told nobody", (await everywhere()).every((x) => !x));

  // ── Where it is quoted ──
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Quoting", body: "<p>“Ask them for the pilot first, it settled our board at once,” says Dana.</p>", publishedUrl: "https://acme.example/q" } });
  await db.blogPost.create({ data: { workspaceId: other.id, title: "Theirs", body: "<p>it settled our board at once</p>" } });
  await db.socialPost.create({ data: { workspaceId: ws.id, text: "Short text", targets: { create: { provider: "linkedin", accountId: "a", accountName: "A", text: "“Ask them for the pilot first, it settled our board at once.”" } } } });
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Noted", notes: { create: { text: "Their words: “Ask them for the pilot first, it settled our board at once.”" } } } });
  const ch = await db.channel.create({ data: { workspaceId: ws.id, name: "TV" } });
  await db.script.create({ data: { channelId: ch.id, title: "Said aloud", body: "She says: ask them for the pilot first, it settled our board at once." } });
  const used = await R.usedIn(ws.id, (await R.storiesInUse(ws.id))[0]);
  check("where it is quoted: this workspace's articles and posts, a network's own text, an article's notes and a script too", used.articles.map((a) => `${a.title}:${a.live}:${a.notes}`).join() === "Quoting:true:false,Noted:false:true" && used.posts.length === 1 && used.scripts.length === 1 && R.usedCount(used) === 4, used);

  // ── A line of it as a picture ──
  const [now] = await R.storiesInUse(ws.id), [line] = R.drawableLines(now);
  const pic = await R.makeStoryPicture(ws.id, s1.id, line.key, ed.id);
  const item = await db.mediaItem.findUniqueOrThrow({ where: { id: pic!.mediaId } }), file = (await storage.get(item.key))!;
  const size = await sharp(file).metadata();
  check("the picture is in Media, upright, and says what stands on it", item.workspaceId === ws.id && size.width === 1080 && size.height === 1350 && item.width === 1080 && (await db.storedObject.findUniqueOrThrow({ where: { key: item.key } })).altText?.includes("Ask them for the pilot first, it settled our board at once.") === true, item);
  check("the same again is the one that is there", (await R.makeStoryPicture(ws.id, s1.id, line.key, ed.id))?.mediaId === item.id);
  check("⚠ another workspace, or a line left out, draws nothing", (await R.storyPicture(other.id, s1.id, line.key)) === null && (await R.storyPicture(ws.id, s1.id, "gone")) === null);
  await db.socialPost.create({ data: { workspaceId: ws.id, text: "Worth a look", mediaKeys: JSON.stringify([item.key]) } });
  const withIt = await R.usedIn(ws.id, now);
  check("…and it is listed with the post that carries it", withIt.pictures.map((m) => m.id).join() === item.id && withIt.posts.length === 2 && R.usedCount(withIt) === 6, withIt);
  await db.customerStory.update({ where: { id: s1.id }, data: { status: "off" } });
  check("⚠ stopped: nothing is drawn of it", (await R.storyPicture(ws.id, s1.id, line.key)) === null && (await R.makeStoryPicture(ws.id, s1.id, line.key, ed.id)) === null);
  check("⚠ stopped: no writer has it any more", !`${await brandContextBlock(ws.id)}${await companyFacts(ws.id)}`.includes("pilot first"));

  // ── Somebody who asked and is no admin any more ──
  const s2 = await ask("Lee", ed.id);
  const byEd = shareToken((await makeApprovalLink({ workspaceId: ws.id, kind: STORY_KIND, targetKey: s2.id, label: "Lee", days: 30, userId: ed.id })).id);
  await R.takeStory(byEd, sent({ ...full, name: "", naming: "unnamed" }));
  const s2row = await db.customerStory.findUniqueOrThrow({ where: { id: s2.id } });
  check("an emptied name keeps the one they were asked under", s2row.name === "Lee" && s2row.naming === "unnamed");
  check("the admins are told instead", (await db.notification.findMany({ where: { workspaceId: ws.id, entityId: s2.id } })).map((x) => x.userId).sort().join() === [ana.id, bo.id].sort().join());
  await db.customerStory.update({ where: { id: s2.id }, data: { status: "inuse", decidedAt: new Date() } });
  check("⚠ nobody hears who it is from", !/Lee|Whitfield|Programme/.test(`${await brandContextBlock(ws.id)}${await companyFacts(ws.id)}${JSON.stringify(await writtenDown(ws.id, "reviews weeks days"))}`));

  // ── Taken off the list ──
  const s3 = await ask("Kim");
  const kim = await link(s3.id);
  check("another workspace can't delete it", (await DELETABLE.customerStory.find(s3.id, other.id)) === null);
  await DELETABLE.customerStory.remove(s3.id, ws.id, ana.id);
  check("deleted: its link opens nothing", (await R.storyPage(kim)) === null && (await R.storySent(kim)) === null && (await db.shareLink.count({ where: { targetKey: s3.id } })) === 0);
  await DELETABLE.customerStory.remove(s2.id, ws.id, ana.id);
  check("…and the notice with the customer's name goes too", (await db.notification.count({ where: { workspaceId: ws.id, entityId: s2.id } })) === 0 && (await db.notification.count({ where: { workspaceId: ws.id, entityId: s1.id } })) === 1);
  const s4 = await ask("Max");
  const late = await link(s4.id, -1);
  check("an expired link opens nothing and takes nothing", (await R.storyPage(late)) === null && !(await R.takeStory(late, sent(full))).ok);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [ana.id, bo.id, ed.id] } } });
  await db.$disconnect();
  rmSync(dir, { recursive: true, force: true });
}
if (bad) { console.error(`customer-stories-db: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`customer-stories-db: all ${n} passed`);
process.exit(0);
