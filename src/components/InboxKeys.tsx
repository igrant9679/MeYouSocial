"use client";

import { useEffect, useRef } from "react";

/**
 * The Inbox queue's keys (app/(app)/inbox): a the item's main button, n Not
 * now, u bring back what was just set aside, j / k next / previous. The page
 * stays server-rendered — each key presses the control that carries it
 * (`data-inbox-key`), so a key can do nothing its button couldn't, and someone
 * with no buttons (a viewer) gets j and k only. The same arrangement as the
 * Ideas review screen (components/IdeaReviewKeys.tsx).
 *
 * Never while typing, never with Ctrl / Alt / Cmd held, never on auto-repeat,
 * never inside an open dialog, and never while a button is busy: one press at
 * a time, so a word typed at the page can't decide several items in a row.
 *
 * n opens the Not now menu and puts the focus on its first choice — the menu
 * is a <details>, so Enter then takes it and Tab walks the others.
 *
 * It also keeps the item in sight. Moving to another item is a navigation to
 * the same page, and the page keeps its scroll: someone who picked a row far
 * down the list (or, on a phone, from the list under the item) would be left
 * looking at the list while the item changed above. So when the item shown
 * changes (`at`), the list brings its current row into its own box and the
 * page goes back to the top, where the decision is.
 */
const KEYS = new Set(["a", "n", "u", "j", "k"]);

export function InboxKeys({ at }: { at: string | null }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target;
      const typing = t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement
        || (t instanceof HTMLElement && t.isContentEditable)
        || (t instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(t.type));
      if (typing || document.querySelector("dialog[open]") || document.querySelector('[data-inbox-page] [aria-busy="true"]')) return;
      const k = e.key.toLowerCase();
      if (!KEYS.has(k)) return;
      const el = document.querySelector<HTMLElement>(`[data-inbox-key="${k}"]`);
      if (!el || (el instanceof HTMLButtonElement && el.disabled) || el.getAttribute("aria-disabled") === "true") return;
      e.preventDefault();
      el.click();
      if (k === "n") {
        const menu = el.closest("details");
        if (menu?.open) menu.querySelector<HTMLElement>("button")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    // The row first (it may move the page too), then the page to its top.
    document.querySelector('[data-inbox-row][aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    document.querySelector("[data-inbox-page]")?.closest("main")?.scrollTo({ top: 0 });
  }, [at]);

  return null;
}
