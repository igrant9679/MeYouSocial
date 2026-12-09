"use client";

import { useEffect, useState } from "react";
import { PenSquare } from "lucide-react";
import { bulkLine, bulkNote } from "@/lib/social/media-view";

/**
 * Media's bar for ticked pictures (2026-12-09, the "Media" mock-up): drawn only once something is ticked, floating at
 * the foot of the page, with the count, Clear and Use in a new post — the old "Tick images, then Use in a new post"
 * line, which was always on show. The boxes stay plain uncontrolled inputs on the tiles
 * (`<input type="checkbox" name={name} value={id} form={formId}>`), and the button submits that same GET form to
 * Compose, so what is sent is exactly what is ticked.
 */
export function MediaTickBar({ formId, name, gridId }: { formId: string; name: string; gridId: string }) {
  const [n, setN] = useState(0);
  const sel = `input[type="checkbox"][name="${name}"][form="${formId}"]`;

  useEffect(() => {
    const count = () => setN(document.querySelectorAll(`${sel}:checked`).length);
    count();
    const onChange = (e: Event) => {
      if (e.target instanceof Element && e.target.matches(sel)) count();
    };
    document.addEventListener("change", onChange);
    // The grid is redrawn after an action (a deleted picture's box goes with it): count again when it changes.
    const grid = document.getElementById(gridId);
    const watch = grid ? new MutationObserver(count) : null;
    if (grid && watch) watch.observe(grid, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("change", onChange);
      watch?.disconnect();
    };
  }, [sel, gridId]);

  if (!n) return null;
  const clear = () => {
    for (const b of document.querySelectorAll<HTMLInputElement>(`${sel}:checked`)) b.checked = false;
    setN(0);
  };
  const note = bulkNote(n);
  return (
    <div
      role="toolbar"
      aria-label="With the ticked pictures"
      className="sticky bottom-3 z-20 mt-3 flex flex-wrap items-center gap-2 px-3 py-2 rounded-lg text-xs border border-[var(--line-2)] bg-[var(--panel)] shadow-lg"
      data-media-bar={n}
    >
      <strong>{bulkLine(n)}</strong>
      <button type="button" className="underline font-semibold text-[var(--accent-on)]" onClick={clear}>Clear</button>
      <span className="text-[var(--mute)]">with them:</span>
      <button type="submit" form={formId} className="btn sm"><PenSquare className="w-3 h-3" aria-hidden /> Use in a new post</button>
      {note && <span className="text-[var(--mute)]" data-media-bar-note>{note}</span>}
    </div>
  );
}
