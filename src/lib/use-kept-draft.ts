"use client";

import { useEffect, useRef, useState } from "react";
import { DRAFT_PREFIX, mergeKept, readDraft } from "@/lib/typed-keep";

/**
 * Keeps the unsaved changes of a page with one draft and one Save (Brand, a channel) in this browser tab, and puts them
 * back when the page opens again. `saved` is the rows as they are now, `ok` that the page opened on a save that went
 * through. ⚠ Call it BEFORE any effect that reads the draft; `strip` takes out what a browser can't keep (a chosen file).
 */
export function useKeptDraft<T extends object>({ slot, saved, draft, dirty, pending, ok, restore, strip }: {
  slot: string; saved: T; draft: T; dirty: boolean; pending: boolean; ok: boolean; restore: (d: T) => void; strip?: (d: T) => T;
}): { kept: { back: boolean; left: number } | null; hide: () => void } {
  const [kept, setKept] = useState<{ back: boolean; left: number } | null>(null);
  const key = DRAFT_PREFIX + slot;
  const clean = useRef(strip);
  useEffect(() => {
    let e: ReturnType<typeof readDraft<T>> = null;
    try { e = readDraft<T>(sessionStorage.getItem(key)); } catch { /* a browser that keeps nothing */ }
    if (!e || (e.sent && ok)) return;
    const m = mergeKept(e, saved);
    if (m.back.length) restore(m.draft);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server can't know what this browser kept
    if (m.back.length || m.left.length) setKept({ back: m.back.length > 0, left: m.left.length });
    // Once, as the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // After the one above, which has read what stood here.
  useEffect(() => {
    try {
      if (dirty) sessionStorage.setItem(key, JSON.stringify({ base: saved, draft: clean.current ? clean.current(draft) : draft, sent: pending }));
      else sessionStorage.removeItem(key);
    } catch { /* a browser that keeps nothing, or a text too long for it */ }
  }, [key, saved, draft, dirty, pending]);
  return { kept, hide: () => setKept(null) };
}
