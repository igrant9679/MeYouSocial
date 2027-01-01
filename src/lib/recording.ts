import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getApiKey } from "@/lib/llm/keys";
import { clearProviderRefusal, recordProviderRefusal, refusalKind } from "@/lib/llm/provider-health";
import { parseFfmpegBanner } from "@/lib/media-probe";
import { noAnswerSays } from "@/lib/press-says";
import { gapsLine, heardLine, isSilent, lengthLine, liftBy, LISTEN_PROMPT, partsOfSound, RECORDING_MAX_MIN, silencesIn, tooLongLine, unclearIn, wordsHeard } from "@/lib/recording-text";
import { meterAi } from "@/lib/usage-meter";

/**
 * Writes a recording down (2027-01-01, lib/recording-text.ts). Google listens: it is the one of our AI providers that takes sound the way
 * the app already asks it. ⚠ The recording is a private conversation: it goes to a temporary folder, its sound to Google in pieces of ten
 * minutes, the words back to the person who sent it, and the folder is removed whatever happens. Nothing is stored and no word is logged.
 */

const MODEL = process.env.GOOGLE_LISTEN_MODEL ?? "gemini-flash-latest";
const ANSWER_MS = 4 * 60_000;
const AT_ONCE = 3;

export type Sound = { dir: string; file: string };
export const dropSound = (s: Sound) => fs.rm(s.dir, { recursive: true, force: true }).catch(() => {});

/**
 * Recordings on their way in, by person and number. ⚠ In pieces: the server takes one request for five minutes at most, and a meeting's video
 * over an ordinary line takes longer. This process's own memory and disk: a restart between two pieces means starting again, and is said.
 */
const coming = new Map<string, { sound: Sound; got: number; size: number }>();
const KEPT_MS = 60 * 60_000;

/** One more piece. `sound` once it is all there; a piece that comes again after a lost answer is not kept twice. */
export async function addPiece(key: string, at: number, size: number, bytes: Buffer): Promise<{ got: number; sound?: Sound } | { problem: string }> {
  let c = coming.get(key);
  if (!c && at > 0) return { problem: "Publisher was restarted while it arrived. Add it again." };
  if (!c) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mys-rec-"));
    c = { sound: { dir, file: path.join(dir, "in.bin") }, got: 0, size };
    coming.set(key, c);
    setTimeout(() => { if (coming.delete(key)) void dropSound({ dir, file: "" }); }, KEPT_MS).unref();
  }
  if (at + bytes.length <= c.got) return { got: c.got };
  if (at !== c.got || size !== c.size || c.got + bytes.length > size) return { problem: "It didn't arrive whole. Add it again." };
  await fs.appendFile(c.sound.file, bytes);
  c.got += bytes.length;
  if (c.got < c.size) return { got: c.got };
  coming.delete(key);
  return { got: c.got, sound: c.sound };
}

let bin: string | undefined;
async function ffmpeg(args: string[], timeout: number): Promise<{ ok: boolean; log: string }> {
  if (!bin) {
    const own = await import("ffmpeg-static").then((m) => (m.default ?? m) as unknown, () => null);
    bin = process.env.FFMPEG_PATH || (typeof own === "string" && await fs.access(own).then(() => true, () => false) ? own : "ffmpeg");
  }
  return new Promise((done) => execFile(bin!, ["-hide_banner", "-nostdin", ...args], { timeout, maxBuffer: 32 * 1024 * 1024 }, (err, _out, log) => done({ ok: !err, log: String(log ?? "") })));
}

async function listen(ai: import("@google/genai").GoogleGenAI, workspaceId: string, sound: Buffer): Promise<string | null> {
  for (let go = 0; go < 2; go++) {
    try {
      const out = await ai.models.generateContent({
        model: MODEL,
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/mp3", data: sound.toString("base64") } }, { text: LISTEN_PROMPT }] }],
        // Ten minutes of fast talk is about 3,000 tokens; the rest is what the model spends thinking.
        config: { temperature: 0, maxOutputTokens: 24_000, httpOptions: { timeout: ANSWER_MS } },
      });
      await meterAi({ workspaceId, action: "ai.text", provider: "google", model: MODEL, inputTokens: out.usageMetadata?.promptTokenCount, outputTokens: out.usageMetadata?.candidatesTokenCount, purpose: "article.recording" });
      await clearProviderRefusal(workspaceId, "google", MODEL).catch(() => {});
      const words = wordsHeard(out.text ?? "");
      // Cut off is not heard: half a piece would read as the whole of it.
      if (words !== null && (out.candidates?.[0]?.finishReason ?? "STOP") === "STOP") return words;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      await recordProviderRefusal(workspaceId, "google", why, MODEL).catch(() => {});
      console.warn(`[recording] google: ${why.slice(0, 200)}`);
      // A refusal is the same the second time.
      if (refusalKind(why)) return null;
    }
  }
  return null;
}

