// The Inbox's first-day list (2026-12-30): which workspaces see it, what ticks each step, and what ends it.
//
//   npx tsx scripts/first-day-eval.mts        (npm run eval:first-day)
//
// Pure functions from src/lib/first-day.ts, and that every step's page exists and an admin can open it. Exit 1 on any failure.

const { firstDay, firstDaySteps, SAID_BY_LIST } = await import("../src/lib/first-day");
const { canFollow } = await import("../src/lib/role-links");
const { existsSync } = await import("node:fs");
type Facts = Parameters<typeof firstDaySteps>[0];

let failed = 0, passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}

const fresh: Facts = { signupSource: "website", described: false, accounts: 0, slots: 0, posts: 0, website: false, ownKey: false, onTrial: true };
const allDone: Facts = { ...fresh, described: true, accounts: 1, slots: 5, posts: 1, website: true, ownKey: true };
const me = { admin: true, hidden: false };
const ids = (f: Facts) => firstDaySteps(f).map((s) => s.id).join(" ");
const step = (f: Facts, id: string) => firstDaySteps(f).find((s) => s.id === id)!;

// ── Who sees it ──
check("a new membership sees it", firstDay(fresh, me)?.total === 6 && firstDay(fresh, me)?.done === 0);
check("a Publisher trial sees it without the key step", ids({ ...fresh, signupSource: "app" }) === "company account times post website");
check("a workspace the operator made never does", firstDay({ ...fresh, signupSource: null }, me) === null);
check("an editor or a viewer never does", firstDay(fresh, { admin: false, hidden: false }) === null);
check("hidden is this person's choice, and it is still there to bring back", firstDay(fresh, { admin: true, hidden: true })?.hidden === true);

// ── What ticks a step ──
const facts: [string, Partial<Facts>][] = [
  ["company", { described: true }], ["account", { accounts: 1 }], ["times", { slots: 1 }], ["post", { posts: 1 }], ["website", { website: true }], ["key", { ownKey: true }],
];
for (const [id, change] of facts) {
  const after = firstDaySteps({ ...fresh, ...change });
  check(`${id} ticks on its own fact, and only that step does`, after.filter((s) => s.done).map((s) => s.id).join() === id, after.filter((s) => s.done));
}
check("the next step is the first one still to do", firstDay(fresh, me)?.next.id === "company" && firstDay({ ...fresh, described: true }, me)?.next.id === "account");

// ── What ends it ──
check("it goes when everything is done", firstDay(allDone, me) === null);
check("a missing website doesn't keep it", firstDay({ ...allDone, website: false }, me) === null);
for (const [id, change] of facts.filter(([i]) => i !== "website")) {
  const undone = Object.fromEntries(Object.keys(change).map((k) => [k, fresh[k as keyof Facts]]));
  check(`a missing ${id} keeps it, and is the next step`, firstDay({ ...allDone, ...undone }, me)?.next.id === id);
}
check("only the website is optional", firstDaySteps(fresh).filter((s) => s.optional).map((s) => s.id).join() === "website");

// ── What the key step says ──
check("on the trial: before the first payment", step(fresh, "key").why.includes("From your first payment"));
check("once paid: nothing new is written without one", step({ ...fresh, onTrial: false }, "key").why.includes("nothing new is written"));

check("⚠ a key that can't write doesn't tick the step, and says why", !step({ ...fresh, ownKey: true, keyTrouble: "No credit." }, "key").done && step({ ...fresh, ownKey: true, keyTrouble: "No credit." }, "key").why.includes("No credit."));
check("a key that works ticks it", step({ ...fresh, ownKey: true, keyTrouble: null }, "key").done);

// ── The Inbox's own conditions it speaks for are still named that ──
{
  const { readFileSync } = await import("node:fs");
  const src = ["../src/lib/home.ts", "../src/lib/social/overview.ts"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  for (const k of SAID_BY_LIST) check(`the condition "${k}" exists`, src.includes(`kind: "${k}"`));
}

// ── Every page is there ──
for (const s of firstDaySteps(fresh)) {
  const path = s.href.split("#")[0];
  check(`${s.id}: ${path} exists and an admin can open it`, existsSync(new URL(`../src/app/(app)${path}/page.tsx`, import.meta.url)) && canFollow(s.href, "ADMIN"));
}

console.log(failed ? `${failed} failed, ${passed} passed` : `first-day: ${passed} checks passed`);
process.exit(failed ? 1 : 0);
