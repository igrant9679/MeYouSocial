// Making an article in another language against a real database (2026-12-30). src/lib/translate-article.ts.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/translate-db-eval.mts   (npm run eval:translate-db)
//
// ⚠ It writes and deletes its own workspace. It refuses a URL that isn't localhost. Anthropic is a stand-in for fetch that
// "translates" by changing letters: nothing leaves this machine, and the key is made up. Made-up data only.
const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
type Body = { system?: unknown; messages: { content: string | { text?: string }[] }[] };
const asks: string[] = [];
const systems: string[] = [];
let spoil: "none" | "link" | "linkOnce" = "none";
const words = (html: string) => html.split(/(<[^>]+>|\[NEEDS SOURCE\])/).map((s) => (/^[<[]/.test(s) ? s : s.replace(/[a-z]+/gi, (w) => `${w}o`))).join("");
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!u.startsWith("https://api.anthropic.com/")) return realFetch(input as string, init);
  const b = JSON.parse(input instanceof Request ? await input.clone().text() : String(init?.body ?? "{}")) as Body;
  const c = b.messages[0].content;
  const ask = typeof c === "string" ? c : c.map((x) => x.text ?? "").join("");
  asks.push(ask); systems.push(JSON.stringify(b.system ?? ""));
  let text: string;
  if (ask.startsWith("Translate the values")) {
    const o = JSON.parse(ask.slice(ask.lastIndexOf("\n\n") + 2)) as Record<string, unknown>;
    const t = (v: unknown): unknown => (typeof v === "string" ? words(v) : Array.isArray(v) ? v.map(t) : v);
    text = JSON.stringify({ ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, t(v)])), slug: "Guía de plazos" });
  } else {
    text = words(ask.split("\n\n").slice(1).join("\n\n").replace(/\n\nYour last answer couldn't[\s\S]*$/, ""));
    if (spoil !== "none") text = text.replace("https://a.example", "https://b.example");
    if (spoil === "linkOnce") spoil = "none";
  }
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 2 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { llm } = await import("../src/lib/llm");
const { bodyKey, readTranslationNote, translateArticle, versionsOf } = await import("../src/lib/translate-article");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 400)}`}`);
}
const kept = new Map<string, unknown>();
const ctx = { progress: async () => {}, once: async <T,>(k: string, fn: () => Promise<T>) => { if (!kept.has(k)) kept.set(k, await fn()); return kept.get(k) as T; } };
const error = async (p: Promise<unknown>) => p.then(() => "", (e: Error) => e.message);

