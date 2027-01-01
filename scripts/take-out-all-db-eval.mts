/** One look for all of an article's open questions, against a THROWAWAY database: `DATABASE_URL=… npm run eval:take-out-all-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let aiDown = false, asked = "", calls = 0;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  calls++;
  if (aiDown) return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  const user = (JSON.parse(raw) as { messages: { content: string | { text: string }[] }[] }).messages[0].content;
  asked = typeof user === "string" ? user : user.map((c) => c.text).join("");
  const part = (has: string) => Number(asked.match(new RegExp(`\\[(\\d+)\\] [^\\n]*${has}`))?.[1]);
  const q = (has: string) => Number(asked.match(new RegExp(`\\((\\d+)\\) ${has}`))?.[1]);
  const changes = [
    { part: part("40% of renewals are lost"), for: [q("Back the 40%")], text: "Renewals are easy to miss. Set a date for each." },
    { part: part("\\(Search description\\)"), for: [q("Back the 40%")], text: "A checklist." },
    { part: part("One college"), for: [q("Name the college")], text: "" },
  ];
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: JSON.stringify({ changes }) }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { applyAll, findAll } = await import("../src/lib/take-out-run");
const { together } = await import("../src/lib/take-out-all");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `takeall-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Take all ${tag}`, memberships: { create: [{ userId: user.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Take all other ${tag}` } });
const body = "<h2>Dates</h2>\n<p>Renewals are easy to miss. In our data, 40% of renewals are lost [NEEDS SOURCE]. Set a date for each.</p>\n<p>One college lost a whole round.</p>\n<p>Send a reminder.</p>";
try {
  const make = async (o: object = {}) => {
    const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Renewals", status: "final_approval", body, metaDescription: "40% are lost. A checklist.", citations: { create: [{ claim: "In our data, 40% of renewals are lost" }] }, ...o } });
    for (const [i, title] of ["Back the 40% claim", "Name the college", "List the file formats"].entries())
      await db.blogFinding.create({ data: { workspaceId: ws.id, postId: post.id, source: "eeat", kind: "knowledge", title, questions: JSON.stringify([{ q: `${title}?`, intakeId: "cases" }]), fingerprint: title, createdAt: new Date(tag + i) } });
    return post.id;
  };
  const text = (id: string) => db.blogPost.findUniqueOrThrow({ where: { id }, include: { findings: { orderBy: { createdAt: "asc" } }, citations: true, versions: true } });
  const shownOn = async (id: string) => together((await text(id)).findings.filter((f) => f.status === "open"))!;
  const everything = { take: [0, 1, 2, 3, 4, 5], words: new Map<number, string>() };

  const one = await make();
  const noKey = await findAll(ws.id, one, user.id);
  check("no AI key: said, and nothing is kept", !noKey.ok && /AI key|own AI/i.test(noKey.reason) && (await text(one)).findings.every((f) => f.takeOut === null), noKey);
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  invalidateSettingsCache();
  check("another workspace's article isn't there", !(await findAll(other.id, one, user.id)).ok);
  aiDown = true;
  const down = await findAll(ws.id, one, user.id);
  check("⚠ the AI is down: said, never 'nothing rests on them'", !down.ok && /wasn't read/.test(down.reason) && (await text(one)).findings.every((f) => f.takeOut === null), down);
  aiDown = false; calls = 0;

  const seen = await findAll(ws.id, one, user.id);
  check("one AI call for three questions, each told with its number", seen.ok && seen.places === 3 && seen.questions === 3 && calls === 1 && /\(3\) List the file formats/.test(asked), { seen, calls });
  const t = await shownOn(one);
  check("⚠ looking changes nothing", (await text(one)).body === body && (await text(one)).findings.every((f) => f.status === "open") && t.more[0]?.title === "List the file formats");
  check("a look that was replaced isn't applied", !(await applyAll(ws.id, one, "2020-01-01", { ...everything, close: [] }, user.id)).ok && !(await applyAll(other.id, one, t.at, { ...everything, close: [] }, user.id)).ok);
  check("nothing ticked changes nothing", ((r) => !r.ok && /Nothing was ticked/.test(r.reason))(await applyAll(ws.id, one, t.at, { take: [], words: new Map(), close: [] }, user.id)));

  const done = await applyAll(ws.id, one, t.at, { ...everything, close: t.more.map((m) => m.id) }, user.id);
  const a = await text(one);
  check("one press: all of it out, every question closed", done.ok && done.places === 3 && done.closed === 3 && done.open === 0 && !/40%|college|NEEDS SOURCE/.test(a.body! + a.metaDescription) && a.body!.includes("Send a reminder."), { done, body: a.body });
  check("closed as what they were: taken out, or asking for more", a.findings.map((f) => f.status).join() === "applied,applied,dismissed" && /says nothing that rests/.test(a.findings[2].reason ?? ""), a.findings.map((f) => f.status));
  check("the claim of the sentence went with it, and the text as it was is one version", a.citations.length === 0 && a.versions.length === 1 && a.versions[0].body === body && /2 questions\)\. Search description was/.test(a.versions[0].label), a.versions.map((v) => v.label));
  check("pressing twice does nothing", !(await applyAll(ws.id, one, t.at, { ...everything, close: [] }, user.id)).ok);

  const two = await make();
  await findAll(ws.id, two, user.id);
  const t2 = await shownOn(two);
  const college = t2.edits.find((e) => e.before.includes("college"))!;
  const some = await applyAll(ws.id, two, t2.at, { take: [college.i!], words: new Map(), close: [] }, user.id);
  const b = await text(two);
  check("⚠ only what was ticked goes; the others stay open, and what was found for them is forgotten", some.ok && some.closed === 1 && some.open === 2 && b.body!.includes("40%") && !b.body!.includes("college") && b.findings.map((f) => f.status).join() === "open,applied,open" && b.findings.filter((f) => f.status === "open").every((f) => f.takeOut === null) && b.citations.length === 1, some);

  const three = await make();
  const ids = (await text(three)).findings.map((f) => f.id);
  await db.blogFinding.update({ where: { id: ids[0] }, data: { suggested: JSON.stringify([{ a: "Our 2025 renewal report.", by: "Kim", at: new Date().toISOString() }]) } });
  const less = await findAll(ws.id, three, user.id);
  check("⚠ a question with an answer waiting isn't in the look: it may be backed", less.ok && less.questions === 2 && !asked.includes("Back the 40%") && (await text(three)).findings[0].takeOut === null, less);
  const t3 = await shownOn(three);
  await db.blogFinding.update({ where: { id: ids[1] }, data: { status: "answered" } });
  const late = await applyAll(ws.id, three, t3.at, { ...everything, close: [ids[2]] }, user.id);
  check("⚠ a question answered after the look keeps its words in the article", late.ok && late.places === 0 && late.closed === 1 && (await text(three)).body === body && (await text(three)).versions.length === 0, late);

  const four = await make();
  await findAll(ws.id, four, user.id);
  const t4 = await shownOn(four);
  await db.blogPost.update({ where: { id: four }, data: { body: body.replace("easy to miss", "easily missed") } });
  const changed = await applyAll(ws.id, four, t4.at, { ...everything, close: t4.more.map((m) => m.id) }, user.id);
  check("⚠ an article that changed since: nothing goes and no question closes", !changed.ok && /has changed/.test(changed.reason) && (await text(four)).findings.every((f) => f.status === "open"), changed);
  await db.blogPost.update({ where: { id: four }, data: { body, protectedFromRewrite: true } });
  check("a protected article isn't read or changed", !(await findAll(ws.id, four, user.id)).ok && ((r) => !r.ok && /protected/.test(r.reason))(await applyAll(ws.id, four, t4.at, { ...everything, close: [] }, user.id)));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `take-out-all-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
