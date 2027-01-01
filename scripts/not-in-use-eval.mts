// Not in use yet (2027-01-01): which helpers are listed, what ends each, who sees it, and that every way in is there.
//
//   npx tsx scripts/not-in-use-eval.mts        (npm run eval:not-in-use)
//
// Pure functions from src/lib/not-in-use.ts. Exit 1 on any failure.

const { unusedHere, unusedFor, unusedKey, UNUSED_KEY, NOT_IN_USE_AT } = await import("../src/lib/not-in-use");
const { canFollow } = await import("../src/lib/role-links");
/** lib/elsie/suggestions.ts DISMISS_KEY, which opens the database. */
const DISMISS_KEY = /^(home|rec):/;
const { existsSync, readFileSync } = await import("node:fs");
type Facts = Parameters<typeof unusedHere>[0];

let failed = 0, passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}

const none: Facts = {
  checked: true, ai: true, linkNetworks: 2,
  devices: 0, site: "acme.example", facts: 0, stories: false, rules: 0, engineWrites: true, sent: 9, noLink: 8, leads: false, longNetworks: ["LinkedIn", "Facebook"],
  longer: false, named: 8, looksOurs: [], shared: false, teamLink: false, ideas: 33, sorted: false, sitePosts: false, assistants: ["Gemini", "Claude"], asked: false, best: 7, evergreen: false, mail: true, reports: 0,
};
const ids = (f: Facts) => unusedHere(f).map((r) => r.id).join(" ");
const row = (f: Facts, id: string) => unusedHere(f).find((r) => r.id === id);
const ALL = "facts stories rules leads about alerts sort website answers team longer evergreen reports";
check("everything unused: all thirteen, what the writing rests on first", ids(none) === ALL, ids(none));

// ── Each goes by its own fact, and only that one ──
const ends: [string, Partial<Facts>][] = [
  ["facts", { facts: 1 }], ["stories", { stories: true }], ["rules", { rules: 1 }], ["leads", { leads: true }], ["about", { shared: true }], ["alerts", { devices: 1 }], ["sort", { sorted: true }], ["website", { sitePosts: true }], ["answers", { asked: true }],
  ["team", { teamLink: true }], ["longer", { longer: true }], ["evergreen", { evergreen: true }], ["reports", { reports: 1 }],
  // What it would work on isn't there: nothing to gain yet.
  ["about", { named: 5 }], ["leads", { noLink: 0 }], ["leads", { linkNetworks: 0 }], ["sort", { ideas: 7 }], ["answers", { assistants: [] }], ["longer", { longNetworks: [] }], ["evergreen", { best: 1 }], ["reports", { mail: false }],
];
for (const [id, change] of ends) check(`${id} goes with ${JSON.stringify(change)}, alone`, ids({ ...none, ...change }) === ALL.split(" ").filter((x) => x !== id).join(" "), ids({ ...none, ...change }));
check("no website known: nothing that needs one", ids({ ...none, site: null }) === ALL.replace("leads ", "").replace("website ", ""));
check("two posts in a month: nothing to pass on, and no feed to balance", ids({ ...none, sent: 2, named: 2 }) === ALL.replace("about ", "").replace("team ", ""));
check("an engine that writes no posts needs no pages and no longer texts", ids({ ...none, engineWrites: false }) === "facts stories rules alerts sort website answers team evergreen reports");
check("⚠ a membership without a key of its own: nothing that asks an AI", ids({ ...none, ai: false, assistants: [] }) === "facts stories rules leads about alerts team evergreen reports");
check("with the check switched off, rules aren't said to hold anything", !/waits for you/.test(row({ ...none, checked: false }, "rules")!.why) && /nothing/i.test(row({ ...none, checked: false }, "rules")!.cost) && /waits for you/.test(row(none, "rules")!.why));
check("all in use: nothing", unusedHere(Object.assign({}, none, ...ends.slice(0, 13).map(([, c]) => c))).length === 0);

