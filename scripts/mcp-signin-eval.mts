// Signing an AI app in to Publisher (2026-12-12, the owner's "Yes, build it"): who may be let in, for how long, and what
// ends it. src/lib/mcp/{clients,signin,metadata}.ts and `agentCaller`. Also: a workspace on hold is closed to /api/v1.
//
//   npx tsx scripts/mcp-signin-eval.mts        (npm run eval:mcp-signin)
//
// The first half is pure. The second writes rows, so it runs only against a THROWAWAY schema whose name ends in "verify"
// (DATABASE_URL="…?schema=signinverify"), and says so when it didn't run. Exit 1 on any failure. Made-up data.

import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

// The platform operator, who may look in to a workspace on hold. Set before anything reads the environment.
const OPERATOR = "operator@verify.test";
process.env.BOOTSTRAP_ADMIN_EMAIL = OPERATOR;

const C: typeof import("../src/lib/mcp/clients") = await import(process.env.MCP_CLIENTS_MODULE ?? "../src/lib/mcp/clients");
const S: typeof import("../src/lib/mcp/signin") = await import(process.env.MCP_SIGNIN_MODULE ?? "../src/lib/mcp/signin");
const M = await import("../src/lib/mcp/metadata");

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) pass++;
  else {
    fail++;
    console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got)}`}`);
  }
}
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** What a call refused with: the standard's code, or the words for the person. */
async function refusal(run: () => unknown): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (e) {
    // By name: an altered copy of a module (MCP_…_MODULE) has error classes of its own.
    const kind = (e as Error).constructor.name;
    return kind === "SignInError" ? (e as { code: string }).code : kind === "AppRefused" ? `page: ${(e as Error).message}` : `ERROR ${String(e)}`;
  }
}

// ── Where a person may be sent back to ──────────────────────────────────────
for (const [uri, ok] of [
  ["https://chatgpt.com/connector_platform_oauth_redirect", true], ["http://localhost:7777/callback", true], ["http://127.0.0.1/cb", true], ["http://[::1]:9/cb", true],
  ["http://evil.test/cb", false], ["javascript:alert(1)", false], ["data:text/html,x", false], ["myapp://cb", false], ["https://u:p@site.test/cb", false], ["https://site.test/cb#x", false], ["//site.test/cb", false], ["http://localhost.evil.test/cb", false], [`https://site.test/${"a".repeat(2000)}`, false], [7, false],
] as const) check(`a person ${ok ? "may" : "may not"} be sent to ${String(uri).slice(0, 60)}`, (C.returnAddress(uri) !== null) === ok);
check("only an address the app gave, letter for letter", C.mayReturnTo("https://a.test/cb", ["https://a.test/cb"]) && !C.mayReturnTo("https://a.test/cb/", ["https://a.test/cb"]) && !C.mayReturnTo("https://a.test/cb?x=1", ["https://a.test/cb"]) && !C.mayReturnTo("https://a.test:444/cb", ["https://a.test/cb"]));
check("an app on their computer may use any port", C.mayReturnTo("http://localhost:46175/callback", ["http://localhost/callback"]) && C.mayReturnTo("http://127.0.0.1:1/callback", ["http://127.0.0.1:2/callback"]));
check("…and nothing else may differ", !C.mayReturnTo("http://localhost:1/other", ["http://localhost/callback"]) && !C.mayReturnTo("http://127.0.0.1:1/callback", ["http://localhost/callback"]) && !C.mayReturnTo("http://localhost:1/callback", ["https://localhost/callback"]) && !C.mayReturnTo("https://localhost:1/callback", ["http://localhost/callback"]));

