// A video script from an article against a real database (2027-01-01). src/lib/article-script.ts.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/article-script-db-eval.mts   (npm run eval:article-script-db)
//
// ⚠ It writes and deletes its own workspaces. It refuses a URL that isn't localhost. Anthropic is a stand-in for fetch:
// nothing leaves this machine, and the key is made up. Made-up data only.
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
let replies: string[] = [];
let asks: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return realFetch(input as string, init);
  asks.push(input instanceof Request ? await input.clone().text() : String(init?.body ?? ""));
  const text = replies.shift();
  if (text === undefined) return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no more" } }), { status: 400 });
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting } = await import("../src/lib/settings");
const { articleOfScript, scriptsOfArticle, sourceArticle, writeArticleScript } = await import("../src/lib/article-script");
const { scriptSays } = await import("../src/lib/script-claims-run");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 500)}`}`);
}
const talk = Array.from({ length: 22 }, () => "Feed the starter each day and keep the jar warm.").join(" ");
const script = (title: string, extra = "") => `Title: ${title}\n\n## Hook\nOur bakery wastes 12% less flour now. ${extra}\n[B-roll: flour on a scale]\n\n## Feed it\n${talk}`;
const tag = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Article script eval ${tag}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Article script other ${tag}`, defaultModel: "claude-sonnet" } });
const user = await db.user.create({ data: { email: `article-script-${tag}@example.com`, name: "Ed" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", `sk-ant-${"x".repeat(40)}`);
  const ch = await db.channel.create({ data: { workspaceId: ws.id, name: "Bread talk", nicheDescription: "Baking at home", differentiation: "Real bakers", defaultLanguage: "es", memory: { create: { body: "Always greet the night shift." } } } });
  const draft = await db.channel.create({ data: { workspaceId: ws.id, name: "Half made" } });
  const theirs = await db.channel.create({ data: { workspaceId: other.id, name: "Theirs", differentiation: "x" } });
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Why bread goes stale", slug: `bread-${tag}`, status: "published", publishedUrl: "https://a.example/bread", body: `<h2>Weigh it</h2><p>Our bakery wastes 12% less flour since we weigh it.</p><p>A study found that 91% of bakers never weigh. [NEEDS SOURCE]</p><p>${talk}</p>` } });
  // What the article states is settled by a person, so its own figure counts as backed.
  await db.blogCitation.create({ data: { postId: post.id, claim: "Our bakery wastes 12% less flour since we weigh it.", verified: true, sourceUrl: "https://a.example/numbers" } });
  const before = await db.blogPost.findUniqueOrThrow({ where: { id: post.id } });
  const o = { channelId: ch.id, minutes: 2, actorId: user.id };

  for (const [what, id] of [["an unfinished channel", draft.id], ["another workspace's channel", theirs.id], ["no channel", ""]] as const) {
    const r = await writeArticleScript(ws.id, post.id, { ...o, channelId: id });
    check(`${what} is refused before any AI is asked`, !r.ok && /set up/.test(r.message) && !asks.length, r);
  }
  check("another workspace's article isn't found", !(await writeArticleScript(other.id, post.id, { ...o, channelId: theirs.id })).ok && !asks.length);

  replies = [script("Stop your bread going stale")];
  const r1 = await writeArticleScript(ws.id, post.id, o);
  if (!r1.ok) throw new Error(r1.message);
  const s1 = await db.script.findUniqueOrThrow({ where: { id: r1.id }, include: { research: true, chat: true } });
  check("one script in draft, in the channel and its language, by the person", s1.channelId === ch.id && s1.language === "es" && s1.status === "draft" && s1.authorId === user.id && !!s1.chat && s1.title === "Stop your bread going stale" && !!s1.bodyBy, s1);
  check("its length counts what is said, not the cues", s1.wordCount > 200 && s1.wordCount < 240 && s1.durationSeconds === Math.round((s1.wordCount / 150) * 60), [s1.wordCount, s1.durationSeconds]);
  check("the writer is told the article, the channel's memory, its language and the link", asks.length === 1 && /12% less flour/.test(asks[0]) && /night shift/.test(asks[0]) && /in Spanish/.test(asks[0]) && /linked below the video/.test(asks[0]));
  check("⚠ a claim that still needs a source never reaches the writer, nor the script's sources", !/91%/.test(asks[0]) && !/91%/.test(s1.research[0].content ?? ""), s1.research);
  check("⚠ the article vouches for the script's figure", !(await scriptSays(ws.id, r1.id)).claims.length, await scriptSays(ws.id, r1.id));
  const short = await db.script.create({ data: { channelId: ch.id, title: "Short", cutFromId: r1.id, body: "<p>Our bakery wastes 12% less flour now.</p>" } });
  check("⚠ and for a Short cut from it", !(await scriptSays(ws.id, short.id)).claims.length, await scriptSays(ws.id, short.id));
  const after = await db.blogPost.findUniqueOrThrow({ where: { id: post.id } });
  check("the article didn't change", JSON.stringify(after) === JSON.stringify(before));
  check("each knows the other", (await scriptsOfArticle(ws.id, post.id)).map((s) => s.id).join() === r1.id && (await articleOfScript(ws.id, r1.id))?.id === post.id && !(await articleOfScript(other.id, r1.id)) && !(await scriptsOfArticle(other.id, post.id)).length);
  check("a later writer is told the article", /12% less flour/.test(await sourceArticle(r1.id)) && (await sourceArticle(short.id)) === "");

  asks = []; replies = [script("How 64% of loaves dry out", "Studies show 64% of loaves dry out in two days."), script("How 64% of loaves dry out")];
  const r2 = await writeArticleScript(ws.id, post.id, o);
  check("⚠ a made-up figure is asked away once, naming it", r2.ok && asks.length === 2 && /64% of loaves dry out in two days/.test(asks[1]) && !/lists/.test(r2.said), [r2, asks.length]);
  check("⚠ a title that promises it gives way to the article's", r2.ok && r2.title === post.title, r2);

  asks = []; replies = [script("Fine", "Studies show 64% of loaves dry out."), script("Worse", "Studies show 64% dry out. A survey says 71% go to waste.")];
  const r3 = await writeArticleScript(ws.id, post.id, o);
  check("still there: the better one is kept, and it is said", r3.ok && r3.title === "Fine" && /states one thing the article doesn't/.test(r3.said) && (await scriptSays(ws.id, r3.id)).claims.length === 1, r3);

  await db.blogPost.update({ where: { id: post.id }, data: { body: "<p>Feed the starter each day.</p>" } });
  asks = [];
  const r0 = await writeArticleScript(ws.id, post.id, o);
  check("⚠ an article too short for a video is refused before any AI is asked", !r0.ok && /has 5 words/.test(r0.message) && !asks.length, r0);
  await db.blogPost.update({ where: { id: post.id }, data: { body: post.body } });
  asks = []; replies = [script("Short enough")];
  const r8 = await writeArticleScript(ws.id, post.id, { ...o, minutes: 8 });
  check("⚠ eight minutes of a short article become two", r8.ok && /about 2 minutes/.test(asks[0]), r8);

  const count = () => db.script.count({ where: { channelId: ch.id } });
  const had = await count();
  asks = []; replies = ["Sure!", "Title: X\nToo short."];
  const r4 = await writeArticleScript(ws.id, post.id, o);
  check("two answers that can't be used: nothing is made, and it says why", !r4.ok && /too short for 2 minutes/.test(r4.message) && (await count()) === had, r4);
  replies = [];
  const r5 = await writeArticleScript(ws.id, post.id, o);
  check("no AI answered: the stand-in's text is never kept", !r5.ok && /No script was written/.test(r5.message) && (await count()) === had, r5);
  await db.workspace.update({ where: { id: ws.id }, data: { limitScriptsPerUserMonth: 1 } });
  asks = [];
  const r6 = await writeArticleScript(ws.id, post.id, o);
  check("the month's limit counts here too", !r6.ok && !asks.length, r6);
  await db.blogPost.delete({ where: { id: post.id } });
  check("the article was deleted: the script stands, without a link", !(await articleOfScript(ws.id, r1.id)) && /12% less flour/.test(await sourceArticle(r1.id)));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(fail ? `article-script-db: ${fail} FAILED, ${pass} passed` : `article-script-db: all ${pass} passed`);
process.exit(fail ? 1 : 0);
