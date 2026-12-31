/** Scripts and video ideas read for made-up statements, against a THROWAWAY database: `DATABASE_URL=… npm run eval:script-claims-db`. The AI is a stand-in: nothing leaves this machine. */
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.error("Refusing: point DATABASE_URL at a local throwaway database."); process.exit(1); }
process.env.AUTH_SECRET ||= "eval-only-secret";
process.env.JOB_BACKEND = "memory";

let reply = "", asked = "", calls = 0, during: (() => Promise<unknown>) | null = null;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  asked = input instanceof Request ? await input.clone().text().catch(() => "") : typeof init?.body === "string" ? init.body : "";
  if (!u.startsWith("https://api.anthropic.com/")) return new Response("not in this test", { status: 503 });
  calls++;
  await during?.();
  if (reply === "down") return Response.json({ type: "error", error: { type: "billing_error", message: "Your credit balance is too low." } }, { status: 402 });
  return Response.json({ id: "m", type: "message", role: "assistant", model: "x", stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: reply }] });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting, invalidateSettingsCache } = await import("../src/lib/settings");
const { backedScript, callFine, reword, scriptSays } = await import("../src/lib/script-claims-run");
const { remixTitles } = await import("../src/lib/title-remix");
const { cutShortCore } = await import("../src/lib/shorts");
const { jobs } = await import("../src/lib/jobs");
(await import("../src/lib/jobs/onboarding")).registerOnboardingJobs();

