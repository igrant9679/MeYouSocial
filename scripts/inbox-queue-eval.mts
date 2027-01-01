// The Inbox queue's arithmetic (2026-12-06, the owner's "Build Inbox").
//
//   npx tsx scripts/inbox-queue-eval.mts        (npm run eval:inbox-queue)
//
// Pure functions from src/lib/inbox-queue.ts — the order of the one list, who each item waits on,
// which item is shown, which comes next, what the address may carry, and which `back` the actions
// accept. No browser, no database; the screen itself is checked in a real browser (see the
// INVARIANTS section). Exit 1 on any failure.

const {
  INBOX_PATH, INBOX_GROUPS, GROUP_LABEL, QUESTION_ARTICLES, isInboxKey, isInboxGroup, buildQueue, inKind, behindLists, behindWords, pickQuestionArticles,
  waitingOnYou, inboxNumber, currentKey, nextKey, inboxHref, inboxReturn, snoozeChoices,
} = await import("../src/lib/inbox-queue");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 9, 0, 0));
const id = (s: string) => `c${s.padEnd(23, s)}`;

// ── Keys and kinds ───────────────────────────────────────────────────────────
check("the six prefixes are keys", ["post", "article", "image", "citation", "invite", "story"].every((p) => isInboxKey(`${p}:${id("a")}`)));
check("a seeded id with a dash is a key", isInboxKey("post:demo-post-1"));
check("other prefixes, short ids and junk are not", !isInboxKey("idea:cabcdefgh") && !isInboxKey("post:abc") && !isInboxKey("post:") && !isInboxKey("post:a b c d e f") && !isInboxKey(`post:${id("a")},post:${id("b")}`) && !isInboxKey(null) && !isInboxKey(7));
check("eight kinds, each with a name", INBOX_GROUPS.length === 8 && INBOX_GROUPS.every((g) => isInboxGroup(g) && GROUP_LABEL[g].length > 0));
check("an unknown kind is not one", !isInboxGroup("drafts") && !isInboxGroup("") && !isInboxGroup(undefined));

// ── The queue ────────────────────────────────────────────────────────────────
const post = (n: string, at: Date) => ({ id: id(n), text: `Post ${n}`, submittedBy: null, createdAt: at, scheduledAt: null, providers: ["linkedin"], approval: "pending", media: 0, brand: null });
const article = (n: string, at: Date, failing: string[] = ["One claim has no source"]) => ({ id: id(n), title: `Article ${n}`, status: "draft_review", failing, cantOverride: [] as string[], cantOverrideLine: "", overridden: false, checks: [], openQuestions: 0, unverifiedCitations: 0, updatedAt: at });
const question = (n: string, postId: string, at: Date) => ({ findingId: id(n), postId, postTitle: `Article of ${postId.slice(1, 2)}`, title: `Question ${n}`, detail: null, questions: [{ q: "?", intakeId: "x" }], suggested: [null], looked: null, takeOut: null, createdAt: at });
const claim = (n: string, at: Date) => ({ id: id(n), postId: id("z"), postTitle: "Article z", claim: `Claim ${n}`, unsourceable: true, found: null, takeOut: null, createdAt: at });
const image = (n: string, at: Date) => ({ id: id(n), postId: id("z"), postTitle: "Article z", role: "featured", url: "/x.png", altText: null, rejections: 2, createdAt: at });
const invite = (n: string, at: Date) => ({ id: id(n), email: `${n}@example.com`, role: "EDITOR", token: "t", expiresAt: day(30), createdAt: at });

const lists = {
  socialPosts: [post("p", day(5)), post("q", day(1))],
  articles: [article("a", day(3)), article("b", day(6), [])],
  // Two questions on the held article a; two on article m, which is not held (asked on the 4th and the 2nd).
  questions: [question("f", id("a"), day(2)), question("g", id("m"), day(4)), question("h", id("m"), day(2)), question("i", id("a"), day(7))],
  images: [image("j", day(8))],
  citations: [claim("k", day(4))],
  invitations: [invite("n", day(9))],
  stories: [] as Parameters<typeof buildQueue>[0]["stories"],
  website: [] as Parameters<typeof buildQueue>[0]["website"],
  autonomous: false,
};
const admin = { admin: true, editor: true };
const editor = { admin: false, editor: true };
const viewer = { admin: false, editor: false };
const order = (q: { key: string }[]) => q.map((i) => i.key.replace(/^(\w+):c(.).*$/, "$1:$2")).join(" ");