// ── It says what was counted ──
check("the posts without a link are counted", row(none, "leads")!.why.startsWith("8 of the engine's posts in the last 30 days"));
check("it doesn't promise a link where none can be", row(none, "leads")!.why.includes("except on Instagram") && /X charges/.test(row(none, "leads")!.cost));
check("posts about the company are counted, with the names that look like its own", row(none, "about")!.why.startsWith("8 of the 9 posts of the last 30 days name your company or a product.") && row({ ...none, named: 9, looksOurs: ["Loafly"] }, "about")!.why.startsWith("All 9 posts of the last 30 days name your company or Loafly."));
check("one of them reads as one", row({ ...none, noLink: 1 }, "leads")!.why.startsWith("One of the engine's posts"));
check("the site is named where it is known", row(none, "facts")!.why.includes("acme.example") && !row({ ...none, site: null }, "facts")!.why.includes("null"));
check("the ideas are counted", row(none, "sort")!.title === "Sort 33 waiting ideas in one look");
check("only the assistants with a key are named", row(none, "answers")!.why.includes("Gemini or Claude") && row({ ...none, assistants: ["OpenAI"] }, "answers")!.why.includes("Ask OpenAI what"));
check("only the networks that are connected are named", row(none, "longer")!.title.includes("LinkedIn and Facebook") && row({ ...none, longNetworks: ["Instagram"] }, "longer")!.title.endsWith("for Instagram"));
check("every row says what it costs", unusedHere(none).every((r) => /cost|credit|AI call/i.test(r.cost)));
check("every row is short enough to read", unusedHere(none).every((r) => r.title.length <= 60 && `${r.why} ${r.cost}`.length <= 300), unusedHere(none).filter((r) => `${r.why} ${r.cost}`.length > 300).map((r) => r.id));

// ── Who sees what ──
const seen = (role: "ADMIN" | "EDITOR" | "VIEWER", away: string[] = []) => unusedFor(none, role, new Set(away.map(unusedKey)));
check("an admin sees all", seen("ADMIN").rows.length === 13);
check("an editor sees what an editor can do", seen("EDITOR").rows.map((r) => r.id).join(" ") === "alerts sort website answers evergreen", seen("EDITOR").rows.map((r) => r.id));
check("a viewer sees only their own alerts", seen("VIEWER").rows.map((r) => r.id).join(" ") === "alerts");
check("put away is left out and counted", seen("ADMIN", ["leads", "sort"]).rows.length === 11 && seen("ADMIN", ["leads", "sort"]).hidden === 2);
check("one put away and in use since is no longer counted", unusedFor({ ...none, leads: true }, "ADMIN", new Set([unusedKey("leads")])).hidden === 0);
check("an editor's count leaves out what isn't theirs", seen("EDITOR", ["leads"]).hidden === 0);

// ── Keys and addresses ──
for (const r of unusedHere(none)) {
  check(`${r.id}: its key is one the action takes, and not one of Elsie's suggestions`, UNUSED_KEY.test(unusedKey(r.id)) && !DISMISS_KEY.test(unusedKey(r.id)));
  const [path, hash] = r.href.split("#");
  const page = new URL(`../src/app/(app)${path.split("?")[0]}/page.tsx`, import.meta.url);
  check(`${r.id}: ${path} exists and a ${r.who} can open it`, existsSync(page) && canFollow(r.href, r.who));
  const src = hash ? ["BrandEditor.tsx", "DeviceAlerts.tsx", "EnginePostsForm.tsx"].map((f) => readFileSync(new URL(`../src/components/${f}`, import.meta.url), "utf8")).join("") + readFileSync(page, "utf8") + readFileSync(new URL("../src/lib/brand-summary.ts", import.meta.url), "utf8") : "";
  if (hash) check(`${r.id}: #${hash} is on it`, src.includes(`id="${hash}"`) || src.includes(`anchor: "${hash}"`));
}
check("a made-up key is refused", !UNUSED_KEY.test("start:first-day") && !UNUSED_KEY.test(unusedKey("x'--")) && !UNUSED_KEY.test(unusedKey("")));
check("the whole list stands on How things are", NOT_IN_USE_AT === "/inbox?view=status#not-in-use" && readFileSync(new URL("../src/app/(app)/inbox/page.tsx", import.meta.url), "utf8").includes('id="not-in-use"'));
{
  const { readToneState } = await import("../src/lib/tone-view");
  const { TYPES } = await import("../src/lib/social/post-list-view");
  check("the rules' link opens the Brand kit, and the best posts' link the Top performers", readToneState({ show: row(none, "rules")!.href.split("show=")[1] }).show === "kit" && TYPES.sent.some((t) => `/social/sent?type=${t.value}` === row(none, "evergreen")!.href));
}

console.log(failed ? `${failed} failed, ${passed} passed` : `not-in-use: ${passed} checks passed`);
process.exit(failed ? 1 : 0);
