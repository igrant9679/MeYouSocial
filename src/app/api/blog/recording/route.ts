import { requireRole } from "@/lib/acl";
import { cleanNotes, NOTES_MAX } from "@/lib/article-notes-text";
import { aiStop } from "@/lib/press-says";
import { hit } from "@/lib/rate-limit";
import { addPiece, dropSound, noEars, writeDown } from "@/lib/recording";
import { isRecording, PIECE_BYTES, RECORDING_MAX, tooBigLine } from "@/lib/recording-text";

export const dynamic = "force-dynamic";
export const maxDuration = 900;

const HEAD = { "cache-control": "private, no-store, no-transform", "x-accel-buffering": "no" };
const say = (problem: string) => Response.json({ type: "done", problem }, { headers: HEAD });

/**
 * "Add a file" in an article's notes box, for a recording. It comes in pieces (`id`, `at`, `size`; the body is the piece itself), and the last
 * one is answered with one JSON line per step, then the words. They go into the box, where the person checks them: nothing is kept here.
 */
export async function POST(req: Request) {
  const { workspace, user } = await requireRole("EDITOR");
  const q = new URL(req.url).searchParams, id = q.get("id") ?? "", at = Number(q.get("at")), size = Number(q.get("size"));
  const name = (q.get("name") ?? "").slice(0, 80) || "The recording";
  if (!/^[\w-]{8,64}$/.test(id) || !Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(size) || size < 1) return say("No file arrived. Try again.");
  if (!isRecording(name, q.get("type") ?? "")) return say(`${name} isn't a recording.`);
  if (size > RECORDING_MAX) return say(tooBigLine(name));
  if (Number(req.headers.get("content-length") ?? 0) > PIECE_BYTES) return say("It didn't arrive whole. Add it again.");
  if (at === 0) {
    // Before the rest is sent for nothing.
    const stop = await aiStop(workspace.id) ?? await noEars(workspace.id);
    if (stop) return say(stop);
    if (!(await hit("recordingsPerUser", user.id)).ok) return say("That is a lot of recordings in one hour. Try again a little later.");
  }
  const bytes = Buffer.from(await req.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!bytes.length || bytes.length > PIECE_BYTES) return say("It didn't arrive whole. Add it again.");
  const got = await addPiece(`${workspace.id}:${user.id}:${id}`, at, size, bytes);
  if ("problem" in got) return say(`${name}: ${got.problem}`);
  if (!got.sound) return Response.json({ type: "more", got: got.got }, { headers: HEAD });
  const sound = got.sound;

  const enc = new TextEncoder();
  let left = false;
  const stream = new ReadableStream({
    async start(out) {
      const send = (o: unknown) => { try { out.enqueue(enc.encode(`${JSON.stringify(o)}\n`)); } catch { left = true; } };
      // A quiet connection is closed by what stands between us.
      const alive = setInterval(() => send({ type: "wait" }), 15_000);
      try {
        const r = await writeDown(workspace.id, sound, name, (line) => send({ type: "step", line }), () => left || req.signal.aborted);
        if ("problem" in r) send({ type: "done", problem: r.problem });
        else {
          const notes = cleanNotes(r.text);
          send({ type: "done", text: notes.slice(0, NOTES_MAX), note: notes.length > NOTES_MAX ? `${r.note} It is long: only its first 17,000 words or so are there.` : r.note });
        }
      } catch (e) {
        console.error("[recording]", e instanceof Error ? e.message : e);
        send({ type: "done", problem: `${name} couldn't be listened to just now. Try again.` });
      } finally {
        clearInterval(alive);
        await dropSound(sound);
        try { out.close(); } catch { /* they left */ }
      }
    },
    cancel() { left = true; },
  });
  return new Response(stream, { headers: { ...HEAD, "content-type": "application/x-ndjson; charset=utf-8" } });
}
