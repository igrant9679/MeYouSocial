/** Ask someone who knows, against a THROWAWAY database: `DATABASE_URL=… npm run eval:ask-expert-db`. */
if (!/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";

const { db } = await import("../src/lib/db");
const { shareToken, makeApprovalLink } = await import("../src/lib/share-links");
const { askedFor, askedPage, sentPage, takeAnswers } = await import("../src/lib/ask-expert-data");
const { ASK_KIND, readSuggested } = await import("../src/lib/ask-expert");
const { answerFindingCore } = await import("../src/lib/blog-findings");
const { getInboxLists } = await import("../src/lib/inbox");

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const tag = Date.now();
const user = await db.user.create({ data: { email: `ask-${tag}@example.com`, name: "Ana Admin" } });
const second = await db.user.create({ data: { email: `ask2-${tag}@example.com`, name: "Eddie Editor" } });
const ws = await db.workspace.create({ data: { name: `Ask ${tag}`, memberships: { create: [{ userId: user.id, role: "ADMIN" }, { userId: second.id, role: "EDITOR" }] } } });
const other = await db.workspace.create({ data: { name: `Ask other ${tag}` } });
const asks = (...q: string[]) => JSON.stringify(q.map((x) => ({ q: x, intakeId: "cases" })));
try {
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Grant forms", status: "draft_review", body: "<h2>Forms</h2><p>Text nobody outside may read.</p>" } });
  const theirs = await db.blogPost.create({ data: { workspaceId: other.id, title: "Not yours", status: "draft_review" } });
  const finding = (postId: string, workspaceId: string, k: string, questions: string, kind = "knowledge") =>
    db.blogFinding.create({ data: { workspaceId, postId, source: "eeat", kind, title: k, questions, fingerprint: k } });
  const f1 = await finding(post.id, ws.id, "Experience", asks("What did you see?", "How many?"));
  const f2 = await finding(post.id, ws.id, "Example", asks("Name one case."));
  const mech = await finding(post.id, ws.id, "Fix", "[]", "mechanical");
  const foreign = await finding(theirs.id, other.id, "Foreign", asks("Theirs?"));
  const make = (days = 14, kind: "article-questions" | "article-approval" = ASK_KIND) => makeApprovalLink({ workspaceId: ws.id, kind, targetKey: post.id, label: "Kira", days, userId: user.id });
  const boxes = (o: Record<string, string>) => (id: string, i: number) => o[`${id}:${i}`];

  const first = await make();
  const link = await make();
  check("a new link turns the older off", (await askedPage(shareToken(first.id))) === null);
  check("who was asked shows", (await askedFor(ws.id, [post.id])).get(post.id)?.name === "Kira");
  check("…not to another workspace", (await askedFor(other.id, [post.id])).size === 0);

  const token = shareToken(link.id);
  const page = await askedPage(token);
  check("the page lists the open questions only", JSON.stringify(page?.findings.map((f) => f.id)) === JSON.stringify([f1.id, f2.id]), page?.findings);
  check("…who asks, and never the article", page?.senderName === "Ana Admin" && !/nobody outside|Experience/.test(JSON.stringify(page)));
  check("a token with another's signature opens nothing", (await askedPage(`${link.id}.${token.split(".")[1].split("").reverse().join("")}`)) === null);
  const approval = await make(14, "article-approval");
  check("another kind of link opens nothing here", (await askedPage(shareToken(approval.id))) === null);
  check("…and can't answer", !(await takeAnswers(shareToken(approval.id), () => "x")).ok);
  const old = await make(-1);
  check("an expired link opens nothing", (await askedPage(shareToken(old.id))) === null && (await askedFor(ws.id, [post.id])).size === 0);

  const live = shareToken((await make()).id);
  const empty = await takeAnswers(live, () => "  ");
  check("empty boxes: refused, and the link stays open", !empty.ok && (await askedPage(live)) !== null);
  await db.inboxSnooze.createMany({ data: [user.id, second.id].map((userId) => ({ workspaceId: ws.id, userId, itemKey: `article:${post.id}`, until: new Date(Date.now() + 86_400_000) })) });
  check("a link not yet answered isn't a sent one", (await sentPage(live)) === null);
  const sent = await takeAnswers(live, boxes({ [`${f1.id}:0`]: "We saw forms arrive late.", [`${foreign.id}:0`]: "not mine", [`${mech.id}:0`]: "nor this" }));
  check("sent", sent.ok && sent.answered === 1, sent);
  const row = await db.blogFinding.findUniqueOrThrow({ where: { id: f1.id } });
  check("kept beside its question, under their name", readSuggested(row.suggested, 2)[0]?.by === "Kira" && readSuggested(row.suggested, 2)[1] === null, row.suggested);
  check("⚠ it answers nothing by itself", row.status === "open" && row.answers === null && row.proposal === null && (await db.smeProfile.count({ where: { workspaceId: ws.id } })) === 0);
  check("nothing else took an answer", (await db.blogFinding.count({ where: { id: { in: [foreign.id, mech.id, f2.id] }, suggested: { not: null } } })) === 0);
  check("the link is spent", (await askedPage(live)) === null && !(await takeAnswers(live, () => "again")).ok);
  check("…and says it was sent", (await sentPage(live))?.postId === post.id && (await sentPage(`${live}x`)) === null);
  check("the one who asked gets the article back from Set aside, nobody else's is touched", JSON.stringify((await db.inboxSnooze.findMany({ where: { workspaceId: ws.id } })).map((r) => r.userId)) === JSON.stringify([second.id]));
  const told = await db.notification.findMany({ where: { workspaceId: ws.id } });
  check("the admin who asked is told, and nobody else", told.length === 1 && told[0].userId === user.id && told[0].title.startsWith("Kira answered 1 of 3 questions") && JSON.stringify(told[0]).includes(`/blog/${post.id}?open=improve#improve`), told);
  const inbox = await getInboxLists(ws.id, { admin: true, editor: true, userId: user.id });
  check("the Inbox brings it back in its box", inbox.questions.find((q) => q.findingId === f1.id)?.suggested[0]?.a === "We saw forms arrive late.");

  const both = shareToken((await make()).id);
  const race = await Promise.all([takeAnswers(both, boxes({ [`${f2.id}:0`]: "One case." })), takeAnswers(both, boxes({ [`${f2.id}:0`]: "One case." }))]);
  check("two presses give one answer", race.filter((r) => r.ok).length === 1, race);

  const eddie = { id: second.id, name: "Eddie Editor", email: second.email };
  await answerFindingCore(ws.id, f1.id, ["We saw forms arrive late.", "About twelve."], eddie);
  const expert = await db.smeProfile.findFirstOrThrow({ where: { workspaceId: ws.id } });
  check("saved: their words are kept as theirs, the editor's as the editor's", expert.answers.includes("What did you see? (answered by Kira)") && expert.answers.includes("How many?\\nAbout twelve."), expert.answers);
  check("a mixed answer's new profile is the editor's", expert.name === "Eddie Editor");

  const p2 = await db.blogPost.create({ data: { workspaceId: other.id, title: "Second", status: "draft_review", body: "<p>x</p>" } });
  const f3 = await finding(p2.id, other.id, "Solo", asks("Why?"));
  const l3 = await makeApprovalLink({ workspaceId: other.id, kind: ASK_KIND, targetKey: p2.id, label: "Bianca", days: 7, userId: user.id });
  await takeAnswers(shareToken(l3.id), () => "Because.");
  await answerFindingCore(other.id, f3.id, ["Because."], eddie);
  check("a profile made only from their words has their name", (await db.smeProfile.findFirstOrThrow({ where: { workspaceId: other.id } })).name === "Bianca");

  await db.blogFinding.updateMany({ where: { postId: post.id }, data: { status: "dismissed" } });
  const lateLink = shareToken((await make()).id);
  const none = await takeAnswers(lateLink, () => " ");
  check("questions closed meanwhile, nothing typed: said", !none.ok && /closed these/.test(none.message), none);
  const after = await finding(post.id, ws.id, "Found later", asks("New?"));
  check("a question found after the link was made isn't in it", !(await askedPage(lateLink))!.findings.length);
  const late = await takeAnswers(lateLink, boxes({ [`${f2.id}:0`]: "A late case.", [`${after.id}:0`]: "not asked" }));
  const lateRow = await db.blogFinding.findUniqueOrThrow({ where: { id: f2.id } });
  check("an answer to a question closed meanwhile is kept on its card, and says so", late.ok && lateRow.status === "dismissed" && readSuggested(lateRow.suggested, 1)[0]?.a === "A late case."
    && (await db.notification.count({ where: { workspaceId: ws.id, body: { contains: "closed before the answer came" } } })) === 1, late);
  check("…and the later question took nothing", (await db.blogFinding.findUniqueOrThrow({ where: { id: after.id } })).suggested === null);

  const f4 = await finding(post.id, ws.id, "Blank first", asks("First?", "Second?"));
  await takeAnswers(shareToken((await make()).id), boxes({ [`${f4.id}:1`]: "From Kira." }));
  const stale = await answerFindingCore(ws.id, f4.id, ["", "Mine instead."], eddie);
  check("answers that came in after the form was drawn are said", stale.ok && stale.unread === "Kira", stale);
  const f5 = await finding(post.id, ws.id, "Two at once", asks("Which?"));
  const two = await Promise.all([answerFindingCore(ws.id, f5.id, ["The blue one."], eddie), answerFindingCore(ws.id, f5.id, ["The red one."], eddie)]);
  const kept = (await db.smeProfile.findFirstOrThrow({ where: { workspaceId: ws.id } })).answers;
  check("⚠ two answer the same question at once: one settles it, the other is told, and both are kept", two.filter((r) => r.ok).length === 1 && two.some((r) => !r.ok && r.late) && (kept.includes("The blue one.") || kept.includes("The red one.")), two);
  await answerFindingCore(ws.id, f5.id, ["The green one."], eddie);
  const again = await answerFindingCore(ws.id, f5.id, [JSON.parse((await db.blogFinding.findUniqueOrThrow({ where: { id: f5.id } })).answers!)[0]], eddie);
  check("a late answer goes to the Experts profile, the same words twice don't", (await db.smeProfile.findFirstOrThrow({ where: { workspaceId: ws.id } })).answers.includes("The green one.") && !again.ok && !again.late, again);
  await db.automationState.upsert({ where: { workspaceId: ws.id }, create: { workspaceId: ws.id, globalPause: true }, update: { globalPause: true } });
  const f6 = await finding(post.id, ws.id, "While paused", asks("When?"));
  const stopped = await answerFindingCore(ws.id, f6.id, ["On a Tuesday."], eddie);
  const card = await db.blogFinding.findUniqueOrThrow({ where: { id: f6.id } });
  check("⚠ everything paused: the answer is saved and the reason said, never an error", stopped.ok && !stopped.woven && /paused/.test(stopped.why ?? "") && card.status === "answered" && /paused/.test(card.reason ?? ""), [stopped, card.reason]);
  check("a blank keeps its place", (await db.blogFinding.findUniqueOrThrow({ where: { id: f4.id } })).answers === JSON.stringify(["", "Mine instead."]));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.deleteMany({ where: { id: { in: [user.id, second.id] } } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `ask-expert-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
