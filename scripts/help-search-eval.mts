// Help and the owner's guide, as the pages read them (2026-12-07, the owner's "Build Help").
//
//   npx tsx scripts/help-search-eval.mts        (npm run eval:help)
//
// Pure functions from src/lib/help-search.ts (the search, the address, the open answer, what Ask Elsie is given),
// src/lib/help-guide.ts (the nine parts and their addresses) and the tours Help offers (lib/guide/steps.ts
// offeredTours, lib/nav.ts railFor) — on small made-up topics and on the real lib/help.ts answers. Exit 1 on any failure.

// HELP_SEARCH_MODULE / HELP_GUIDE_MODULE point the checks at another copy (a mutation test); nothing else sets them.
const S: typeof import("../src/lib/help-search") = await import(process.env.HELP_SEARCH_MODULE ?? "../src/lib/help-search");
const G: typeof import("../src/lib/help-guide") = await import(process.env.HELP_GUIDE_MODULE ?? "../src/lib/help-guide");
const { HELP_CATEGORIES } = await import("../src/lib/help");
const { offeredTours, tourStepIds, TRACKS } = await import("../src/lib/guide/steps");
const { railFor } = await import("../src/lib/nav");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}

// ── Made-up topics ───────────────────────────────────────────────────────────
const topics = [
  { id: "start", label: "Getting started", color: "var(--brand)", entries: [
    { q: "I'm brand new — what do I do first?", a: "Press **New channel**.", tags: ["onboarding"], links: [{ label: "Channels →", href: "/channels" }] },
    { q: "How do I approve a post?", a: "Open the Inbox and press **Approve** on the post.", tags: ["approval"] },
  ] },
  { id: "whats-new", label: "What's new", color: "var(--violet)", entries: [
    { q: "Help is one page (7 Dec)", a: "Search first, the answer beside the list." },
  ] },
  { id: "look", label: "Appearance", color: "var(--violet)", entries: [
    { q: "How do I switch to dark mode?", a: "Profile → `Appearance` → Dark.", tags: ["theme", "dark mode"] },
    { q: "How do I switch to dark mode?", a: "The same question twice, to test the ids." },
  ] },
  { id: "empty", label: "Nothing yet", color: "var(--slate)", entries: [] },
];
const answers = S.answersOf(topics);

// ids
check("answerId: the old page's #faq- anchor, word for word", S.answerId("getting-started", "I'm brand new — what do I do first?") === "faq-getting-started-i-m-brand-new-what-do-i-do-first", S.answerId("getting-started", "I'm brand new — what do I do first?"));
check("answerId: cut at 48 characters of the question", S.answerId("t", "a".repeat(80)) === `faq-t-${"a".repeat(48)}`);
check("answersOf: every entry, in order", answers.length === 5 && answers[0].q.startsWith("I'm brand new") && answers[4].a.startsWith("The same question"), answers.map((x) => x.id));
check("answersOf: the same question twice gets -2", answers[3].id === "faq-look-how-do-i-switch-to-dark-mode" && answers[4].id === "faq-look-how-do-i-switch-to-dark-mode-2", [answers[3].id, answers[4].id]);
check("answersOf: no tags or links → empty lists, topic kept", answers[2].tags.length === 0 && answers[2].links.length === 0 && answers[2].topic === "whats-new");

// the address
const read = (raw: Parameters<typeof S.readHelpParams>[0]) => S.readHelpParams(raw, topics, answers);
check("read: nothing → plain view", JSON.stringify(read({})) === JSON.stringify({ q: "", cat: null, a: null }), read({}));
check("read: a topic that exists is kept", read({ cat: "look" }).cat === "look");
check("read: a topic that doesn't is dropped", read({ cat: "nope" }).cat === null);
check("read: an answer that exists is opened", read({ a: answers[1].id }).a === answers[1].id);
check("read: an answer that doesn't is not", read({ a: "faq-start-gone" }).a === null);
check("read: the old #faq- link opens its answer", read({ hash: `#${answers[3].id}` }).a === answers[3].id);
check("read: ?a= wins over the old link", read({ a: answers[1].id, hash: `#${answers[3].id}` }).a === answers[1].id);
check("read: a bad ?a= still lets the old link open", read({ a: "x", hash: `#${answers[3].id}` }).a === answers[3].id);
check("read: a hash that is no answer's id opens nothing", read({ hash: "#faq-%E0%A4%A" }).a === null && read({ hash: "#top" }).a === null);
check("read: the search kept as typed (spaces too)", read({ q: "dark " }).q === "dark ");
check("read: the search cut to 100 characters", read({ q: "x".repeat(150) }).q.length === S.MAX_QUERY && S.MAX_QUERY === 100);
check("read: a non-string search is empty", read({ q: null }).q === "");

