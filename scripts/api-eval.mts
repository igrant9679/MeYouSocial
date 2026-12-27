// The API other programs use, and the notices Publisher sends them (roadmap step 5, 2026-12-26).
//
//   npx tsx scripts/api-eval.mts        (npm run eval:api; runs before every build)
//
// 1. GET /api/v1 lists every address under /api/v1 with every method it answers, and nothing else; each asks apiCaller.
// 2. The rules of the articles API (src/lib/articles-api.ts) and of a notice (src/lib/outgoing/events.ts), and the real
//    postEvent: signed, unfollowed redirects, no private address. Pure: no database, nothing leaves this computer.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { verifySignature } from "../src/lib/membership/signature";
import { CATALOG, ENDPOINTS } from "../src/lib/api-catalog";
import { articleItem, draftState, readListQuery, readStart } from "../src/lib/articles-api";
import * as ev from "../src/lib/outgoing/events";
import { isSecretSetting } from "../src/lib/keyring";
import { isRecordedSetting } from "../src/lib/setting-history";
import { stageFor, STAGES } from "../src/lib/stages";
import { postEvent } from "../src/lib/outgoing/send";

let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else { fail++; console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 500)}`}`); }
}

// ── The list and the routes agree ───────────────────────────────────────────
const API = join(process.cwd(), "src", "app", "api");
const routes: Array<{ path: string; methods: string[]; text: string }> = [];
(function walk(dir: string) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n === "route.ts") {
      const text = readFileSync(p, "utf8");
      routes.push({ path: `/api/${relative(API, dir).split(sep).join("/")}`, methods: [...text.matchAll(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g)].map((m) => m[1]), text });
    }
  }
})(API);
const v1 = routes.filter((r) => r.path.startsWith("/api/v1/"));
const listed = new Set(ENDPOINTS.map((e) => `${e.method} ${e.path}`));
const missing = v1.flatMap((r) => r.methods.map((m) => `${m} ${r.path}`)).filter((x) => !listed.has(x));
check("every address under /api/v1 is on the list", v1.length >= 8 && !missing.length, missing);
check("and everything on the list is there", ENDPOINTS.every((e) => routes.some((r) => r.path === e.path && r.methods.includes(e.method))), ENDPOINTS.filter((e) => !routes.some((r) => r.path === e.path && r.methods.includes(e.method))).map((e) => e.path));
check("listed once each", listed.size === ENDPOINTS.length);
check("each asks who is calling, in every method", v1.every((r) => (r.text.match(/await apiCaller\(req, "(read|write)"\)/g) ?? []).length === r.methods.length), v1.filter((r) => (r.text.match(/await apiCaller\(req/g) ?? []).length !== r.methods.length).map((r) => r.path));
const scopeOf = (path: string, m: string) => new RegExp(`export async function ${m}\\b[\\s\\S]*?apiCaller\\(req, "(read|write)"\\)`).exec(v1.find((r) => r.path === path)?.text ?? "")?.[1];
check("with the token the list says it needs", ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/")).every((e) => scopeOf(e.path, e.method) === e.scope), ENDPOINTS.filter((e) => e.path.startsWith("/api/v1/") && scopeOf(e.path, e.method) !== e.scope).map((e) => `${e.method} ${e.path}: ${scopeOf(e.path, e.method)}`));
check("the list names every event", ev.HOOK_EVENTS.every((e) => e in CATALOG.notices.events));

// ── Articles ────────────────────────────────────────────────────────────────
const q = (s: string) => readListQuery(new URLSearchParams(s));
check("no filters: 50, newest first", JSON.stringify(q("")) === '{"ok":true,"query":{"status":null,"q":null,"limit":50,"after":null}}', q(""));
check("a misspelt status is an error, not every article", !q("status=live").ok && q("status=published").ok);
check("limits hold", (q("limit=5000") as { query: { limit: number } }).query.limit === 100 && !q("limit=0").ok && !q("limit=ten").ok);
check("a draft needs a title or an idea", !readStart({}).ok && !readStart(null).ok && !readStart([]).ok && !readStart({ title: "  " }).ok && readStart({ title: " A  title " }).ok && readStart({ ideaId: "x" }).ok);
check("words are tidied and cut", (readStart({ title: ` A \n title${"x".repeat(400)}` }) as { input: { title: string } }).input.title.length === 200);
check("text must be text", !readStart({ title: 5 }).ok && !readStart({ title: "T", keyword: ["a"] }).ok);
const item = articleItem({ id: "a1", title: "T", status: "published", focusKeyword: "k", slug: "t", publishedUrl: "https://x.test/t", publishedAt: new Date(0), scheduledAt: null, createdAt: new Date(0), updatedAt: new Date(0), retiredAt: null, topic: { name: "Grants" } }, "https://p.test");
check("an article's row", item.link === "https://p.test/blog/a1" && item.url === "https://x.test/t" && item.topic === "Grants" && !item.retired && item.publishedAt === "1970-01-01T00:00:00.000Z", item);
const st = (ideaStatus: string, hasText: boolean, job: { state: string; error?: string; lastLog?: string } | null) => draftState({ ideaStatus, hasText, job: job && { state: job.state, error: job.error ?? null, lastLog: job.lastLog ?? null } });
check("ready only with its text there", st("drafted", true, { state: "running" }).state === "ready" && st("drafted", false, null).state === "writing");
check("still trying says what went wrong", st("approved", false, { state: "queued", error: "no answer" }).why === "no answer" && st("approved", false, { state: "queued" }).state === "writing");
check("given up says why, however it ended", st("approved", false, { state: "failed", error: "no credit" }).why === "no credit" && st("approved", false, { state: "done", lastLog: "protected" }).why === "protected");
check("an idea nobody asked to draft waits; a rejected one is that", st("discovered", false, null).state === "waiting" && st("rejected", false, { state: "failed" }).state === "rejected");

// ── What a notice says ──────────────────────────────────────────────────────
const leg = (id: string, status: string, over = {}) => ({ id, provider: "linkedin", accountName: "Us", status, platformPostUrl: null, error: status === "failed" ? "refused" : null, postedAt: null, ...over });
const post = (status: string, targets: ReturnType<typeof leg>[]) => ({ id: "p1", text: "Hello", status, targets });
const types = (p: ReturnType<typeof post>) => ev.postEvents(p).map((e) => e.type).join();
check("all out", types(post("posted", [leg("a", "posted")])) === "post.published");
check("part out: both", types(post("partial", [leg("a", "posted"), leg("b", "failed")])) === "post.published,post.failed");
check("none out", types(post("failed", [leg("a", "failed")])) === "post.failed");
check("still being sent: nothing yet", ["publishing", "draft", "scheduled"].every((s) => types(post(s, [leg("a", "posted"), leg("b", "pending")])) === ""));
const k = (p: ReturnType<typeof post>, t: string) => ev.postEvents(p).find((e) => e.type === t)?.key;
check("the same outcome read twice is one notice", k(post("partial", [leg("a", "posted"), leg("b", "failed")]), "post.published") === k(post("partial", [leg("b", "failed"), leg("a", "posted")]), "post.published"));
check("an account that gets there later is news", k(post("partial", [leg("a", "posted"), leg("b", "failed")]), "post.published") !== k(post("posted", [leg("a", "posted"), leg("b", "posted")]), "post.published"));
const pd = ev.postData(post("partial", [leg("a", "posted", { error: "old", platformPostUrl: "https://l.test/1" }), leg("b", "failed")]), "https://p.test") as { post: { link: string; accounts: Array<Record<string, unknown>> } };
check("each account's result, a reason only where it failed, no account ids", pd.post.accounts[0].reason === null && pd.post.accounts[0].url === "https://l.test/1" && pd.post.accounts[1].reason === "refused" && !JSON.stringify(pd).includes('"a"') && pd.post.link === "https://p.test/social/p1/edit", pd);
const facts = { id: "a1", title: "T", focusKeyword: null, publishedUrl: "https://x.test/t", publishedAt: null };
check("an article live, updated, or failed", ev.articleData(facts, "b", { updated: true }).updated === true && ev.articleData(facts, "b").updated === false && ev.articleData(facts, "b", { reason: "413" }).reason === "413" && !("updated" in ev.articleData(facts, "b", { reason: "413" })));
check("a failure may be said again after a day; a success never", ev.repeatsAfterMs("post.failed") === 86_400_000 && ev.repeatsAfterMs("article.published") === null);

// ── Addresses and their secrets ─────────────────────────────────────────────
check("https only, no password in it", !!ev.addressProblem("http://x.test/a") && !!ev.addressProblem("https://u:p@x.test/") && !!ev.addressProblem("nope") && ev.addressProblem("https://hooks.zapier.com/hooks/catch/1/a/") === null);
check("shown without the part that opens it", ev.shownAddress("https://hooks.zapier.com/hooks/catch/123/abc/") === "hooks.zapier.com/…");
check("address and secret are sealed at rest, and never written to the change log", isSecretSetting(ev.hookKey("abc123def0", "webhook_url")) && isSecretSetting(ev.hookKey("abc123def0", "webhook_secret")) && !isSecretSetting(ev.hookKey("abc123def0", "about")) && (["webhook_url", "webhook_secret", "about"] as const).every((p) => !isRecordedSetting(ev.hookKey("abc123def0", p)) && ev.parseHookKey(ev.hookKey("abc123def0", p))?.part === p));
check("settings read back, unknown events dropped", ev.parseAbout('{"name":"Z","events":["post.failed","x"],"on":false,"at":"1"}')?.events.join() === "post.failed" && ev.parseAbout('{"name":"Z","events":[]}')?.on === true && ev.parseAbout("{") === null && ev.parseAbout('{"events":[]}') === null);
check("answers", ev.verdictOf(204).ok && !ev.verdictOf(500).ok && (ev.verdictOf(410) as { gone: boolean }).gone && /another address/.test((ev.verdictOf(302) as { why: string }).why));
check("a reason on its own card doesn't repeat the name", ev.shortReason(ev.notTold("Zapier", "it answered 500")) === "It answered 500." && ev.shortReason("Interrupted mid-run — requeued.") === "Interrupted mid-run — requeued." && ev.shortReason(null) === null);
check("its page is a Settings tab", stageFor("/admin/other-tools") === "/setup" && !!STAGES["/setup"].tabs({ admin: true, operator: false } as never).find((t) => t.href === "/admin/other-tools"));

// ── A real send, to a stand-in ──────────────────────────────────────────────
const event: ev.OutgoingEvent = { id: "evt_1", type: "post.failed", at: "2026-12-26T00:00:00.000Z", workspace: { id: "w", name: "W" }, data: { x: "é" } };
let got: { url: string; init: RequestInit & { maxRedirects?: number } } | null = null;
const answer = (status: number) => (async (url: string, init: RequestInit) => { got = { url, init }; return new Response(status === 204 ? null : "ok", { status }); }) as never;
const secret = "mys_whsec_test";
const ok = await postEvent({ url: "https://x.test/h", secret }, event, answer(200));
const h = new Headers(got!.init.headers);
check("signed over the very body that is sent", ok.ok && verifySignature([secret], h.get("x-meyousocial-signature"), String(got!.init.body)).ok && !verifySignature(["other"], h.get("x-meyousocial-signature"), String(got!.init.body)).ok);
check("the event is told in the headers too", h.get("x-meyousocial-event") === "post.failed" && h.get("x-meyousocial-event-id") === "evt_1" && JSON.parse(String(got!.init.body)).data.x === "é");
check("redirects aren't followed", got!.init.maxRedirects === 0);
got = null;
check("no secret, no send", !(await postEvent({ url: "https://x.test/h", secret: "" }, event, answer(200))).ok && got === null);
const inside = await postEvent({ url: "https://169.254.169.254/latest", secret }, event);
check("an address inside the network is refused", !inside.ok && /private address/.test(inside.why), inside);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
