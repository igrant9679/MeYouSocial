/** An example post with choices nobody saved, against a THROWAWAY database: `DATABASE_URL=… npm run eval:post-choices-db`. AI and website are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const SAYS = ["Rye takes a night.", "Ovens like a slow morning.", "Salt goes in last.", "Flour keeps its secrets in summer.", "Crust sings when it cools.", "Seeds want toasting first.", "Water decides the crumb.", "Knead less than you think.", "Butter waits for the second slice.", "A starter forgives a holiday.", "Steam makes the shine.", "Old loaves make good soup.", "Weigh everything twice."];
// Every longer text says something else: one that repeats an earlier one isn't stored.
const WHO = ["The miller", "A neighbour", "My aunt", "The baker", "Our cook", "The porter", "A student", "The gardener", "One guest", "The farmer", "A painter"];
const DOES = ["weighs", "forgets", "toasts", "borrows", "slices", "hides", "praises", "carries", "soaks", "counts", "stirs", "wraps", "trades"];
const WHAT = ["dark crusts", "warm seeds", "old tins", "cold butter", "wet flour", "small ovens", "long spoons", "blue bowls", "soft cloth", "sour plums", "thin knives", "loud timers", "round stones", "grey salt", "wild honey", "paper bags", "green apples"];
const taleOf = (i: number) => Array.from({ length: 12 }, (_, k) => { const j = i * 12 + k; return `${WHO[j % 11]} ${DOES[(j * 5) % 13]} ${WHAT[(j * 7) % 17]} ${["before dawn", "in winter", "after supper", "on Sundays", "by hand", "without hurry", "near the window"][(j * 3) % 7]}.${k % 4 === 3 ? "\n\n" : " "}`; }).join("").trim();
const short: string[] = [];
let product = "";
let turn = 0, tale = 0;
let mode: "good" | "down" | "figure" | "thin" | "slang" = "good";
const fuller: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  const say = (text: string) => Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text }] });
  if (u.startsWith("https://api.anthropic.com/")) {
    if (raw.includes("fuller version of a company's short social post")) {
      fuller.push(raw);
      if (mode === "down") return Response.json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, { status: 400 });
      if (mode === "thin") return say("Rye takes a night, and that is all there is to it.\n\n#bread");
      const t = taleOf(tale++);
      return say(`${mode === "figure" ? `${t}\n\nStudies show that 73% of bakers sleep better.` : `**${t.slice(0, t.indexOf("."))}**${t.slice(t.indexOf("."))}`}\n\n#bread`);
    }
    if (raw.includes("You write ONE social media post")) {
      short.push(raw);
      if (mode === "down") return Response.json({ type: "error", error: { type: "invalid_request_error", message: "no" } }, { status: 400 });
      const reader = raw.includes("This post is for the reader, not about us");
      return say(`${SAYS[turn++ % SAYS.length]}\n\n${reader ? "Start it before bed." : `Start it before bed${product}.`}\n\n#bread`);
    }
    return say(JSON.stringify({ broken: mode === "slang" ? [{ rule: 1, words: "Start it before bed", why: "It gives an order." }] : [] }));
  }
  if (u.startsWith("https://example.com/gone")) return new Response("no", { status: 404 });
  if (u.startsWith("https://example.com/")) return new Response("<html><head><title>Rye bread</title></head><body>x</body></html>", { status: 200, headers: { "content-type": "text/html" } });
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { getSetting, setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
const { recordTry } = await import("../src/lib/idea-tries-run");
const { exampleIdeas, examplePost } = await import("../src/lib/social/example-post");
const { readChoices } = await import("../src/lib/social/post-choices");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Crumbson ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: `Elsewhere ${Date.now()}` } });
const user = await db.user.create({ data: { email: `choices-${Date.now()}@example.com`, name: "Ed" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
/** Everything an example must leave alone. */
const state = async () => JSON.stringify([
  await db.socialPost.count({ where: { workspaceId: ws.id } }),
  await db.socialIdea.findMany({ where: { workspaceId: ws.id }, orderBy: { id: "asc" }, select: { id: true, status: true, socialPostId: true, updatedAt: true } }),
  await db.workspaceSetting.findMany({ where: { workspaceId: ws.id, key: { startsWith: "social:" } }, orderBy: { key: "asc" }, select: { key: true, value: true } }),
  await db.auditLog.count({ where: { workspaceId: ws.id } }), await db.job.count({ where: { workspaceId: ws.id } }), await db.notification.count({ where: { workspaceId: ws.id } }),
]);
try {
  await set("api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await set("social:auto_image", "false"); await set("ideas:listen", "off");
  const none = readChoices({});
  check("nothing to write from: said", await examplePost(ws.id, none, null).then((r) => !r.ok && /no idea/i.test(r.message)));
  for (const p of ["linkedin", "facebook", "twitter"]) await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `${p}-${Date.now()}`, platform: p, displayName: "Example", status: "connected" } });
  const bread = await db.topic.create({ data: { workspaceId: ws.id, name: "Rye bread", keywords: "[]", priority: 90 } });
  const idea = (hook: string, over = {}) => db.socialIdea.create({ data: { workspaceId: ws.id, topicId: bread.id, hook, status: "discovered", source: "manual", ...over } });
  check("no idea at all: nothing on offer", (await exampleIdeas(ws.id)).from === "none" && !short.length);

  const waiting = await idea("Waiting for a yes");
  check("none approved: one that waits for a yes", await exampleIdeas(ws.id).then((r) => r.from === "waiting" && r.ideas.length === 1));
  let before = await state();
  const w = await examplePost(ws.id, none, null);
  check("written from it, one text everywhere, one AI call", w.ok && w.idea === "Waiting for a yes" && w.posts.length === 3 && w.posts.every((p) => !p.ownText && !p.comment) && short.length === 1 && !fuller.length, w);
  check("⚠ nothing stored and the idea still waits", (await state()) === before);

  product = " with Loafly";
  const own = await idea("What Loafly does for rye", { status: "approved", priority: 90 });
  const reader = await idea("Three mistakes with rye", { status: "approved", priority: 10 });
  check("the approved ones come first", await exampleIdeas(ws.id).then((r) => r.from === "line" && r.ideas.map((i) => i.id).join() === [own.id, reader.id].join()));
  const plain = await examplePost(ws.id, none, null);
  check("as it comes: the first in line", plain.ok && plain.idea === "What Loafly does for rye", plain);
  // The feed's latest post names the product, so with a share the next is the reader's.
  await db.socialPost.create({ data: { workspaceId: ws.id, text: "Loafly bakes while you sleep.", status: "posted", publishedAt: new Date(), mediaKeys: "[]" } });
  before = await state();
  const chosen = readChoices({ every: 2, also: ["Loafly"], lead: { on: true, page: "example.com/rye" }, fuller: ["linkedin"] });
  const r = await examplePost(ws.id, chosen, null);
  const on = (p: string) => (r.ok ? r.posts.find((x) => x.provider === p) : undefined);
  check("a share: the reader's idea goes ahead, and the writer is told", r.ok && r.idea === "Three mistakes with rye" && short.at(-1)!.includes("This post is for the reader, not about us") && short.at(-1)!.includes("Loafly"), r);
  check("says it is for the reader", r.ok && r.turn.startsWith("This one is for your readers"), r);
  check("LinkedIn has the longer text, the others the short one", (on("linkedin")?.text.length ?? 0) > 350 && !!on("linkedin")?.ownText && (on("twitter")?.text.length ?? 999) < 240, r);
  check("the page stands in the first comment, and not on X", !!on("linkedin")?.comment?.includes("example.com/rye") && !!on("facebook")?.comment && !on("twitter")?.comment && !on("twitter")?.text.includes("example.com"), r);
  check("⚠ not one setting, post, idea, log line, job or notice", (await state()) === before && (await getSetting("social:about_us", ws.id)) === "");
  const about = await examplePost(ws.id, chosen, own.id);
  check("an idea picked by hand is used, and one about us says so by name", about.ok && about.idea === "What Loafly does for rye" && about.turn.includes("it names Loafly"), about);

  check("a page that is gone is refused before anything is written", await (async () => { const c = short.length; const g = await examplePost(ws.id, readChoices({ lead: { on: true, page: "example.com/gone" } }), null); return !g.ok && g.message.includes("isn't there") && !g.message.includes("Nothing was changed") && short.length === c; })());
  check("with the link off, what stands in its boxes never stops an example", await examplePost(ws.id, readChoices({ lead: { on: false, page: "not an address at all", topics: { [bread.id]: "example.com/gone" } } }), reader.id).then((x) => x.ok));
  const theirs = await db.socialIdea.create({ data: { workspaceId: other.id, hook: "Theirs", status: "approved", source: "manual" } });
  check("⚠ another workspace's idea can't be used", await examplePost(ws.id, none, theirs.id).then((x) => !x.ok && x.message.includes("isn't there any more")));

  mode = "thin";
  check("a longer text that fails its checks is said", await examplePost(ws.id, chosen, reader.id).then((x) => x.ok && x.posts.every((p) => !p.ownText) && x.notes.some((t) => t.includes("LinkedIn would get the short one"))));
  await db.brandKit.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, toneGuardrails: "Never give orders." }, update: { toneGuardrails: "Never give orders." } }); invalidateSettingsCache();
  mode = "slang";
  before = await state();
  const ruled = await examplePost(ws.id, none, reader.id);
  check("one that breaks a rule is shown with its reason, and nothing waits on Approvals", ruled.ok && ruled.notes.some((t) => t.includes("on Approvals") && t.includes("It gives an order")) && (await state()) === before, ruled);
  await db.brandKit.update({ where: { workspaceId: ws.id }, data: { toneGuardrails: "" } }); invalidateSettingsCache();
  mode = "down";
  check("⚠ no AI: no example, never the stand-in's text", await examplePost(ws.id, none, reader.id).then((x) => !x.ok && /No AI provider/.test(x.message)));
  mode = "good";

  // As the engine does: one that gave no usable post rests, and the next one goes.
  await recordTry(ws.id, "social", { id: own.id, title: own.hook, why: null }, "It states a figure.", null);
  check("an idea that rests isn't the next one", await exampleIdeas(ws.id).then((x) => x.from === "line" && x.ideas.map((i) => i.id).join() === reader.id));
  await recordTry(ws.id, "social", { id: reader.id, title: reader.hook, why: null }, "It states a figure.", null);
  check("all resting: one waiting for a yes", await exampleIdeas(ws.id).then((x) => x.from === "waiting"));
  await db.socialIdea.update({ where: { id: waiting.id }, data: { status: "rejected" } });
  check("nothing else at all: a resting one, said as that", await exampleIdeas(ws.id).then((x) => x.from === "resting" && x.ideas.length === 2));

  // Only ideas that became posts are left.
  await db.socialIdea.deleteMany({ where: { id: { in: [waiting.id, reader.id] } } });
  await draftSocialIdeaNow(ws.id, own.id, { id: user.id, role: "ADMIN" });
  const was = await db.socialPost.findFirstOrThrow({ where: { workspaceId: ws.id, source: "engine" } });
  check("the last resort: the idea behind a post", await exampleIdeas(ws.id).then((x) => x.from === "posted" && x.ideas[0].id === own.id));
  turn = SAYS.findIndex((s) => was.text.startsWith(s));
  before = await state();
  const again = await examplePost(ws.id, none, null);
  check("written anew, even when it comes out like that post, which stays as it is", again.ok && again.posts[0].text.startsWith(SAYS[(turn - 1) % SAYS.length]) && (await state()) === before, again);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } }).catch((e) => console.error("clean-up:", e instanceof Error ? e.message : e));
  await db.user.delete({ where: { id: user.id } }).catch(() => {});
}
console.log(`post-choices-db: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
