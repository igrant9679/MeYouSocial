// A recording written down with the real ffmpeg, against a real database (2027-01-01). src/lib/recording.ts and its route's pieces.
//
//   DATABASE_URL=<a THROWAWAY database> npx tsx scripts/recording-db-eval.mts   (npm run eval:recording-db)
//
// ⚠ It writes and deletes its own workspace. It refuses a URL that isn't localhost. Google is a stand-in for fetch: nothing leaves this
// machine, and the key is made up. The sounds are made here.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) {
  console.log("Refusing: DATABASE_URL must be a throwaway database on localhost.");
  process.exit(2);
}
let heard: number[] = [], answers: (string | number | { cut: string })[] = [];
/** The pieces are asked at once, in no fixed order: what each says is told by its length. */
let byLength: ((seconds: number) => string | { cut: string }) | null = null;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const u = String(input instanceof Request ? input.url : input);
  if (!/generativelanguage\.googleapis\.com/.test(u)) return /localhost|127\.0\.0\.1/.test(u) ? realFetch(input as string, init) : new Response("", { status: 404 });
  const body = JSON.parse(String(init?.body ?? "{}")) as { contents: { parts: { inlineData?: { mimeType: string; data: string } }[] }[] };
  const sound = body.contents[0].parts.find((p) => p.inlineData)?.inlineData;
  heard.push(sound?.mimeType === "audio/mp3" ? Math.round(Buffer.from(sound.data, "base64").length / 4000) : -1);
  const a = byLength?.(heard.at(-1)!) ?? answers.shift() ?? "Something was said.";
  if (typeof a === "number") return Response.json({ error: { code: a, message: a === 400 ? "API key not valid" : "busy", status: "X" } }, { status: a });
  const text = typeof a === "string" ? a : a.cut;
  return Response.json({ candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: typeof a === "string" ? "STOP" : "MAX_TOKENS" }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 40 } });
}) as typeof fetch;

