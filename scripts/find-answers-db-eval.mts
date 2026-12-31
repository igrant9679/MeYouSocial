/** Look for the answers ourselves, against a THROWAWAY database: `DATABASE_URL=… npm run eval:find-answers-db`. The web and the AI are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let aiDown = false, asked = "", meanwhile: (() => Promise<unknown>) | null = null;
const readPages: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (u.startsWith("https://api.anthropic.com/")) {
    if (aiDown) return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
    asked = raw;
    await meanwhile?.();
    const order = [...raw.matchAll(/source label=\\"([^"\\]+)/g)].map((m) => m[1]);
    const page = order.findIndex((x) => x.includes("registrar")) + 1, doc = order.findIndex((x) => x.includes("Guide")) + 1;
    return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: JSON.stringify({ answers: [
      { question: 1, source: page, passage: "Registrars can send us CSV or XLSX files by SFTP." },
      { question: 2, source: page, passage: "We also take pigeons." },
      { question: 3, source: doc, passage: "Renewal takes three days for most funds." }] }) }] });
  }
  if (u.endsWith("/sitemap.xml")) return new Response(`<urlset>${["registrar-uploads", "features"].map((p) => `<url><loc>https://www.example.com/${p}</loc></url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml" } });
  if (u.includes("r.jina.ai")) {
    readPages.push(u);
    return new Response(`Title: A page\n\nURL Source: ${u}\n\nMarkdown Content:\n${u.includes("registrar") ? "Registrars can send us CSV or XLSX files by SFTP. " : "Welcome to the example company. "}${"We are here to help people every day of the week. ".repeat(6)}`);
  }
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { lookForAnswers } = await import("../src/lib/find-answers-run");
const { readLooked } = await import("../src/lib/find-answers");
const { addSuggested, readSuggested } = await import("../src/lib/ask-expert");
const { answerFindingCore } = await import("../src/lib/blog-findings");
const { getInboxLists } = await import("../src/lib/inbox");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `look-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Look ${tag}`, memberships: { create: [{ userId: user.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Look other ${tag}` } });
const asks = (...q: string[]) => JSON.stringify(q.map((x) => ({ q: x, intakeId: "cases" })));
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  invalidateSettingsCache();
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Uploads", status: "draft_review", body: "<h2>Files</h2><p>Text.</p>" } });
  const f1 = await db.blogFinding.create({ data: { workspaceId: ws.id, postId: post.id, source: "eeat", kind: "knowledge", title: "Formats", questions: asks("What file formats do you accept for registrar uploads?", "What do registrars like best?"), fingerprint: "a" } });
  const f2 = await db.blogFinding.create({ data: { workspaceId: ws.id, postId: post.id, source: "eeat", kind: "knowledge", title: "Renewal", questions: asks("How long does a renewal take?"), fingerprint: "b" } });
  const row = (id: string) => db.blogFinding.findUniqueOrThrow({ where: { id } });

  check("another workspace's article isn't looked at", (await lookForAnswers(other.id, post.id, null)) === null);
  const nothing = await lookForAnswers(ws.id, post.id, user.id);
  check("no website and no document: said, and no AI asked", !nothing!.ok && /doesn't know your website/.test(nothing!.line) && !asked, nothing);

  await db.wordPressConnection.create({ data: { workspaceId: ws.id, baseUrl: "https://www.example.com", username: "u", encAppPassword: "p" } });
  await db.sitePage.createMany({ data: [["team", "Our people"], ["blog/one", "One"], ["blog/two", "Two"], ["blog/our-article", "Registrar file formats"]].map(([p, title]) => ({ workspaceId: ws.id, url: `https://www.example.com/${p}`, title })) });
  await db.sitePage.create({ data: { workspaceId: ws.id, url: "https://rival.example.net/registrar-file-formats", title: "Registrar file formats" } });
  await db.blogPost.create({ data: { workspaceId: ws.id, title: "Ours", status: "published", publishedUrl: "https://example.com/blog/our-article/" } });
  await db.brandDocument.createMany({ data: [{ workspaceId: ws.id, name: "Guide", text: "Renewal takes three days for most funds.", chars: 40 }, { workspaceId: ws.id, name: "Private", text: "Renewal is a mess, never say so.", chars: 30, includeInContext: false }] });

  aiDown = true;
  const down = await lookForAnswers(ws.id, post.id, user.id);
  check("the AI is down: said, nothing kept", !down!.ok && /no AI model answered/.test(down!.line) && (await row(f1.id)).suggested === null, down);
  aiDown = false;

  const r = await lookForAnswers(ws.id, post.id, user.id);
  const one = readSuggested((await row(f1.id)).suggested, 2), two = readSuggested((await row(f2.id)).suggested, 1);
  check("words on our page fill their box, with the page", one[0]?.a === "Registrars can send us CSV or XLSX files by SFTP." && one[0].found === true && one[0].url === "https://www.example.com/registrar-uploads", one);
  check("⚠ words on no page don't", one[1] === null);
  check("a document answers too", two[0]?.by === "your document “Guide”" && two[0].found === true, two);
  check("⚠ our own published article and another site were never read", !readPages.some((u) => /our-article|rival/.test(u)), readPages);
  check("⚠ a page only the sitemap knows is read, though posts were recorded", readPages.some((u) => u.includes("features")) && !readPages.some((u) => /blog\/one/.test(u)), readPages);
  check("a document kept out of the writing stays out", !asked.includes("never say so"));
  check("the line counts what was found", r!.ok && /found words for 2 of 3 questions/.test(r!.line), r);
  check("the look is kept on the questions", readLooked((await row(f2.id)).looked)?.found === 2);
  check("⚠ nothing is answered by itself", (await row(f1.id)).status === "open" && (await db.smeProfile.count({ where: { workspaceId: ws.id } })) === 0);
  const inbox = await getInboxLists(ws.id, { admin: false, editor: true, userId: user.id });
  check("the Inbox brings them", inbox.questions.find((q) => q.findingId === f1.id)?.suggested[0]?.found === true && !!inbox.questions[0].looked);

  // Someone answers while the next look runs.
  meanwhile = async () => { await db.blogFinding.update({ where: { id: f1.id }, data: { suggested: addSuggested((await row(f1.id)).suggested, ["", "The template."], "Kira", new Date().toISOString(), 2)! } }); };
  await lookForAnswers(ws.id, post.id, user.id);
  meanwhile = null;
  check("a colleague's answer that comes in meanwhile keeps its box", readSuggested((await row(f1.id)).suggested, 2)[1]?.by === "Kira");
  asked = "";
  const full = await lookForAnswers(ws.id, post.id, user.id);
  check("every box taken: nothing is asked again", !full!.ok && !asked, full);

  const saved = await answerFindingCore(ws.id, f2.id, ["Renewal takes three days for most funds."], { id: user.id, name: "Eddie Editor", email: user.email });
  const expert = await db.smeProfile.findFirstOrThrow({ where: { workspaceId: ws.id } });
  check("saved: kept as from the document, and the profile is the editor's", saved.ok && expert.name === "Eddie Editor" && expert.answers.includes("(from your document “Guide”)") && !expert.answers.includes("answered by"), expert);
  check("…and the writer is told it's a fact, not an experience", asked.includes("(from the company's own page)"), asked.slice(0, 300));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `find-answers-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