const qa = buildQueue(lists, admin);
check("an admin's queue is oldest first, every kind in one list", order(qa) === "post:q article:m article:a citation:k post:p article:b image:j invite:n", order(qa));
check("everything waits on the admin", qa.every((i) => i.lane === "you"));
check("one item per article: seven things, eight items less the folded questions", qa.length === 8);
const heldA = qa.find((i) => i.key === `article:${id("a")}`);
check("a held article carries its own questions", heldA?.kind === "article" && heldA.findings.length === 2 && heldA.findings.every((f) => f.postId === id("a")));
const looseM = qa.find((i) => i.key === `article:${id("m")}`);
check("questions of an article that isn't held are one item", looseM?.kind === "questions" && looseM.findings.length === 2 && looseM.group === "questions");
check("…dated by the oldest of them", looseM?.since === day(2).getTime());
check("a held article is dated by its last change, not its questions", heldA?.since === day(3).getTime());
check("⚠ Questions finds those on a held article too, and only articles that have some", qa.filter((i) => inKind(i, "questions")).every((i) => "findings" in i && i.findings.length > 0)
  && qa.some((i) => i.kind === "article" && i.findings.length > 0 && inKind(i, "questions")) && qa.filter((i) => i.kind === "article" && !i.findings.length).every((i) => !inKind(i, "questions")));
check("the kinds the chips count", ["posts", "questions", "claims", "images", "articles", "invitations"].map((g) => qa.filter((i) => i.group === g).length).join(",") === "2,1,1,1,2,1");

const qe = buildQueue({ ...lists, invitations: [] }, editor);
check("an editor's own work comes first, posts after it", order(qe) === "article:m article:a citation:k article:b image:j post:q post:p", order(qe));
check("…and the posts wait on someone else", qe.filter((i) => i.lane === "others").every((i) => i.kind === "post") && qe.filter((i) => i.lane === "others").length === 2);
check("an invitation is an admin's to settle, never an editor's", buildQueue(lists, editor).find((i) => i.kind === "invite")?.lane === "others");

const qv = buildQueue({ ...lists, invitations: [] }, viewer);
check("nothing waits on a viewer", qv.length === 7 && qv.every((i) => i.lane === "others"));
check("…and their list is plain oldest first", order(qv) === "post:q article:m article:a citation:k post:p article:b image:j", order(qv));

const auto = buildQueue({ ...lists, autonomous: true }, admin);
check("full autonomy: a passing article with nothing to answer is the engine's, and last", auto[auto.length - 1].key === `article:${id("b")}` && auto[auto.length - 1].lane === "engine");
check("…a failing one still waits on a person", auto.find((i) => i.key === `article:${id("a")}`)?.lane === "you");
check("…with or without a question on it", buildQueue({ ...lists, autonomous: true, questions: [] }, admin).find((i) => i.key === `article:${id("a")}`)?.lane === "you");
const autoQ = buildQueue({ ...lists, autonomous: true, questions: [question("f", id("b"), day(2))] }, admin);
check("…and so does a passing one with a question to answer", autoQ.find((i) => i.key === `article:${id("b")}`)?.lane === "you");
check("full autonomy off: a passing article waits on a person", qa.find((i) => i.key === `article:${id("b")}`)?.lane === "you");
check("the engine's lane holds for a viewer too", buildQueue({ ...lists, autonomous: true }, viewer).find((i) => i.key === `article:${id("b")}`)?.lane === "engine");

const same = buildQueue({ ...lists, socialPosts: [post("y", day(1)), post("x", day(1))], articles: [], questions: [], images: [], citations: [], invitations: [] }, admin);
check("the same moment falls back to the key, so the order never flips between two reads", order(same) === "post:x post:y");
check("an empty Inbox is an empty queue", buildQueue({ socialPosts: [], articles: [], questions: [], images: [], citations: [], invitations: [], stories: [], website: [], autonomous: false }, admin).length === 0);
const withStory = { ...lists, stories: [{ id: id("s"), name: "Dana", about: null, words: "It went well.", createdAt: day(4) }] };
check("a customer's story is an admin's to read, in its place by date", buildQueue(withStory, admin).find((i) => i.key === `story:${id("s")}`)?.lane === "you" && buildQueue(withStory, editor).find((i) => i.kind === "story")?.lane === "others" && buildQueue(withStory, admin).length === 9);