check("href: plain view is /help", S.helpHref({ q: "", cat: null, a: null }) === "/help");
check("href: spaces only → no q", S.helpHref({ q: "   ", cat: null, a: null }) === "/help");
check("href: q trimmed and encoded", S.helpHref({ q: " dark mode ", cat: null, a: null }) === "/help?q=dark+mode", S.helpHref({ q: " dark mode ", cat: null, a: null }));
check("href: q, cat, a in that order", S.helpHref({ q: "post", cat: "start", a: "faq-start-x" }) === "/help?q=post&cat=start&a=faq-start-x");
check("href: answerHref is that answer alone", S.answerHref("faq-look-x") === "/help?a=faq-look-x");

// words and matching
check("words: lower case, split on spaces", JSON.stringify(S.wordsOf("  Approve  a POST ")) === JSON.stringify(["approve", "a", "post"]), S.wordsOf("  Approve  a POST "));
check("words: punctuation at the ends dropped", JSON.stringify(S.wordsOf("post? “dark”")) === JSON.stringify(["post", "dark"]), S.wordsOf("post? “dark”"));
check("words: an apostrophe inside a word kept", JSON.stringify(S.wordsOf("what's")) === JSON.stringify(["what's"]));
check("words: nothing → none", S.wordsOf("  ").length === 0);
check("match: words in any order", S.matches(answers[1], S.wordsOf("post approve")));
check("match: ** marks don't hide a word", S.matches(answers[1], S.wordsOf("press **approve** on")));
check("match: ` marks don't hide a word", S.matches(answers[3], S.wordsOf("→ appearance → dark")));
check("match: tags are searched (a word only in the tags)", S.matches(answers[0], ["onboarding"]) && !S.matches(answers[0], ["onboard-nowhere"]));
check("match: the question is searched", S.matches(answers[0], ["brand", "new"]));
check("match: every word must appear", !S.matches(answers[1], S.wordsOf("approve video")));
check("match: any ending — “approved posts” finds “approve a post”", S.matches(answers[1], S.wordsOf("approved posts")));
check("match: “approval” finds “Approve”", S.matches(answers[1], ["approval"]));
check("stem: endings off, short words whole", S.stemOf("approval") === "approv" && S.stemOf("approve") === "approv" && S.stemOf("articles") === "articl" && S.stemOf("mode") === "mode" && S.stemOf("news") === "news" && S.stemOf("posting") === "post", [S.stemOf("approval"), S.stemOf("articles"), S.stemOf("posting")]);
check("fit: the phrase counts with its short words in (“approve a post”)", S.fit(answers[1], S.wordsOf("approve a post")) >= 100, S.fit(answers[1], S.wordsOf("approve a post")));
check("match: no words matches all", S.matches(answers[2], []));

