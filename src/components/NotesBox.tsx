"use client";

import { useId, useRef, useState } from "react";
import { Loader2, Paperclip } from "lucide-react";
import { countWords } from "@/lib/canvas/duration";
import { NOTES_ACCEPT, NOTES_MAX, notesLine } from "@/lib/article-notes-text";

/** What an article is written from: a box to paste into, and a file read into it, so a person sees the words before anything is kept (lib/article-notes-text.ts). Sits in a form with `data-keep`. */
export function NotesBox({ value = "", rows = 6, label, hint }: { value?: string; rows?: number; label: string; hint: string }) {
  const id = useId(), box = useRef<HTMLTextAreaElement>(null), pick = useRef<HTMLInputElement>(null);
  const [words, setWords] = useState(() => countWords(value));
  const [reading, setReading] = useState<string | null>(null);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);

  async function add(files: File[]) {
    setSaid(null);
    const bad: string[] = [], good: string[] = [];
    for (const f of files) {
      setReading(f.name);
      const body = new FormData();
      body.set("file", f);
      const r = await fetch("/api/blog/notes-file", { method: "POST", body }).then((x) => x.json() as Promise<{ text?: string; note?: string; problem?: string }>).catch(() => ({ problem: `${f.name} couldn't be read just now. Try again, or paste the text.` }) as { text?: string; note?: string; problem?: string });
      const el = box.current;
      if (!el || !r.text) { bad.push(r.problem ?? `${f.name} couldn't be read.`); continue; }
      const had = el.value.trim(), next = had ? `${had}\n\n${r.text}` : r.text;
      if (next.length > NOTES_MAX) { bad.push(`${f.name} doesn't fit beside what is in the box. Take out what this article doesn't need, then add it again.`); continue; }
      el.value = next;
      // The words typed here are kept in the tab (TypedKeeper), and it listens for this.
      el.dispatchEvent(new Event("input", { bubbles: true }));
      if (r.note) bad.push(r.note); else good.push(f.name);
    }
    setReading(null);
    setSaid(bad.length ? { bad: true, text: bad.join(" ") } : { bad: false, text: `${good.join(", ")} ${good.length > 1 ? "are" : "is"} in the box. Read it over, and take out what shouldn't be used.` });
  }

  return (
    <div className="flex flex-col gap-1 w-full" data-notes-box>
      <label htmlFor={id} className="text-xs font-semibold">{label}</label>
      <textarea id={id} ref={box} name="notes" rows={rows} defaultValue={value} onInput={(e) => setWords(countWords(e.currentTarget.value))} className="w-full text-sm" aria-describedby={`${id}-hint`} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn sm" onClick={() => pick.current?.click()} disabled={!!reading} aria-busy={!!reading}>
          {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Paperclip className="w-3.5 h-3.5" aria-hidden />} {reading ? "Reading…" : "Add a file"}
        </button>
        <input ref={pick} type="file" multiple accept={NOTES_ACCEPT} className="sr-only" tabIndex={-1} aria-label="A file to read into the notes" onChange={(e) => { const f = [...(e.currentTarget.files ?? [])]; e.currentTarget.value = ""; if (f.length) void add(f); }} />
        <span className="text-2xs text-[var(--mute)]" data-notes-words>{words ? notesLine(words) : "Word, PDF, text, or a call's captions (.vtt, .srt)"}</span>
      </div>
      <p role="status" className="text-xs m-0 empty:hidden" style={said?.bad ? { color: "var(--rose-on)" } : undefined} data-notes-said>{said?.text ?? ""}</p>
      <p id={`${id}-hint`} className="text-2xs text-[var(--mute)] m-0">{hint}</p>
    </div>
  );
}
