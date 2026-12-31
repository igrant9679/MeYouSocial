"use client";

import type { Kept } from "@/lib/use-kept-draft";

/** Over a page with one Save: the changes made here earlier are back (lib/use-kept-draft.ts). */
export function KeptNotice({ back, left, words, onDiscard, onHide }: Kept & { onDiscard: () => void; onHide: () => void }) {
  return (
    <div role="status" className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ background: "var(--blue-soft)", color: "var(--blue-on)", borderColor: "currentColor" }} data-kept-draft>
      <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">
        {back ? "What you changed here earlier is back. It isn't saved yet." : "What you changed here earlier was not put back."}
        {left > 0 && ` ${left === 1 ? "One field" : `${left} fields`} ${left === 1 ? "was" : "were"} saved with something else since, so ${left === 1 ? "it keeps" : "they keep"} that.`}
      </span>
      {back && <button type="button" onClick={onDiscard} className="btn sm">Discard my changes</button>}
      <button type="button" onClick={onHide} className="btn sm">Close</button>
      {words.length > 0 && (
        <details className="basis-full text-sm" data-kept-left>
          <summary className="cursor-pointer">Show what you had typed there</summary>
          {words.map((w, i) => <p key={i} className="m-0 mt-1.5 whitespace-pre-wrap break-words select-text text-[var(--ink)]">{w}</p>)}
        </details>
      )}
    </div>
  );
}
