// The Ideas review screen's arithmetic (2026-12-05, the owner's "Ideas review").
//
//   npx tsx scripts/ideas-review-eval.mts        (npm run eval:ideas-review)
//
// Pure functions from src/lib/ideas-review.ts — which idea is shown, which comes next, what the
// address may carry, and which `back` the two draft actions accept. No browser, no database; the
// screen itself is checked in a real browser (see the INVARIANTS section). Exit 1 on any failure.

const {
  REVIEW_PATH, SKIP_MAX, QUEUE_SHOW, reviewKey, isReviewKey, parseSkip, withSkip, withoutSkip,
  nextWaiting, currentKey, queueWindow, refusedDraft, reviewHref, reviewReturn,
} = await import("../src/lib/ideas-review");

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

// A queue of five, newest first: a (newest) … e (oldest).
const A = "article:caaaaaaaaaaaaaaaaaaaaaaaa", B = "video:cbbbbbbbbbbbbbbbbbbbbbbbb", C = "social:ccccccccccccccccccccccccc";
const D = "article:cdddddddddddddddddddddddd", E = "social:ceeeeeeeeeeeeeeeeeeeeeeee";
const keys = [A, B, C, D, E];
const queue = keys.map((key, i) => ({ key, createdAt: 1000 - i * 100 })); // 1000, 900, 800, 700, 600

// ── Keys ─────────────────────────────────────────────────────────────────────
check("a card's key is format:id", reviewKey({ format: "article", row: { id: "cabc" } }) === "article:cabc");
check("the three formats are keys", isReviewKey(A) && isReviewKey(B) && isReviewKey(C));
check("a seeded id with a dash is a key", isReviewKey("video:demo-idea-1"));
check("other formats, bare ids and junk are not", !isReviewKey("blog:cabc") && !isReviewKey("cabc") && !isReviewKey("article:") && !isReviewKey("article:a b") && !isReviewKey("article:a,video:b") && !isReviewKey(null) && !isReviewKey(7));

// ── Not yet, in the address ──────────────────────────────────────────────────
check("nothing → nothing passed over", parseSkip(undefined).length === 0 && parseSkip("").length === 0);
check("junk is dropped, order kept, repeats once", parseSkip(`${B},nope,${A},${B},<script>`).join("|") === `${B}|${A}`);
check("withSkip adds at the end, once", withSkip([A, B], A).join("|") === `${B}|${A}` && withSkip([], C).join("|") === C);
check("withoutSkip takes one out", withoutSkip([A, B, C], B).join("|") === `${A}|${C}`);
const many = Array.from({ length: SKIP_MAX + 7 }, (_, i) => `article:c${String(i).padStart(6, "0")}`);
check("the address remembers the newest SKIP_MAX", parseSkip(many.join(",")).length === SKIP_MAX && parseSkip(many.join(","))[0] === many[7]);
check("withSkip holds the same bound", many.reduce<string[]>((s, k) => withSkip(s, k), []).length === SKIP_MAX);

// ── Where a press moves on to ────────────────────────────────────────────────
check("the next one in the queue", nextWaiting(keys, B, []) === C);
check("passed-over ideas are stepped across", nextWaiting(keys, B, [C, D]) === E);
check("from the last, round to the first still free", nextWaiting(keys, E, [A]) === B);
check("nothing after and everything before passed over → null", nextWaiting(keys, E, [A, B, C, D]) === null);
check("the only idea → null", nextWaiting([A], A, []) === null);
check("the idea itself never counts, even if passed over", nextWaiting(keys, C, [C]) === D);
check("an idea not in the queue → the first free", nextWaiting(keys, "article:cgone", [A]) === B);
check("an empty queue → null", nextWaiting([], A, []) === null);

// ── The idea shown ───────────────────────────────────────────────────────────
check("no address → the newest", currentKey(queue, { skip: [] }) === A);
check("no address → the newest not passed over", currentKey(queue, { skip: [A, B] }) === C);
check("at, when it waits", currentKey(queue, { at: D, skip: [] }) === D);
check("at, even when it was passed over (a click on its row)", currentKey(queue, { at: D, skip: [D] }) === D);
check("did still waiting (failed, or undone) wins over at", currentKey(queue, { at: C, did: B, skip: [] }) === B);
check("did decided → at", currentKey(queue.filter((q) => q.key !== B), { at: C, did: B, skip: [] }) === C);
check("at gone, its place known → the first no newer than it", currentKey(queue.filter((q) => q.key !== C), { at: C, skip: [], goneCreatedAt: 800 }) === D);
check("… stepping across passed-over ones", currentKey(queue.filter((q) => q.key !== C), { at: C, skip: [D], goneCreatedAt: 800 }) === E);
check("… and to the first free when nothing older is left", currentKey(queue.filter((q) => q.key !== E), { at: E, skip: [], goneCreatedAt: 600 }) === A);
check("at gone, place unknown → the first free", currentKey(queue, { at: "article:cgone", skip: [A] }) === B);
check("everything passed over, no at → nothing shown", currentKey(queue, { skip: keys }) === null);
check("an empty queue → nothing shown", currentKey([], { at: A, did: B, skip: [] }) === null);

