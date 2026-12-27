// A post keeps its video, and a client is shown it (2026-12-27), against a real database.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/post-video-db-eval.mts   (npm run eval:post-video-db)
//
// ⚠ It writes and deletes its own workspaces — never point it at production. It refuses a URL that isn't localhost.
// Everything is made up; files go in STORAGE_LOCAL_DIR, which must be a scratch folder too. Nothing leaves this machine.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
const dir = mkdtempSync(path.join(os.tmpdir(), "mys-video-eval-"));
process.env.STORAGE_LOCAL_DIR = dir;
process.env.AUTH_SECRET ??= "made-up-secret-for-a-local-check-0123456789";
globalThis.fetch = (async (input: RequestInfo | URL) => { throw new Error(`unexpected request to ${String(input)}`); }) as typeof fetch;

const { NextRequest } = await import("next/server");
const { db } = await import("../src/lib/db");
const { DELETABLE } = await import("../src/lib/deletable");
const { scheduleRefusal, videosAmong } = await import("../src/lib/social/validate");
const { previewPostsFor } = await import("../src/lib/social/post-preview-data");
const { shareToken } = await import("../src/lib/share-links");
const { GET } = await import("../src/app/api/client-media/[token]/[n]/route");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean, got?: unknown) => {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — got ${JSON.stringify(got)}`}`); }
};