// ── Finished articles for a person to put on the website (2026-12-31) ─────────
const site = (n: string, at: Date) => ({ id: id(n), title: `Finished ${n}`, noSite: true, replaces: null, handoff: null, seen: null, scheduledAt: null, updatedAt: at });
const withSite = { ...lists, website: [site("m", day(1)), site("w", day(2))] };
const qw = buildQueue(withSite, admin);
const wm = qw.find((i) => i.key === `article:${id("m")}`);
check("a finished article is one item, and its questions ride with it", wm?.kind === "website" && wm.findings.length === 2 && qw.filter((i) => i.key === wm.key).length === 1 && qw.length === 9);
check("…an admin's to put up; an editor's only while there is a question to answer", wm?.lane === "you" && buildQueue(withSite, editor).filter((i) => i.kind === "website").map((i) => i.lane).sort().join() === "others,you");
check("…and never a viewer's", buildQueue(withSite, viewer).every((i) => i.lane === "others"));

// ── The page's one number ────────────────────────────────────────────────────
// `questions` is every open question; `questionArticles` the articles that carry them and are not held (m, here).
const counted = (c: Record<string, number> = {}) => ({ ...lists, counts: { socialPosts: 2, articles: 2, questions: 4, questionArticles: 1, images: 1, citations: 1, invitations: 1, stories: 0, website: 0, ...c } });
check("lists that hold everything leave nothing behind", behindLists(counted()).length === 0);
const more = behindLists(counted({ socialPosts: 9, questionArticles: 3, invitations: 3 }));
check("what the lists left out, by kind", JSON.stringify(more) === '[["posts",7],["questions",2],["invitations",2]]', more);
check("behind is counted in articles: the number of open questions never moves it", behindLists(counted({ questions: 40 })).length === 0);
const heldOnly = { ...counted({ questionArticles: 2 }), questions: [question("f", id("a"), day(2)), question("i", id("a"), day(7))] };
check("a held article's questions are its own item, so they take nothing off what is behind", JSON.stringify(behindLists(heldOnly)) === '[["questions",2]]', behindLists(heldOnly));
check("two questions of one article are one article listed", JSON.stringify(behindLists(counted({ questionArticles: 2 }))) === '[["questions",1]]');
check("the foot names one more of each kind", behindWords("posts", 1) === "1 more post" && behindWords("posts", 7) === "7 more posts" && behindWords("invitations", 2) === "2 more invitations");
check("…and an item of the questions kind is an article", behindWords("questions", 1) === "1 more article with questions" && behindWords("questions", 2) === "2 more articles with questions");

check("a finished article's questions aren't behind the list", behindLists({ ...withSite, counts: { ...counted().counts, questionArticles: 0, website: 2 } }).length === 0);

// ── Which articles' questions are loaded ─────────────────────────────────────
const asked = [
  { postId: id("a"), oldest: day(9).getTime() }, // held, and asked last
  { postId: id("m"), oldest: day(4).getTime() },
  { postId: id("o"), oldest: day(6).getTime() },
  { postId: id("p"), oldest: day(2).getTime() },
  { postId: id("n"), oldest: day(2).getTime() }, // the same moment as p
];
const heldSet = new Set([id("a"), id("b")]);
const cut = pickQuestionArticles(asked, heldSet, 2);
check("a held article always brings its questions; of the rest, the ones asked longest ago", cut.load.join(" ") === [id("a"), id("n"), id("p")].join(" "), cut.load);
check("…and the count is every article that is not held, cut or not", cut.loose === 4);
check("the order asked in does not change the pick", pickQuestionArticles([...asked].reverse(), heldSet, 2).load.join(" ") === cut.load.join(" "));
check("a cut of none still loads the held article's", pickQuestionArticles(asked, heldSet, 0).load.join(" ") === id("a") && pickQuestionArticles(asked, heldSet, 0).loose === 4);
check("a cut wider than the list loads them all", pickQuestionArticles(asked, heldSet, 9).load.length === 5);
const many = Array.from({ length: 15 }, (_, k) => ({ postId: id(String.fromCharCode(97 + k)), oldest: day(k + 1).getTime() }));
const wide = pickQuestionArticles(many, new Set<string>());
check("the list holds twelve articles' questions unless told otherwise", QUESTION_ARTICLES === 12 && wide.load.length === 12 && wide.loose === 15 && wide.load[0] === id("a") && wide.load[11] === id("l"));
check("nothing asked is nothing loaded", pickQuestionArticles([], heldSet).load.length === 0 && pickQuestionArticles([], heldSet).loose === 0);
check("one article with two questions is one item", waitingOnYou(qa, [], admin) === 8);
check("an admin: the whole queue and everything behind it", waitingOnYou(qa, more, admin) === 8 + 11);
check("an editor: their own stretch, and only their kinds behind it", waitingOnYou(qe, more, editor) === 5 + 2);
check("a viewer: nothing waits on them", waitingOnYou(qv, more, viewer) === 0);
check("the engine's article is not counted", waitingOnYou(auto, [], admin) === 7);