// ── The list's page ──────────────────────────────────────────────────────────
check("a short queue is one page", JSON.stringify(queueWindow(5, 2)) === JSON.stringify({ start: 0, end: 5 }));
check("the page the current idea is on", JSON.stringify(queueWindow(60, QUEUE_SHOW + 3)) === JSON.stringify({ start: QUEUE_SHOW, end: QUEUE_SHOW * 2 }));
check("the last page stops at the end", JSON.stringify(queueWindow(60, 59)) === JSON.stringify({ start: QUEUE_SHOW * 2, end: 60 }));
check("nothing shown → the first page", JSON.stringify(queueWindow(60, -1)) === JSON.stringify({ start: 0, end: QUEUE_SHOW }));

// ── Addresses ────────────────────────────────────────────────────────────────
check("bare", reviewHref({}) === REVIEW_PATH);
check("the board's filters are kept", reviewHref({ format: "article", topic: "none", q: "launch day" }) === "/ideas/review?format=article&topic=none&q=launch+day");
const made = new URL(reviewHref({ channel: "ch1" }, { at: B, did: A, skip: [C, D] }), "http://x");
check("at, did and skip ride along", made.searchParams.get("channel") === "ch1" && made.searchParams.get("at") === B && made.searchParams.get("did") === A && made.searchParams.get("skip") === `${C},${D}`);
check("a round trip through the address", parseSkip(made.searchParams.get("skip")).join("|") === `${C}|${D}`);
check("null and empty are left out", reviewHref({}, { at: null, did: null, later: null, skip: [] }) === REVIEW_PATH);

// ── The `back` an action may come back to ────────────────────────────────────
check("the screen's own address, with the message", reviewReturn(`/ideas/review?at=${B}&did=${A}`, "ok", "Drafted.") === `/ideas/review?at=${encodeURIComponent(B)}&did=${encodeURIComponent(A)}&ok=Drafted.`);
check("bare path", reviewReturn("/ideas/review", "err", "No such idea.") === "/ideas/review?err=No+such+idea.");
check("an old message is replaced, not kept", reviewReturn("/ideas/review?ok=before&err=old", "err", "new") === "/ideas/review?err=new");
check("the board is not the review", reviewReturn("/ideas", "ok", "x") === null && reviewReturn("/ideas?format=article", "ok", "x") === null);
check("nothing sent → null (the action keeps its own destination)", reviewReturn(null, "ok", "x") === null && reviewReturn("", "ok", "x") === null && reviewReturn(undefined, "ok", "x") === null);
check("another site refused", reviewReturn("https://evil.test/ideas/review", "ok", "x") === null && reviewReturn("//evil.test/ideas/review", "ok", "x") === null);
check("path tricks refused", reviewReturn("/ideas/review/../../admin", "ok", "x") === null && reviewReturn("/ideas/reviewer", "ok", "x") === null && reviewReturn("/ideas/review/x", "ok", "x") === null);
check("a file is not a string", reviewReturn({ name: "f" }, "ok", "x") === null);
check("a refused draft: the board as it was, old messages gone", refusedDraft("/ideas?q=rye&format=social&err=old&flash=x", "No.") === "/ideas?q=rye&format=social&flashErr=No.");
check("a refused draft: the idea's own page", refusedDraft("/ideas/social/abc", "No.") === "/ideas/social/abc?flashErr=No.");
check("⚠ a refused draft: nowhere else", ["https://evil.test/ideas", "//evil.test/ideas", "/ideas/../admin", "/ideas/review", "/ideasx", "", null, 3].every((x) => refusedDraft(x, "No.") === "/ideas?flashErr=No."));
check("a long message is cut", (new URL(reviewReturn("/ideas/review", "err", "x".repeat(900))!, "http://x").searchParams.get("err") ?? "").length === 300);

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
