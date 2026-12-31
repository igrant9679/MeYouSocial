// The email to subscribers against a real database (2026-12-30). src/lib/newsletter.ts.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/newsletter-db-eval.mts   (npm run eval:newsletter-db)
//
// ⚠ It writes and deletes its own workspace. It refuses a URL that isn't localhost. Anthropic is a stand-in for fetch:
// nothing leaves this machine, and the key is made up. Made-up data only.
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
const answer = (subject: string) => JSON.stringify({ subjects: [subject, "Another one"], preview: "What to do first", body: ["Most forms come in late.", "- Add up the budget"], button: "Read the article" });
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
const { restoreNewsletter, saveNewsletter, writeNewsletter } = await import("../src/lib/newsletter");
const { readNewsletter } = await import("../src/lib/newsletter-text");
const { emailVisitsForPost, syncEmailVisits } = await import("../src/lib/email-visits");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 400)}`}`);
}
const tag = Date.now().toString(36);
const ws = await db.workspace.create({ data: { name: `Newsletter eval ${tag}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Newsletter other ${tag}` } });
try {
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Send your form early", status: "published", language: "es", body: "<p>Most forms come in late. About 40% never finish [NEEDS SOURCE]. Add up the budget.</p>", publishedUrl: "https://a.example/early" } });
  const row = () => db.blogPost.findUniqueOrThrow({ where: { id: post.id } });

  const none = await writeNewsletter(ws.id, post.id, null);
  check("no key: said, and no placeholder is kept", !none.ok && /didn't answer/.test(none.message) && (await row()).newsletter === null, none);

  await setWorkspaceSetting(ws.id, "api_key:anthropic", `sk-ant-${"x".repeat(40)}`);
  invalidateSettingsCache(); llm.invalidateKeyCache();
  replies = ["sorry", answer("First")];
  const w1 = await writeNewsletter(ws.id, post.id, null);
  check("an answer that can't be used is asked for once more", w1.ok && w1.email.subject === "First" && asks.length === 2, [w1, asks.length]);
  check("the writer isn't given a claim nobody sourced, and writes in the article's language", !asks[0].includes("40%") && /Spanish/.test(asks[0]) && asks[0].includes("Add up the budget."), asks[0].slice(0, 300));
  check("it is kept, and the article is as it was", readNewsletter((await row()).newsletter)?.subject === "First" && (await row()).updatedAt.getTime() === post.updatedAt.getTime());
  if (!w1.ok) throw new Error("stop");

  const text = { subject: "  My own  subject ", preview: "P", body: "Hello\r\n\r\n- one", button: "Go" };
  const s1 = await saveNewsletter(ws.id, post.id, w1.email.at, text);
  check("an edit is kept, tidied", s1.ok && s1.email.subject === "My own subject" && s1.email.body === "Hello\n\n- one" && (await row()).updatedAt.getTime() === post.updatedAt.getTime(), s1);
  const late = await saveNewsletter(ws.id, post.id, w1.email.at, { ...text, subject: "Late" });
  check("an edit of an older one is refused, and says so", !late.ok && /Someone else/.test(late.message) && readNewsletter((await row()).newsletter)?.subject === "My own subject", late);
  if (!s1.ok) throw new Error("stop");
  const empty = await saveNewsletter(ws.id, post.id, s1.email.at, { ...text, body: " " });
  check("an empty email is refused", !empty.ok && /can't be empty/.test(empty.message), empty);

  // An edit made while the new one is being written is the one that can be put back.
  replies = [answer("Second")];
  during = () => saveNewsletter(ws.id, post.id, s1.email.at, { ...text, subject: "Edited meanwhile" });
  const w2 = await writeNewsletter(ws.id, post.id, null);
  check("a new one keeps the one before, with the latest edit", w2.ok && w2.email.subject === "Second" && w2.email.before?.subject === "Edited meanwhile", w2);
  if (!w2.ok) throw new Error("stop");
  const b1 = await restoreNewsletter(ws.id, post.id, w2.email.at);
  check("…and it comes back", b1.ok && b1.email.subject === "Edited meanwhile" && b1.email.before?.subject === "Second", b1);

  const before = (await row()).newsletter;
  replies = ["no", "no"];
  const w3 = await writeNewsletter(ws.id, post.id, null);
  check("two bad answers: nothing changes", !w3.ok && /Try again/.test(w3.message) && (await row()).newsletter === before, w3);
  const theirs = [await writeNewsletter(other.id, post.id, null), await saveNewsletter(other.id, post.id, "x", text), await restoreNewsletter(other.id, post.id, "x")];
  check("another workspace can't write, save or restore it", theirs.every((r) => !r.ok) && (await row()).newsletter === before, theirs);
  const blank = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Empty", status: "drafting" } });
  const e = await writeNewsletter(ws.id, blank.id, null);
  check("an article with no text is refused before any call", !e.ok && /no text yet/.test(e.message), e);
  check("nothing reached a mailbox or the bell", (await db.notification.count({ where: { workspaceId: ws.id } })) === 0);

  // The visits emails brought: a snapshot each sync replaces, this workspace's only.
  const win = { windowStart: new Date("2026-12-02T00:00:00Z"), windowEnd: new Date("2026-12-29T00:00:00Z") };
  const visits = (n: string) => [{ dimensions: ["/early", "newsletter", "email", "early"], metrics: [n, "1"] }, { dimensions: ["/other", "mailchimp", "email", ""], metrics: ["9", "1"] }];
  const index = new Map([["/early", post.id]]);
  check("visits not read yet are said to be so", (await emailVisitsForPost(post.id, ws.id)).read === null);
  await syncEmailVisits(ws.id, index, (p) => p, visits("5"), win);
  await syncEmailVisits(ws.id, index, (p) => p, visits("7"), win);
  const got = await emailVisitsForPost(post.id, ws.id);
  check("a second sync replaces the first, and only this article's rows are its own", got.visits.length === 1 && got.visits[0].sessions === 7 && got.visits[0].keyEvents === null && got.read?.end.startsWith("2026-12-29") === true && (await db.emailVisit.count({ where: { workspaceId: ws.id } })) === 2, got);
  await syncEmailVisits(ws.id, index, (p) => p, [], win);
  const gone = await emailVisitsForPost(post.id, ws.id);
  check("a window with none is none, and read", gone.visits.length === 0 && gone.read !== null);
  check("another workspace sees nothing", (await emailVisitsForPost(post.id, other.id)).read === null);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.$disconnect();
}
console.log(`newsletter (database): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
