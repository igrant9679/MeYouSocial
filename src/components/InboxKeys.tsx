"use client";

import { useEffect, useRef, useState } from "react";
import { ASK_MS, secondPress, type Asked } from "@/lib/inbox-keys";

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
 * ⚠ A button that carries `data-inbox-confirm` asks first (a post's Approve:
 * an approval has no undo in the Inbox; 2026-12-06, the owner's "Yes, add
 * it"). The first press only marks the button `data-asking` — its label turns
 * into the attribute's words — and says so to a screen reader; a second press
 * of the same key on the same item between ASK_MIN_MS and ASK_MS later presses
 * it (`secondPress`, lib/inbox-keys.ts). Any other key, typing, ASK_MS, or
 * another item ends the question. A click on the button is not asked about.
 *
 * The button that saves an article's answers asks too while words said aloud stand in the boxes unread (`data-inbox-said`,
 * components/SayAnswers.tsx).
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
  const [say, setSay] = useState("");
  const asking = useRef<{ asked: Asked; el: HTMLElement | null; timer: number | null }>({ asked: null, el: null, timer: null });

  const stopAsking = () => {
    const a = asking.current;
    if (a.timer !== null) window.clearTimeout(a.timer);
    a.el?.removeAttribute("data-asking");
    asking.current = { asked: null, el: null, timer: null };
    setSay("");
  };

  useEffect(() => {
    const ask = (el: HTMLElement, asked: Asked) => {
      const a = asking.current;
      if (a.asked === asked) return; // the same question, still open (a second press that came too soon)
      if (a.timer !== null) window.clearTimeout(a.timer);
      a.el?.removeAttribute("data-asking");
      el.setAttribute("data-asking", "");
      asking.current = { asked, el, timer: window.setTimeout(stopAsking, ASK_MS) };
      setSay(`${el.getAttribute("data-inbox-confirm") || el.getAttribute("data-inbox-said") || "Press it again"}. Any other key cancels.`);
    };

    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return; // a held key neither presses, answers nor cancels
      const k = e.key.toLowerCase();
      const open = asking.current.asked !== null;
      const mods = e.ctrlKey || e.metaKey || e.altKey;
      // Any other key ends the question; only a second A, below, can answer it.
      if (open && (k !== "a" || mods)) stopAsking();
      if (e.defaultPrevented || mods) return;
      const t = e.target;
      const typing = t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement
        || (t instanceof HTMLElement && t.isContentEditable)
        || (t instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit"].includes(t.type));
      if (typing) {
        if (asking.current.asked) stopAsking();
        return;
      }
      if (document.querySelector("dialog[open]") || document.querySelector('[data-inbox-page] [aria-busy="true"]')) return;
      if (!KEYS.has(k)) return;
      const el = document.querySelector<HTMLElement>(`[data-inbox-key="${k}"]`);
      if (!el || (el instanceof HTMLButtonElement && el.disabled) || el.getAttribute("aria-disabled") === "true") return;
      e.preventDefault();
      if (el.hasAttribute("data-inbox-confirm") || (el.hasAttribute("data-inbox-said") && document.querySelector("[data-said-unread]"))) {
        const item = el.closest("[data-inbox-item]")?.getAttribute("data-inbox-item") ?? "";
        const step = secondPress(asking.current.asked, item, Date.now());
        if (!step.press) return ask(el, step.asked);
        stopAsking();
      }
      el.click();
      if (k === "n") {
        const menu = el.closest("details");
        if (menu?.open) menu.querySelector<HTMLElement>("button")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      stopAsking();
    };
  }, []);

  const shown = useRef(at);
  useEffect(() => {
    if (shown.current === at) return;
    shown.current = at;
    // Another item: a question about the last one is over.
    if (asking.current.asked) stopAsking();
    // The row first (it may move the page too), then the page to its top.
    document.querySelector('[data-inbox-row][aria-current="true"]')?.scrollIntoView({ block: "nearest" });
    document.querySelector("[data-inbox-page]")?.closest("main")?.scrollTo({ top: 0 });
  }, [at]);

  return <span className="sr-only" aria-live="polite" data-inbox-asking-say>{say}</span>;
}