// the view
const v0 = S.helpView({ q: "", cat: null, a: null }, topics, answers);
check("view: nothing asked → browsing, no answers listed", v0.browsing && v0.groups.length === 0 && !v0.noMatch && v0.count === 0);
check("view: total is every answer but What's new's notes", v0.total === 4, v0.total);
check("view: topics to browse leave out What's new and empty topics", JSON.stringify(v0.topics.map((t) => t.id)) === JSON.stringify(["start", "look"]), v0.topics.map((t) => t.id));
check("view: each topic says how many answers it holds", v0.topics[0].n === 2 && v0.topics[1].n === 2);
const vq = S.helpView({ q: "dark", cat: null, a: null }, topics, answers);
check("view: a search lists what it found, by topic", !vq.browsing && vq.groups.length === 1 && vq.groups[0].id === "look" && vq.count === 2, vq.groups.map((g) => [g.id, g.answers.length]));
check("view: count line plural", vq.countLine === "2 answers");
const v1 = S.helpView({ q: "approve", cat: null, a: null }, topics, answers);
check("view: count line singular", v1.countLine === "1 answer", v1.countLine);
const vc = S.helpView({ q: "", cat: "start", a: null }, topics, answers);
check("view: a topic picked lists all its answers", !vc.browsing && vc.count === 2 && vc.groups[0].id === "start");
const vcq = S.helpView({ q: "dark", cat: "start", a: null }, topics, answers);
check("view: search within a topic only", vcq.count === 0 && vcq.noMatch);
check("view: no-match line names the search and the topic", vcq.noMatchLine === "No answer mentions “dark” in Getting started.", vcq.noMatchLine);
const vn = S.helpView({ q: " zebra ", cat: null, a: null }, topics, answers);
check("view: no-match line, every topic", vn.noMatch && vn.noMatchLine === "No answer mentions “zebra”.", vn.noMatchLine);
check("view: groups follow the topics' order", S.helpView({ q: "how", cat: null, a: null }, topics, answers).groups.map((g) => g.id).join() === "start,look");
// best fit first
const rank = [
  { id: "a", label: "A", color: "x", entries: [{ q: "Where is the queue?", a: "Dark mode lives in your profile." }] },
  { id: "b", label: "B", color: "x", entries: [
    { q: "Mode of the queue", a: "Not dark at all." },
    { q: "Something else", a: "Nothing." },
    { q: "How do I switch to dark mode?", a: "Profile.", tags: ["theme"] },
  ] },
];
const rankAnswers = S.answersOf(rank);
const rv1 = S.helpView({ q: "dark mode", cat: null, a: null }, rank, rankAnswers);
check("rank: the topic with the best fit comes first", rv1.groups.map((g) => g.id).join() === "b,a", rv1.groups.map((g) => g.id));
check("rank: inside a topic, the question that says it first", rv1.groups[0].answers.map((x) => x.q).join(" | ") === "How do I switch to dark mode? | Mode of the queue", rv1.groups[0].answers.map((x) => x.q));
check("fit: the phrase in the question beats its words", S.fit(rankAnswers[3], ["dark", "mode"]) > S.fit(rankAnswers[1], ["dark", "mode"]) && S.fit(rankAnswers[3], ["dark", "mode"]) >= 100);
check("fit: words only in the answer count for nothing", S.fit(rankAnswers[0], ["dark", "mode"]) === 0);
check("fit: tags count, a little", S.fit(rankAnswers[3], ["theme"]) === 1);
check("fit: one-letter words count for nothing", S.fit(rankAnswers[3], ["a"]) === 0 && S.fit(rankAnswers[3], []) === 0);
check("fit: …except inside the phrase (“a post”)", S.fit(answers[1], S.wordsOf("a post")) > S.fit({ ...answers[1], q: "Post settings" }, S.wordsOf("a post")), [S.fit(answers[1], S.wordsOf("a post")), S.fit({ ...answers[1], q: "Post settings" }, S.wordsOf("a post"))]);
check("fit: ** marks in a question don't break the phrase", S.fit({ ...answers[1], q: "How do I copy **a link**?" }, S.wordsOf("copy a link")) >= 100);
const weigh = [{ id: "w", label: "W", color: "x", entries: [
  { q: "Something else", a: "Nothing.", tags: ["dark", "theme"] },
  { q: "Dark corners", a: "A theme for night." },
] }];
const weighAnswers = S.answersOf(weigh);
check("rank: a word in the question outweighs two in the tags", S.helpView({ q: "dark theme", cat: null, a: null }, weigh, weighAnswers).groups[0].answers[0].q === "Dark corners");
check("rank: equal fits keep the topics' order", S.helpView({ q: "queue", cat: null, a: null }, rank, rankAnswers).groups.map((g) => g.id).join() === "a,b");

const vo = S.helpView({ q: "dark", cat: null, a: answers[0].id }, topics, answers);
check("view: the open answer stays open whatever the list shows", vo.open?.id === answers[0].id && vo.groups.every((g) => g.answers.every((x) => x.id !== answers[0].id)));
check("view: an unknown open answer is none", S.helpView({ q: "", cat: null, a: "nope" }, topics, answers).open === null);
check("view: an empty topic says so", S.helpView({ q: "", cat: "empty", a: null }, topics, answers).noMatchLine === "Nothing yet has no answers yet.");

// Ask Elsie
check("ask: the open answer first", S.askElsieText({ q: "dark", cat: null, a: null }, answers[1]) === "About the help answer “How do I approve a post?”: ");
check("ask: else the search, trimmed", S.askElsieText({ q: "  approve a post ", cat: null, a: null }, null) === "approve a post");
check("ask: else nothing (she just opens)", S.askElsieText({ q: "  ", cat: "start", a: null }, null) === null);

