"use client";

import { useEffect, useRef } from "react";

/**
 * The review screen's keys (app/(app)/ideas/review): a approve, d draft now,
 * n not yet, r reject, u undo, j / k next / previous. The screen stays
 * server-rendered — each key presses the control that carries it
 * (`data-review-key`), so a key can do nothing its button couldn't, and a
 * viewer, who has no buttons, gets j and k only.
 *
 * Never while typing, never with Ctrl / Alt / Cmd held, never inside an open
 * dialog (the Topic picker), and a button that is busy or disabled is left alone.
 *
 * It also keeps the idea in sight. Moving to another idea is a navigation to
 * the same page, and the page keeps its scroll: someone who picked a row far
 * down the list (or, on a phone, from the list under the idea) would be left
 * looking at the list while the idea changed above. So when the idea shown
 * changes (`at`), the list brings its current row into its own box and the
 * page goes back to the top, where the decision is.
 */
const KEYS = new Set(["a", "d", "n", "r", "u", "j", "k"]);

export function IdeaReviewKeys({ at }: { at: string | null }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target;
      const typing = t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement
        || (t instanceof HTMLElement && t.isContentEditable)
        || (t instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(t.type));
      // One press at a time: while a decision is on its way, a second key waits for the page it lands on.
      if (typing || document.querySelector("dialog[open]") || document.querySelector('[data-review-key][aria-busy="true"]')) return;
      const k = e.key.toLowerCase();
      if (!KEYS.has(k)) return;
      const el = document.querySelector<HTMLElement>(`[data-review-key="${k}"]`);
      if (!el || (el instanceof HTMLButtonElement && el.disabled) || el.getAttribute("aria-disabled") === "true") return;
      e.preventDefault();
      el.click();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    // The row first (it may move the page too), then the page to its top.
    document.querySelector('[data-review-row][aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    document.querySelector("[data-ideas-review-page]")?.closest("main")?.scrollTo({ top: 0 });
  }, [at]);

  return null;
}
