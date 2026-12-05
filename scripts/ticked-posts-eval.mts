// Remembered ticks on the Social posts lists, and the editor's way back (2026-12-04, the owner's
// "I lose my selected posts when I switch between the tabs").
//
//   npx tsx scripts/ticked-posts-eval.mts        (npm run eval:ticked-posts)
//
// Pure functions and the sessionStorage store (a fake storage), no browser and no database.
// The component that keeps the page's boxes in step (components/RememberTicks.tsx) is checked in a
// real browser — see the INVARIANTS section. Exit 1 on any failure.

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

// A sessionStorage stand-in, installed before the module reads `window`.
const store = new Map<string, string>();
(globalThis as unknown as { window: unknown }).window = {
  sessionStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
};

const { tickKey, parseTicks, serializeTicks, pruneTicks, withTick, tickSummary, saveTicks, loadTicks, MAX_TICKS } = await import("../src/lib/social/ticked-posts");
const { safeListBack, listBackLabel } = await import("../src/lib/social/list-back");

const ids = (s: Set<string>) => [...s].join(",");

// ── Keys: one set per workspace and list ─────────────────────────────────────
check("key names workspace and list", tickKey("ws1", "queue") === "mys:ticks:ws1:queue");
check("lists don't share a key", tickKey("ws1", "queue") !== tickKey("ws1", "drafts"));
check("workspaces don't share a key", tickKey("ws1", "queue") !== tickKey("ws2", "queue"));

// ── Parse / serialize ────────────────────────────────────────────────────────
check("nothing stored → nothing ticked", parseTicks(null).size === 0 && parseTicks("").size === 0);
check("garbage → nothing ticked", parseTicks("{not json").size === 0 && parseTicks('{"a":1}').size === 0);
check("non-strings dropped", ids(parseTicks('["a",1,null,"",{"x":1},"b"]')) === "a,b");
check("absurdly long ids dropped", parseTicks(JSON.stringify(["x".repeat(65), "ok"])).size === 1);
check("round trip", ids(parseTicks(serializeTicks(["a", "b", "a"]))) === "a,b");
check("empty serializes to empty text", serializeTicks([]) === "");
{
  const many = Array.from({ length: MAX_TICKS + 20 }, (_, i) => `p${i}`);
  const kept = parseTicks(serializeTicks(many));
  check("cap keeps the newest", kept.size === MAX_TICKS && kept.has(`p${MAX_TICKS + 19}`) && !kept.has("p0"));
}

// ── withTick ─────────────────────────────────────────────────────────────────
{
  const a = new Set(["a", "b"]);
  check("tick adds", ids(withTick(a, "c", true)) === "a,b,c");
  check("untick removes", ids(withTick(a, "a", false)) === "b");
  check("re-tick moves to the end (oldest dropped first)", ids(withTick(a, "a", true)) === "b,a");
  check("never mutates", ids(a) === "a,b");
}

// ── Prune: a post that left the list leaves its tick ─────────────────────────
{
  const t = new Set(["a", "b", "c"]);
  check("all still in list → same set back", pruneTicks(t, ["a", "b", "c", "d"]) === t);
  check("left the list → dropped", ids(pruneTicks(t, ["a", "c"])) === "a,c");
  check("empty list → nothing", pruneTicks(t, []).size === 0);
}

// ── Summary: the count and the ticks that ride along ─────────────────────────
{
  const t = new Set(["a", "b", "x"]); // x is not in this list (stale, or another list's)
  const s = tickSummary(t, ["a", "b", "c"], ["a", "c"]);
  check("counts only posts in the list", s.count === 2, s);
  check("off-page = ticked, in the list, not on the page", s.offPage.join(",") === "b", s);
  const none = tickSummary(new Set(), ["a"], ["a"]);
  check("nothing ticked", none.count === 0 && none.offPage.length === 0);
}

// ── The store ────────────────────────────────────────────────────────────────
{
  const key = tickKey("ws1", "drafts");
  saveTicks(key, ["p1", "p2"]);
  check("saved and read back", ids(loadTicks(key)) === "p1,p2");
  check("stored as text in sessionStorage", store.get(key) === '["p1","p2"]', store.get(key));
  check("another list unaffected", loadTicks(tickKey("ws1", "queue")).size === 0);
  saveTicks(key, []);
  check("cleared removes the entry", !store.has(key));
}

// ── The way back from the editor ─────────────────────────────────────────────
check("Queue with filters is allowed", safeListBack("/social/queue?q=launch+day&page=2") === "/social/queue?q=launch+day&page=2");
check("Drafts allowed", safeListBack("/social/drafts") === "/social/drafts");
check("a post's page allowed", safeListBack("/social/cm1234567890abcdefghijklm") !== null);
check("another site refused", safeListBack("https://evil.test/social/queue") === null);
check("protocol-relative refused", safeListBack("//evil.test/social/queue") === null);
check("other app pages refused", safeListBack("/admin/api-keys") === null && safeListBack("/social/compose") === null);
check("path tricks refused", safeListBack("/social/queue/../../admin") === null && safeListBack("/social/queue?x=<script>") === null);
check("non-strings refused", safeListBack(null) === null && safeListBack(undefined) === null && safeListBack(42) === null);
check("labels", listBackLabel("/social/queue?page=2") === "Queue" && listBackLabel("/social/drafts") === "Drafts" && listBackLabel("/social/calendar") === "Calendar" && listBackLabel("/social/cm1234567890abcdefghijklm") === "Post");

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
