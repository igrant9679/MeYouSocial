"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Mic, Paperclip, Square } from "lucide-react";
import { MIC_ON_PAGES } from "@/lib/mic";
import { isRecording, RECORDING_ACCEPT } from "@/lib/recording-text";
import { addedTo, onlyWaiting, SAID_MAX, SAID_MAX_MIN, saidLine, type SaidResult } from "@/lib/said-answers";
import { sendRecording } from "@/lib/send-recording";
import { CAME_BACK } from "@/lib/typed-keep";

type Reply = Partial<SaidResult> & { unclear?: number; gaps?: string; unsorted?: boolean; problem?: string; again?: boolean };

const boxOf = (key: string) => document.querySelector<HTMLTextAreaElement>(`[data-answer-for="${CSS.escape(key)}"] textarea`);
/** As if it were typed: what this tab keeps, and React, both listen for that. */
function write(box: HTMLTextAreaElement, words: string, over: boolean) {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, words);
  box.dispatchEvent(over ? new CustomEvent("input", { bubbles: true, detail: CAME_BACK }) : new Event("input", { bubbles: true }));
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Over an article's open questions: answer them all aloud in one recording, and read what was said in the boxes (lib/said-answers.ts).
 * For an editor (`postId`), or for a colleague with the link (`token`). ⚠ A recording that couldn't be sent stays here until it is, or can be
 * saved: nobody says it twice because a phone lost its line.
 */
