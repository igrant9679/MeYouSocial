/** Answers that are public, against a THROWAWAY database: `DATABASE_URL=… npm run eval:web-answers-db`. The web and the AI are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let aiDown = false, searchDown = false, oneDown = "", noneIn = false, meanwhile: (() => Promise<unknown>) | null = null, weave = "<p>Weighing flour cuts waste by 12%.</p>";
const asked: string[] = [], searched: string[] = [], readPages: string[] = [];
const STUDY = "Bakers who weigh flour waste 12% less of it each year.", RULE = "Flour must be stored at least 15 centimetres above the floor.";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (u.startsWith("https://api.anthropic.com/")) {
    if (aiDown) return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
    asked.push(raw);
    const say = (x: object) => Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: JSON.stringify(x) }] });
    if (raw.includes("write one short web search")) return say({ searches: noneIn ? [] : [...raw.matchAll(/(\d)\. (?:Is there|Which|Can you cite)/g)].map((m) => ({ question: Number(m[1]), query: `search ${m[1]} flour` })) });
    if (raw.includes("whether public web pages answer it")) {
      await meanwhile?.();
      const of = (x: string) => [...raw.matchAll(/Page (\d):.{0,450}/g)].findIndex((m) => m[0].includes(x)) + 1;
      return say({ pages: raw.includes("Is there a published study") ? [{ page: of(STUDY), verdict: "supports", passage: STUDY, why: "The institute that ran the study." }] : raw.includes("Which regulation") ? [{ page: of(RULE), verdict: "supports", passage: RULE, why: "The agency's own rule." }] : [{ page: 1, verdict: "supports", passage: "We made this up for you today." }] });
    }
    return say({ proposal: weave, anchor: "" });
  }
  if (u.startsWith("https://api.tavily.com/")) {
    if (searchDown) return Response.json({ error: "down" }, { status: 500 });
    if (oneDown && raw.includes(oneDown)) return Response.json({ error: "down" }, { status: 500 });
    searched.push(raw);
    return Response.json({ results: ["https://www.example.com/study", "https://reddit.com/r/flour", "https://www.example.org/study", "https://www.example.net/storage"].map((url) => ({ title: "A page", url, content: "x" })) });
  }
  if (u.includes("r.jina.ai")) {
    readPages.push(u);
    const page = u.includes("www.example.org") ? STUDY : u.includes("www.example.net") ? RULE : "Welcome.";
    return new Response(`Title: ${u.includes("example.org") ? "Flour study" : "Storage rule"}\n\nURL Source: ${u}\n\nMarkdown Content:\n${page} ${"Flour is milled grain and people have baked with it for a long time. ".repeat(6)}`);
  }
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { lookOnWeb } = await import("../src/lib/web-answers-run");
const { readWebLook, webAsks, webLookLine } = await import("../src/lib/web-answers");
const { readLooked } = await import("../src/lib/find-answers");
const { addSuggested, readSuggested } = await import("../src/lib/ask-expert");
const { answerFindingCore } = await import("../src/lib/blog-findings");
const { unsourcedArticles } = await import("../src/lib/unsourced");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `web-${tag}@example.com`, name: "Eddie Editor" } });
const me = { id: user.id, name: "Eddie Editor", email: user.email };
const ws = await db.workspace.create({ data: { name: `Web ${tag}`, memberships: { create: [{ userId: user.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Web other ${tag}` } });
const asks = (...q: string[]) => JSON.stringify(q.map((x) => ({ q: x, intakeId: "cases" })));
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await setWorkspaceSetting(ws.id, "api_key:tavily", "tvly-test-000000000000000000000000");
  await setWorkspaceSetting(ws.id, "social:frame_website", "example.com");
  invalidateSettingsCache();
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Why weigh flour", status: "draft_review", body: "<h2>Flour</h2><p>Text.</p>" } });
  const mk = (title: string, fingerprint: string, ...q: string[]) => db.blogFinding.create({ data: { workspaceId: ws.id, postId: post.id, source: "eeat", kind: "knowledge", title, questions: asks(...q), fingerprint } });
  const f1 = await mk("Study", "a", "What did your client say?", "Is there a published study on flour waste?");
  const f2 = await mk("Rule", "b", "Which regulation covers flour storage?");
  const f3 = await mk("Cite", "c", "Can you cite a published source for the oven figure?", "Can you cite a statute on bread weights?");
  const row = (id: string) => db.blogFinding.findUniqueOrThrow({ where: { id } });

  check("another workspace's article isn't looked at", (await lookOnWeb(other.id, post.id, null)) === null && !asked.length);
  aiDown = true;
  const down = await lookOnWeb(ws.id, post.id, user.id);
  check("the AI is down: said, nothing searched, nothing kept", /No AI model answered/.test(down!.problem ?? "") && !searched.length && (await row(f1.id)).suggested === null, down);
  aiDown = false;
  await db.workspaceSetting.deleteMany({ where: { workspaceId: ws.id, key: "api_key:anthropic" } });
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000001");
  noneIn = true;
  const nothing = await lookOnWeb(ws.id, post.id, user.id);
  check("the AI finds nothing to search for: said, no search spent", /Somebody on your team/.test(nothing!.problem ?? "") && !searched.length, nothing);
  check("⚠ …and they aren't offered again", webAsks([{ questions: [{ q: "Which regulation covers flour storage?" }], suggested: [null], looked: (await row(f2.id)).looked }]) === 0 && /^That question/.test((await lookOnWeb(ws.id, post.id, user.id))!.problem ?? "") && /No open question/.test((await lookOnWeb(ws.id, post.id, user.id))!.problem ?? ""));
  await db.blogFinding.updateMany({ where: { postId: post.id }, data: { looked: null } });
  noneIn = false; searchDown = true;
  const off = await lookOnWeb(ws.id, post.id, user.id);
  check("the search is down: said with a reason", /web search didn't answer/.test(off!.problem ?? ""), off);
  check("⚠ a look that failed doesn't count as tried", !readWebLook((await row(f1.id)).looked)?.tried?.length);
  searchDown = false;

  oneDown = "search 1 flour";
  const half = await lookOnWeb(ws.id, post.id, user.id);
  check("⚠ one search gave no answer: said, and that question isn't called looked up", half!.missed === 1 && half!.asked === 2 && /couldn't be looked up this time/.test(webLookLine(half!)) && !readWebLook((await row(f1.id)).looked)?.tried?.length && readWebLook((await row(f2.id)).looked)?.tried?.length === 1, half);
  oneDown = "";
  await db.blogFinding.updateMany({ where: { postId: post.id }, data: { looked: null, suggested: null } });
  searched.length = 0; readPages.length = 0;

  asked.length = 0;
  const r = await lookOnWeb(ws.id, post.id, user.id);
  const one = readSuggested((await row(f1.id)).suggested, 2), two = readSuggested((await row(f2.id)).suggested, 1), three = readSuggested((await row(f3.id)).suggested, 2);
  check("a page that answers is offered in its own question's box", one[0] === null && one[1]?.a === STUDY && one[1].web === true && one[1].url === "https://www.example.org/study", one);
  check("…for the rule too", two[0]?.a === RULE && two[0].url === "https://www.example.net/storage", two);
  check("⚠ words on no page aren't", three[0] === null, three);
  check("three at a press: the fourth waits its turn", searched.length === 3 && r!.asked === 3 && !asked[0].includes("bread weights"), searched.length);
  check("⚠ a question for the company isn't sent", !asked.some((a) => a.includes("your client say")));
  check("⚠ our own site and a forum are never read", !readPages.some((u) => /example\.com|reddit/.test(u)), readPages);
  check("the line's numbers", r!.found === 2 && r!.pages === 6 && !r!.problem, r);
  check("kept on the questions looked at, beside no other look", JSON.stringify(readWebLook((await row(f1.id)).looked)?.tried) === "[1]" && readLooked((await row(f1.id)).looked) === null);
  check("⚠ nothing is answered by itself", (await row(f1.id)).status === "open" && !(await db.smeProfile.count({ where: { workspaceId: ws.id } })));

  asked.length = 0;
  meanwhile = async () => { await db.blogFinding.update({ where: { id: f3.id }, data: { suggested: addSuggested((await row(f3.id)).suggested, ["The oven maker's sheet."], "Kira", new Date().toISOString(), 2)! } }); };
  await lookOnWeb(ws.id, post.id, user.id);
  meanwhile = null;
  check("the next press starts with the one not looked up", /1\. Can you cite a statute/.test(asked[0]), asked[0]?.slice(0, 200));
  check("⚠ an answer that comes in meanwhile keeps its box", readSuggested((await row(f3.id)).suggested, 2)[0]?.by === "Kira");

  const saved = await answerFindingCore(ws.id, f1.id, ["", STUDY], me);
  const woven = (await row(f1.id)).proposal ?? "";
  check("⚠ saved: somebody else's words never reach the Experts profile", saved.ok && !(await db.smeProfile.count({ where: { workspaceId: ws.id } })));
  check("⚠ the passage carries the page's link though the writer left it out", woven.includes('href="https://www.example.org/study"'), woven);
  check("the writer is told whose words they are, with the address", /from a public web page: Flour study \(example\.org\), https:\/\/www\.example\.org\/study/.test(asked.at(-1)!));
  weave = '<p>The agency says flour must stand <a href="https://www.example.net/storage">15 centimetres above the floor</a>.</p>';
  await answerFindingCore(ws.id, f2.id, [RULE], me);
  check("a passage that links it stays as written", (await row(f2.id)).proposal?.match(/href=/g)?.length === 1 && !/Source:/.test((await row(f2.id)).proposal!), (await row(f2.id)).proposal);

  await db.blogPost.update({ where: { id: post.id }, data: { body: `<h2>Flour</h2><p>${STUDY}</p>` } });
  check("⚠ the words alone back nothing in the article", (await unsourcedArticles(ws.id, post.id)).some((a) => a.claims.some((c) => c.includes("12%"))));
  await db.blogPost.update({ where: { id: post.id }, data: { body: `<h2>Flour</h2>${woven}` } });
  check("with the link they do", !(await unsourcedArticles(ws.id, post.id)).length);
  const own = await mk("Mine", "d", "Is there a published study on flour dust?");
  await db.blogFinding.update({ where: { id: own.id }, data: { suggested: JSON.stringify([{ a: STUDY, by: "Flour study", url: "https://www.example.org/study", found: true, web: true, at: "1" }]) } });
  await answerFindingCore(ws.id, own.id, ["We moved to scales in May and our bins are lighter."], me);
  check("typed over with one's own words: theirs, and kept in the profile", /bins are lighter/.test((await db.smeProfile.findFirst({ where: { workspaceId: ws.id } }))?.answers ?? ""));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `web-answers-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