// ── Who is asking ───────────────────────────────────────────────────────────
check("known by the site, never by the name", C.knownApp("chatgpt.com") === "ChatGPT" && C.knownApp("claude.ai") === "Claude" && C.knownApp("chatgpt.com.evil.test") === null && C.knownApp("evil.test") === null && C.knownApp("constructor") === null);
check("a name is one plain short line", C.plainName("Chat\u202eTPG\n\u0000 App") === "Chat TPG App" && C.plainName(" \u200b ") === null && C.plainName(5) === null && C.plainName("x".repeat(200))!.length === 60);
for (const [id, ok] of [
  ["https://chatgpt.com/oauth/client.json", true], ["http://chatgpt.com/oauth/client.json", false], ["https://chatgpt.com/", false], ["https://chatgpt.com:8443/c.json", false], ["https://127.0.0.1/c.json", false], ["https://[::1]/c.json", false], ["https://a.test/x/../c.json", false], ["https://a.test/c.json#x", false], ["https://u@a.test/c.json", false], ["https://A.test/c.json", false],
] as const) check(`${id} ${ok ? "is" : "isn't"} an address an app can be`, (C.documentAddress(id) !== null) === ok);

const CHATGPT = "https://chatgpt.com/oauth/client.json", BACK = "https://chatgpt.com/connector_platform_oauth_redirect";
let reads = 0;
const doc = (id: string, over: object = {}, maxAgeMs = 0) => async () => { reads++; return { text: JSON.stringify({ client_id: id, client_name: "ChatGPT", redirect_uris: [BACK], ...over }), maxAgeMs }; };
check("a document about itself is the app", (await C.appAt(CHATGPT, doc(CHATGPT), 0)).name === "ChatGPT");
await C.appAt(CHATGPT, doc(CHATGPT), 59_000);
check("…kept a minute, whatever it says", reads === 1);
await C.appAt(CHATGPT, doc(CHATGPT, {}, 10 ** 12), 61_000);
check("…and read again after that", reads === 2);
await C.appAt(CHATGPT, doc(CHATGPT), 61_000 + 24 * 3_600_000 - 1);
await C.appAt(CHATGPT, doc(CHATGPT), 61_000 + 24 * 3_600_000 + 1);
check("…at the latest after a day", reads === 3, reads);
check("a document about another app is refused", !!(await refusal(() => C.appAt("https://evil.test/c.json", doc(CHATGPT), 0)))?.startsWith("page:"));
check("…so is one that isn't JSON, or sends people somewhere unsafe", !!(await refusal(() => C.appAt("https://b.test/c.json", async () => ({ text: "<html>", maxAgeMs: 0 }), 0))) && !!(await refusal(() => C.appAt("https://d.test/c.json", doc("https://d.test/c.json", { redirect_uris: ["http://d.test/cb"] }), 0))) && !!(await refusal(() => C.appAt("https://d.test/c.json", doc("https://d.test/c.json", { redirect_uris: [] }), 0))));
check("an address inside our own network is never read", ((await refusal(() => C.appAt("https://localhost/c.json"))) ?? "").includes("couldn't check"));

// ── What it asks for ────────────────────────────────────────────────────────
const SITE = "https://publisher.test", RESOURCE = `${SITE}/api/mcp`;
const VERIFIER = "v".repeat(64), CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
await C.appAt(CHATGPT, doc(CHATGPT, {}, 24 * 3_600_000), Date.now() + 25 * 3_600_000); // so askingApp reads nothing here
const asked = (over: Record<string, string | null> = {}) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ response_type: "code", client_id: CHATGPT, redirect_uri: BACK, code_challenge: CHALLENGE, code_challenge_method: "S256", state: "s", scope: "read write", resource: RESOURCE, ...over })) if (v !== null) q.set(k, v);
  return q;
};
const problem = async (over: Record<string, string | null>) => (await S.readAsk(asked(over), RESOURCE)).problem?.code ?? null;
check("a whole request is fine", (await problem({})) === null && (await problem({ resource: `${RESOURCE}/` })) === null && (await problem({ resource: null })) === null && (await problem({ state: null })) === null && (await problem({ redirect_uri: null })) === null);
check("PKCE with S256 is needed", (await problem({ code_challenge: null })) === "invalid_request" && (await problem({ code_challenge_method: "plain" })) === "invalid_request" && (await problem({ code_challenge_method: null })) === "invalid_request" && (await problem({ code_challenge: "short" })) === "invalid_request");
check("only a code, and only for this server", (await problem({ response_type: "token" })) === "unsupported_response_type" && (await problem({ resource: "https://other.test/api/mcp" })) === "invalid_target" && (await problem({ resource: SITE })) === "invalid_target");
check("an address it never gave is told to the person, not to the address", !!(await refusal(() => S.readAsk(asked({ redirect_uri: "https://evil.test/cb" }), RESOURCE)))?.startsWith("page:"));
const twice = asked(); twice.append("redirect_uri", "https://evil.test/cb");
check("…as is something said twice", !!(await refusal(() => S.readAsk(twice, RESOURCE)))?.startsWith("page:"));
check("asking to read only is heard", (await S.readAsk(asked({ scope: "read" }), RESOURCE)).ask.readOnly && !(await S.readAsk(asked({ scope: null }), RESOURCE)).ask.readOnly && !(await S.readAsk(asked({ scope: "offline_access" }), RESOURCE)).ask.readOnly);
check("the answer says who gave it, and keeps what was in the address", S.backTo("https://a.test/cb?keep=1", SITE, { code: "x y", state: "a&b=c" }) === `https://a.test/cb?keep=1&code=x+y&state=a%26b%3Dc&iss=${encodeURIComponent(SITE)}` && !S.backTo(BACK, SITE, { code: "x", state: null }).includes("state"));