// What's new last
const noted = [
  { id: "look", label: "Appearance", color: "x", entries: [{ q: "Where is the theme?", a: "Profile → Appearance: dark mode or light." }] },
  { id: "whats-new", label: "What's new", color: "x", entries: [{ q: "Dark mode is here (1 Dec)", a: "Profile → Appearance." }] },
];
const notedView = S.helpView({ q: "dark mode", cat: null, a: null }, noted, S.answersOf(noted));
check("notes: a change note fits better, yet comes after every answer", notedView.groups.map((g) => g.id).join() === "look,whats-new" && S.fit(S.answersOf(noted)[1], ["dark", "mode"]) > S.fit(S.answersOf(noted)[0], ["dark", "mode"]), notedView.groups.map((g) => g.id));
check("notes: notesLast puts a note after an answer, and keeps two answers as they were", S.notesLast({ topic: "whats-new" }, { topic: "look" }) > 0 && S.notesLast({ topic: "look" }, { topic: "whats-new" }) < 0 && S.notesLast({ topic: "a" }, { topic: "b" }) === 0);
check("notes: the What's new tab still lists its notes", S.helpView({ q: "", cat: "whats-new", a: null }, noted, S.answersOf(noted)).count === 1);

// An answer that moved topic
const movedTopics = [{ id: "social", label: "Social", color: "x", entries: [
  { q: "How does approval work?", a: "An admin approves.", movedFrom: ["videos"] },
  { q: "Stayed put?", a: "Yes." },
] }];
const movedAnswers = S.answersOf(movedTopics);
const readMoved = (raw: Parameters<typeof S.readHelpParams>[0]) => S.readHelpParams(raw, movedTopics, movedAnswers).a;
check("moved: its id is its new topic's, its old one remembered", movedAnswers[0].id === "faq-social-how-does-approval-work" && movedAnswers[0].formerIds.join() === "faq-videos-how-does-approval-work" && movedAnswers[1].formerIds.length === 0, movedAnswers[0]);
check("moved: ?a= with the old id opens it under its new id", readMoved({ a: "faq-videos-how-does-approval-work" }) === "faq-social-how-does-approval-work");
check("moved: the old #faq- link opens it too", readMoved({ hash: "#faq-videos-how-does-approval-work" }) === "faq-social-how-does-approval-work");
check("moved: an old place it never had opens nothing", readMoved({ a: "faq-reports-how-does-approval-work" }) === null && readMoved({ a: "faq-videos-stayed-put" }) === null);

// ── The real answers ─────────────────────────────────────────────────────────
const real = S.answersOf(HELP_CATEGORIES);
const entries = HELP_CATEGORIES.reduce((n, c) => n + c.entries.length, 0);
check("real: one answer per entry", real.length === entries, [real.length, entries]);
check("real: every id opens one answer", new Set(real.map((x) => x.id)).size === real.length);
check("real: What's new is a topic, and has its own tab", HELP_CATEGORIES.some((c) => c.id === S.WHATS_NEW_TOPIC));
const rv = S.helpView({ q: "", cat: null, a: null }, HELP_CATEGORIES, real);
check("real: What's new isn't among the topics to browse", rv.topics.every((t) => t.id !== S.WHATS_NEW_TOPIC) && rv.topics.length === HELP_CATEGORIES.filter((c) => c.entries.length).length - 1, rv.topics.length);
const dark = S.helpView({ q: "dark mode", cat: null, a: null }, HELP_CATEGORIES, real);
check("real: “dark mode” finds the dark-mode answer", dark.groups.some((g) => g.answers.some((x) => /dark mode/i.test(x.q))));
const appr = S.helpView({ q: "approve a post", cat: null, a: null }, HELP_CATEGORIES, real);
check("real: “approve a post” finds answers (it found none as one phrase)", appr.count > 0, appr.count);
check("real: “approve a post” lists first a question about approving posts", /approv/i.test(appr.groups[0].answers[0].q) && /post/i.test(appr.groups[0].answers[0].q), appr.groups[0].answers[0].q);
check("real: in a search, no change note comes before an answer", appr.groups.findIndex((g) => g.id === S.WHATS_NEW_TOPIC) === -1 || appr.groups.findIndex((g) => g.id === S.WHATS_NEW_TOPIC) === appr.groups.length - 1, appr.groups.map((g) => g.id));
check("real: the two approval answers are under Social, their old links still open them",
  ["faq-videos-how-does-the-social-approval-workflow-work", "faq-reports-can-a-client-approve-a-post-without-an-account"].every((old) => {
    const a = S.readHelpParams({ a: old }, HELP_CATEGORIES, real).a;
    return a !== null && real.find((x) => x.id === a)?.topic === "social";
  }));