// ── The same number elsewhere: the workspace menu and the operator console (2026-12-14) ──
const whole = { ...counted({ socialPosts: lists.socialPosts.length + 7 }), autonomous: false } as never;
for (const [name, who] of [["an admin", admin], ["an editor", editor], ["a viewer", viewer]] as const)
  check(`the menu's number is the page's, for ${name}`, inboxNumber(whole, who) === waitingOnYou(buildQueue(whole, who), behindLists(whole), who), inboxNumber(whole, who));
check("…and the roles do differ, so the three above mean something", inboxNumber(whole, admin) > inboxNumber(whole, editor) && inboxNumber(whole, viewer) === 0);
check("…and it counts what the list left out", inboxNumber(whole, admin) - inboxNumber({ ...(whole as object), ...counted({ socialPosts: lists.socialPosts.length }) } as never, admin) === 7);
// The menu once added up the stage strip's red badges and said 31 where the Inbox said 4: neither place may read them again.
const { readFileSync } = await import("node:fs");
for (const f of ["src/lib/workspace-badges.ts", "src/lib/operator-console.ts"]) {
  const src = readFileSync(f, "utf8");
  check(`${f} counts with the Inbox's own number`, /inboxNumber\(/.test(src) && !/stripCounts/.test(src));
}

check("the red number beside the menu counts what needs the person, never unread notices too", !/unread/.test(readFileSync("src/components/WorkspaceSwitcher.tsx", "utf8").match(/const elsewhere =.*/)![0]));

// ── Which item is shown ──────────────────────────────────────────────────────
const [A, B, C, D] = [`post:${id("a")}`, `article:${id("b")}`, `citation:${id("c")}`, `image:${id("d")}`];
const keys = [A, B, C, D];
check("nothing asked for → the first, the oldest", currentKey(keys, {}) === A);
check("`at` is shown when it waits", currentKey(keys, { at: C }) === C);
check("`at` gone → the first", currentKey(keys, { at: `post:${id("z")}` }) === A);
check("`did` gone → `at`: the press worked and moved on", currentKey(keys, { at: C, did: `post:${id("z")}` }) === C);
check("`did` still waiting wins: a press that failed stays on its item", currentKey(keys, { at: C, did: B }) === B);
check("an empty list shows nothing", currentKey([], { at: A, did: B }) === null);

// ── Where a press moves on to ────────────────────────────────────────────────
check("the next one down", nextKey(keys, B) === C);
check("from the last, back to the first — the oldest still waiting", nextKey(keys, D) === A);
check("the only one → nothing", nextKey([A], A) === null);
check("a key that isn't in the list → the first", nextKey(keys, `post:${id("z")}`) === A);
check("never itself", nextKey([A, A], A) === null);

// ── The address ──────────────────────────────────────────────────────────────
check("the queue is the bare path", inboxHref() === INBOX_PATH && inboxHref({ view: "queue", only: null, at: null, did: null }) === "/inbox");
check("the second tab", inboxHref({ view: "status" }) === "/inbox?view=status");
check("one kind", inboxHref({ only: "claims" }) === "/inbox?only=claims");
check("an item, in its kind, after a press", inboxHref({ only: "posts", at: A, did: B }) === `/inbox?only=posts&at=${encodeURIComponent(A)}&did=${encodeURIComponent(B)}`);

// ── `back`: the Inbox's own address or nothing ───────────────────────────────
check("the bare path comes back", inboxReturn("/inbox") === "/inbox");
check("its own address, kept as it is", inboxReturn(`/inbox?only=posts&at=${A}`) === `/inbox?only=posts&at=${encodeURIComponent(A)}`);
check("a sentence rides `flash`", inboxReturn(`/inbox?at=${A}`, "ok", "Image approved.") === `/inbox?at=${encodeURIComponent(A)}&flash=Image+approved.`);
check("a refusal rides `flashErr`", inboxReturn("/inbox", "err", "No.") === "/inbox?flashErr=No.");
check("an old sentence is replaced, not kept", inboxReturn("/inbox?flash=old&flashErr=older", "ok", "new") === "/inbox?flash=new");
check("…and dropped when there is no new one", inboxReturn("/inbox?flash=old&at=x") === "/inbox?at=x");
check("a long sentence is cut to 300", new URL(`http://x${inboxReturn("/inbox", "ok", "a".repeat(400))}`).searchParams.get("flash")?.length === 300);
for (const bad of [
  "", "/", "/inboxes", "/inbox/", "/inbox/../admin", "/inbox#x", "/social/approvals", "//evil.example/inbox", "https://evil.example/inbox",
  "http://inbox.local/inbox", "/inbox\\..\\admin", " /inbox", "/Inbox", "inbox", "/ideas/review?at=x",
]) {
  check(`refused: ${JSON.stringify(bad)}`, inboxReturn(bad) === null, inboxReturn(bad));
}
check("refused: not a string", inboxReturn(null) === null && inboxReturn(undefined) === null && inboxReturn(7) === null && inboxReturn(["/inbox"]) === null);
check("a query can't change the path", inboxReturn("/inbox?next=https://evil.example") === "/inbox?next=https%3A%2F%2Fevil.example");

// ── Not now ──────────────────────────────────────────────────────────────────
const now = Date.UTC(2026, 11, 6, 5, 0, 0);
const choices = snoozeChoices(now);
check("three lengths, the values the action takes", choices.map((c) => c.value).join(",") === "1d,3d,1w");
check("…each back the day it says", choices.map((c) => (c.back.getTime() - now) / 86_400_000).join(",") === "1,3,7");

// ── A post's Approve asks first (lib/inbox-keys.ts; the owner's "Yes, add it") ──────────────────
const { ASK_MS, ASK_MIN_MS, secondPress } = await import("../src/lib/inbox-keys");
const P = `post:${id("p")}`;
const Q = `post:${id("q")}`;
const t0 = 1_000_000;
const first = secondPress(null, P, t0);
check("the first press only asks", first.press === false && first.asked?.item === P && first.asked?.at === t0, first);
check("a second press a second later answers, and the question is over", (() => { const s = secondPress(first.asked, P, t0 + 1000); return s.press && s.asked === null; })());
const soon = secondPress(first.asked, P, t0 + 100);
check("a second press too soon is not an answer, and the same question stays open", soon.press === false && soon.asked === first.asked, soon);
check("…so a third press after the gap answers it", secondPress(soon.asked, P, t0 + ASK_MIN_MS + 50).press === true);
check("the gap is the least: exactly ASK_MIN_MS answers, a moment less does not", secondPress(first.asked, P, t0 + ASK_MIN_MS).press === true && secondPress(first.asked, P, t0 + ASK_MIN_MS - 1).press === false);
check("the wait is the most: exactly ASK_MS answers", secondPress(first.asked, P, t0 + ASK_MS).press === true);
const late = secondPress(first.asked, P, t0 + ASK_MS + 1);
check("…a moment later only asks again, from then", late.press === false && late.asked?.item === P && late.asked?.at === t0 + ASK_MS + 1, late);
const other = secondPress(first.asked, Q, t0 + 1000);
check("a press on another item asks about that one", other.press === false && other.asked?.item === Q && other.asked?.at === t0 + 1000, other);
const back = secondPress(first.asked, P, t0 - 5000);
check("a clock that went back asks anew, never answers", back.press === false && back.asked?.at === t0 - 5000, back);
check("an item with no key of its own still asks first", secondPress(null, "", t0).press === false && secondPress({ item: "", at: t0 }, "", t0 + 1000).press === true);
check("the gap is shorter than the wait, and both are sane", ASK_MIN_MS > 0 && ASK_MIN_MS < 1000 && ASK_MS >= 3000 && ASK_MS <= 10_000 && ASK_MIN_MS < ASK_MS);

console.log(`${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
