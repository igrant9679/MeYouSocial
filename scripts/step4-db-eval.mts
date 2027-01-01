// Roadmap step 4 against a real database (2026-12-25): a thread, a pin and a video title reach Zernio's request as it
// documents them; a half-sent thread warns before a retry; the usual board; YouTube's comments, one comment answered, and
// a channel Zernio couldn't read.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/step4-db-eval.mts   (npm run eval:step4-db)
//
// ⚠ It writes and deletes its own workspace — never point it at production. It refuses a URL that isn't localhost.
// Zernio is a stand-in for fetch: nothing leaves this machine. Keys and posts are made up.

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
type Body = Record<string, unknown>;
const calls: Array<{ method: string; path: string; body: Body | null }> = [];
let answer: (platforms: Array<{ platform: string; accountId: string }>) => unknown[] = (p) => p.map((x) => ({ ...x, status: "published" }));
let remote: unknown[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = new URL(String(input instanceof Request ? input.url : input));
  let body: Body | null = null;
  try { body = typeof init?.body === "string" ? (JSON.parse(init.body) as Body) : null; } catch { body = null; }
  const method = init?.method ?? "GET";
  if (u.hostname === "upload.example") return new Response("", { status: 200 });
  if (u.hostname !== "zernio.com") throw new Error(`unexpected request to ${u}`);
  const path = u.pathname.replace("/api/v1", "") + u.search;
  calls.push({ method, path, body });
  if (path.endsWith("/media/presign")) return Response.json({ uploadUrl: "https://upload.example/1", publicUrl: "https://cdn.example/1.png" });
  if (path.includes("/pinterest-boards")) return Response.json({ boards: [{ id: "111", name: "Grants" }, { id: "bad id", name: "x" }] });
  if (path.startsWith("/inbox/comments/")) {
    return method === "POST" ? Response.json({ success: true, data: { commentId: "c9", isReply: true } })
      : Response.json({ comments: [{ id: "c1", message: "How do I apply?", from: { name: "Sam", isOwner: false }, canReply: true, canDelete: true, replyCount: 5, replies: [{ id: "r1", message: "On the form.", from: { name: "Us", isOwner: true } }] }] });
  }
  if (path.startsWith("/inbox/comments")) {
    return Response.json({ data: [{ id: "vid1", accountId: "yt", platform: "youtube", content: "Our video", commentCount: 2 }], meta: { failedAccounts: [
      { accountId: "yt2", accountUsername: "second", platform: "youtube", error: "Daily quota used" }, { accountId: "x", accountUsername: "us", platform: "twitter", error: "X_INBOX_NOT_ENABLED" }] } });
  }
  if (method === "GET" && path.startsWith("/posts/")) return Response.json({ post: { _id: "z1", status: "failed", platforms: remote } });
  if (path.startsWith("/posts")) return Response.json({ post: { _id: "z1", status: "publishing", platforms: answer((body?.platforms ?? []) as never) } }, { status: 201 });
  return Response.json({});
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { publishSocialPost, settleLegsFromZernio } = await import("../src/lib/social/publish");
const { mayHavePosted } = await import("../src/lib/social/unknown-outcome");
const { isUnanswered } = await import("../src/lib/social/unanswered");
const { listPinterestBoards, setUsualBoard, usualBoards } = await import("../src/lib/social/pinterest-boards");
const { listCommentablePosts, listInboxComments, replyOnPost } = await import("../src/lib/zernio/inbox");
const { previewPostsFor } = await import("../src/lib/social/post-preview-data");
const { storage } = await import("../src/lib/storage");
const { splitThread } = await import("../src/lib/social/thread");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`FAIL ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got).slice(0, 700)}`}`); }
};
const ws = await db.workspace.create({ data: { name: "Step 4 eval" } });
const other = await db.workspace.create({ data: { name: "Step 4 other" } });
// The YouTube channels are this workspace's: Engage reads no other account (lib/zernio/inbox-scope.ts).
await db.workspace.update({ where: { id: ws.id }, data: { zernioProfileId: `step4-${Date.now()}`, zernioAccounts: { create: ["yt", "yt2"].map((accountId) => ({ accountId, platform: "youtube", status: "connected" })) } } });
let key = "";
const extra: string[] = [];
try {
  await setWorkspaceSetting(ws.id, "zernio:api_key", `sk_${"0".repeat(64)}`);
  const png = await (await import("sharp")).default({ create: { width: 8, height: 8, channels: 3, background: { r: 200, g: 80, b: 60 } } }).png().toBuffer();
  key = (await storage.put(`step4-${Date.now()}.png`, png, "image/png", ws.id)).key;
  await db.storedObject.update({ where: { key }, data: { altText: "A loaf on a board" } });
  const long = "Reviewers read every application twice before anybody scores it. ".repeat(12).trim();
  type Leg = { provider: string; accountId: string; options?: object; text?: string };
  const make = (text: string, legs: Leg[], media = true) => db.socialPost.create({
    data: { workspaceId: ws.id, text, status: "draft", mediaKeys: media ? JSON.stringify([key]) : "[]", targets: { create: legs.map((l) => ({ provider: l.provider, accountId: l.accountId, text: l.text ?? null, options: l.options ? JSON.stringify(l.options) : null })) } },
    include: { targets: true, campaign: true },
  });
  const send = async (id: string) => {
    calls.length = 0;
    await publishSocialPost(id);
    const b = calls.find((c) => c.method === "POST" && c.path === "/posts")?.body;
    const legs = Object.fromEntries(((b?.platforms ?? []) as Array<{ platform: string; content?: string; platformSpecificData?: Body }>).map((p) => [p.platform, p]));
    return { body: b, legs, targets: await db.socialPostTarget.findMany({ where: { postId: id } }) };
  };
  const FIT = { split: "fit", number: true } as const;

  // ── A thread ──
  const t1 = await make(long, [{ provider: "twitter", accountId: "x", options: { thread: FIT } }, { provider: "linkedin", accountId: "li", options: { thread: FIT } }, { provider: "bluesky", accountId: "b" }]);
  const preview = await previewPostsFor(t1);
  const r1 = await send(t1.id);
  const items = (r1.legs.twitter?.platformSpecificData?.threadItems ?? []) as Array<{ content: string; mediaItems?: unknown[] }>;
  check("thread: X is sent every post of it, cut as shown", JSON.stringify(items.map((i) => i.content)) === JSON.stringify(splitThread("twitter", long, FIT)) && items.length > 1, items);
  check("thread: the preview shows the same posts", JSON.stringify(preview.find((p) => p.provider === "twitter")?.thread) === JSON.stringify(items.map((i) => i.content)));
  check("the picture goes with what it shows, for people who can't see it", (items[0]?.mediaItems?.[0] as Body | undefined)?.altText === "A loaf on a board" && (r1.body?.mediaItems as Body[])[0]?.altText === "A loaf on a board", r1.body);
  check("thread: the picture is on the first post only", items[0]?.mediaItems?.length === 1 && items.slice(1).every((i) => !i.mediaItems), items);
  check("thread: LinkedIn gets the whole post", !!r1.legs.linkedin && !r1.legs.linkedin.platformSpecificData, r1.legs.linkedin);
  const blue = r1.targets.find((t) => t.provider === "bluesky");
  check("no thread asked: Bluesky is refused before anything is sent, and told of one", !r1.legs.bluesky && blue?.status === "failed" && /send it as a thread/.test(blue.error ?? "") && !mayHavePosted(blue.error), blue);

  // ── Half a thread ──
  answer = (p) => p.map((x) => ({ ...x, status: "failed", error: "X refused post 3" }));
  const t2 = await make(long, [{ provider: "twitter", accountId: "x", options: { thread: FIT } }, { provider: "linkedin", accountId: "li" }], false);
  const r2 = await send(t2.id);
  const x2 = r2.targets.find((t) => t.provider === "twitter")!, li2 = r2.targets.find((t) => t.provider === "linkedin")!;
  check("half a thread: Retry is warned", x2.status === "failed" && mayHavePosted(x2.error) && /X refused post 3/.test(x2.error ?? ""), x2.error);
  check("…it isn't looked up as a send without an answer", x2.providerPostId === "z1" && !isUnanswered(x2), x2);
  check("…an ordinary refusal reads as before", !mayHavePosted(li2.error) && li2.providerPostId === null, li2);
  await db.socialPostTarget.update({ where: { id: x2.id }, data: { status: "pending", error: null } });
  remote = [{ platform: "twitter", accountId: "x", status: "failed", error: "X refused post 4" }];
  await settleLegsFromZernio("z1", ws.id);
  const x3 = await db.socialPostTarget.findUniqueOrThrow({ where: { id: x2.id } });
  check("…nor does the warning go when Zernio says so later", x3.status === "failed" && mayHavePosted(x3.error) && /post 4/.test(x3.error ?? ""), x3);
  answer = (p) => p.map((x) => ({ ...x, status: "published" }));

  // ── Pins, titles ──
  const row = await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: "pin", platform: "pinterest", status: "connected" } });
  check("boards: read, the unusable one left out", JSON.stringify(await listPinterestBoards(ws.id, row.id)) === JSON.stringify([{ id: "111", name: "Grants" }]));
  check("boards: never another workspace's account", await listPinterestBoards(other.id, row.id).then(() => false, () => true));
  const p1 = await send((await make("Read it: https://example.org/a", [{ provider: "pinterest", accountId: "pin" }])).id);
  const d1 = p1.legs.pinterest?.platformSpecificData;
  check("pin: it leads to the text's link, no board named", String(d1?.link).startsWith("https://example.org/a") && !("boardId" in (d1 ?? {})), d1);
  await setUsualBoard(ws.id, "pin", { id: "222", name: "Usual" });
  invalidateSettingsCache();
  check("usual board: kept per account", (await usualBoards(ws.id)).pin?.id === "222" && Object.keys(await usualBoards(other.id)).length === 0);
  const p2 = await send((await make("No link.", [{ provider: "pinterest", accountId: "pin" }])).id);
  check("pin: the usual board when it names none", p2.legs.pinterest?.platformSpecificData?.boardId === "222" && !("link" in p2.legs.pinterest.platformSpecificData), p2.legs.pinterest);
  const p3 = await send((await make("No link.", [{ provider: "pinterest", accountId: "pin", options: { pinterest: { board: { id: "111", name: "Grants" }, title: "Pin title", link: "https://example.org/b" } } }])).id);
  const d3 = p3.legs.pinterest?.platformSpecificData;
  check("pin: its own board, title and link win", d3?.boardId === "111" && d3.title === "Pin title" && String(d3.link).startsWith("https://example.org/b"), d3);

  // ── A Trial reel, from a video kept as Drive keeps one: no extension in its name ──
  const clip = (await storage.put(`trial${Date.now()}`, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom"), Buffer.alloc(64)]), "video/mp4", ws.id)).key;
  extra.push(clip);
  await db.mediaItem.create({ data: { workspaceId: ws.id, key: clip, name: "clip", contentType: "video/mp4", durationSec: 9 } });
  const trialPost = async (keys: string[]) => {
    const p = await make("Watch this.", [{ provider: "instagram", accountId: "ig", options: { instagram: { trial: "MANUAL" } } }, { provider: "facebook", accountId: "fb" }]);
    await db.socialPost.update({ where: { id: p.id }, data: { mediaKeys: JSON.stringify(keys), source: "engine" } });
    return p.id;
  };
  const ig = await send(await trialPost([clip]));
  check("trial: Zernio is told, and who ends it", (ig.legs.instagram?.platformSpecificData?.trialParams as Body | undefined)?.graduationStrategy === "MANUAL", ig.legs.instagram);
  check("trial: Facebook isn't, and knows a Drive video is one", !("trialParams" in (ig.legs.facebook?.platformSpecificData ?? {})) && ig.legs.facebook?.platformSpecificData?.isAiGenerated === true, ig.legs.facebook);
  const two = await send(await trialPost([clip, key]));
  const igTwo = two.targets.find((t) => t.provider === "instagram");
  check("trial: with a second file it is never sent, to followers or anyone", !two.legs.instagram && igTwo?.status === "failed" && /one video on its own/.test(igTwo.error ?? "") && !!two.legs.facebook, two);
  const drawn = (await previewPostsFor(await db.socialPost.findUniqueOrThrow({ where: { id: igTwo!.postId }, include: { targets: true, campaign: true } }))).find((p) => p.provider === "instagram");
  check("trial: the preview names it", drawn?.trial === true && drawn.subFormat === "reel", drawn);

  // ── A poll and a PDF beside accounts that keep the picture (2026-12-30) ──
  const pdfKey = (await storage.put(`ways${Date.now()}.pdf`, Buffer.from("%PDF-1.7\ntrailer << /Root 1 0 R >>"), "application/pdf", ws.id)).key;
  extra.push(pdfKey);
  type Sent = { customMedia?: { url: string; type: string }[]; platformSpecificData?: Body };
  const ask = { poll: { question: "", choices: ["Yes", "No"], days: 3 } };
  const mixed = await make("Do you score blind?", [{ provider: "linkedin", accountId: "li", options: ask }, { provider: "twitter", accountId: "x", options: ask }, { provider: "facebook", accountId: "fb" }]);
  const r4 = await send(mixed.id);
  const sent4 = r4.legs as Record<string, Sent>;
  check("poll: LinkedIn and X are sent it, with no file", (sent4.linkedin?.platformSpecificData?.poll as Body)?.duration === "THREE_DAYS" && (sent4.twitter?.platformSpecificData?.poll as Body)?.duration_minutes === 4320 && !sent4.linkedin.customMedia && !sent4.twitter.customMedia, sent4);
  check("poll: the post names no picture for everyone, and Facebook names its own", !(r4.body?.mediaItems as unknown[] | undefined)?.length && sent4.facebook?.customMedia?.length === 1, r4.body);
  const doc = { document: { key: pdfKey, name: "ways.pdf", title: "Five ways" } };
  const withPdf = await make("Swipe through.", [{ provider: "linkedin", accountId: "li", options: doc }, { provider: "facebook", accountId: "fb" }]);
  const r5 = await send(withPdf.id);
  const sent5 = r5.legs as Record<string, Sent>;
  check("PDF: LinkedIn is sent it alone, as a document with its title", sent5.linkedin?.customMedia?.length === 1 && sent5.linkedin.customMedia[0].type === "document" && sent5.linkedin.platformSpecificData?.documentTitle === "Five ways", sent5.linkedin);
  check("PDF: the others keep the post's picture", (r5.body?.mediaItems as unknown[] | undefined)?.length === 1 && !sent5.facebook?.customMedia, r5.body);
  const { clientPost } = await import("../src/lib/social/client-post");
  await db.socialPost.updateMany({ where: { id: { in: [withPdf.id, mixed.id] } }, data: { approval: "pending" } });
  const asShare = (targetKey: string) => ({ kind: "post-approval", targetKey, workspaceId: ws.id }) as Parameters<typeof clientPost>[0];
  const seen = await clientPost(asShare(withPdf.id)), seenPoll = await clientPost(asShare(mixed.id));
  check("client: LinkedIn's version has the PDF, Facebook's the picture", seen?.versions.length === 2 && seen.files.filter((f) => f.pdf).length === 1 && seen.versions.every((v) => v.files.length === 1), seen);
  check("client: the poll's versions show it and no picture", !!seenPoll && seenPoll.versions.filter((v) => v.files.length === 0 && v.extras.some((e) => e.label === "Poll")).length >= 1 && seenPoll.versions.some((v) => v.files.length === 1), seenPoll);

  // ── YouTube's comments ──
  const list = await listCommentablePosts({ workspaceId: ws.id });
  check("comments: a YouTube video is listed", list.rows[0]?.platform === "youtube" && list.rows[0].commentCount === 2, list.rows);
  check("comments: a channel Zernio couldn't read is named; X, which has none, isn't", list.failed.length === 1 && list.failed[0].name === "second" && /quota/.test(list.failed[0].error), list.failed);
  const one = (await listInboxComments({ workspaceId: ws.id, postId: "vid1", accountId: "yt" }))[0];
  check("comments: the answers under one come along", one.replies.length === 1 && one.replies[0].authorIsOwner && one.replyCount === 5, one);
  await replyOnPost({ workspaceId: ws.id, postId: "vid1", accountId: "yt", message: "Hello", commentId: "c1" });
  check("answer: under the comment", calls.at(-1)?.path === "/inbox/comments/vid1" && JSON.stringify(calls.at(-1)?.body) === JSON.stringify({ accountId: "yt", message: "Hello", commentId: "c1" }), calls.at(-1));
  await replyOnPost({ workspaceId: ws.id, postId: "vid1", accountId: "yt", message: "Hello" });
  check("comment on the post: no comment id", !("commentId" in (calls.at(-1)?.body ?? {})), calls.at(-1));
  await db.inboxReplyDraft.create({ data: { workspaceId: ws.id, kind: "comment", targetId: "vid1", accountId: "yt", message: "m", commentId: "c1", commentAuthor: "Sam" } });
  check("a waiting answer keeps whose comment it is for", (await db.inboxReplyDraft.findFirst({ where: { workspaceId: ws.id } }))?.commentAuthor === "Sam");
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  for (const k of [key, ...extra]) if (k) await storage.remove(k).catch(() => false);
}
console.log(`step 4 on a database: ${pass} passed, ${fail} failed`);
await db.$disconnect();
process.exit(fail ? 1 : 0);
