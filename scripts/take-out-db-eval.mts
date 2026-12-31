/** Take out what nobody can back, against a THROWAWAY database: `DATABASE_URL=… npm run eval:take-out-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

let aiDown = false, asked = "", none = false, heading = false;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  const raw = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  if (aiDown) return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  asked = raw;
  const user = (JSON.parse(raw) as { messages: { content: string | { text: string }[] }[] }).messages[0].content;
  const text = typeof user === "string" ? user : user.map((c) => c.text).join("");
  const at = (has: string) => Number(text.match(new RegExp(`\\[(\\d+)\\] [^\\n]*${has}`))?.[1]);
  const changes = heading ? [{ part: at("40% trap"), text: "Keep renewals on time" }] : none ? [] : [{ part: at("40% of renewals are lost"), text: "Renewals are easy to miss. Set a date for each." }, { part: at("\\(Search description\\)"), text: "A checklist." }];
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: JSON.stringify({ changes }) }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { applyTakeOut, findTakeOut } = await import("../src/lib/take-out-run");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `takeout-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Take out ${tag}`, memberships: { create: [{ userId: user.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Take out other ${tag}` } });
const body = "<h2>Dates</h2>\n<p>Renewals are easy to miss. In our data, 40% of renewals are lost [NEEDS SOURCE]. Set a date for each.</p>\n<p>Send a reminder.</p>";
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  invalidateSettingsCache();
  const make = (o: object = {}) => db.blogPost.create({ data: { workspaceId: ws.id, title: "Renewals", status: "draft_review", body, metaDescription: "40% are lost. A checklist.", ...o } });
  const ask = (postId: string, f: string) => db.blogFinding.create({ data: { workspaceId: ws.id, postId, source: "eeat", kind: "knowledge", title: "Back the 40% claim", questions: JSON.stringify([{ q: "What is the source for the 40% figure?", intakeId: "cases" }]), fingerprint: f } });
  const text = (id: string) => db.blogPost.findUniqueOrThrow({ where: { id } });
  const post = await make();
  const f = await ask(post.id, "a");
  const ref = { kind: "finding" as const, id: f.id };

  check("another workspace's question isn't there", (await findTakeOut(other.id, ref, null)) === null && !(await applyTakeOut(other.id, ref, "x", user.id)).ok);
  aiDown = true;
  check("the AI is down: said", /No AI model answered/.test((await findTakeOut(ws.id, ref, user.id))!.takeOut.problem ?? ""));
  aiDown = false;
  const seen = (await findTakeOut(ws.id, ref, user.id))!.takeOut;
  check("two places found, and the model was told what can't be backed", seen.edits.length === 2 && asked.includes("What is the source for the 40% figure?"), seen);
  check("⚠ looking changes nothing", (await text(post.id)).body === body && (await db.blogFinding.findUniqueOrThrow({ where: { id: f.id } })).status === "open");
  check("a look that was replaced isn't applied", !(await applyTakeOut(ws.id, ref, "2020-01-01", user.id)).ok);

  await db.blogPost.update({ where: { id: post.id }, data: { body: body.replace("easy to miss", "easily missed") } });
  const changed = await applyTakeOut(ws.id, ref, seen.at, user.id);
  check("⚠ an article that changed since is left alone", !changed.ok && /has changed/.test(changed.reason) && (await text(post.id)).body!.includes("40%") && (await db.blogFinding.findUniqueOrThrow({ where: { id: f.id } })).status === "open", changed);
  await db.blogPost.update({ where: { id: post.id }, data: { body } });

  const done = await applyTakeOut(ws.id, ref, seen.at, user.id);
  const after = await text(post.id);
  check("taken out of the text and the description; the rest stays", done.ok && !/40%|NEEDS SOURCE/.test(after.body + after.metaDescription!) && after.body!.includes("Send a reminder.") && after.metaDescription === "A checklist." && after.title === "Renewals", after.body);
  check("the text as it was is a version", (await db.blogPostVersion.findFirst({ where: { postId: post.id } }))?.body === body);
  const closed = await db.blogFinding.findUniqueOrThrow({ where: { id: f.id } });
  const kept = await db.blogPostVersion.findFirst({ where: { postId: post.id } });
  check("⚠ a version holds only the text, so its name quotes the description as it was", !!kept?.label.includes("Search description was “") && kept.label.includes("40%"), kept?.label);
  check("the question is closed, saying why, and pressing twice does nothing", closed.status === "applied" && /taken out/.test(closed.reason ?? "") && !(await applyTakeOut(ws.id, ref, seen.at, user.id)).ok);

  const two = await make();
  const c = await db.blogCitation.create({ data: { postId: two.id, claim: "In our data, 40% of renewals are lost" } });
  const claim = { kind: "claim" as const, id: c.id };
  const cs = (await findTakeOut(ws.id, claim, user.id))!.takeOut;
  const cd = await applyTakeOut(ws.id, claim, cs.at, user.id);
  check("a claim goes with its sentence, its marker and its record", cd.ok && !/40%|NEEDS SOURCE/.test((await text(two.id)).body!) && (await db.blogCitation.count({ where: { postId: two.id } })) === 0, cd);

  // A question about a figure that is also listed as a claim, beside a claim about something else.
  const both = await make({ body: `${body}<p>The rate is 15%.</p>` });
  const q = await ask(both.id, "c");
  await db.blogCitation.createMany({ data: ["In our data, 40% of renewals are lost", "The rate is 15%.", "Something the article never said."].map((claim) => ({ postId: both.id, claim })) });
  await applyTakeOut(ws.id, { kind: "finding", id: q.id }, (await findTakeOut(ws.id, { kind: "finding", id: q.id }, user.id))!.takeOut.at, user.id);
  const rows = (await db.blogCitation.findMany({ where: { postId: both.id }, orderBy: { claim: "asc" } })).map((r) => r.claim);
  check("⚠ a claim whose sentence went goes too, or it would hold the article; others stay", rows.join("|") === "Something the article never said.|The rate is 15%.", rows);

  // The heading is the claim: new words are offered, and only what the person sends goes in.
  heading = true;
  const h = await make({ title: "Renewals", body: `<h2>The 40% trap</h2>${body}`, metaDescription: null });
  const hr = { kind: "finding" as const, id: (await ask(h.id, "d")).id };
  const ht = (await findTakeOut(ws.id, hr, user.id))!.takeOut;
  check("a heading that is the claim: nothing to take out, words offered", ht.edits.length === 0 && ht.left?.[0].then === "Keep renewals on time", ht);
  const empty = await applyTakeOut(ws.id, hr, ht.at, user.id, [""]);
  check("⚠ an empty box changes nothing and the question stays open", !empty.ok && /write new words/.test(empty.reason) && (await db.blogFinding.findUniqueOrThrow({ where: { id: hr.id } })).status === "open", empty);
  const own = await applyTakeOut(ws.id, hr, ht.at, user.id, ["Renewals, on time"]);
  check("the person's own words go in, the old text is a version, and the question closes", own.ok && own.worded === 1 && own.places === 0 && own.left === 0 && (await text(h.id)).body!.startsWith("<h2>Renewals, on time</h2>") && (await db.blogPostVersion.count({ where: { postId: h.id } })) === 1 && (await db.blogFinding.findUniqueOrThrow({ where: { id: hr.id } })).status === "applied", own);
  heading = false;

  none = true;
  const three = await make({ protectedFromRewrite: true });
  const g = await ask(three.id, "b");
  check("a protected article isn't read", /protected/.test((await findTakeOut(ws.id, { kind: "finding", id: g.id }, user.id))!.takeOut.problem ?? ""));
  await db.blogPost.update({ where: { id: three.id }, data: { protectedFromRewrite: false } });
  const nothing = (await findTakeOut(ws.id, { kind: "finding", id: g.id }, user.id))!.takeOut;
  check("nothing rests on it: no change and no problem", nothing.edits.length === 0 && nothing.problem === null, nothing);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `take-out-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