let bad = 0, n = 0;
const check = (what: string, ok: boolean, saw?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, saw ?? ""); } };
const ws = await db.workspace.create({ data: { name: `Script claims ${Date.now()}`, defaultModel: "claude-sonnet" } });
const other = await db.workspace.create({ data: { name: "Other" } });
const user = await db.user.create({ data: { email: `script-claims-${Date.now()}@example.com`, name: "Ed" } });
try {
  await setWorkspaceSetting(ws.id, "api_key:anthropic", "sk-ant-test-0000000000000000000000000000");
  await setWorkspaceSetting(ws.id, "ideas:listen", "off");
  invalidateSettingsCache();
  await db.brandFact.create({ data: { workspaceId: ws.id, kind: "differentiator", title: "45,000 members use our software" } });
  const channel = await db.channel.create({ data: { workspaceId: ws.id, name: "Acme", nicheDescription: "Grants for schools. We track 1,200 programs.", differentiation: "Plain talk" } as never });
  const BODY = "## Hook\n\nYour program pays out $74 million a year. Who checks it?\n\nWe serve 45,000 members. We track 1,200 programs. A renewal takes 6,500 forms. About 30% of awards go unclaimed.";
  const make = (o: object = {}) => db.script.create({ data: { channelId: channel.id, authorId: user.id, title: "Inside an $74M Program", body: BODY, ...o } as never });
  const s = await make({ outline: JSON.stringify({ markdown: "- $74 million a year", questions: { points: "A renewal takes 6,500 forms" } }) });

  const says = await scriptSays(ws.id, s.id);
  check("⚠ the title and the outline vouch for nothing; Brand, the channel and the plan do", says.title === s.title && says.claims.join("|") === "Your program pays out $74 million a year.|About 30% of awards go unclaimed.", says);
  await db.researchSource.create({ data: { channelId: channel.id, scriptId: s.id, kind: "text", ref: "x", title: "Report", content: "Some 30% of awards go unclaimed." } });
  check("…and backs what it says", (await scriptSays(ws.id, s.id)).claims.length === 1);
  check("another workspace reads nothing of it", !(await scriptSays(other.id, s.id)).claims.length);

  const b = await backedScript(ws.id, s.id);
  check("what is written from the script leaves it out", !b.body.includes("74") && b.body.includes("Who checks it?") && b.title.includes("don't repeat"), b);

  const bare = await make({ body: null });
  check("a script with no words yet still has its title read, and its writer is told", (await scriptSays(ws.id, bare.id)).title === bare.title && (await backedScript(ws.id, bare.id)).title.includes("don't repeat"));

  const claim = "Your program pays out $74 million a year.";
  reply = "Your program pays out $92 million a year.";
  const again = await reword(ws.id, s.id, claim, user.id);
  check("⚠ a new sentence with another made-up figure is refused", !again.ok && (await db.script.findUniqueOrThrow({ where: { id: s.id } })).body === BODY, again);
  reply = "down";
  check("no answer: nothing changes, and it says so", !(await reword(ws.id, s.id, claim, user.id)).ok && !(await db.scriptVersion.count({ where: { scriptId: s.id } })));
  calls = 0;
  check("⚠ another workspace can't, nor for a sentence that isn't listed; no call is spent", !(await reword(other.id, s.id, claim, user.id)).ok && !(await reword(ws.id, s.id, "Who checks it?", user.id)).ok && calls === 0);
  const run = await db.agentRun.create({ data: { scriptId: s.id, status: "running" } as never });
  check("nor while the agent is writing", !(await reword(ws.id, s.id, claim, user.id)).ok && calls === 0);
  await db.agentRun.delete({ where: { id: run.id } });
  reply = "Your program pays out a great deal of money.";
  during = () => db.script.update({ where: { id: s.id }, data: { body: `${BODY} Typed.` } });
  check("⚠ typing that arrives meanwhile isn't written over", !(await reword(ws.id, s.id, claim, user.id)).ok && (await db.script.findUniqueOrThrow({ where: { id: s.id } })).body!.endsWith("Typed."));
  during = null;
  const done = await reword(ws.id, s.id, claim, user.id);
  const after = await db.script.findUniqueOrThrow({ where: { id: s.id }, include: { versions: true } });
  check("the sentence is said another way, and the rest stays", done.ok && after.body === `${BODY} Typed.`.replace(claim, reply), after.body);
  check("the script as it was is a version", after.versions.some((v) => v.body?.includes("$74 million")));
  check("the script around it went along", asked.includes("Who checks it?"));

  check("⚠ another workspace can't call it fine", !(await callFine(other.id, s.id, s.title, user.id)));
  check("a person's word settles the title, and only once", (await callFine(ws.id, s.id, s.title, user.id)) && (await scriptSays(ws.id, s.id)).title === null && !(await callFine(ws.id, s.id, s.title, user.id)));
  const plain = "Set a date for each renewal and tell the student before the week is over, so nobody has to ask twice about it. ";
  const long = await make({ title: "Plan early", body: `${plain.repeat(12)}\n\nIt costs $7 million a year. It costs $8 million a week.` });
  await callFine(ws.id, long.id, "It costs $8 million a week.", user.id);
  reply = JSON.stringify({ title: "Plan", script: plain.repeat(4), scenes: [1, 2, 3, 4].map(() => ({ prompt: "A desk", seconds: 8, text: "Plan" })) });
  const cut = await cutShortCore(ws.id, long.id, user.id);
  check("a Short is cut from what is backed, or was called fine", cut.ok && !asked.includes("$7 million") && asked.includes("$8 million"), cut);
  const short = await make({ title: "Plan", body: "It costs $8 million a week.", cutFromId: long.id });
  check("a Short keeps what was said of its long script", !(await scriptSays(ws.id, short.id)).claims.length);

  reply = "How a School Wins $5 Million\nHow a School Wins Its First Grant";
  const mix = await remixTitles({ title: "How I Made $5 Million", subject: "School grants", workspaceId: ws.id });
  check("⚠ a remix doesn't take the other maker's figure", "titles" in mix && mix.titles.join() === "How a School Wins Its First Grant", mix);

  const ideas = (list: object[]) => { reply = JSON.stringify(list); };
  ideas([{ title: "What We Found in 8,500 Forms", strategy: "x" }, { title: "How We Track 1,200 Programs", strategy: "x" }, { title: "How to Plan a Renewal", strategy: "Tell how a client cut its work by 70%." }]);
  const id = await jobs.enqueue("onboarding.ideas", { channelId: channel.id, onDemand: true });
  for (let i = 0; i < 100 && !["done", "failed"].includes((await jobs.status(id))!.state); i++) await new Promise((r) => setTimeout(r, 100));
  check("the ideas job ran", (await jobs.status(id))!.state === "done", await jobs.status(id));
  const kept = await db.idea.findMany({ where: { channelId: channel.id }, orderBy: { createdAt: "asc" } });
  check("⚠ a video idea with a made-up figure isn't kept; one the channel backs is", kept.map((i) => i.title).sort().join("|") === "How We Track 1,200 Programs|How to Plan a Renewal", kept.map((i) => i.title));
  check("a made-up result leaves the note empty, not the idea", kept.find((i) => i.title === "How to Plan a Renewal")?.strategy == null, kept.map((i) => i.strategy));
} finally {
  await db.workspace.deleteMany({ where: { id: { in: [ws.id, other.id] } } });
  await db.user.delete({ where: { id: user.id } });
  await db.$disconnect();
}
console.log(bad ? `${bad} of ${n} failed` : `script-claims-db: all ${n} passed`);
process.exit(bad ? 1 : 0);
