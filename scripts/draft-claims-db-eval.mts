/** A fresh draft is checked before it is kept, against a THROWAWAY database: `DATABASE_URL=… npm run eval:draft-claims-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const RAW = '<h2>Renewals</h2>\n<p>Renewals are easy to miss. One foundation cut its late forms by 70% in a year. Set a date for each.</p>\n<p>The federal rate is 15%.</p>\n<p>Our software cut review time by 40% for scholarship teams.</p>\n<ul><li>Keep receipts</li><li>Studies show that short forms work</li></ul>';
let draft = RAW, judge: "ok" | "down" = "ok", judged = 0, ideas = "";
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  let text = draft;
  if (raw.includes("You generate blog topic ideas")) text = ideas;
  if (raw.includes("You check a draft article")) {
    judged++;
    if (judge === "down") return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
    text = JSON.stringify({ claims: [{ n: 1, is: "out" }, { n: 2, is: "source" }, { n: 3, is: "fine" }], changes: [{ part: 2, text: "Renewals are easy to miss. Set a date for each." }] });
  }
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { discoverIdeasCore, generateDraftCore } = await import("../src/lib/blog-autopilot");
const { syncMarkerRows } = await import("../src/lib/citation-rows");
const { takenOutOf } = await import("../src/lib/draft-claims");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Draft claims ${Date.now()}`, defaultModel: "claude-sonnet" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await setWorkspaceSetting(ws.id, "ideas:listen", "off");
  invalidateSettingsCache();
  await db.orgProfile.create({ data: { workspaceId: ws.id, description: "We make grants software. Our software cut review time by 40% for scholarship teams." } });
  const run = async (o: object = {}) => {
    const p = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Renewals", status: "drafting", ...o } });
    judged = 0;
    const ok = await generateDraftCore(ws.id, p.id);
    return { ok, judged, post: await db.blogPost.findUniqueOrThrow({ where: { id: p.id }, include: { citations: true, versions: { orderBy: { createdAt: "asc" } } } }), meta: (await db.auditLog.findFirst({ where: { workspaceId: ws.id, action: "blog.draft_generated", entityId: p.id } }))?.meta };
  };
  const a = await run();
  check("the made-up client story is gone and the rest reads on", a.ok && !a.post.body!.includes("70%") && a.post.body!.includes("easy to miss. Set a date"), a.post.body);
  check("what the company said about itself stays, unmarked", a.post.body!.includes("for scholarship teams.</p>"));
  check("⚠ a public rate and a nameless study are marked, whatever the AI says", a.post.body!.includes("rate is 15%. [NEEDS SOURCE]</p>") && a.post.body!.includes("short forms work [NEEDS SOURCE]</li>"), a.post.body);
  check("each has a claim of its own in the Inbox", a.post.citations.map((c) => c.claim).sort().join("|") === "Studies show that short forms work|The federal rate is 15%.", a.post.citations.map((c) => c.claim));
  check("the draft as written is kept beside the one that is used", a.post.versions.map((v) => v.label).join("|") === "AI draft, with what was taken out|AI draft" && a.post.versions[0].body === RAW && a.post.versions[1].body === a.post.body, a.post.versions.map((v) => v.label));
  check("the article can say what went", takenOutOf(a.meta).length === 1 && takenOutOf(a.meta)[0].includes("70%"), a.meta);
  check("looking for missing rows adds none", (await syncMarkerRows(a.post.id)) === 0);

  judge = "down";
  const b = await run();
  check("⚠ no answer to the check: the draft is kept, every claim marked, nothing taken out", b.ok && b.post.citations.length === 3 && b.post.body!.includes("70% in a year. [NEEDS SOURCE]") && !takenOutOf(b.meta).length, b.post.body);
  judge = "ok"; draft = "<h2>Plan</h2><p>Set a date for each renewal.</p>";
  const c = await run();
  check("a clean draft costs no second call and is stored as written", c.ok && c.judged === 0 && c.post.body === draft && c.post.versions.length === 1);

  ideas = JSON.stringify([{ title: "Why 40% of Renewals Are Lost to Paperwork", angle: "x" }, { title: "How to Plan a Renewal Calendar", angle: "x" }]);
  await discoverIdeasCore(ws.id, null, 4);
  const titles = (await db.blogIdea.findMany({ where: { workspaceId: ws.id } })).map((i) => i.title);
  check("an idea whose title rests on a made-up figure isn't kept", titles.join("|") === "How to Plan a Renewal Calendar", titles);
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `draft-claims-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
