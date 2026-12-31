/** One link for several articles, against a THROWAWAY database: `DATABASE_URL=… npm run eval:link-group-db`. */
if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const { db } = await import("../src/lib/db");
const { bodyHash } = await import("../src/lib/blog-gates");
const { closeArticleLinks, makeApprovalLink, makeGroupLinks, shareToken } = await import("../src/lib/share-links");
const { othersFor, othersToAsk, partsOf, turnOff } = await import("../src/lib/link-group-data");
const { askedFor, askedPage, takeAnswers } = await import("../src/lib/ask-expert-data");
const { handoffPage, handoffsFor, takeLive } = await import("../src/lib/web-handoff-data");
const { ASK_KIND } = await import("../src/lib/ask-expert");
const { HANDOFF_KIND } = await import("../src/lib/web-handoff");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `group-${tag}@example.com`, name: "Ana Admin" } });
const ws = await db.workspace.create({ data: { name: `Group ${tag}`, memberships: { create: { userId: user.id, role: "ADMIN" } } } });
const other = await db.workspace.create({ data: { name: `Group other ${tag}` } });
const article = async (title: string, asks: number, o: { status?: string; body?: string; workspaceId?: string } = {}) => {
  const body = o.body ?? `<h2>${title}</h2><p>Words.</p>`;
  const p = await db.blogPost.create({ data: { workspaceId: o.workspaceId ?? ws.id, title, slug: title, status: o.status ?? "final_approval", body, gateOverrideAt: new Date(), gateOverrideHash: bodyHash(body) } });
  if (asks) await db.blogFinding.create({ data: { workspaceId: p.workspaceId, postId: p.id, source: "eeat", kind: "knowledge", title: "Ask", fingerprint: "ask", questions: JSON.stringify(Array.from({ length: asks }, (_, i) => ({ q: `Why ${i}?`, intakeId: "cases" }))) } });
  return p;
};
const titles = (l: { title: string }[]) => l.map((x) => x.title).join();
const states = (l: { title: string; state: string }[]) => l.map((x) => `${x.title}:${x.state}`).join();
try {
  const rye = await article("Rye", 2);
  const oats = await article("Oats", 1);
  const spelt = await article("Spelt", 3);
  const held = await article("Held", 1, { body: "<p>Forty percent [NEEDS SOURCE].</p>" });
  await article("Plain", 0);
  await article("Old", 1, { status: "published" });
  await article("Theirs", 1, { workspaceId: other.id });

  check("others to ask about: this workspace's, open, with questions", titles(await othersFor(ASK_KIND, rye.id)) === "Oats,Spelt,Held" && (await othersToAsk(ws.id, rye.id))[1].questions === 3, await othersFor(ASK_KIND, rye.id));
  check("others for the website: finished, and not held", titles(await othersFor(HANDOFF_KIND, rye.id)) === "Oats,Spelt,Plain", await othersFor(HANDOFF_KIND, rye.id));

  const make = (kind: typeof ASK_KIND | typeof HANDOFF_KIND, ...ids: string[]) => makeGroupLinks({ workspaceId: ws.id, kind, targetKeys: ids, label: "Kira", days: 14, userId: user.id });
  const solo = await make(ASK_KIND, rye.id);
  check("one article is an ordinary link", solo.length === 1 && (await partsOf(shareToken(solo[0].id), ASK_KIND)).length === 0 && (await askedFor(ws.id, [rye.id])).get(rye.id)?.group === null);

  const links = await make(ASK_KIND, rye.id, spelt.id, oats.id);
  const [r, s, o] = links.map((l) => shareToken(l.id));
  check("a new link turns the older one off", (await askedPage(shareToken(solo[0].id))) === null);
  check("they stand in the order they were ticked", states(await partsOf(r, ASK_KIND)) === "Rye:todo,Spelt:todo,Oats:todo", await partsOf(r, ASK_KIND));
  check("each opens its own article", (await askedPage(s))?.post.id === spelt.id && (await partsOf(s, ASK_KIND)).find((p) => p.here)?.title === "Spelt");
  const seen = (await askedFor(ws.id, [oats.id])).get(oats.id);
  check("the admin sees one address, and what it covers, on each of them", seen?.group?.first === links[0].id && titles(seen.group.articles) === "Rye,Spelt,Oats", seen);
  check("an article that was asked about isn't offered again", titles(await othersFor(ASK_KIND, held.id)) === "", await othersFor(ASK_KIND, held.id));
  check("another kind of page doesn't list them", (await partsOf(r, HANDOFF_KIND)).length === 0);
  check("a wrong signature lists nothing", (await partsOf(`${links[0].id}.${"x".repeat(32)}`, ASK_KIND)).length === 0);

  const f = await db.blogFinding.findFirstOrThrow({ where: { postId: rye.id } });
  check("answers for one article", (await takeAnswers(r, (id, i) => (id === f.id && i === 0 ? "Because." : ""))).ok);
  check("⚠ the address that was sent still opens the rest once its own article is answered", (await askedPage(r)) === null && states(await partsOf(r, ASK_KIND)) === "Rye:done,Spelt:todo,Oats:todo", await partsOf(r, ASK_KIND));
  check("…and the others still take answers", (await askedPage(s)) !== null && titles((await askedFor(ws.id, [spelt.id])).get(spelt.id)?.group?.articles ?? []) === "Spelt,Oats");
  check("an answer waiting to be read isn't asked of someone else, the question left blank is", (await othersToAsk(ws.id, held.id)).find((x) => x.id === rye.id)?.questions === 1, await othersToAsk(ws.id, held.id));

  await db.blogFinding.updateMany({ where: { postId: oats.id }, data: { status: "dismissed" } });
  check("an article whose questions were closed leaves the list", states(await partsOf(r, ASK_KIND)) === "Rye:done,Spelt:todo", await partsOf(r, ASK_KIND));
  check("…and the message", titles((await askedFor(ws.id, [spelt.id])).get(spelt.id)?.group?.articles ?? []) === "Spelt");
  await db.blogFinding.updateMany({ where: { postId: oats.id }, data: { status: "open" } });

  const spelled = await db.shareLink.findUniqueOrThrow({ where: { id: links[1].id } });
  const one = await turnOff(ws.id, spelled, false);
  check("one article taken out: its page closes, the others stay", one.off.join() === spelt.id && one.left === 1 && (await askedPage(s)) === null && states(await partsOf(s, ASK_KIND)) === "Rye:done,Oats:todo", one);
  const all = await turnOff(ws.id, spelled, true);
  check("the whole link off: nothing is left to do", all.off.join() === oats.id && all.left === 0 && (await askedPage(o)) === null && (await partsOf(r, ASK_KIND)).length === 0, all);
  check("another workspace can't turn one off", (await turnOff(other.id, spelled, true)).off.length === 0);

  const site = await make(HANDOFF_KIND, rye.id, oats.id, spelt.id);
  const [wr, wo] = site.map((l) => shareToken(l.id));
  check("three finished articles in one link", states(await partsOf(wr, HANDOFF_KIND)) === "Rye:todo,Oats:todo,Spelt:todo" && (await handoffPage(wo))?.state === "ready");
  check("none is offered twice", titles(await othersFor(HANDOFF_KIND, held.id)) === "Plain");
  check("one put up", (await takeLive(wr, "https://example.org/blog/rye")).ok);
  const same = await takeLive(wo, "https://www.example.org/blog/rye/");
  check("⚠ the address of the one before isn't taken for the next", !same.ok && same.message.includes("already given for “Rye"), same);
  {
    // An address given for an article that was deleted since (a duplicate) is free for the one that stayed.
    const copy = await article("Rye copy", 0), dup = await article("Barley", 0);
    const [first] = await make(HANDOFF_KIND, dup.id), [second] = await make(HANDOFF_KIND, copy.id);
    const url = "https://example.org/blog/barley-only";
    await takeLive(shareToken(first.id), url);
    const taken = await takeLive(shareToken(second.id), url);
    await db.blogPost.delete({ where: { id: dup.id } });
    const free = await takeLive(shareToken(second.id), url);
    check("⚠ a deleted article keeps no address from another", !taken.ok && free.ok, [taken, free]);
    await db.blogPost.delete({ where: { id: copy.id } });
  }
  await db.blogPost.update({ where: { id: spelt.id }, data: { status: "draft_review" } });
  check("live, to do, and being changed are told apart", states(await partsOf(wr, HANDOFF_KIND)) === "Rye:done,Oats:todo,Spelt:later", await partsOf(wr, HANDOFF_KIND));
  const hands = await handoffsFor(ws.id, [rye.id, oats.id]);
  check("the answered one is no longer in the message", hands.get(rye.id)?.group === null && titles(hands.get(oats.id)?.group?.articles ?? []) === "Oats,Spelt", hands);

  // Oats says something nobody has a source for, and a check now holds Spelt.
  await db.blogPost.update({ where: { id: spelt.id }, data: { status: "final_approval", body: "<p>Forty percent [NEEDS SOURCE].</p>" } });
  check("one a check holds isn't to do", states(await partsOf(wr, HANDOFF_KIND)) === "Rye:done,Oats:todo,Spelt:later", await partsOf(wr, HANDOFF_KIND));
  const figure = await article("Barley", 0, { body: "<h2>Barley</h2><p>Most bakers lose approximately 45% of their loaves to a cold oven.</p>" });
  check("a finished article that states a figure with no source says so beside its tick", (await othersFor(HANDOFF_KIND, held.id)).find((x) => x.id === figure.id)?.bare === 1, await othersFor(HANDOFF_KIND, held.id));

  const later = await makeApprovalLink({ workspaceId: ws.id, kind: HANDOFF_KIND, targetKey: oats.id, label: "Bianca", days: 7, userId: user.id });
  check("a new link for one article takes it out of the shared one", states(await partsOf(wr, HANDOFF_KIND)) === "Rye:done,Spelt:later" && (await partsOf(shareToken(later.id), HANDOFF_KIND)).length === 0);
  await closeArticleLinks(ws.id, [oats.id]);
  check("a deleted article's link no longer counts as open", (await db.shareLink.count({ where: { targetKey: oats.id, revokedAt: null } })) === 0);
  await db.shareLink.updateMany({ where: { groupId: site[0].id }, data: { expiresAt: new Date(Date.now() - 1) } });
  check("an expired link lists nothing", (await partsOf(wr, HANDOFF_KIND)).length === 0);
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `link-group-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