const googleKey = (workspaceId: string) => getApiKey("google", workspaceId).catch(() => "");
/** Why no recording can be listened to here; null when one can. */
export const noEars = async (workspaceId: string, instead = "paste the transcript"): Promise<string | null> =>
  (await googleKey(workspaceId)) ? null : `Listening to a recording needs a Google key for this workspace. An admin adds it under Settings → Keys. Or ${instead}.`;

export type Heard = { text: string; note: string; unclear: number; gaps: string } | { problem: string; /** The reason is the workspace's (its key, its provider), not the recording's. */ ours?: true };

/** `said` tells how far it is; `gone` says whether the person has left. */
export async function writeDown(workspaceId: string, sound: Sound, name: string, said: (line: string) => void, gone: () => boolean, maxMin = RECORDING_MAX_MIN): Promise<Heard> {
  const key = await googleKey(workspaceId);
  if (!key) return { problem: (await noEars(workspaceId)) ?? "", ours: true };
  const small = path.join(sound.dir, "small.mp3");
  const shrink = (first: string) => ffmpeg(["-i", sound.file, "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-af", `${first},silencedetect=noise=-38dB:d=0.35`, "-b:a", "32k", "-t", String(maxMin * 60 + 60), "-y", small], 5 * 60_000);
  let { ok, log } = await shrink("volumedetect");
  const seconds = parseFfmpegBanner(log)?.durationSec ?? 0;
  if (seconds > maxMin * 60 + 30) return { problem: tooLongLine(name, seconds, maxMin) };
  if (!ok) return { problem: /matches no streams|does not contain any stream/i.test(log) && /Stream #/.test(log) ? `${name} has no sound in it.` : `${name} couldn't be read as a recording. Save it as MP3, M4A or MP4 and add it again.` };
  // A browser's own recording names no length in its head: what was written does.
  const long = seconds || (await fs.stat(small)).size / 4000;
  const lift = liftBy(log, isSilent(silencesIn(log, long), long));
  if (lift) {
    const louder = await shrink(`volume=${lift}dB,alimiter=limit=0.9`);
    if (louder.ok) ({ ok, log } = louder);
  }
  const silences = silencesIn(log, long);
  if (isSilent(silences, long)) return { problem: `Nobody says anything in ${name}: it is silent.` };

  const parts = partsOfSound(long, silences);
  const { GoogleGenAI } = await import("@google/genai");
  const ai = new GoogleGenAI({ apiKey: key });
  const heard: (string | null)[] = parts.map(() => null);
  let next = 0, done = 0, refused = false;
  const tell = () => said(parts.length > 1 ? `Listening to ${lengthLine(long)}, a few minutes' work: ${done} of ${parts.length} parts done…` : `Listening to ${lengthLine(long)}…`);
  tell();
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, parts.length) }, async () => {
    while (next < parts.length && !gone() && !refused) {
      const i = next++, p = parts[i], piece = path.join(sound.dir, `${i}.mp3`);
      const cut = await ffmpeg(["-ss", p.start.toFixed(2), "-t", (p.end - p.start).toFixed(2), "-i", small, "-c", "copy", "-y", piece], 60_000);
      if (cut.ok) heard[i] = await listen(ai, workspaceId, await fs.readFile(piece));
      // The first answer tells whether any will come.
      if (heard[i] === null && done === 0) refused = true;
      done++;
      tell();
    }
  }));
  if (heard.every((h) => h === null)) return { problem: await noAnswerSays(workspaceId, `${name} couldn't be listened to.`), ours: true };
  const text = heard.filter(Boolean).join("\n");
  if (!text) return { problem: `Nobody can be heard speaking in ${name}.` };
  const missed = parts.filter((_, i) => heard[i] === null), unclear = unclearIn(text);
  return { text, note: heardLine(name, long, missed, unclear), unclear, gaps: gapsLine(missed) };
}
