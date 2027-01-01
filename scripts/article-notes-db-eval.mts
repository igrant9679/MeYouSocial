// An article's notes against a real database (2027-01-01). src/lib/article-notes.ts, and every writer and check that reads them.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/article-notes-db-eval.mts   (npm run eval:article-notes-db)
//
// ⚠ It writes and deletes its own workspaces. It refuses a URL that isn't localhost. Anthropic is a stand-in for fetch: nothing leaves this
// machine, and the key is made up. Made-up data only.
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
  if (!u.startsWith("https://api.anthropic.com/")) return /localhost|127\.0\.0\.1/.test(u) ? realFetch(input as string, init) : new Response("", { status: 404 });
  const body = JSON.parse(input instanceof Request ? await input.clone().text() : String(init?.body ?? "{}")) as { system?: unknown; messages?: unknown };
  asks.push(`${JSON.stringify(body.system)}\n${JSON.stringify(body.messages)}`);
  const text = replies.shift();
  if (text === undefined) return new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no more" } }), { status: 400 });
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting } = await import("../src/lib/settings");
const { keepNotes, notesOf } = await import("../src/lib/article-notes");
const { NOTES_MAX } = await import("../src/lib/article-notes-text");
const { generateDraftCore, generateOutlineCore } = await import("../src/lib/blog-autopilot");
const { answerFindingCore, generateFindingsCore } = await import("../src/lib/blog-findings");
const { runBlogChecks } = await import("../src/lib/blog-checks");
const { loadEditorialContext } = await import("../src/lib/blog-slop");
const { lookForAnswers } = await import("../src/lib/find-answers-run");
const { unsourcedArticles } = await import("../src/lib/unsourced");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 700)}`}`);
}
const call = "WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<v Ada Baker>We waste 12% less flour since\n\n00:00:04.000 --> 00:00:06.000\n<v Ada Baker>we weigh it each morning.</v>\n\n00:00:07.000 --> 00:00:09.000\n<v Cy Miller>It took us six weeks to get used to the scale.</v>";
const read = "Ada Baker: We waste 12% less flour since we weigh it each morning.\nCy Miller: It took us six weeks to get used to the scale.";
const draft = "<h2>Weigh it</h2><p>One bakery wastes 12% less flour since it began to weigh it each morning.</p><p>Studies show that 80% of bakers never weigh anything at all.</p>";
const tag = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Notes eval ${tag}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Notes other ${tag}`, defaultModel: "claude-sonnet" } });
const user = await db.user.create({ data: { email: `notes-${tag}@example.com`, name: "Ed" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", `sk-ant-${"x".repeat(40)}`);
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Why we weigh our flour" } });
  const bare = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Why we weigh our flour too" } });
  const first = post.updatedAt.getTime();

  const k = await keepNotes(ws.id, post.id, call, user.id);
  check("a transcript is kept as people said it", k.ok && k.notes === read && (await notesOf(ws.id, post.id)) === read, k);
  check("another workspace neither reads nor writes them", (await notesOf(other.id, post.id)) === "" && !(await keepNotes(other.id, post.id, "Ours now", user.id)).ok && (await notesOf(ws.id, post.id)) === read);
  const long = await keepNotes(ws.id, post.id, "word ".repeat(NOTES_MAX / 5 + 10), user.id);
  check("too long: said, and what was there stays", !long.ok && /characters long/.test(long.why) && (await notesOf(ws.id, post.id)) === read, long);
  check("the article itself isn't touched", (await db.blogPost.findUniqueOrThrow({ where: { id: post.id } })).updatedAt.getTime() === first);
  const rows = await db.auditLog.findMany({ where: { workspaceId: ws.id, action: "blog.notes_kept" } });
  check("⚠ the log has their length, never their words", rows.length === 1 && /"words":2\d/.test(rows[0].meta ?? "") && !/flour|Ada/.test(rows[0].meta ?? ""), rows.map((r) => r.meta));
  await keepNotes(ws.id, post.id, read, user.id);
  check("saved again unchanged: nothing is logged", (await db.auditLog.count({ where: { workspaceId: ws.id, action: "blog.notes_kept" } })) === 1);

  replies = ['[{"heading":"Weigh it","points":["12% less flour"]}]'];
  check("the outline is planned around them", (await generateOutlineCore(ws.id, post.id)) && /waste 12% less flour/.test(asks[0]) && /name nobody|never name a person/.test(asks[0]), asks[0]);

  asks = []; replies = [draft, '{"claims":[{"n":1,"is":"source"}],"changes":[]}'];
  check("a draft is written", await generateDraftCore(ws.id, post.id, { actorId: user.id }), asks);
  const made = await db.blogPost.findUniqueOrThrow({ where: { id: post.id }, include: { citations: true } });
  check("…from the notes, with the rule that nobody in them is named", /waste 12% less flour/.test(asks[0]) && /six weeks/.test(asks[0]) && /never name a person/.test(asks[0]), asks[0]);
  check("⚠ their figure needs no source; the one from nowhere does", made.citations.length === 1 && /80% of bakers/.test(made.citations[0].claim) && /weigh it each morning\.<\/p>/.test(made.body ?? ""), [made.body, made.citations]);
  check("…and the check was asked about that one only", /80% of bakers/.test(asks[1]) && !/1\. \(part \d+\) One bakery/.test(asks[1]), asks[1]);

  asks = []; replies = [draft, '{"claims":[{"n":1,"is":"source"},{"n":2,"is":"source"}],"changes":[]}'];
  await generateDraftCore(ws.id, bare.id, { actorId: user.id });
  check("an article without notes is written as before: both wait for a source", (await db.blogCitation.count({ where: { postId: bare.id } })) === 2 && !/<source/.test(asks[0]), asks[0]);

  // Words written by hand, with the notes beside them, and without.
  await db.blogPost.update({ where: { id: post.id }, data: { body: "<p>A bakery we know wastes 12% less flour since it weighs it each morning.</p>" } });
  await db.blogPost.update({ where: { id: bare.id }, data: { body: "<p>A bakery we know wastes 12% less flour since it weighs it each morning.</p>" } });
  await db.blogCitation.deleteMany({ where: { postId: { in: [post.id, bare.id] } } });
  check("the list of statements with no source knows them too", !(await unsourcedArticles(ws.id, post.id)).length && (await unsourcedArticles(ws.id, bare.id)).length === 1);

  asks = []; replies = ['{"findings":[{"kind":"knowledge","title":"Add first-hand experience","detail":"Readers trust it","questions":[{"q":"How long did it take to get used to the scale?","intakeId":"experience"}]}]}'];
  const f = await generateFindingsCore(ws.id, post.id, { sources: ["eeat"] });
  check("whoever asks the author questions reads the notes first", f.created === 1 && /Never ask what they answer/.test(asks[0]) && /six weeks/.test(asks[0]), [f, asks[0]]);

  asks = []; replies = ['{"answers":[{"question":1,"source":1,"passage":"It took us six weeks to get used to the scale."}]}'];
  const l = await lookForAnswers(ws.id, post.id, user.id);
  check("a question the notes answer finds its words there, named as the notes", l?.ok === true && l.found[0]?.by === "your notes for this article" && /six weeks/.test(l.found[0]?.a ?? ""), [l, asks[0]?.slice(0, 900)]);

  const fid = (await db.blogFinding.findFirstOrThrow({ where: { postId: post.id } })).id;
  asks = []; replies = ['{"proposal":"<p>It took a colleague six weeks to get used to the scale.</p>","anchor":""}'];
  const ans = await answerFindingCore(ws.id, fid, ["It took us six weeks to get used to the scale."], { id: user.id, name: "Ed", email: user.email });
  check("⚠ saved, they stay with the article: no other article's writer reads them", ans.ok && ans.woven && (await db.smeProfile.count({ where: { workspaceId: ws.id } })) === 0 && !(await db.blogPost.findUniqueOrThrow({ where: { id: post.id } })).smeProfileId, ans);
  check("…and the passage is written from them without a name", /from the author's private notes/.test(asks[0]) && /never name a person, customer or company/.test(asks[0]), asks[0]);
  const again = await answerFindingCore(ws.id, fid, ["It took us six weeks to get used to that scale."], { id: user.id, name: "Ed", email: user.email });
  check("settled meanwhile: nothing goes to the Experts profile either", !again.ok && !again.late && (await db.smeProfile.count({ where: { workspaceId: ws.id } })) === 0, again);

  const talk = `${read}\nAda Baker: We sell most of it before noon.`;
  await keepNotes(ws.id, post.id, talk, user.id);
  const german = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Mehl wiegen", language: "de", translationOfId: post.id, body: "<p>A bakery wastes 12% less flour since it weighs it each morning, Ada Baker says.</p>" } });
  const holds = async (id: string) => { const p = await db.blogPost.findUniqueOrThrow({ where: { id } }); return runBlogChecks(p, 0, undefined, await loadEditorialContext(ws.id, p)).find((c) => c.id === "notes-names"); };
  await db.blogPost.update({ where: { id: post.id }, data: { body: "<p>Ada Baker weighs it.</p>" } });
  check("⚠ an article that names who speaks in the notes is held, and so is its translation", (await holds(post.id))?.pass === false && (await holds(german.id))?.pass === false);
  check("…whose figures the same notes back", !(await unsourcedArticles(ws.id, german.id)).length, await unsourcedArticles(ws.id, german.id));
  await keepNotes(ws.id, post.id, `${talk}\nYou may name Ada Baker.`, user.id);
  check("…until the notes say the name may be used", (await holds(post.id)) === undefined && (await holds(german.id)) === undefined);

  check("an empty box takes them away", (await keepNotes(ws.id, post.id, "  \n ", user.id)).ok && (await db.blogPostNotes.count({ where: { postId: post.id } })) === 0 && (await db.auditLog.count({ where: { workspaceId: ws.id, action: "blog.notes_removed" } })) === 1);
  await keepNotes(ws.id, bare.id, "Some notes", user.id);
  await db.blogPost.delete({ where: { id: bare.id } });
  check("they go with their article", (await db.blogPostNotes.count({ where: { postId: bare.id } })) === 0);
} catch (e) {
  fail++; console.log("✗ it threw:", e);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
}
console.log(fail ? `article-notes-db: ${fail} FAILED, ${pass} passed` : `article-notes-db: all ${pass} passed`);
process.exit(fail ? 1 : 0);