export function SayAnswers({ postId, token, press }: { postId?: string; token?: string; /** The button that keeps or sends the boxes. */ press: string }) {
  const root = useRef<HTMLDivElement>(null), pick = useRef<HTMLInputElement>(null), rec = useRef<MediaRecorder | null>(null), left = useRef<AbortController | null>(null), hearing = useRef<{ file: File; made: boolean } | null>(null);
  const [state, setState] = useState<"idle" | "asking" | "recording" | "listening">("idle");
  const [line, setLine] = useState("");
  const [said, setSaid] = useState<{ bad: boolean; text: string; rest?: string } | null>(null);
  /** One that can be tried again. `made` here, so it is nowhere else. */
  const [unsent, setUnsent] = useState<{ file: File; made: boolean } | null>(null);
  /** Words nobody has read stand in the boxes: the Inbox's key A asks first (InboxKeys). */
  const [unread, setUnread] = useState(false);
  const [secs, setSecs] = useState(0);
  const [quiet, setQuiet] = useState(false);
  useEffect(() => () => { left.current?.abort(); const r = rec.current; if (r) { r.onstop = null; r.stream.getTracks().forEach((t) => t.stop()); } }, []);

  const busy = state !== "idle", atRisk = busy || !!unsent?.made;
  useEffect(() => {
    if (!atRisk) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    // ⚠ Nothing leads away meanwhile: no form, and no link (the Inbox's J and K press those). What is being said would be gone.
    const hold = (e: Event) => {
      const link = e.type === "click" ? (e.target as Element | null)?.closest?.("a[href]") : null;
      if ((state !== "recording" && state !== "listening") || e.type === "click" && (!link || link.getAttribute("target") === "_blank" || (e as MouseEvent).ctrlKey || (e as MouseEvent).metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      setSaid({ bad: true, text: state === "recording" ? "You are still recording. Press Stop first." : "What you said isn't in the boxes yet. Wait a moment, or press Cancel." });
      root.current?.scrollIntoView({ block: "center" });
    };
    window.addEventListener("beforeunload", ask);
    window.addEventListener("submit", hold, true);
    window.addEventListener("click", hold, true);
    return () => { window.removeEventListener("beforeunload", ask); window.removeEventListener("submit", hold, true); window.removeEventListener("click", hold, true); };
  }, [atRisk, state]);

  async function send(f: File, made = false) {
    setSaid(null);
    if (!isRecording(f.name, f.type)) return setSaid({ bad: true, text: `${f.name} isn't a recording. Choose a voice memo or a video.` });
    if (f.size > SAID_MAX) return setSaid({ bad: true, text: `${f.name} is over 100 MB. Save only its sound (MP3 or M4A), or record your answers in two parts.` });
    setState("listening");
    setUnsent(null);
    hearing.current = { file: f, made };
    left.current = new AbortController();
    const r = await sendRecording<Reply>(token ? "/api/blog/answers-said" : `/api/blog/answers-said?postId=${encodeURIComponent(postId ?? "")}`, f, setLine, left.current.signal, token ? { "x-answer-link": token } : {}).catch((): Reply => ({ problem: `${f.name} couldn't be listened to just now. Try again.`, again: true }));
    if (left.current.signal.aborted) return;
    setState("idle");
    root.current?.scrollIntoView({ block: "center" });
    if (!("answers" in r) || !r.answers) { if (made || r.again) setUnsent({ file: f, made }); return setSaid({ bad: true, text: r.problem ?? "It couldn't be listened to just now. Try again." }); }
    let rest = r.rest ?? "", filled = 0, first: HTMLTextAreaElement | null = null;
    for (const [key, words] of Object.entries(r.answers)) {
      const box = boxOf(key), over = !!box && onlyWaiting(box) && !box.value.includes(words), next = box && (over ? words : addedTo(box.value, words));
      // The question was closed meanwhile, or its box is full.
      if (!box || next === null) { rest = `${rest} ${words}`.trim(); continue; }
      write(box, next!, over);
      first ??= box;
      filled++;
    }
    const asked = document.querySelectorAll("[data-answer-for]").length;
    setSaid({ bad: !filled, text: saidLine({ filled, asked, unclear: r.unclear ?? 0, gaps: r.gaps ?? "", press, unsorted: r.unsorted }), rest });
    if (filled) setUnread(true);
    if (r.unsorted) setUnsent({ file: f, made });
  }

  async function record() {
    setSaid(null);
    setState("asking");
    let sound: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw new Error("This browser can't record. Record it with your phone, then add the recording.");
      sound = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(sound, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64_000 }), got: Blob[] = [];
      const ctx = new AudioContext(), ear = ctx.createAnalyser(), wave = new Uint8Array(ear.fftSize), t0 = Date.now();
      ctx.createMediaStreamSource(sound).connect(ear);
      let heard = 0;
      // A screen that goes dark stops the recording on a phone.
      const awake = navigator.wakeLock?.request("screen").catch(() => null);
      const tick = setInterval(() => {
        ear.getByteTimeDomainData(wave);
        if (wave.some((v) => Math.abs(v - 128) > 4)) heard = Date.now();
        const s = Math.floor((Date.now() - t0) / 1000);
        setSecs(s);
        setQuiet(s >= 6 && !heard);
        if (s >= SAID_MAX_MIN * 60) r.stop();
      }, 250);
      r.ondataavailable = (e) => { if (e.data.size) got.push(e.data); };
      // Also when a call comes in, or the microphone is pulled out: what was said until then counts.
      r.onstop = () => {
        clearInterval(tick);
        void ctx.close();
        void awake?.then((l) => l?.release());
        r.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
        if (!got.length) { setState("idle"); return setSaid({ bad: true, text: "Nothing was recorded. Check the microphone, then press Record again." }); }
        const type = (r.mimeType || "audio/webm").split(";")[0];
        void send(new File(got, `your recording.${type.includes("mp4") ? "m4a" : "webm"}`, { type }), true);
      };
      r.start(1000);
      rec.current = r;
      setSecs(0);
      setQuiet(false);
      setState("recording");
    } catch (e) {
      sound?.getTracks().forEach((t) => t.stop());
      const name = e instanceof Error ? e.name : "";
      setState("idle");
      setSaid({ bad: true, text: name === "NotAllowedError" ? "The microphone was refused. Allow it beside the page's address, then press Record again. Or add a recording."
        : name === "NotFoundError" ? "No microphone was found. Record it with your phone, then add the recording."
        : name === "NotReadableError" ? "Another app is using the microphone. Close it, then press Record again."
        : e instanceof Error && name === "Error" ? e.message : "The microphone couldn't be opened. Record it with your phone, then add the recording." });
    }
  }

  function cancel() {
    left.current?.abort();
    setState("idle");
    setUnsent(hearing.current);
    setSaid({ bad: false, text: "Stopped. Nothing was put in the boxes." });
  }

  const save = () => {
    if (!unsent) return;
    const url = URL.createObjectURL(unsent.file), a = Object.assign(document.createElement("a"), { href: url, download: unsent.file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  return (
    <div ref={root} className="rounded-lg border border-[var(--line)] p-3 flex flex-col gap-2" data-say-answers={state} data-said-unread={unread || undefined}>
      <p className="text-sm font-semibold m-0">Rather say it than type it?</p>
      <p className="text-xs m-0 text-[var(--mute)]">
        {MIC_ON_PAGES
          ? "Press Record and answer the questions below aloud, in any order. What you say comes into the boxes for you to check."
          : "Record yourself answering the questions below, in any order, for example with your phone's voice memos. Add the recording here, and what you said comes into the boxes for you to check."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {MIC_ON_PAGES && <button type="button" className="btn sm" onClick={record} disabled={busy}><Mic className="w-3.5 h-3.5" aria-hidden /> Record</button>}
        <button type="button" className="btn sm" onClick={() => pick.current?.click()} disabled={busy} aria-busy={state === "listening"}>
          {state === "listening" ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Paperclip className="w-3.5 h-3.5" aria-hidden />} {state === "listening" ? "Listening…" : "Add a recording"}
        </button>
        {state === "listening" && <button type="button" className="btn sm" onClick={cancel}>Cancel</button>}
        <input ref={pick} type="file" accept={`audio/*,${RECORDING_ACCEPT}`} className="sr-only" tabIndex={-1} aria-label="A recording of the answers" onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void send(f); }} />
        <span className="text-2xs text-[var(--mute)]">{state === "listening" ? `${line} Stay on this page.` : `Up to ${SAID_MAX_MIN} minutes. Google's AI listens to it, and the recording isn't kept.`}</span>
      </div>
      <p role="status" className="text-xs m-0 empty:hidden" style={said?.bad ? { color: "var(--rose-on)" } : undefined} data-said-line>{said?.text ?? ""}</p>
      {unsent && !busy && (
        <div className="flex flex-wrap gap-2" data-unsent>
          <button type="button" className="btn sm" onClick={() => void send(unsent.file, unsent.made)}>Try again</button>
          {unsent.made && <button type="button" className="btn sm" onClick={save}>Save the recording</button>}
        </div>
      )}
      {said?.rest && (
        <details className="text-xs" open={said.bad} data-said-rest>
          <summary className="cursor-pointer">Also said, but in no box</summary>
          <p className="m-0 mt-1 whitespace-pre-wrap break-words">{said.rest}</p>
        </details>
      )}
      {state === "recording" && createPortal(
        <div className="fixed inset-x-3 bottom-20 md:bottom-6 z-50 mx-auto max-w-md rounded-xl border border-[var(--line-2)] bg-[var(--panel)] shadow-lg p-3 flex items-center gap-3" data-recording-bar>
          <span className="w-2.5 h-2.5 rounded-full shrink-0 animate-pulse" style={{ background: "var(--rose)" }} aria-hidden />
          <span role={quiet ? "alert" : undefined} className="text-sm flex-1 min-w-0" style={quiet ? { color: "var(--rose-on)" } : undefined}>{quiet ? "Nothing is heard. Is the microphone on?" : <>Recording <span className="tabular-nums">{clock(secs)}</span>. Read a question, then answer it.</>}</span>
          <button type="button" className="btn primary" onClick={() => rec.current?.stop()}><Square className="w-3.5 h-3.5" aria-hidden /> Stop</button>
        </div>, document.body)}
    </div>
  );
}