const stamp = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: "Video check" } });
const other = await db.workspace.create({ data: { name: "Someone else" } });
try {
  // Keys with no extension, as Drive's are.
  const clip = `clip${stamp}`, long = `long${stamp}`, pic = `pic${stamp}`, own = `own${stamp}`;
  for (const k of [clip, long, pic, own]) writeFileSync(path.join(dir, k), `0123456789 ${k}`);
  await db.storedObject.create({ data: { key: clip, workspaceId: ws.id } }); // `long` has no row, as when it couldn't be written
  const media = async (key: string, contentType: string, durationSec: number | null) => (await db.mediaItem.create({ data: { workspaceId: ws.id, key, name: key, contentType, durationSec } })).id;
  const ids = { clip: await media(clip, "video/mp4", 9), long: await media(long, "video/mp4", 200), pic: await media(pic, "image/png", null), own: await media(own, "video/webm", 5) };
  const post = (keys: string[], targets: { provider: string; accountName?: string; mediaKeys?: string }[], approval: string | null = null) =>
    db.socialPost.create({ data: { workspaceId: ws.id, text: "A made-up post", mediaKeys: JSON.stringify(keys), status: "draft", approval, targets: { create: targets.map((t, i) => ({ accountId: `acc${i}`, ...t })) } }, include: { targets: true, campaign: { select: { utmCampaign: true } } } });

  // ── Deleting from Media ──
  const yt = await post([clip], [{ provider: "youtube" }]);
  const x = await post([long], [{ provider: "twitter" }]);
  check("before: YouTube takes the post", (await scheduleRefusal(yt.id)) === null, await scheduleRefusal(yt.id));
  const tooLong = await scheduleRefusal(x.id);
  check("before: X refuses a video over 2:20", /2:20/.test(tooLong ?? ""), tooLong);
  for (const id of [ids.clip, ids.long, ids.pic]) await DELETABLE.mediaItem.remove(id, ws.id, "someone");
  check("Media no longer lists them", (await db.mediaItem.count({ where: { workspaceId: ws.id } })) === 1);
  check("the video is still a video, with its length", JSON.stringify(await videosAmong(ws.id, [clip, long, pic])) === JSON.stringify({ [clip]: 9, [long]: 200 }), await videosAmong(ws.id, [clip, long, pic]));
  check("deleted: YouTube still takes the post", (await scheduleRefusal(yt.id)) === null, await scheduleRefusal(yt.id));
  check("deleted: X still knows it is too long", (await scheduleRefusal(x.id)) === tooLong, await scheduleRefusal(x.id));
  check("deleted: Preview as posted draws a video", (await previewPostsFor(yt))[0].media[0].video === true);
  check("a picture's file gets no video record", (await db.storedObject.findUnique({ where: { key: pic } })) === null);
  check("the file's owner is unchanged", (await db.storedObject.findUnique({ where: { key: clip } }))?.workspaceId === ws.id);
  check("a file with no owner row gets this workspace", (await db.storedObject.findUnique({ where: { key: long } }))?.workspaceId === ws.id);
  check("another workspace learns nothing of it", Object.keys(await videosAmong(other.id, [clip])).length === 0);
  await DELETABLE.mediaItem.remove(ids.own, other.id, "someone");
  check("another workspace can't delete it, nor write on its file", (await db.mediaItem.count({ where: { id: ids.own } })) === 1 && (await db.storedObject.findUnique({ where: { key: own } })) === null);

  // ── What the client is shown, against what is sent ──
  const { clientPost } = await import("../src/lib/social/client-post");
  const words = await db.socialPost.create({ data: { workspaceId: ws.id, text: "Main words", mediaKeys: "[]", status: "draft", approval: "pending", firstComment: "Post comment", targets: { create: [
    { provider: "twitter", accountId: "1", accountName: "X acct" },
    { provider: "linkedin", accountId: "2", accountName: "Page", text: "LinkedIn words", firstComment: "Its own comment" },
    { provider: "youtube", accountId: "3", accountName: "Chan", options: JSON.stringify({ youtube: { title: "The title" } }) },
    { provider: "instagram", accountId: "4", accountName: "Story acct", subFormat: "story" },
  ] } }, include: { targets: true, campaign: { select: { utmCampaign: true } } } });
  const asShare = (id: string) => ({ id: "l", workspaceId: ws.id, workspaceName: "", kind: "post-approval", targetKey: id, label: null, expiresAt: new Date() });
  const seen = await clientPost(asShare(words.id));
  const said = JSON.stringify(seen?.versions);
  const sent = await previewPostsFor(words);
  check("every text, title and first comment that will be sent is on the client's page", sent.length === 4 && sent.every((p) => said.includes(p.text) && (!p.comment || said.includes(p.comment)) && (!p.title || said.includes(p.title))), { said, sent: sent.map((p) => [p.provider, p.text, p.comment, p.title]) });
  check("a comment goes only to who takes one", JSON.stringify(seen?.versions.flatMap((v) => v.extras.filter((e) => e.label === "First comment").map((e) => [e.value, e.only]))) === JSON.stringify([["Post comment", ["YouTube (Chan)"]], ["Its own comment", null]]), said);
  check("a story is named as one", /Instagram \(Story acct\) · Story/.test(said), said);
  check("another workspace's post is never read", (await clientPost({ ...asShare(words.id), workspaceId: other.id })) === null);

  // ── The client's link ──
  const held = await post([pic, clip], [{ provider: "facebook", accountName: "Page" }, { provider: "instagram", accountName: "Insta", mediaKeys: JSON.stringify([own]) }], "pending");
  const link = (kind: string, targetKey: string, over: object = {}) => db.shareLink.create({ data: { workspaceId: ws.id, kind, targetKey, expiresAt: new Date(Date.now() + 86_400_000), ...over } });
  const open = await link("post-approval", held.id);
  const ask = (token: string, n: string, range?: string) => GET(new NextRequest(`https://publisher.test/api/client-media/${token}/${n}`, { headers: range ? { range } : {} }), { params: Promise.resolve({ token, n }) });
  const token = shareToken(open.id);
  check("the post's picture opens", (await (await ask(token, "0")).text()) === `0123456789 ${pic}`);
  const first = await ask(token, "1");
  check("the post's video plays", first.status === 200 && (await first.text()) === `0123456789 ${clip}`, first.status);
  check("sandboxed, and not kept by the browser", /sandbox/.test(first.headers.get("content-security-policy") ?? "") && /no-store/.test(first.headers.get("cache-control") ?? "") && first.headers.get("x-content-type-options") === "nosniff");
  const part = await ask(token, "2", "bytes=0-3");
  check("a network's own video too, in parts", part.status === 206 && (await part.text()) === "0123" && !!part.headers.get("content-range"), part.status);
  for (const n of ["3", "-1", "x", "0x0", pic, clip]) check(`nothing else opens: ${n.slice(0, 4)}`, (await ask(token, n)).status === 404);
  check("a wrong signature doesn't open it", (await ask(`${open.id}.${"a".repeat(32)}`, "0")).status === 404);
  check("a report's link doesn't open it", (await ask(shareToken((await link("report", held.id)).id), "0")).status === 404);
  check("an expired link doesn't", (await ask(shareToken((await link("post-approval", held.id, { expiresAt: new Date(Date.now() - 1000) })).id), "0")).status === 404);
  await db.socialPost.update({ where: { id: held.id }, data: { approval: "approved" } });
  check("a decided post doesn't", (await ask(token, "0")).status === 404);
  await db.socialPost.update({ where: { id: held.id }, data: { approval: "pending" } });
  await db.shareLink.update({ where: { id: open.id }, data: { revokedAt: new Date() } });
  check("an answered link doesn't", (await ask(token, "0")).status === 404);
} finally {
  await db.storedObject.deleteMany({ where: { workspaceId: ws.id } });
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  rmSync(dir, { recursive: true, force: true });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
