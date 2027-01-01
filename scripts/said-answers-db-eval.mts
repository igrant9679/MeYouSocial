// Answers said aloud through a colleague's link, the whole way: pieces, the real ffmpeg, the route, a real database. src/app/api/blog/answers-said.
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/said-answers-db-eval.mts   (npm run eval:said-answers-db)
// ⚠ It writes and deletes its own workspace. Google is a stand-in for fetch: nothing leaves this machine, and the key is made up.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "")) { console.log("Refusing: DATABASE_URL must be a throwaway database on localhost."); process.exit(2); }
process.env.AUTH_SECRET ||= "eval-only-secret";
delete process.env.REDIS_URL;
delete process.env.GOOGLE_GENAI_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
const sorted: string[] = [];
let listened = 0, heard = "", sort: string | number = "";
const real = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!/generativelanguage\.googleapis\.com/.test(u)) return /localhost|127\.0\.0\.1/.test(u) ? real(input as string, init) : new Response("", { status: 404 });
  const body = String(init?.body ?? "{}"), sound = /"audio\/mp3"/.test(body);
  if (sound) listened++; else sorted.push(body);
  const a = sound ? heard : sort;
  if (typeof a === "number" || !a) return Response.json({ error: { code: a || 400, message: "API key not valid", status: "X" } }, { status: Number(a) || 400 });
  return Response.json({ candidates: [{ content: { role: "model", parts: [{ text: a }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 40 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting } = await import("../src/lib/settings");
const { makeApprovalLink, shareToken } = await import("../src/lib/share-links");
const { ASK_KIND } = await import("../src/lib/ask-expert");
const { LIMITS } = await import("../src/lib/rate-limit");
const { POST } = await import("../src/app/api/blog/answers-said/route");
let pass = 0, fail = 0;
const check = (what: string, ok: boolean, got?: unknown) => { if (ok) { pass++; return; } fail++; console.log(`✗ ${what}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 700)}`}`); };

const own = (await import("ffmpeg-static").then((m) => m.default as unknown as string, () => null)) ?? "ffmpeg";
const dir = mkdtempSync(join(os.tmpdir(), "mys-rec-eval-"));
const make = (name: string, filter: string, seconds: number) => {
  const f = join(dir, name);
  execFileSync(existsSync(own) ? own : "ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", filter, "-t", String(seconds), "-b:a", "16k", f]);
  return readFileSync(f);
};
const talk = make("talk.mp3", "aevalsrc=exprs='0.4*sin(2*PI*300*t)*lt(mod(t\\,5)\\,4)':s=8000", 20);

type Done = { type: string; problem?: string; answers?: Record<string, string>; rest?: string; unclear?: number; got?: number; unsorted?: boolean; again?: boolean };
let id = 0;
const sendAll = async (token: string, bytes: Buffer, step = 30_000, name = "memo.mp3", size = bytes.length, type = "audio/mpeg"): Promise<{ done: Done; lines: string[] }> => {
  const num = `eval-${Date.now()}-${++id}`, lines: string[] = [];
  for (let at = 0; at < bytes.length; at += step) {
    const r = await POST(new Request(`http://localhost/api/blog/answers-said?${new URLSearchParams({ id: num, name, type, size: String(size), at: String(at) })}`, { method: "POST", headers: { "x-answer-link": token }, body: new Uint8Array(bytes.subarray(at, at + step)) }));
    const got = (await r.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l) as Done & { line?: string });
    lines.push(...got.flatMap((g) => g.line ?? []));
    if (got.at(-1)!.type === "done") return { done: got.at(-1)!, lines };
  }
  return { done: { type: "never" }, lines };
};
const tag = Date.now();
const user = await db.user.create({ data: { email: `said-${tag}@example.com`, name: "Ana Admin" } });
const ws = await db.workspace.create({ data: { name: `Said ${tag}`, memberships: { create: [{ userId: user.id, role: "ADMIN" }] } } });
const q = (...x: string[]) => JSON.stringify(x.map((t) => ({ q: t, intakeId: "cases" })));
try {
  const post = await db.blogPost.create({ data: { workspaceId: ws.id, title: "Rest the dough", status: "draft_review", body: "<p>Text.</p>" } });
  const finding = (k: string, questions: string) => db.blogFinding.create({ data: { workspaceId: ws.id, postId: post.id, source: "eeat", kind: "knowledge", title: k, questions, fingerprint: k } });
  const f1 = await finding("Rest", q("How long do you rest it?", "How much flour is wasted?"));
  const link = (await makeApprovalLink({ workspaceId: ws.id, kind: ASK_KIND, targetKey: post.id, label: "Kira", days: 14, userId: user.id })).id;
  const f2 = await finding("Later", q("Asked after the link was made?"));
  const token = shareToken(link);

  let r = await sendAll(token, talk);
  check("⚠ without a key they are asked to type, and not told why", /^Recordings can't be listened to just now\. Please type/.test(r.done.problem ?? "") && !listened, r);
  await setWorkspaceSetting(ws.id, "api_key:google", "AIza-made-up-key-for-the-eval-0123456789");
  await db.workspace.update({ where: { id: ws.id }, data: { defaultModel: "gemini-flash" } });

  heard = "How long do you rest it? We rest it for 18 hours. We waste 2 kilos [unclear] a week. Our oven is from 1961.";
  sort = '{"answers":[{"question":1,"sentences":[2]},{"question":2,"sentences":[3]}],"aside":[1,4]}';
  r = await sendAll(token, talk);
  check("it arrives in pieces, and each answer is at its question", r.done.answers?.[`${f1.id}:0`] === "We rest it for 18 hours." && r.done.answers?.[`${f1.id}:1`] === "We waste 2 kilos [unclear] a week.", r);
  check("what fits nowhere comes back beside them", r.done.rest === "Our oven is from 1961." && r.done.unclear === 1, r.done);
  check("they see how far it is", r.lines.some((l) => /^Listening to 20 seconds/.test(l)) && r.lines.includes("Putting each answer in its box…"), r.lines);
  check("the AI gets the questions of the link only", /How much flour/.test(sorted[0]) && !/Asked after the link/.test(sorted[0]) && !r.done.answers?.[`${f2.id}:0`]);
  const row = await db.blogFinding.findUnique({ where: { id: f1.id } });
  check("⚠ nothing is saved by it, and the link stays open", row?.suggested === null && row.status === "open" && (await db.shareLink.findUnique({ where: { id: link } }))?.revokedAt === null, row);
  const used = await db.usageLog.findMany({ where: { workspaceId: ws.id }, select: { purpose: true } });
  check("both calls are in the workspace's AI use", ["article.recording", "article.said"].every((p) => used.some((u) => u.purpose === p)), used);

  sort = 400;
  r = await sendAll(token, talk);
  check("⚠ nobody sorted it: every word comes back, in no box", !!r.done.answers && !Object.keys(r.done.answers).length && r.done.rest === heard && r.done.unsorted === true, r.done);
  const before = listened;
  r = await sendAll(token, make("far.mp3", "aevalsrc=exprs='0.006*sin(2*PI*300*t)*lt(mod(t\\,5)\\,4)':s=8000", 20));
  check("⚠ someone far from the microphone is heard, not called silent", listened === before + 1 && r.done.rest === heard, r.done);
  heard = "";
  r = await sendAll(token, talk);
  check("…and the same recording may be tried again", r.done.again === true, r.done);
  check("⚠ a refused key isn't told to somebody outside", r.done.problem === "Recordings can't be listened to just now. Please type your answers.", r.done);
  r = await sendAll(token, make("quiet.mp3", "anullsrc=r=8000:cl=mono", 5));
  check("a silent recording is named as that", /it is silent/.test(r.done.problem ?? "") && !r.done.again, r.done);
  r = await sendAll(token, Buffer.from("nothing"), 100, "notes.pdf", 7, "application/pdf");
  check("a document isn't listened to", /isn't a recording/.test(r.done.problem ?? ""));
  r = await sendAll(token, talk, 30_000, "memo.mp3", 101 * 1024 * 1024);
  check("over 100 MB is refused at its first piece", /is over 100 MB/.test(r.done.problem ?? ""), r.done);
  const was = listened;
  r = await sendAll(token, make("long.mp3", "aevalsrc=exprs='0.4*sin(2*PI*300*t)':s=8000", 1900), 500_000);
  check("over half an hour is refused before the AI is asked", /up to 30 minutes can be listened to\. Send it in parts/.test(r.done.problem ?? "") && listened === was, r.done);

  for (let i = 0; i < LIMITS.recordingsPerLink.limit; i++) r = await sendAll(token, Buffer.from("no sound"), 100);
  check("⚠ a link can't be made to listen without end", /as much as can be listened to in one day/.test(r.done.problem ?? ""), r.done);
  check("a made-up link gets nothing", /doesn't open any more/.test((await sendAll(`${link}.wrong`, talk)).done.problem ?? ""));
  await db.shareLink.update({ where: { id: link }, data: { revokedAt: new Date() } });
  check("⚠ nor does one turned off", /doesn't open any more/.test((await sendAll(token, talk)).done.problem ?? "") && listened === was);
  check("the recordings are gone from this machine", !readdirSync(os.tmpdir()).some((d) => d.startsWith("mys-rec-") && !d.startsWith("mys-rec-eval-")), readdirSync(os.tmpdir()).filter((d) => d.startsWith("mys-rec-")));
} finally {
  await db.usageLog.deleteMany({ where: { workspaceId: ws.id } });
  await db.workspace.delete({ where: { id: ws.id } });
  await db.user.delete({ where: { id: user.id } });
  rmSync(dir, { recursive: true, force: true });
  await db.$disconnect();
}
console.log(fail ? `said-answers-db: ${fail} of ${pass + fail} failed` : `said-answers-db: all ${pass} passed`);
process.exit(fail ? 1 : 0);
