import { addPiece, dropSound, type Sound } from "@/lib/recording";
import { isRecording, PIECE_BYTES } from "@/lib/recording-text";

/**
 * A recording on its way in, for the routes that listen to one. It comes in pieces (`id`, `at`, `size`; the body is the piece itself), and the
 * last one is answered with one JSON line per step, then the result.
 */

const HEAD = { "cache-control": "private, no-store, no-transform", "x-accel-buffering": "no", "x-robots-tag": "noindex" };
/** `again`: the same recording may do next time. */
export const recordingSays = (problem: string, again = false) => Response.json({ type: "done", problem, ...(again ? { again } : {}) }, { headers: HEAD });

export async function takeRecording(req: Request, i: {
  /** Whose it is: two people's pieces never meet. */ whose: string;
  max: number; tooBig: (name: string) => string;
  /** Asked before the first piece is kept: the reason not to listen, or null. */ stop: () => Promise<string | null>;
  listen: (sound: Sound, name: string, tell: (line: string) => void, gone: () => boolean) => Promise<object>;
}): Promise<Response> {
  const q = new URL(req.url).searchParams, id = q.get("id") ?? "", at = Number(q.get("at")), size = Number(q.get("size"));
  const name = (q.get("name") ?? "").slice(0, 80) || "The recording";
  if (!/^[\w-]{8,64}$/.test(id) || !Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(size) || size < 1) return recordingSays("No file arrived. Try again.");
  if (!isRecording(name, q.get("type") ?? "")) return recordingSays(`${name} isn't a recording.`);
  if (size > i.max) return recordingSays(i.tooBig(name));
  if (Number(req.headers.get("content-length") ?? 0) > PIECE_BYTES) return recordingSays("It didn't arrive whole. Add it again.", true);
  if (at === 0) {
    // Before the rest is sent for nothing.
    const stop = await i.stop();
    if (stop) return recordingSays(stop, true);
  }
  const bytes = Buffer.from(await req.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!bytes.length || bytes.length > PIECE_BYTES) return recordingSays("It didn't arrive whole. Add it again.", true);
  const got = await addPiece(`${i.whose}:${id}`, at, size, bytes);
  if ("problem" in got) return recordingSays(`${name}: ${got.problem}`, true);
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
        send({ ...(await i.listen(sound, name, (line) => send({ type: "step", line }), () => left || req.signal.aborted)), type: "done" });
      } catch (e) {
        console.error("[recording]", e instanceof Error ? e.message : e);
        send({ type: "done", problem: `${name} couldn't be listened to just now. Try again.`, again: true });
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