// ── What an app reads to find all this ──────────────────────────────────────
const rm = M.resourceMetadata(SITE), sm = M.serverMetadata(SITE);
check("each document points at the next, on the same host", rm.resource === RESOURCE && rm.authorization_servers[0] === sm.issuer && sm.issuer === SITE && M.signInChallenge(SITE, false).includes(`resource_metadata="${SITE}/.well-known/oauth-protected-resource/api/mcp"`));
check("what ChatGPT needs is in them", sm.code_challenge_methods_supported.includes("S256") && sm.client_id_metadata_document_supported && sm.authorization_response_iss_parameter_supported && sm.token_endpoint_auth_methods_supported.includes("none"));
check("offline_access is the sign-in's word, never the server's (or a 401's)", !rm.scopes_supported.includes("offline_access") && !M.signInChallenge(SITE, true).includes("offline") && M.signInChallenge(SITE, true).includes('error="invalid_token"') && !M.signInChallenge(SITE, false).includes("error="));
const page = src("src/app/connect/page.tsx"), act = src("src/app/actions/connect-app.ts"), api = src("src/lib/api-auth.ts");
check("the yes asks who may say it, for the workspace picked, before anything is made", act.indexOf('requireRole("ADMIN", picked)') > 0 && act.indexOf('requireRole("ADMIN", picked)') < act.indexOf("sayYes(ask,"));
check("…and reads the app's request again itself", act.indexOf("await readAsk(") < act.indexOf("sayYes(ask,") && !/formData\.get\("(redirect_uri|client_id|code_challenge)"\)/.test(act));
check("the page leads with the site for an app it doesn't know", page.includes("who.known ?? (who.local ? \"an app on this computer\" : who.host)"));
check("/api/v1 takes workspace tokens only", /apiCaller[\s\S]{0,900}TOKEN_PREFIX|apiCaller[\s\S]{0,900}hashApiToken/.test(api) && !/export async function apiCaller[\s\S]*?\n}\n/.exec(api)![0].includes("connectionOf"));
const v1Routes = readdirSync(new URL("../src/app/api/v1/", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => src(`src/app/api/v1/${d.name}/route.ts`));
check("every address under /api/v1 asks apiCaller, in every method", v1Routes.length >= 4 && v1Routes.every((r) => (r.match(/export async function (GET|POST|PUT|PATCH|DELETE)/g) ?? []).length === (r.match(/await apiCaller\(/g) ?? []).length));
// A browser's session can't be made here: its half is read. The token's half is run below.
const bySession = (/export async function apiCaller[\s\S]*?\n}\n/.exec(api)?.[0] ?? "").split("const session = await auth();")[1] ?? "";
check("a browser on a workspace on hold is turned away too, before anything is answered", /const closed = await closedTo\("other programs", workspaceId, userId\);\s+if \(closed\) return deny\(ON_HOLD, closed\);/.test(bySession) && bySession.indexOf("closedTo(") < bySession.indexOf("return { caller:"));

// ── Codes, tokens and what ends them: rows ──────────────────────────────────
const schema = /[?&]schema=([^&]+)/.exec(process.env.DATABASE_URL ?? "")?.[1] ?? "";
if (!schema.endsWith("verify")) {
  console.log(`\n${pass} passed, ${fail} failed. ⚠ Only the pure half ran: the rest needs DATABASE_URL to name a throwaway schema ending in "verify".`);
  process.exit(fail ? 1 : 0);
}
const { db } = await import("../src/lib/db");
const { agentCaller, apiCaller, hashApiToken, newApiToken } = await import("../src/lib/api-auth");
const { forgetHold } = await import("../src/lib/workspace-hold");
const tag = Math.random().toString(36).slice(2, 8);
const person = async (n: string) => db.user.create({ data: { email: `${n}-${tag}@verify.test`, name: n } });
const [ann, bob] = [await person("ann"), await person("bob")];
const ws = await db.workspace.create({ data: { name: `Signin ${tag}` } });
const member = (userId: string, role: "ADMIN" | "EDITOR" | "VIEWER", status = "active") => db.membership.upsert({ where: { userId_workspaceId: { userId, workspaceId: ws.id } }, create: { userId, workspaceId: ws.id, role, status: status as never }, update: { role, status: status as never } });
await member(ann.id, "ADMIN"); await member(bob.id, "ADMIN");

const T0 = new Date(), at = (ms: number) => new Date(T0.getTime() + ms), MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const { ask } = await S.readAsk(asked(), RESOURCE);
const yes = (access: "read" | "write" = "write", userId = ann.id, now = T0) => S.sayYes(ask, { userId, workspaceId: ws.id, access, now });
const trade = (code: string, over: Record<string, string | null> = {}) => {
  const f = new URLSearchParams();
  for (const [k, v] of Object.entries({ grant_type: "authorization_code", code, code_verifier: VERIFIER, client_id: CHATGPT, redirect_uri: BACK, resource: RESOURCE, ...over })) if (v !== null) f.set(k, v);
  return f;
};
const redeem = (code: string, over: Record<string, string | null> = {}, now = T0) => S.redeemCode(trade(code, over), RESOURCE, now);
const renewal = (token: string, over: Record<string, string> = {}) => new URLSearchParams({ grant_type: "refresh_token", refresh_token: token, client_id: CHATGPT, resource: RESOURCE, ...over });
const calls = async (token: string) => { const r = await agentCaller(new Headers({ authorization: `Bearer ${token}` })); return "caller" in r ? r.caller : r.status; };
const connections = () => db.apiToken.count({ where: { workspaceId: ws.id, revokedAt: null } });
const audits = (action: string) => db.auditLog.findMany({ where: { workspaceId: ws.id, action }, orderBy: { createdAt: "asc" } });

const code = await yes();
check("nothing is kept that could be used: hashes only", !(await db.mcpSignInCode.findFirst({ where: { hash: code } })) && (await db.mcpSignInCode.count({ where: { hash: createHash("sha256").update(code).digest("hex") } })) === 1);
check("a yes alone connects nothing", (await connections()) === 0);
check("the code needs its app's secret", (await refusal(() => redeem(code, { code_verifier: "w".repeat(64) }))) === "invalid_grant" && (await refusal(() => redeem(code, { code_verifier: null }))) === "invalid_request");
check("…the same app, address and server", (await refusal(() => redeem(code, { client_id: "https://evil.test/c.json" }))) === "invalid_grant" && (await refusal(() => redeem(code, { redirect_uri: "https://evil.test/cb" }))) === "invalid_grant" && (await refusal(() => redeem(code, { resource: "https://other.test/api/mcp" }))) === "invalid_target");
check("…within five minutes", (await refusal(() => redeem(code, {}, at(5 * MIN)))) === "invalid_grant");
const one = await redeem(code, {}, at(4 * MIN));
check("then it is tokens: an hour, and one that renews", one.token_type === "Bearer" && one.expires_in === 3600 && one.scope === "read write" && one.access_token.startsWith("mysa_") && one.refresh_token.startsWith("mysr_"));
check("only their hashes are kept", !(await db.mcpSignInToken.findFirst({ where: { hash: { in: [one.access_token, one.refresh_token] } } })));
const who = await calls(one.access_token);
check("it works as the admin who said yes, in the workspace they picked", typeof who !== "number" && who.workspaceId === ws.id && who.userId === ann.id && who.access === "write" && who.signedIn, who);
check("the other admins hear, and the audit log has it", (await audits("ai_app.connected")).length === 1 && (await db.notification.count({ where: { workspaceId: ws.id, userId: bob.id, kind: "security" } })) === 1 && (await db.notification.count({ where: { workspaceId: ws.id, userId: ann.id, kind: "security" } })) === 0);
check("the renewal token opens nothing", (await calls(one.refresh_token)) === 401);
const v1 = await apiCaller(new Request("https://publisher.test/api/v1/ideas", { headers: { authorization: `Bearer ${one.access_token}` } }), "read");
check("neither does its token at /api/v1", !("caller" in v1));
check("an hour later it is spent", (await S.connectionOf(one.access_token, at(4 * MIN + HOUR))) === null && (await S.connectionOf(one.access_token, at(3 * MIN + HOUR))) !== null);
check("a code used twice was copied: what it opened closes", (await refusal(() => redeem(code, {}, at(4 * MIN)))) === "invalid_grant" && (await calls(one.access_token)) === 401 && (await connections()) === 0);
check("…and the admins are told why", (await audits("ai_app.signed_out")).some((a) => String(a.meta).includes("copied") || JSON.stringify(a.meta).includes("copied")) && (await db.notification.count({ where: { workspaceId: ws.id, userId: ann.id, kind: "security" } })) === 1);

const both = await yes();
const raced = await Promise.allSettled([redeem(both), redeem(both)]);
check("two tries at the same moment: one connection at most", raced.filter((r) => r.status === "fulfilled").length <= 1 && (await connections()) <= 1);
await db.apiToken.updateMany({ where: { workspaceId: ws.id }, data: { revokedAt: new Date() } });

// Renewing.
const two = await redeem(await yes());
check("renewing needs the same app and server", (await refusal(() => S.renew(renewal(two.refresh_token, { client_id: "https://evil.test/c.json" }), RESOURCE, at(HOUR)))) === "invalid_grant" && (await refusal(() => S.renew(renewal(two.refresh_token, { resource: "https://other.test/x" }), RESOURCE, at(HOUR)))) === "invalid_target");
check("…and the renewal token, not the other", (await refusal(() => S.renew(renewal(two.access_token), RESOURCE, at(MIN)))) === "invalid_grant");
const three = await S.renew(renewal(two.refresh_token), RESOURCE, at(HOUR));
check("it gets new ones each time", three.access_token !== two.access_token && three.refresh_token !== two.refresh_token && typeof (await calls(three.access_token)) !== "number");
check("an answer that got lost may be asked for again within a minute", (await refusal(() => S.renew(renewal(two.refresh_token), RESOURCE, at(HOUR + 59_000)))) === null && (await connections()) === 1);
check("later than that, the renewal was copied: the connection ends", (await refusal(() => S.renew(renewal(two.refresh_token), RESOURCE, at(HOUR + 2 * MIN)))) === "invalid_grant" && (await calls(three.access_token)) === 401 && (await refusal(() => S.renew(renewal(three.refresh_token), RESOURCE, at(HOUR + 2 * MIN)))) === "invalid_grant" && (await connections()) === 0);
const four = await redeem(await yes());
check("unused for 90 days, it has to be connected again", (await refusal(() => S.renew(renewal(four.refresh_token), RESOURCE, at(90 * DAY)))) === "invalid_grant");

// Rights: what the person may do now, and what they chose.
const reader = await redeem(await yes("read"));
check("read only is read only, renewed too", reader.scope === "read" && (await calls(reader.access_token) as { access: string }).access === "read" && (await S.renew(renewal(reader.refresh_token), RESOURCE, at(HOUR))).scope === "read");
const only = await S.sayYes((await S.readAsk(asked({ scope: "read" }), RESOURCE)).ask, { userId: ann.id, workspaceId: ws.id, access: "write", now: T0 });
check("an app that asked to read can't be given more", (await redeem(only)).scope === "read");
const bobs = await redeem(await yes("write", bob.id)), late = await yes("write", bob.id), later = await yes("write", bob.id);
await member(bob.id, "EDITOR");
check("someone who stopped being an admin can't finish connecting", (await refusal(() => redeem(late))) === "invalid_grant");
check("…what they connected before still drafts, like a token they made", (await calls(bobs.access_token) as { access: string }).access === "write");
await member(bob.id, "VIEWER");
check("…and only looks things up once they only view", (await calls(bobs.access_token) as { access: string }).access === "read");
await member(bob.id, "ADMIN", "revoked");
check("gone from the workspace, so is the app", (await calls(bobs.access_token)) === 401 && (await refusal(() => S.renew(renewal(bobs.refresh_token), RESOURCE, at(MIN)))) === "invalid_grant" && (await refusal(() => redeem(later))) === "invalid_grant");
await member(bob.id, "ADMIN");

const mine = await redeem(await yes());
// A workspace on hold is closed to programs, as it is to its people: AI apps at /api/mcp, tokens at /api/v1.
const oscar = await db.user.upsert({ where: { email: OPERATOR }, create: { email: OPERATOR, name: "oscar" }, update: {} });
await member(oscar.id, "ADMIN");
const token = async (scope: "read" | "write", createdById: string | null) => {
  const t = newApiToken();
  await db.apiToken.create({ data: { workspaceId: ws.id, name: `v1 ${scope}`, prefix: t.prefix, tokenHash: t.hash, scope, createdById } });
  return t.raw;
};
/** What /api/v1 answers a token with: 200 and whose it is, or the refusal and its words. */
const v1As = async (raw: string, need: "read" | "write") => {
  const r = await apiCaller(new Request("https://publisher.test/api/v1/social-posts", { headers: { authorization: `Bearer ${raw}` } }), need);
  return "caller" in r ? { status: 200, said: r.caller.workspaceId } : { status: r.denied.status, said: String(((await r.denied.json()) as { error: string }).error) };
};
const hold = async (data: { heldAt: Date | null; holdReason: string | null; trialEndsAt?: Date | null }) => { await db.workspace.update({ where: { id: ws.id }, data }); forgetHold(ws.id); };
const [readOnly, writes, orphan, operators] = [await token("read", ann.id), await token("write", ann.id), await token("write", null), await token("write", oscar.id)];
check("/api/v1 takes a token while the workspace is open", (await v1As(writes, "write")).status === 200 && (await v1As(readOnly, "read")).status === 200 && (await v1As(readOnly, "write")).status === 403 && (await v1As(orphan, "read")).status === 200);
await db.apiToken.updateMany({ where: { workspaceId: ws.id }, data: { lastUsedAt: null } });
await hold({ heldAt: new Date(), holdReason: "membership_lapsed" });
check("a workspace on hold is closed to it: 403, not a new sign-in", (await calls(mine.access_token)) === 403);
const heldWrite = await v1As(writes, "write");
check("…and to tokens at /api/v1: 423, which Producer Studio shows in our words (a 401 or 403 it calls a bad token)", heldWrite.status === 423 && (await v1As(writes, "read")).status === 423 && (await v1As(readOnly, "read")).status === 423 && (await v1As(orphan, "write")).status === 423, heldWrite);
check("…saying why, that nothing is lost, in the 300 characters Producer keeps", heldWrite.said.startsWith("The meyousocial.com membership behind this workspace has ended.") && heldWrite.said.endsWith("Nothing has been deleted.") && heldWrite.said.length <= 300, heldWrite.said);
check("…before it says a token may only read", (await v1As(readOnly, "write")).status === 423);
check("…and a refused call isn't a use", (await db.apiToken.count({ where: { workspaceId: ws.id, lastUsedAt: { not: null } } })) === 0);
check("the operator may still look in", (await v1As(operators, "read")).status === 200 && typeof (await calls(operators)) !== "number");
await hold({ heldAt: null, holdReason: null, trialEndsAt: new Date(Date.now() - DAY) });
const overTrial = await v1As(writes, "write");
check("a trial that ended closes it too, in its own words", overTrial.status === 423 && overTrial.said.startsWith("This workspace's free trial has ended.") && (await calls(writes)) === 403, overTrial);
await hold({ heldAt: null, holdReason: null, trialEndsAt: null });
check("open again, the same tokens work", (await v1As(writes, "write")).status === 200 && (await v1As(readOnly, "read")).status === 200 && typeof (await calls(mine.access_token)) !== "number");
await db.apiToken.deleteMany({ where: { workspaceId: ws.id, tokenHash: { in: [readOnly, writes, orphan, operators].map(hashApiToken) } } });
await S.signOutApp(new URLSearchParams({ token: mine.access_token, client_id: "https://evil.test/c.json" }));
check("another app can't sign it out", (await db.apiToken.count({ where: { workspaceId: ws.id, revokedAt: null, createdById: ann.id } })) >= 1 && (await S.connectionOf(mine.access_token))?.revokedAt === null);
await S.signOutApp(new URLSearchParams({ token: mine.refresh_token, client_id: CHATGPT }));
check("it can sign itself out", (await calls(mine.access_token)) === 401 && (await refusal(() => S.signOutApp(new URLSearchParams({ token: "mysr_never" })))) === null && (await refusal(() => S.signOutApp(new URLSearchParams()))) === "invalid_request");

// Room, registering and clearing up.
await db.apiToken.updateMany({ where: { workspaceId: ws.id }, data: { revokedAt: new Date() } });
await db.apiToken.createMany({ data: Array.from({ length: S.CONNECTIONS_MAX - 1 }, (_, i) => ({ workspaceId: ws.id, name: `App ${i}`, prefix: "", scope: "read", createdById: ann.id, clientId: CHATGPT, clientHost: "chatgpt.com" })) });
await db.apiToken.create({ data: { workspaceId: ws.id, name: "a token", prefix: "mys_x", tokenHash: `h-${tag}`, scope: "read", createdById: ann.id } });
check("tokens don't take an app's place", await S.roomFor(ws.id));
await db.apiToken.create({ data: { workspaceId: ws.id, name: "one more", prefix: "", scope: "read", createdById: ann.id, clientId: CHATGPT, clientHost: "chatgpt.com" } });
check(`${S.CONNECTIONS_MAX} apps are the most`, !(await S.roomFor(ws.id)));
const reg = await C.registerApp({ client_name: "Test", redirect_uris: ["https://t.test/cb"] }), kept = await C.registerApp({ client_name: "Kept", redirect_uris: ["https://k.test/cb"] });
check("a registered app is found by its id, and no other", (await C.askingApp(reg.id)).name === "Test" && !!(await refusal(() => C.askingApp("mysapp_made_up")))?.startsWith("page:") && !!(await refusal(() => C.askingApp(null)))?.startsWith("page:"));
await db.mcpClient.update({ where: { id: kept.id }, data: { usedAt: T0 } });
await S.sweepSignIns(at(25 * HOUR), true);
check("one nobody said yes to goes after a day; one they did stays", !(await db.mcpClient.findUnique({ where: { id: reg.id } })) && !!(await db.mcpClient.findUnique({ where: { id: kept.id } })));
check("clearing up ends what can't renew, and leaves tokens alone", (await db.apiToken.count({ where: { workspaceId: ws.id, revokedAt: null, clientId: { not: null } } })) === 0 && (await db.apiToken.count({ where: { workspaceId: ws.id, revokedAt: null, clientId: null } })) === 1);
check("…and forgets old codes", (await db.mcpSignInCode.count({ where: { workspaceId: ws.id } })) === 0);

await db.mcpClient.deleteMany({ where: { id: kept.id } });
await db.workspace.delete({ where: { id: ws.id } });
await db.user.deleteMany({ where: { OR: [{ email: { endsWith: `-${tag}@verify.test` } }, { id: oscar.id }] } });
console.log(`\n${pass} passed, ${fail} failed.`);
process.exit(fail ? 1 : 0);
