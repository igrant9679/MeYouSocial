/** The engine's longer posts, against a THROWAWAY database: `DATABASE_URL=… npm run eval:fuller-db`. AI and website are stand-ins: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const SAYS = ["Rye takes a night.", "Ovens like a slow morning.", "Salt goes in last.", "Flour keeps its secrets in summer.", "Crust sings when it cools.", "Seeds want toasting first.", "Water decides the crumb.", "Knead less than you think.", "Butter waits for the second slice.", "A starter forgives a holiday.", "Steam makes the shine.", "Old loaves make good soup.", "Weigh everything twice."];
// Every longer text says something else: one that repeats an earlier one isn't stored.
const WHO = ["The miller", "A neighbour", "My aunt", "The baker", "Our cook", "The porter", "A student", "The gardener", "One guest", "The farmer", "A painter"];
const DOES = ["weighs", "forgets", "toasts", "borrows", "slices", "hides", "praises", "carries", "soaks", "counts", "stirs", "wraps", "trades"];
const WHAT = ["dark crusts", "warm seeds", "old tins", "cold butter", "wet flour", "small ovens", "long spoons", "blue bowls", "soft cloth", "sour plums", "thin knives", "loud timers", "round stones", "grey salt", "wild honey", "paper bags", "green apples"];
const taleOf = (i: number) => Array.from({ length: 12 }, (_, k) => { const j = i * 12 + k; return `${WHO[j % 11]} ${DOES[(j * 5) % 13]} ${WHAT[(j * 7) % 17]} ${["before dawn", "in winter", "after supper", "on Sundays", "by hand", "without hurry", "near the window"][(j * 3) % 7]}.${k % 4 === 3 ? "\n\n" : " "}`; }).join("").trim();
let sawSlang = 0;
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
      return say(`${mode === "figure" ? `${t}\n\nStudies show that 73% of bakers sleep better.` : mode === "slang" ? `${t}\n\nIt slaps.` : `**${t.slice(0, t.indexOf("."))}**${t.slice(t.indexOf("."))}`}\n\n#bread`);
    }
    if (raw.includes("You write ONE social media post")) return say(`${SAYS[turn++ % SAYS.length]}\n\nStart it before bed.\n\n#bread`);
    if (raw.includes("It slaps")) sawSlang++;
    return say(JSON.stringify({ broken: raw.includes("It slaps") ? [{ rule: 1, words: "It slaps", why: "It is slang." }] : [] }));
  }
  if (u.startsWith("https://example.com/")) return new Response("<html><head><title>Rye bread</title></head><body>x</body></html>", { status: 200, headers: { "content-type": "text/html" } });
  return new Response("not in this test", { status: 503 });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { draftSocialIdeaNow } = await import("../src/lib/social/drafting");
const { generateSocialPostForWorkspace } = await import("../src/lib/social/autogen");
const { saveLeadTo } = await import("../src/lib/social/lead-to-data");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Fuller ${Date.now()}`, defaultModel: "claude-sonnet" } });
const user = await db.user.create({ data: { email: `fuller-${Date.now()}@example.com`, name: "Ed" } });
const set = async (k: string, v: string) => { await setWorkspaceSetting(ws.id, k, v); invalidateSettingsCache(); };
try {
  await set("api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await set("social:autogen", "true"); await set("social:autogen_weekly", "50"); await set("social:auto_image", "false"); await set("ideas:listen", "off");
  for (const p of ["linkedin", "facebook", "twitter"]) await db.zernioAccount.create({ data: { workspaceId: ws.id, accountId: `${p}-${Date.now()}`, platform: p, displayName: "Example", status: "connected" } });
  const bread = await db.topic.create({ data: { workspaceId: ws.id, name: "Rye bread", keywords: "[]", priority: 90 } });
  const draft = async (hook: string, over = {}) => {
    const idea = await db.socialIdea.create({ data: { workspaceId: ws.id, topicId: bread.id, hook, status: "approved", source: "manual", ...over } });
    const r = await draftSocialIdeaNow(ws.id, idea.id, { id: user.id, role: "ADMIN" });
    const row = await db.socialIdea.findUniqueOrThrow({ where: { id: idea.id }, select: { socialPostId: true } });
    const post = row.socialPostId ? await db.socialPost.findUniqueOrThrow({ where: { id: row.socialPostId }, include: { targets: true } }) : null;
    return { r, post, leg: (p: string) => post?.targets.find((t) => t.provider === p) };
  };

  const plain = await draft("Before");
  check("nothing ticked: one text, and no second call", !!plain.post && plain.post.targets.every((t) => !t.text) && !fuller.length, plain.r);

  await set("social:fuller_on", "linkedin,instagram");
  const a = await draft("With more room");
  check("LinkedIn has its own, longer text; the others the short one", (a.leg("linkedin")?.text?.length ?? 0) > 350 && !a.leg("twitter")?.text && !a.leg("facebook")?.text && a.post!.text.length < 100, a.post?.targets);
  check("plain text, its hashtags last", !/\*\*/.test(a.leg("linkedin")?.text ?? "**") && !!a.leg("linkedin")?.text?.endsWith("\n\n#bread"), a.leg("linkedin")?.text);
  check("told the short post, and only the networks connected here", fuller.length === 1 && fuller[0].includes("Start it before bed.") && fuller[0].includes("for LinkedIn, where"), fuller.length);
  await draft("The next one");
  check("the next is told how the last one opened", fuller.at(-1)!.includes("Our latest longer posts opened like this"));

  for (const m of ["down", "figure", "thin"] as const) {
    mode = m;
    const r = await draft(`Bad answer ${m}`);
    check(`${m}: the post goes out with the short text everywhere`, !!r.post && r.post.targets.every((t) => !t.text), r.r);
  }
  mode = "good";

  const article = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Rye at home", status: "published", publishedUrl: "https://example.com/rye", body: "<p>Rye flour drinks more water than wheat.</p><p>Studies show that 81% of home bakers give up on rye.</p>" } });
  const share = await draft("Our rye guide", { sourceBlogPostId: article.id });
  const told = fuller.at(-1)!;
  check("an article's post: its link is in the longer text too, above the hashtags", !!share.leg("linkedin")?.text?.includes("\n\nhttps://example.com/rye\n\n#bread"), share.leg("linkedin")?.text);
  check("written from the article, without what it has no source for", told.includes("drinks more water than wheat") && !told.includes("81%"));
  const was = fuller.length;
  const feed = await draft("From a feed", { sourceUrl: "https://example.com/news" });
  check("a feed's item isn't made longer: only its title is known", !!feed.post && fuller.length === was && !feed.leg("linkedin")?.text, feed.r);

  await saveLeadTo(ws.id, { on: true, x: false, page: "https://example.com/rye", topics: {} }); invalidateSettingsCache();
  const both = await draft("With a page too");
  check("with a page to lead to: the longer text, and the link in the first comment", (both.leg("linkedin")?.text?.length ?? 0) > 350 && !!both.leg("linkedin")?.firstComment?.endsWith("https://example.com/rye"), both.leg("linkedin"));
  check("the weekly generator too", await generateSocialPostForWorkspace(ws.id) && ((await db.socialPost.findFirst({ where: { workspaceId: ws.id, createdById: null }, orderBy: { createdAt: "desc" }, include: { targets: true } }))?.targets.find((t) => t.provider === "linkedin")?.text?.length ?? 0) > 350);

  await db.brandKit.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, toneGuardrails: "No slang." }, update: { toneGuardrails: "No slang." } }); invalidateSettingsCache();
  mode = "slang";
  const wrote = turn;
  const ruled = await draft("Ruled");
  check("a longer text that breaks the company's rules doesn't go out, and the short one does", sawSlang === 1 && turn === wrote + 1 && !!ruled.post && !ruled.post.brandCheck?.includes("slang.") && !ruled.post.targets.some((t) => t.text?.includes("It slaps")) && ruled.post.approval !== "pending", [sawSlang, ruled.post?.approval, ruled.post?.targets]);
} finally {
  await db.workspace.delete({ where: { id: ws.id } }).catch((e) => console.error("clean-up:", e instanceof Error ? e.message : e));
  await db.user.delete({ where: { id: user.id } }).catch(() => {});
}
console.log(`fuller-db: ${bad ? `${bad} of ${n} FAILED` : `all ${n} passed`}`);
process.exit(bad ? 1 : 0);
