"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Paperclip } from "lucide-react";
import { countWords } from "@/lib/canvas/duration";
import { NOTES_ACCEPT, NOTES_MAX, notesLine } from "@/lib/article-notes-text";
import { isRecording, PIECE_BYTES, RECORDING_ACCEPT, RECORDING_MAX, tooBigLine } from "@/lib/recording-text";

type Read = { text?: string; note?: string; problem?: string };

/** Sends a recording in pieces, then reads how far the listening is, a line at a time. */
async function hear(f: File, tell: (line: string) => void, left: AbortSignal): Promise<Read> {
  const id = crypto.randomUUID(), broke = { problem: `${f.name}: the connection broke off before it was written down. Try again.` };
  const address = (at: number) => `/api/blog/recording?${new URLSearchParams({ id, name: f.name, type: f.type, size: String(f.size), at: String(at) })}`;
  for (let at = 0; at < f.size; at += PIECE_BYTES) {
    tell(f.size > PIECE_BYTES ? `Sending ${f.name}: ${Math.floor((100 * at) / f.size)}%` : `Sending ${f.name}…`);
    let r: Response | null = null;
    // A phone loses its line for a moment: the same piece again, which the server keeps once.
    for (let go = 0; !r && go < 3 && !left.aborted; go++) {
      r = await fetch(address(at), { method: "POST", body: f.slice(at, at + PIECE_BYTES), headers: { "content-type": "application/octet-stream" }, signal: left }).catch(() => null);
      if (!r) await new Promise((x) => setTimeout(x, 1500 * (go + 1)));
    }
    if (!r?.ok || !r.body) return broke;
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        rest += value ?? "";
        const lines = rest.split("\n");
        rest = done ? "" : lines.pop() ?? "";
        for (const l of lines.filter(Boolean)) {
          const o = JSON.parse(l) as Read & { type: string; line?: string };
          if (o.type === "step" && o.line) tell(o.line);
          if (o.type === "done") return o;
        }
        if (done) break;
      }
    } catch { return broke; }
  }
  return broke;
}

/** What an article is written from: a box to paste into, and a file read into it, so a person sees the words before anything is kept (lib/article-notes-text.ts). Sits in a form with `data-keep`. */
export function NotesBox({ value = "", rows = 6, label, hint }: { value?: string; rows?: number; label: string; hint: string }) {
  const id = useId(), box = useRef<HTMLTextAreaElement>(null), pick = useRef<HTMLInputElement>(null);
  const [words, setWords] = useState(() => countWords(value));
  const [reading, setReading] = useState<string | null>(null);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  const left = useRef<AbortController | null>(null);
  useEffect(() => () => left.current?.abort(), []);
  // It takes minutes: the form isn't sent, nor the page closed, over what is still coming.
  useEffect(() => {
    box.current?.setCustomValidity(reading ? "Wait until the file is in the box. It isn't yet." : "");
    if (!reading) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [reading]);

  async function add(files: File[]) {
    setSaid(null);
    left.current = new AbortController();
    const bad: string[] = [], good: string[] = [], heard: string[] = [];
    for (const f of files) {
      setReading(f.name);
      const sound = isRecording(f.name, f.type);
      const body = new FormData();
      body.set("file", f);
      const r: Read = sound && f.size > RECORDING_MAX ? { problem: tooBigLine(f.name) }
        : sound ? await hear(f, setReading, left.current.signal)
        : await fetch("/api/blog/notes-file", { method: "POST", body }).then((x) => x.json() as Promise<Read>).catch(() => ({ problem: `${f.name} couldn't be read just now. Try again, or paste the text.` }));
      const el = box.current;
      if (!el || !r.text) { bad.push(r.problem ?? `${f.name} couldn't be read.`); continue; }
      const had = el.value.trim();
      let next = had ? `${had}\n\n${r.text}` : r.text;
      // Listening took minutes and credit: what fits is kept, and it is said.
      if (sound && next.length > NOTES_MAX) { next = next.slice(0, NOTES_MAX); bad.push(`The end of ${f.name} doesn't fit in the box and is left out.`); }
      if (next.length > NOTES_MAX) { bad.push(`${f.name} doesn't fit beside what is in the box. Take out what this article doesn't need, then add it again.`); continue; }
      el.value = next;
      // The words typed here are kept in the tab (TypedKeeper), and it listens for this.
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if (sound && r.note) heard.push(r.note); else if (r.note) bad.push(r.note); else good.push(f.name);
    }
    setReading(null);
    const fine = [...heard, ...(good.length ? [`${good.join(", ")} ${good.length > 1 ? "are" : "is"} in the box. Read it over, and take out what shouldn't be used.`] : [])];
    setSaid({ bad: bad.length > 0, text: [...bad, ...fine].join(" ") });
  }

  return (
    <div className="flex flex-col gap-1 w-full" data-notes-box>
      <label htmlFor={id} className="text-xs font-semibold">{label}</label>
      <textarea id={id} ref={box} name="notes" rows={rows} defaultValue={value} onInput={(e) => setWords(countWords(e.currentTarget.value))} className="w-full text-sm" aria-describedby={`${id}-hint`} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn sm" onClick={() => pick.current?.click()} disabled={!!reading} aria-busy={!!reading}>
          {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Paperclip className="w-3.5 h-3.5" aria-hidden />} {reading ? "Reading…" : "Add a file"}
        </button>
        <input ref={pick} type="file" multiple accept={`${NOTES_ACCEPT},${RECORDING_ACCEPT}`} className="sr-only" tabIndex={-1} aria-label="A file to read into the notes" onChange={(e) => { const f = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ""; if (f.length) void add(f); }} />
        <span className="text-2xs text-[var(--mute)]" data-notes-words>{reading && /…$|%$/.test(reading) ? `${reading} Stay on this page.` : words ? notesLine(words) : "A recording of a call, Word, PDF, text or captions (.vtt, .srt)"}</span>
      </div>
      <p role="status" className="text-xs m-0 empty:hidden" style={said?.bad ? { color: "var(--rose-on)" } : undefined} data-notes-said>{said?.text ?? ""}</p>
      <p id={`${id}-hint`} className="text-2xs text-[var(--mute)] m-0">{hint}</p>
    </div>
  );
}
