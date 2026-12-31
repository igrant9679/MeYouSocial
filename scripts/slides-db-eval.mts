// Slides from an article against a real database (2026-12-31). src/lib/slides.ts.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/slides-db-eval.mts   (npm run eval:slides-db)
//
// ⚠ It writes and deletes its own workspaces and stored files. It refuses a URL that isn't localhost. Anthropic is a
// stand-in for fetch: nothing leaves this machine, and the key is made up. Made-up data only.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
// The pictures and PDFs go in a folder of its own, taken away at the end.
const dir = mkdtempSync(path.join(tmpdir(), "slides-"));
process.env.STORAGE_LOCAL_DIR = dir;
process.env.STORAGE_BACKEND = "local";
const s = (heading: string, text = "One short line.") => ({ heading, text });
const answer = (cover: string) => JSON.stringify({ cover: s(cover), pages: [s("Weigh the flour"), s("Rest the dough"), s("Bake it dark")], last: s("Start with one loaf"), post: "Why bread goes stale, and what helps." });
let replies: string[] = [];
let during: (() => Promise<unknown>) | null = null;
const asks: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return realFetch(input as string, init);
  asks.push(input instanceof Request ? await input.clone().text() : String(init?.body ?? ""));
  if (during) { const d = during; during = null; await d(); }
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text: replies.shift() ?? "nothing" }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { llm } = await import("../src/lib/llm");
const { storage } = await import("../src/lib/storage");
const { draftFromSlides, postOfSlides, restoreSlides, saveSlides, slidePicture, slidesFile, writeSlides } = await import("../src/lib/slides");
const { slideWords } = await import("../src/lib/social/picture-words");
const { withPictures, wordsOf } = await import("../src/lib/social/picture-words-data");
const { readStored } = await import("../src/lib/slides-text");
const { legProblem } = await import("../src/lib/social/validate");
const { previewPostsFor } = await import("../src/lib/social/post-preview-data");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 400)}`}`);
}
const tag = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Slides eval ${tag}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Slides other ${tag}` } });
const user = await db.user.create({ data: { email: `slides-${tag}@a.example`, name: "Sam" } });
const files = new Set<string>();
try {
  const topic = await db.topic.create({ data: { workspaceId: ws.id, name: "Bread" } });
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, topicId: topic.id, title: "Bread that keeps", status: "draft_review", body: "<p>Bread goes stale fast. About 40% is thrown away [NEEDS SOURCE]. Weigh the flour.</p>" } });
  const row = () => db.blogPost.findUniqueOrThrow({ where: { id: post.id } });
  const ed = { id: user.id, role: "EDITOR" };

  const none = await writeSlides(ws.id, post.id, null);
  check("no key: said, and no placeholder is kept", !none.ok && /didn't answer/.test(none.message) && (await row()).slides === null, none);
  await setWorkspaceSetting(ws.id, "api_key:anthropic", `sk-ant-${"x".repeat(40)}`);
  invalidateSettingsCache(); llm.invalidateKeyCache();
  replies = ["sorry", answer("First cover")];
  const w1 = await writeSlides(ws.id, post.id, null);
  check("an answer that can't be used is asked for once more", w1.ok && w1.slides.slides[0].heading === "First cover" && asks.length === 2, [w1, asks.length]);
  check("the writer isn't given a claim nobody sourced", !asks[0].includes("40%") && asks[0].includes("Weigh the flour."));
  check("they are kept, and the article is as it was", readStored((await row()).slides)?.slides.length === 5 && (await row()).updatedAt.getTime() === post.updatedAt.getTime());
  if (!w1.ok) throw new Error("stop");
  replies = ["no", "no"];
  const before = (await row()).slides;
  const w2 = await writeSlides(ws.id, post.id, null);
  check("two bad answers: nothing changes", !w2.ok && /Try again/.test(w2.message) && (await row()).slides === before, w2);

  const t = { slides: w1.slides.slides.map((x, i) => (i === 1 ? s(" Weigh **it** 🍞") : x)), caption: w1.slides.caption };
  const s1 = await saveSlides(ws.id, post.id, w1.slides.at, t);
  check("an edit is kept, tidied", s1.ok && s1.slides.slides[1].heading === "Weigh it", s1);
  if (!s1.ok) throw new Error("stop");
  const late = await saveSlides(ws.id, post.id, w1.slides.at, t);
  check("an edit of older ones is refused, and says so", !late.ok && /Someone else/.test(late.message));
  const bad = await saveSlides(ws.id, post.id, s1.slides.at, { ...t, slides: t.slides.map((x, i) => (i === 2 ? s("") : x)) });
  check("a slide with no heading is refused, and says which", !bad.ok && /Slide 3/.test(bad.message));
  const cjk = await saveSlides(ws.id, post.id, s1.slides.at, { ...t, slides: t.slides.map((x, i) => (i === 2 ? s("面包") : x)) });
  check("letters the server can't draw are refused, never boxes", !cjk.ok && /alphabet/.test(cjk.message), cjk);

  const pic = await slidePicture(ws.id, post.id, 0);
  check("a slide is drawn; one that isn't there, or for another workspace, is not", !!pic && pic[0] === 0xff && !(await slidePicture(ws.id, post.id, 9)) && !(await slidePicture(other.id, post.id, 0)) && !(await slidesFile(other.id, post.id)));

  const no = await draftFromSlides(ws.id, post.id, s1.slides.at, ed);
  check("no account: said, nothing made", !no.ok && /No social account/.test(no.message) && (await db.socialPost.count({ where: { workspaceId: ws.id } })) === 0, no);
  for (const platform of ["linkedin", "instagram", "facebook", "twitter", "youtube"]) await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `${platform}-${tag}`, platform, username: "bakery", status: "connected" } });

  const d1 = await draftFromSlides(ws.id, post.id, s1.slides.at, ed);
  if (!d1.ok) throw new Error(d1.message);
  const made = await db.socialPost.findUniqueOrThrow({ where: { id: d1.id }, include: { targets: true, campaign: { select: { utmCampaign: true } } } });
  const keys = JSON.parse(made.mediaKeys) as string[];
  const li = made.targets.find((x) => x.provider === "linkedin")!;
  const doc = JSON.parse(li.options ?? "{}").document as { key: string; name: string; title: string };
  [...keys, doc.key].forEach((k) => files.add(k));
  check("one draft, held by the person, with no time and the article's topic", made.status === "draft" && !made.scheduledAt && made.heldById === user.id && !!made.heldAt && made.topicId === topic.id && made.source === "manual" && made.approval === null, made);
  check("five pictures in order; LinkedIn, Instagram and Facebook; X and YouTube named as left out", keys.length === 5 && made.targets.map((x) => x.provider).sort().join() === "facebook,instagram,linkedin" && /X .*takes 4 pictures/.test(d1.said) && /YouTube takes only videos/.test(d1.said), [keys, d1.said]);
  check("LinkedIn has the PDF, named by the cover", doc.title === "First cover" && doc.name === "First cover.pdf" && (await storage.get(doc.key))?.subarray(0, 5).toString() === "%PDF-", doc);
  check("the files are the workspace's own", (await db.storedObject.count({ where: { key: { in: [...files] }, workspaceId: ws.id } })) === 6);
  const shown = await previewPostsFor(made);
  const leg = (provider: string, n: number) => legProblem({ provider, text: null, mediaKeys: JSON.stringify(keys.slice(0, n)), subFormat: null, options: null }, { text: "Hi", mediaKeys: "[]" });
  check("ticking X or Bluesky by hand is refused before the send, four pictures aren't", /takes 4 pictures/.test(leg("twitter", 5) ?? "") && /takes 4 pictures/.test(leg("bluesky", 5) ?? "") && !leg("twitter", 4) && !leg("facebook", 5) && !/earlier slides/.test(d1.said));
  check("the preview counts all five pictures", shown.find((p) => p.provider === "instagram")?.media.length === 5 && shown.find((p) => p.provider === "linkedin")?.media.length === 0, shown.map((p) => p.media.length));
  const again = await draftFromSlides(ws.id, post.id, s1.slides.at, ed);
  check("the same slides pressed again open the same post", again.ok && again.already && again.id === d1.id && (await db.socialPost.count({ where: { workspaceId: ws.id } })) === 1, again);
  check("the article knows its post", JSON.stringify(await postOfSlides(ws.id, await row())) === JSON.stringify({ id: d1.id, now: true, link: true, draft: true }));
  const heard = await wordsOf(ws.id, keys);
  check("each picture keeps the words drawn on it", keys.every((k, i) => heard.get(k) === slideWords(s1.slides.slides[i])) && !(await wordsOf(other.id, keys)).size, [...heard]);
  check("the brand check reads them with the post", (await withPictures(ws.id, [made]))[0].pictures.length === 5);
  await db.blogPost.update({ where: { id: post.id }, data: { status: "published", publishedUrl: "https://a.example/bread" } });
  const linkless = await postOfSlides(ws.id, await row());
  check("the article went live since: the post holds these slides, without its address", linkless?.id === d1.id && !linkless.now && !linkless.link, linkless);

  const s2 = await saveSlides(ws.id, post.id, s1.slides.at, { ...t, slides: t.slides.slice(0, 4) });
  if (!s2.ok) throw new Error(s2.message);
  const older = await postOfSlides(ws.id, await row());
  check("changed slides: the post is known to hold the earlier ones", older?.now === false && older.link, older);
  const stale = await draftFromSlides(ws.id, post.id, s1.slides.at, ed);
  check("a draft of slides somebody changed meanwhile is refused", !stale.ok && /Someone else/.test(stale.message));

  await db.blogPost.update({ where: { id: post.id }, data: { status: "published", publishedUrl: "https://a.example/bread" } });
  await setWorkspaceSetting(ws.id, "social:require_approval", "true");
  invalidateSettingsCache();
  const [p1, p2] = await Promise.all([draftFromSlides(ws.id, post.id, s2.slides.at, ed), draftFromSlides(ws.id, post.id, s2.slides.at, ed)]);
  check("two presses at once make one post", p1.ok && p2.ok && p1.id === p2.id && (await db.socialPost.count({ where: { workspaceId: ws.id } })) === 2, [p1, p2]);
  const live = await db.socialPost.findUniqueOrThrow({ where: { id: p1.ok ? p1.id : "" }, include: { targets: true } });
  check("the draft with the earlier slides is mentioned, so both don't go out", p1.ok && p2.ok && [p1, p2].some((p) => /earlier slides hasn't gone out/.test(p.said)), [p1, p2]);
  check("a live article is linked, but not on Instagram; X takes four", live.text.endsWith("\n\nhttps://a.example/bread") && live.targets.find((x) => x.provider === "instagram")?.text === t.caption && live.targets.some((x) => x.provider === "twitter"), live);
  check("where posts need approval, an editor's waits", live.approval === "pending" && live.status === "draft");

  replies = [answer("Second cover")];
  const w3 = await writeSlides(ws.id, post.id, null);
  const back = w3.ok ? await restoreSlides(ws.id, post.id, w3.slides.at) : w3;
  check("the ones before come back, and can be swapped again", back.ok && back.slides.slides.length === 4 && back.slides.before?.slides[0].heading === "Second cover", back);
  replies = [answer("Third cover")];
  during = async () => { const cur = readStored((await row()).slides)!; await saveSlides(ws.id, post.id, cur.at, { slides: cur.slides.map((x, i) => (i ? x : s("Typed meanwhile"))), caption: cur.caption }); };
  const w4 = await writeSlides(ws.id, post.id, null);
  check("words typed while it wrote become the ones before", w4.ok && w4.slides.before?.slides[0].heading === "Typed meanwhile", w4);

  const wrong = await writeSlides(other.id, post.id, null);
  check("another workspace's article isn't found", !wrong.ok && /isn't here/.test(wrong.message) && !(await draftFromSlides(other.id, post.id, "x", ed)).ok);
} finally {
  rmSync(dir, { recursive: true, force: true });
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(fail ? `slides-db: ${fail} FAILED, ${pass} passed` : `slides-db: all ${pass} passed`);
process.exit(fail ? 1 : 0);
