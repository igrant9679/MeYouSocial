"use client";

import { useState } from "react";
import { Check, Loader2, Sparkles, X } from "lucide-react";
import { draftReplyAction } from "@/app/actions/reply-draft";
import type { ReplyInput } from "@/lib/social/reply-draft-run";

/**
 * "Write a reply", over the reply box in Engage. It PROPOSES: the words stand here until someone presses Use it, and
 * even then only fill the box. ⚠ Every button is type="button" and Enter in the wish line asks the AI: this sits inside
 * the form whose submit SENDS to a real person.
 */
export function ReplyDraft({ about, typed, onUse }: { about: Pick<ReplyInput, "kind" | "id" | "accountId" | "commentId">; typed: string; onUse: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [wish, setWish] = useState("");
  const [draft, setDraft] = useState<{ text: string; missing: string[]; check: string[] } | null>(null);
  // Once its words are in the box, what to check stays in sight: Send is the next press.
  const [used, setUsed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true); setError(null); setDraft(null); setUsed(false);
    try {
      const r = await draftReplyAction({ ...about, typed, guidance: wish });
      if (r.ok) setDraft(r); else setError(r.error);
    } catch (e) {
      setError(/server action|older or newer deployment/i.test(e instanceof Error ? e.message : "") ? "This page is out of date after an update. Reload it, then try again." : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-2 flex flex-col gap-2" data-reply-draft={about.kind}>
      <div className="flex items-center gap-2 flex-wrap">
        <button type="button" onClick={run} disabled={busy} className="btn sm" title="The AI reads this conversation and what your company has written down, and suggests a reply. Nothing is sent.">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Sparkles className="w-3.5 h-3.5" aria-hidden />}
          {busy ? "Writing…" : typed.trim() ? "Improve my reply" : "Write a reply"}
        </button>
        <input
          type="text" value={wish} maxLength={500} aria-label="What the reply should say"
          onChange={(e) => setWish(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!busy) void run(); } }}
          placeholder="Optional: what should it say?" className="flex-1 min-w-48 text-xs"
        />
      </div>
      <div aria-live="polite" className="flex flex-col gap-2 empty:hidden">
        {error && <p className="m-0 text-xs px-2.5 py-2 rounded-lg" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-reply-draft-error>{error}</p>}
        {draft && (
          <div className="rounded-lg border p-3 flex flex-col gap-2" style={{ borderColor: "var(--line-2)", background: "var(--zebra)" }} data-reply-proposal>
            <p className="m-0 text-xs text-[var(--mute)]">{used ? "It is in the box below. Nothing is sent yet." : "Suggested reply. Nothing is sent yet."}</p>
            {!used && <p className="m-0 text-sm whitespace-pre-wrap break-words">{draft.text}</p>}
            {draft.missing.length > 0 && (
              <div className="text-xs px-2.5 py-2 rounded-lg" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }} data-reply-missing>
                <b>They also asked, and nothing you wrote down answers it:</b>
                <ul className="m-0 mt-1 pl-4 list-disc">{draft.missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
            {draft.check.length > 0 && (
              <div className="text-xs px-2.5 py-2 rounded-lg" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-reply-check>
                <b>Check this before you send it. Your company never wrote it down:</b>
                <ul className="m-0 mt-1 pl-4 list-disc break-words">{draft.check.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {!used && <button type="button" onClick={() => { onUse(draft.text); if (draft.missing.length || draft.check.length) setUsed(true); else setDraft(null); }} className="btn sm"><Check className="w-3.5 h-3.5" aria-hidden /> {typed.trim() ? "Replace what I typed" : "Put it in the box"}</button>}
              <button type="button" onClick={() => setDraft(null)} className="btn sm"><X className="w-3.5 h-3.5" aria-hidden /> {used ? "Hide this" : "Discard"}</button>
              {!used && <button type="button" onClick={run} disabled={busy} className="btn sm"><Sparkles className="w-3.5 h-3.5" aria-hidden /> Try again</button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
