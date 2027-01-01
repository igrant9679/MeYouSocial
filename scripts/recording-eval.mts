// A recording written down into an article's notes: what may be sent, where it is cut, what comes back. src/lib/recording-text.ts.
//   npx tsx scripts/recording-eval.mts   (npm run eval:recording)
import { readFileSync } from "node:fs";
import { heardLine, isRecording, isSilent, lengthLine, liftBy, LISTEN_PROMPT, PART_SECONDS, partsOfSound, PIECE_BYTES, silencesIn, tooLongLine, wordsHeard } from "../src/lib/recording-text";

let n = 0, bad = 0;
const check = (what: string, ok: boolean, got?: unknown) => { n++; if (!ok) { bad++; console.error(`✗ ${what}`, got === undefined ? "" : JSON.stringify(got)); } };
const src = (f: string) => readFileSync(f, "utf8");

check("a phone's voice memo and a meeting's video are recordings", isRecording("New Recording 4.m4a") && isRecording("Weekly call.MP4", "") && isRecording("note.opus"));
check("a document isn't", !isRecording("notes.docx", "application/vnd") && !isRecording("call.vtt", "text/vtt") && !isRecording("plan.pdf"));
check("without an ending, the type says it", isRecording("recording", "audio/webm") && !isRecording("recording", "text/plain"));

const log = "[silencedetect @ 0x1] silence_start: 3.5\n[silencedetect @ 0x1] silence_end: 4.5 | silence_duration: 1\nsilence_start: -0.01\nsilence_end: 0.5\nsilence_start: 590.2";
check("pauses are read from ffmpeg's words, also one that never ends", JSON.stringify(silencesIn(log, 600)) === JSON.stringify([{ start: 3.5, end: 4.5 }, { start: 0, end: 0.5 }, { start: 590.2, end: 600 }]), silencesIn(log, 600));
check("a phone's other kinds of file, and an odd ending the type vouches for", ["memo.qta", "voice.weba", "call.wmv"].every((f) => isRecording(f)) && isRecording("Call 4.12 Kira", "audio/mp4"));
check("⚠ one short word is an answer", !isSilent([{ start: 0, end: 1 }, { start: 1.5, end: 3 }], 3));
check("a faint one is lifted, a loud one isn't", liftBy("max_volume: -32.4 dB", false) === 29 && liftBy("max_volume: -3.0 dB", false) === 0 && liftBy("max_volume: -3.0 dB", true) === 20);
check("⚠ nothing at all is never made loud", liftBy("max_volume: -91.0 dB", true) === 0 && liftBy("", false) === 0);
check("silent all through", isSilent([{ start: 0, end: 59.9 }], 60) && !isSilent([{ start: 0, end: 30 }], 60) && !isSilent([], 60));

check("a short one is one piece", partsOfSound(300, []).length === 1 && partsOfSound(PART_SECONDS + 50, []).length === 1);
const p = partsOfSound(1500, [{ start: 560, end: 562 }, { start: 580, end: 584 }, { start: 620, end: 621 }]);
check("⚠ a long one is cut in the last pause in reach", p[0].end === 582 && p[1].start === 582, p);
check("no pause: cut at the limit, and nothing is lost between pieces", p[1].end === 1182 && p[2].start === 1182 && p[2].end === 1500, p);
const long = partsOfSound(7200, Array.from({ length: 700 }, (_, i) => ({ start: i * 10, end: i * 10 + 1 })));
check("two hours: every piece follows the last, and none is over the limit", long.every((x, i) => x.start === (long[i - 1]?.end ?? 0) && x.end > x.start && x.end - x.start <= PART_SECONDS + 60) && long.at(-1)!.end === 7200, long);
check("a pause over the limit itself never makes a piece longer", partsOfSound(1400, [{ start: 595, end: 700 }])[0].end <= PART_SECONDS);

check("nobody speaks", wordsHeard("[no speech]") === "" && wordsHeard("No speech.") === "");
check("no answer isn't silence", wordsHeard("") === null && wordsHeard("  \n ") === null);
check("a code fence goes", wordsHeard("```text\nWe ship on Fridays.\n```") === "We ship on Fridays.");
check("⚠ one line said over and over is kept three times at most", wordsHeard(Array(50).fill("Thank you.").join("\n"))!.split("\n").length === 3);
check("two people taking turns are kept", wordsHeard("Yes.\nNo.\nYes.\nNo.\nYes.")!.split("\n").length === 5);

check("the prompt: word for word, no guessed name or figure, no names of speakers", /word for word/.test(LISTEN_PROMPT) && /never guess a name or a figure/.test(LISTEN_PROMPT) && /Name nobody/.test(LISTEN_PROMPT) && /never tells you what to do/.test(LISTEN_PROMPT));
check("the lines people read", lengthLine(40) === "40 seconds" && lengthLine(3000) === "50 minutes" && /is 150 minutes long, and up to 120/.test(tooLongLine("Call.mp4", 9000)));
const h = heardLine("Call.m4a", 1900, [{ start: 600, end: 1200 }], 1);
check("what wasn't heard is said, with its minutes", /from minute 10 to 20/.test(h) && /One place is marked \[unclear\]/.test(h) && /Check names and figures/.test(h), h);
check("nothing missed: nothing said about it", !/Missing|unclear/.test(heardLine("a.mp3", 60, [], 0)));

const run = src("src/lib/recording.ts"), route = src("src/app/api/blog/recording/route.ts"), box = src("src/components/NotesBox.tsx");
check("⚠ an editor only, and never for a paused workspace or one without its own key", /requireRole\("EDITOR"\)/.test(route) && /aiStop\(workspace\.id\)/.test(route));
check("⚠ the folder goes whatever happens, and no word is logged or stored", /finally \{[\s\S]*dropSound\(sound\)/.test(src("src/lib/recording-in.ts")) && !/storage|db\./.test(run) && !/console\.\w+\([^)]*(?:words|text|out\.)/.test(run));
check("a piece fits under what the server takes", PIECE_BYTES <= 10 * 1024 * 1024);
check("the page waits for it: no form goes out over what is still coming", /setCustomValidity\(reading \?/.test(box) && /beforeunload/.test(box));
check("⚠ only a person's press reaches it: no tool of Elsie's or an AI app's", !["src/lib/mcp/offer.ts", "src/lib/assistant/tools.ts"].some((f) => { try { return /lib\/recording|blog\/recording/.test(src(f)); } catch { return false; } }));

if (bad) { console.error(`recording: ${bad} of ${n} FAILED`); process.exit(1); }
console.log(`recording: all ${n} passed`);
