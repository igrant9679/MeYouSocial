"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { describePictureAction } from "@/app/actions/picture-words";
import { WORDS_MAX } from "@/lib/social/picture-words";

/** A picture on the post: its storage key, or the file still on this device. */
export type DescribedPicture = { id: string; url: string; words: string; file?: File; where?: string };

/** What each picture shows, for people who can't see it (2026-12-31): a box per picture, and an AI that looks at it on a press. */
export function PictureWords({ pictures, onWords }: { pictures: DescribedPicture[]; onWords: (id: string, words: string) => void }) {
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [said, setSaid] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [open, setOpen] = useState<boolean | null>(null);
  if (!pictures.length) return null;
  const done = pictures.filter((p) => p.words.trim()).length;
  // A few boxes stand open; a set of ten slides, described by Publisher itself, waits behind its line.
  const shown = open ?? pictures.length <= 4;

  async function describe(p: DescribedPicture) {
    setBusy((b) => ({ ...b, [p.id]: true }));
    setSaid((s) => { const c = { ...s }; delete c[p.id]; return c; });
    try {
      const fd = new FormData();
      if (p.file) fd.set("file", p.file); else fd.set("key", p.id);
      const r = await describePictureAction(fd);
      if (r.ok) onWords(p.id, r.words);
      setSaid((s) => ({ ...s, [p.id]: r.ok ? { ok: true, text: "Written by AI from the picture. Read it before you send." } : { ok: false, text: r.error } }));
    } catch {
      setSaid((s) => ({ ...s, [p.id]: { ok: false, text: "The picture couldn't be described just now. Type what it shows, or try again in a minute." } }));
    } finally {
      setBusy((b) => ({ ...b, [p.id]: false }));
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-[var(--line)] p-2.5" data-picture-words={done}>
      <button type="button" className="text-xs font-semibold text-left" aria-expanded={shown} onClick={() => setOpen(!shown)}>
        {shown ? "▾" : "▸"} What the picture{pictures.length > 1 ? "s show" : " shows"}, for people who can&apos;t see {pictures.length > 1 ? "them" : "it"}
        <span className="font-normal text-[var(--mute)]"> · {done === 0 ? "not described yet" : done === pictures.length ? "described" : `${done} of ${pictures.length} described`}</span>
      </button>
      {shown && (
        <>
          <p className="text-2xs text-[var(--mute)] m-0 mt-1">Read out by a screen reader on Instagram, Facebook, Threads, X, LinkedIn, Bluesky and Pinterest. An empty box sends nothing.</p>
          <ul className="list-none m-0 p-0 mt-2 grid gap-2">
            {pictures.map((p, i) => (
              <li key={p.id} className="flex items-start gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="h-12 w-12 shrink-0 rounded object-cover border border-[var(--line)]" />
                <div className="flex-1 min-w-0">
                  <textarea value={p.words} onChange={(e) => onWords(p.id, e.target.value)} maxLength={WORDS_MAX} rows={2} disabled={busy[p.id]}
                    aria-label={`What picture ${i + 1} shows${p.where ? ` (${p.where})` : ""}`}
                    placeholder={`What ${pictures.length > 1 ? `picture ${i + 1}` : "it"} shows${p.where ? ` (${p.where} only)` : ""}, with any words on it`}
                    className="w-full border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs" />
                  <div className="flex items-center gap-2 flex-wrap">
                    {(!p.words.trim() || busy[p.id]) && (
                      <button type="button" className="btn sm" disabled={busy[p.id]} onClick={() => void describe(p)} data-describe-it>
                        {busy[p.id] ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} {busy[p.id] ? "Looking…" : "Describe it"}
                      </button>
                    )}
                    {said[p.id] && (!said[p.id].ok || p.words.trim()) && <span className="text-2xs" role="status" style={{ color: said[p.id].ok ? "var(--mute)" : "var(--amber-on)" }}>{said[p.id].text}</span>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