const { db } = await import("../src/lib/db");
const { setWorkspaceSetting } = await import("../src/lib/settings");
const { addPiece, dropSound, writeDown } = await import("../src/lib/recording");
const { providerRefusals } = await import("../src/lib/llm/provider-health");
let pass = 0, fail = 0;
function check(name: string, ok: boolean, got?: unknown) {
  if (ok) { pass++; return; }
  fail++;
  console.log(`✗ ${name}${got === undefined ? "" : ` — ${JSON.stringify(got).slice(0, 700)}`}`);
}
const ffmpeg = (await import("ffmpeg-static").then((m) => m.default as unknown as string, () => null)) ?? "ffmpeg";
const dir = mkdtempSync(join(os.tmpdir(), "mys-rec-eval-"));
const bin = existsSync(ffmpeg) ? ffmpeg : "ffmpeg";
/** Beeps with a pause every five seconds: sound a machine can cut. */
const make = (name: string, seconds: number, extra: string[] = []) => {
  const f = join(dir, name);
  execFileSync(bin, ["-v", "error", "-y", "-f", "lavfi", "-i", `aevalsrc=exprs='0.4*sin(2*PI*300*t)*max(lt(mod(t\\,5)\\,4)\\,between(t\\,530\\,610))':s=8000:d=${seconds}`, ...extra, f]);
  return readFileSync(f);
};
const ws = await db.workspace.create({ data: { name: `Recording eval ${Date.now().toString(36)}` } });
let n = 0;
/** All of it in pieces of `step`, as the browser sends it. */
const sendIn = async (bytes: Buffer, step = 50_000) => {
  const key = `k${++n}`;
  for (let at = 0; at < bytes.length; at += step) {
    const r = await addPiece(key, at, bytes.length, bytes.subarray(at, at + step));
    if ("problem" in r) return r;
    if (r.sound) return r.sound;
  }
  return { problem: "never whole" };
};
const listenTo = async (bytes: Buffer, name: string, gone = () => false) => {
  heard = [];
  const s = await sendIn(bytes);
  if ("problem" in s) return { ...s, said: [] as string[], file: "" };
  const said: string[] = [];
  const r = await writeDown(ws.id, s, name, (l) => said.push(l), gone);
  await dropSound(s);
  return { ...r, said, file: s.dir } as { text?: string; note?: string; problem?: string; said: string[]; file: string };
};
try {
  const short = make("short.mp3", 20);
  delete process.env.GOOGLE_GENAI_API_KEY;
  let r = await listenTo(short, "short.mp3");
  check("without a Google key it says what is needed, and nothing is asked", /needs a Google key/.test(r.problem ?? "") && !heard.length, r);
  await setWorkspaceSetting(ws.id, "api_key:google", "AIza-made-up-key-for-this-eval-only");

  answers = ["We waste 12% less flour.\nSince when?"];
  r = await listenTo(short, "short.mp3");
  check("a short one: one piece, its words, and the line for the person", r.text === "We waste 12% less flour.\nSince when?" && /short\.mp3 \(20 seconds\)/.test(r.note ?? "") && heard.length === 1 && Math.abs(heard[0] - 20) < 3, { r, heard });
  check("⚠ the folder is gone afterwards", !!r.file && !existsSync(r.file));
  const used = await db.usageLog.findFirst({ where: { workspaceId: ws.id, purpose: "article.recording" } });
  check("the listening is counted in Usage", used?.inputTokens === 900 && used.provider === "google", used);

  const long = make("long.m4a", 1500, ["-c:a", "aac", "-b:a", "24k"]);
  const which = (s: number) => (s > 560 ? "Second part." : s > 450 ? "First part." : "Third part.");
  byLength = which;
  r = await listenTo(long, "long.m4a");
  check("twenty-five minutes: three pieces, in order, all of it heard", heard.length === 3 && Math.abs(heard.reduce((a, b) => a + b, 0) - 1500) < 8 && r.text === "First part.\nSecond part.\nThird part.", { r, heard });
  check("how far it is, is told", r.said[0] === "Listening to 25 minutes, a few minutes' work: 0 of 3 parts done…" && r.said.at(-1) === "Listening to 25 minutes, a few minutes' work: 3 of 3 parts done…", r.said);

  byLength = (s) => (s > 560 ? { cut: "Half of the sec" } : which(s));
  r = await listenTo(long, "long.m4a");
  check("⚠ an answer that was cut off is never passed off as the whole: asked again, then named with its minutes", r.text === "First part.\nThird part." && /Missing, because the AI gave no answer: from minute 9 to 19/.test(r.note ?? "") && heard.length === 4, { r, heard });
  byLength = null;

  answers = [400, 400, 400];
  r = await listenTo(short, "short.mp3");
  check("a refused key is said, asked once, and the Inbox can name it", /short\.mp3 couldn't be listened to\./.test(r.problem ?? "") && /Google/.test(r.problem ?? "") && heard.length === 1 && (await providerRefusals(ws.id)).some((x) => x.provider === "google"), { r, heard });
  answers = ["Back again."];
  r = await listenTo(short, "short.mp3");
  check("an answer ends the refusal", r.text === "Back again." && !(await providerRefusals(ws.id)).length, r);
  answers = ["[no speech]"];
  r = await listenTo(short, "short.mp3");
  check("only noise: nobody can be heard", /Nobody can be heard speaking/.test(r.problem ?? ""), r);

  execFileSync(bin, ["-v", "error", "-y", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "20", join(dir, "silent.mp3")]);
  r = await listenTo(readFileSync(join(dir, "silent.mp3")), "silent.mp3");
  check("a silent one is never sent to the AI", /it is silent/.test(r.problem ?? "") && !heard.length, r);
  execFileSync(bin, ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=160x90", "-t", "2", "-an", join(dir, "mute.mp4")]);
  r = await listenTo(readFileSync(join(dir, "mute.mp4")), "mute.mp4");
  check("a video without sound is named as that", /has no sound in it/.test(r.problem ?? "") && !heard.length, r);
  r = await listenTo(Buffer.from("this is no recording"), "broken.mp3");
  check("a file that isn't a recording is refused", /couldn't be read as a recording/.test(r.problem ?? "") && !heard.length, r);
  r = await listenTo(make("huge.mp3", 7300, ["-b:a", "8k"]), "huge.mp3");
  check("over two hours is refused with its length, before the AI is asked", /is 122 minutes long, and up to 120/.test(r.problem ?? "") && !heard.length, r);
  r = await listenTo(long, "long.m4a", () => true);
  check("⚠ a person who left costs nothing more", !heard.length, heard);

  const b = Buffer.from("0123456789");
  await addPiece("p", 0, 10, b.subarray(0, 4));
  check("a piece that comes again isn't kept twice", JSON.stringify(await addPiece("p", 0, 10, b.subarray(0, 4))) === '{"got":4}');
  const last = await addPiece("p", 4, 10, b.subarray(4));
  check("…and the file is whole", "sound" in last && !!last.sound && readFileSync(last.sound.file, "utf8") === "0123456789");
  if ("sound" in last && last.sound) await dropSound(last.sound);
  check("a piece in the wrong place, and one after a restart, are said", "problem" in await addPiece("q", 4, 10, b.subarray(4)) && !("problem" in await addPiece("r", 0, 10, b.subarray(0, 2))) && "problem" in await addPiece("r", 5, 10, b.subarray(5)));
} finally {
  await db.usageLog.deleteMany({ where: { workspaceId: ws.id } });
  await db.workspace.delete({ where: { id: ws.id } });
  rmSync(dir, { recursive: true, force: true });
  for (const d of readdirSync(os.tmpdir()).filter((x) => x.startsWith("mys-rec-"))) rmSync(join(os.tmpdir(), d), { recursive: true, force: true });
  await db.$disconnect();
}
console.log(fail ? `recording-db: ${fail} of ${pass + fail} failed` : `recording-db: all ${pass} passed`);
process.exit(fail ? 1 : 0);
