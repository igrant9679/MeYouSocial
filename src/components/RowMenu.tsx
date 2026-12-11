"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ChevronDown, MoreHorizontal } from "lucide-react";

const CloseCtx = createContext<() => void>(() => {});

/**
 * Put inside a form in a RowMenu: when that form's action has FINISHED, the menu closes. ⚠ A menu never closes in
 * the click that submits a form inside it — React commits the click's state change at once, and a form taken out
 * of the page before the browser submits it is not submitted (the same rule as IdeasHead's CloseWhenDone).
 */
export function RowMenuDone() {
  const { pending } = useFormStatus();
  const close = useContext(CloseCtx);
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !pending) close();
    was.current = pending;
  }, [pending, close]);
  return null;
}

/**
 * One row's actions behind one button (2026-12-08, the Queue · Sent · Drafts list). The entries are the page's
 * own server-rendered forms and links, passed in as children — same actions, same fields. It closes on Escape, a
 * click elsewhere, a link inside it, or a form inside it finishing.
 *
 * ⚠ "Finishing" has two shapes. A form that stays in the page sees its pending end (RowMenuDone). A form whose entry
 * the action replaces — Let go becomes Hold — is gone before its pending ends, so RowMenuDone never fires; for that
 * the menu remembers a submit and closes when the page's answer arrives (new children from the server).
 */
export function RowMenu({ label, text, children }: {
  label: string;
  /** Words on the button (Captions' "Add days", 2026-12-11), with a down arrow; without them it is the row's ⋯. */
  text?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const submitted = useRef(false);
  // The menu hangs left from its button. A button near the page's left edge (a board card in the first column,
  // 2026-12-10) would push it past `<main>`, which clips it: then it hangs right instead. Measured as the menu mounts
  // (a callback ref runs before paint); it mounts afresh on every open.
  const place = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const edge = (el.closest("main") ?? document.body).getBoundingClientRect().left;
    if (el.getBoundingClientRect().left < edge + 4) {
      el.style.left = "0";
      el.style.right = "auto";
    }
  }, []);

  // The server's answer to a submit from inside: a new render of this row, so new children. Close behind it.
  useEffect(() => {
    if (!submitted.current) return;
    submitted.current = false;
    setOpen(false);
  }, [children]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    // The first entry takes the focus, so the keyboard can go on from the button.
    box.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <CloseCtx.Provider value={close}>
      <div ref={box} className="relative" data-row-menu>
        <button
          ref={button}
          type="button"
          className={text ? "btn sm whitespace-nowrap" : "btn sm !px-2 !min-h-9"}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={text ? undefined : label}
          title={text ? undefined : label}
          onClick={() => setOpen((o) => !o)}
          data-row-menu-toggle
        >
          {text ? <>{text} <ChevronDown className="w-3.5 h-3.5" aria-hidden /></> : <MoreHorizontal className="w-4 h-4" />}
        </button>
        {open && (
          <div
            ref={place}
            role="menu"
            aria-label={label}
            className={"absolute right-0 top-full mt-1 z-40 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--line-2)] shadow-lg py-1 flex flex-col"}
            style={{ background: "var(--bg)" }}
            // A link inside goes somewhere else: close behind it.
            onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}
            onSubmit={() => { submitted.current = true; }}
            data-row-menu-items
          >
            {children}
          </div>
        )}
      </div>
    </CloseCtx.Provider>
  );
}