check("real: every old id belongs to one answer and is nobody's id now", (() => {
  const former = real.flatMap((x) => x.formerIds);
  const ids = new Set(real.map((x) => x.id));
  return new Set(former).size === former.length && former.every((f) => !ids.has(f));
})());
check("real: an answer's own link opens it", S.readHelpParams({ a: real[10].id }, HELP_CATEGORIES, real).a === real[10].id);

// ── The owner's guide ────────────────────────────────────────────────────────
const P = G.GUIDE_PARTS;
check("guide: nine parts", P.length === 9, P.length);
check("guide: slugs unique and address-safe", new Set(P.map((x) => x.slug)).size === P.length && P.every((x) => /^[a-z-]+$/.test(x.slug)));
check("guide: the routines say how long they take", ["setting-up:60", "daily:5", "weekly:30", "monthly:60"].every((s) => { const [slug, m] = s.split(":"); return P.find((x) => x.slug === slug)?.minutes === Number(m); }));
check("guide: unknown part → the first", G.guidePartIndex("nope") === 0 && G.guidePartIndex(undefined) === 0 && G.guidePartIndex(null) === 0);
check("guide: a part by its slug", G.guidePartIndex("daily") === P.findIndex((x) => x.slug === "daily") && G.guidePartIndex("daily") === 4);
check("guide: the first part is plain /help/guide", G.guideHref(0) === "/help/guide");
check("guide: another part is in the address", G.guideHref(4) === "/help/guide?part=daily");
check("guide: a part past the end is plain /help/guide", G.guideHref(99) === "/help/guide");
check("guide: Part 5 of 9 · about 5 minutes", G.partOfLine(4) === "Part 5 of 9 · about 5 minutes", G.partOfLine(4));
check("guide: about an hour", G.partOfLine(3) === "Part 4 of 9 · about an hour", G.partOfLine(3));
check("guide: no time on a part that isn't a routine", G.partOfLine(0) === "Part 1 of 9");
check("guide: short times", G.shortTime(60) === "1 hr" && G.shortTime(30) === "30 min" && G.shortTime(5) === "5 min" && G.shortTime(90) === "90 min");
check("guide: long times", G.longTime(120) === "about 2 hours" && G.longTime(1) === "about 1 minute" && G.longTime(30) === "about 30 minutes");
const links = G.guideLinks();
check("guide: every step button goes to an app address", links.length >= 25 && links.every((h) => h.startsWith("/") && !h.includes(" ")), links.length);
check("guide: steps with a button or Ask Elsie, folds for the processes and troubleshooting",
  P.find((x) => x.slug === "processes")!.blocks.every((b) => b.kind === "fold") && P.find((x) => x.slug === "when-wrong")!.blocks.every((b) => b.kind === "fold"));
check("guide: Daily ends by asking Elsie what to do next", (() => { const last = P[4].blocks.at(-1); return last?.kind === "step" && last.ask === "What should I do next?"; })());
check("guide: every routine step but the email has a button", P.filter((x) => x.minutes).every((x) => x.blocks.every((b) => b.kind !== "step" || Boolean(b.link) || Boolean(b.ask) || /morning email/.test(b.title))));

// ── The tours Help offers ────────────────────────────────────────────────────
const view = (role: "ADMIN" | "EDITOR" | "VIEWER", studio: boolean, isOperator = false) => ({ role, studio, isOperator, rail: railFor(role, studio).map((n) => `nav${n.href}`) });
const ids = (v: ReturnType<typeof view>) => offeredTours(v).map((t) => t.id).join(",");
check("tours: an admin gets the four tours", ids(view("ADMIN", true)) === "essentials,content,publishing,measure", ids(view("ADMIN", true)));
check("tours: the install tour only for the operator", ids(view("ADMIN", true, true)).endsWith(",admin"));
check("tours: none offered that has nothing this person can see", offeredTours(view("VIEWER", false)).every((t) => TRACKS.some((x) => x.id === t.id)));
check("tours: Take it forgets a tour's steps but never the greeting", tourStepIds("essentials").length > 0 && !tourStepIds("essentials").includes("welcome"));
check("tours: an unknown tour has no steps", tourStepIds("nope").length === 0);
check("rail: a viewer has no Elsie page and no Settings", railFor("VIEWER", true).every((n) => n.href !== "/assistant" && n.href !== "/setup"));
check("rail: Video only while the studio is shown", railFor("ADMIN", false).every((n) => n.href !== "/studio") && railFor("ADMIN", true).some((n) => n.href === "/studio"));

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