const user = await db.user.create({ data: { email: `translate-${Date.now().toString(36)}@example.com`, name: "Editor" } });
const ws = await db.workspace.create({ data: { name: `Translate eval ${Date.now().toString(36)}`, defaultModel: "claude-sonnet" } });
try {
  await db.membership.create({ data: { userId: user.id, workspaceId: ws.id, role: "EDITOR" } });
  await setWorkspaceSetting(ws.id, "api_key:anthropic", `sk-ant-${"x".repeat(40)}`);
  invalidateSettingsCache();
  llm.invalidateKeyCache();
  const EN = "The grant team reads each form in the order it came in, and the first thing they look for is a budget that adds up to the total.";
  const body = `<h2>Budgets</h2><p>${EN} See <a href="https://a.example/guide">the guide</a>.</p><p>About 40 of the forms are late [NEEDS SOURCE]. Half of them are from new groups.</p>`;
  const src = await db.blogPost.create({
    data: {
      workspaceId: ws.id, title: "Grant deadlines", body, status: "published", slug: "grant-deadlines", metaTitle: "Grant deadlines", metaDescription: "When to send it.", focusKeyword: "grant deadlines", wpPostId: 7, publishedUrl: "https://a.example/grant-deadlines",
      citations: { create: [{ claim: "Half of them are from new groups.", sourceUrl: "https://s.example/1", verified: true }, { claim: "About 40 of the forms are late", verified: false }, { claim: "Added by hand, no marker", verified: false }] },
      images: { create: [{ role: "featured", url: "/uploads/a.png", altText: "A desk", width: 1200, height: 675, status: "approved" }] },
    },
  });
  const before = JSON.stringify(await db.blogPost.findUnique({ where: { id: src.id } }));

  // A changed link, twice: nothing is made.
  spoil = "link";
  const why = await error(translateArticle({ workspaceId: ws.id, postId: src.id, to: "es", actorId: null }, ctx));
  check("a link that changed twice: refused in words", /No version in Spanish was made: in part 1 of 1, a link or a picture changed/.test(why), why);
  check("…nothing was written, after two tries", (await db.blogPost.count({ where: { workspaceId: ws.id } })) === 1 && asks.length === 2, asks.length);

  // Once, then right.
  spoil = "linkOnce"; asks.length = 0;
  const id = await translateArticle({ workspaceId: ws.id, postId: src.id, to: "es", actorId: user.id }, ctx);
  check("a link that changed once is asked for again", asks.length === 3 && asks[1].includes("Your last answer couldn't be used"), asks.length);
  check("the translator is told the language, and the workspace's rule isn't added", systems.every((s) => s.includes("into Spanish") && !s.includes("Language: write everything")));
  const made = await db.blogPost.findUniqueOrThrow({ where: { id }, include: { citations: true, images: true, versions: true } });
  const told = await db.notification.findMany({ where: { workspaceId: ws.id } });
  check("who asked for it is told once it is there, and nobody else", told.length === 1 && told[0].userId === user.id && told[0].url === `/blog/${id}` && /Spanish version is ready to read/.test(told[0].title), told);
  check("it waits in drafting, its own article", made.status === "drafting" && made.wpPostId === null && made.publishedUrl === null && made.scheduledAt === null);
  check("it says what it is", made.language === "es" && made.translationOfId === src.id && made.title === "Granto deadlineso", made.title);
  check("the text kept its link and marker", made.body!.includes('href="https://a.example/guide"') && made.body!.includes("[NEEDS SOURCE]") && made.body!.includes("Budgetso"));
  check("its address has no accents", made.slug === "guia-de-plazos", made.slug);
  const c = made.citations;
  check("the checked claim came with its source", c.some((x) => x.verified && x.sourceUrl === "https://s.example/1" && x.claim.startsWith("Halfo")), c);
  check("the open one is the new text's own sentence", c.some((x) => !x.verified && made.body!.includes(x.claim) && x.claim.startsWith("Abouto 40")), c.map((x) => x.claim));
  check("one added by hand still holds it, and there are three", c.length === 3 && c.some((x) => !x.verified && x.claim.startsWith("Addedo")), c.map((x) => x.claim));
  check("the picture came, with its words translated", made.images.length === 1 && made.images[0].altText === "Ao desko" && made.images[0].status === "approved", made.images);
  check("a first version is kept", made.versions.length === 1);
  check("no figure is missing", readTranslationNote(made.translationNote)?.figures.length === 0, made.translationNote);
  check("the original is as it was", JSON.stringify(await db.blogPost.findUnique({ where: { id: src.id } })) === before);

  // Again, and from the version itself.
  asks.length = 0;
  check("asked again, it is the same one, with no call", (await translateArticle({ workspaceId: ws.id, postId: src.id, to: "es", actorId: null }, ctx)) === id && asks.length === 0);
  check("the original is known as English", (await versionsOf(ws.id, id))?.others[0]?.language === "en" && (await versionsOf(ws.id, id))?.own === "es");
  const fr = await translateArticle({ workspaceId: ws.id, postId: id, to: "fr", actorId: null }, { ...ctx, once: (_k, fn) => fn() });
  const french = await db.blogPost.findUniqueOrThrow({ where: { id: fr } });
  check("one made from a version points at the first article", (await db.blogPost.findUniqueOrThrow({ where: { id: fr } })).translationOfId === src.id);
  check("…and says which text it was made from", (() => { const n = readTranslationNote(french.translationNote); return n?.from === id && n.source === bodyKey(made.body); })(), french.translationNote);
  check("another workspace's article isn't there", /isn't here/.test(await error(translateArticle({ workspaceId: "other", postId: src.id, to: "de", actorId: null }, ctx))));

  // The engine leaves it alone.
  const { ideasToDraft, publishCandidates } = await import("../src/lib/sweep-plan");
  check("the engine has nothing to publish or draft from it", !(await publishCandidates(ws.id, "auto", new Date())).candidates.some((x) => x.id === id) && (await ideasToDraft(ws.id)).ideas.length === 0);
  // Regenerate finishes by moving a draft to review: not this one, until it has been live.
  await setWorkspaceSetting(ws.id, "blog:auto_seo", "false");
  await db.brandKit.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, aiImagesEnabled: false }, update: { aiImagesEnabled: false } });
  invalidateSettingsCache();
  const { completeFreshDraftCore } = await import("../src/lib/blog-autopilot");
  check("a rewrite of a version doesn't send it to review", !(await completeFreshDraftCore(ws.id, id)).advanced);
  await db.blogPost.update({ where: { id: fr }, data: { publishedAt: new Date() } });
  check("…one that has been live goes on as any article does", (await completeFreshDraftCore(ws.id, fr)).advanced);
  await db.blogPost.delete({ where: { id: src.id } });
  check("deleting the original keeps its versions", (await db.blogPost.count({ where: { id: { in: [id, fr] } } })) === 2);
  check("…and the unread one still waits for a person", (await db.blogPost.findUniqueOrThrow({ where: { id } })).translationOfId === null && !(await completeFreshDraftCore(ws.id, id)).advanced);

  // What is written into a version later, in this English workspace.
  systems.length = 0;
  const { generateSeoMetaCore } = await import("../src/lib/blog-seo");
  await generateSeoMetaCore(ws.id, id).catch(() => undefined);
  check("a version's search texts are asked for in its language", systems.length === 1 && systems[0].includes("in Spanish"), systems);
  const plain = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Plain", body, status: "drafting" } });
  systems.length = 0;
  await generateSeoMetaCore(ws.id, plain.id).catch(() => undefined);
  check("…an ordinary article's as before", systems.length === 1 && !systems[0].includes("Language: write everything"), systems);
  const es = `<p>${"Los equipos de subvenciones leen cada formulario en el orden de llegada y buscan un presupuesto que cuadre. ".repeat(3)}</p>`;
  const hand = await db.blogPost.create({ data: { workspaceId: ws.id, title: "A mano", body: es, status: "drafting" } });
  check("one written by hand in another language isn't called English", (await versionsOf(ws.id, hand.id))?.own === "");
} finally {
  await db.workspace.delete({ where: { id: ws.id } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(`translate (database): ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
