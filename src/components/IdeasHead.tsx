"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ChevronDown, Plus, X } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";

/** One way an idea arrives: the page's own server-rendered form (`body`), or a screen of its own (`href`). */
export type IdeaWay = { key: string; label: string; hint: string; body?: React.ReactNode; href?: string };

const CloseCtx = createContext<() => void>(() => {});

/**
 * Put inside a form in a way's `body` (or a menu): when that form's action
 * finishes, the open panel and menu close. The Add form leaves it out, so a
 * person can add several ideas in a row.
 */
export function CloseWhenDone() {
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
 * The Ideas page's one-line head (2026-12-05, the owner's "Ideas board" after
 * the mock-up): the title and counts (`lead`, server-rendered), a More menu for
 * what is rarely pressed, and ONE "New idea" button whose arrow holds the other
 * ways an idea arrives. The way that is open shows as a panel under the line.
 *
 * ⚠ A menu never closes in the click that submits a form inside it: React
 * commits a click's state change at once, and a form taken out of the page
 * before the browser submits it is not submitted. CloseWhenDone closes it
 * when the action has finished instead.
 */
export function IdeasHead({ lead, ways, review, recompute, downloads, priorityId, keys }: {
  lead: React.ReactNode;
  ways: IdeaWay[];
  /** The review screen for what is still Discovered in this view; the button shows only while something waits. */
  review?: { href: string; count: number };
  /** Re-score open article ideas (editors). */
  recompute?: () => Promise<void>;
  downloads: { label: string; href: string }[];
  /** The id of the "How article priority is calculated" fold, when the page has one. */
  priorityId?: string;
  /** The board's keyboard shortcuts exist on this render (the bulk bar listens for `ideas:keys`). */
  keys: boolean;
}) {
  const [menu, setMenu] = useState<"" | "new" | "more">("");
  const [open, setOpen] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => { setMenu(""); setOpen(""); }, []);

  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setMenu(""); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(""); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key); };
  }, [menu]);

  const showPriority = () => {
    setMenu("");
    const fold = priorityId ? document.getElementById(priorityId) : null;
    if (fold instanceof HTMLDetailsElement) { fold.open = true; fold.scrollIntoView({ block: "start" }); }
  };
  const showKeys = () => { setMenu(""); document.dispatchEvent(new Event("ideas:keys")); };
  const way = ways.find((w) => w.key === open);
  const item = "text-left px-3 py-2 hover:bg-[var(--zebra)] flex flex-col min-w-0 w-full";
  const panel = "absolute right-0 top-full mt-1 z-40 w-72 max-w-[calc(100vw-7rem)] rounded-lg border border-[var(--line-2)] shadow-lg py-1 flex flex-col";

  return (
    <CloseCtx.Provider value={close}>
      <div className="mb-3" data-ideas-head>
        <div className="flex flex-wrap items-center gap-2" data-page-head>
          <div className="min-w-40 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1">{lead}</div>
          {/* ⚠ Both menus hang from THIS box's right edge, not from their own button: on a narrow page the
              buttons wrap, and a menu hung from More's edge ran off the left of the screen. */}
          <div ref={box} className="relative ml-auto flex items-center gap-2">
            {review && review.count > 0 && (
              // Not on a phone: three buttons don't fit one line there (New idea broke in two at 375 px), and the
              // strip's Review tab is one tap away. ⚠ `.btn` sets its own display, so the hiding needs the `!`.
              <Link href={review.href} className="btn !hidden sm:!inline-flex whitespace-nowrap" title="One idea at a time — approve, not yet or reject, with its evidence beside it" data-ideas-review>
                Review {review.count} discovered
              </Link>
            )}
            <div className="inline-flex">
              <button type="button" className="btn" aria-haspopup="menu" aria-expanded={menu === "more"} onClick={() => setMenu((m) => (m === "more" ? "" : "more"))} data-ideas-more>
                More <ChevronDown className="w-4 h-4" />
              </button>
              {menu === "more" && (
                <div role="menu" aria-label="More" className={panel} style={{ background: "var(--bg)" }} data-ideas-more-menu>
                  {recompute && (
                    <form action={recompute}>
                      <CloseWhenDone />
                      <SubmitButton role="menuitem" className={item} pendingText="Scoring…">
                        <span className="text-sm font-semibold">Recompute priorities</span>
                        <span className="text-2xs text-[var(--mute)]">Re-scores the open article ideas</span>
                      </SubmitButton>
                    </form>
                  )}
                  {priorityId && (
                    <button type="button" role="menuitem" className={item} onClick={showPriority}>
                      <span className="text-sm font-semibold">How article priority is calculated</span>
                      <span className="text-2xs text-[var(--mute)]">Each score&apos;s working, at the foot of the page</span>
                    </button>
                  )}
                  {keys && (
                    <button type="button" role="menuitem" className={item} onClick={showKeys}>
                      <span className="text-sm font-semibold">Keyboard shortcuts</span>
                      <span className="text-2xs text-[var(--mute)]">Move between cards, tick, approve, reject</span>
                    </button>
                  )}
                  <span className="px-3 pt-2 pb-1 text-2xs text-[var(--mute)] border-t border-[var(--line)] mt-1">Download as a spreadsheet (CSV)</span>
                  {downloads.map((d) => (
                    // The menu goes a moment later: the link must still be in the page when the browser follows it.
                    <a key={d.href} href={d.href} role="menuitem" className={`${item} text-sm font-semibold`} onClick={() => setTimeout(() => setMenu(""), 0)}>{d.label}</a>
                  ))}
                </div>
              )}
            </div>
            {ways.length > 0 && (
              <div className="inline-flex" data-new-idea-split>
                <button type="button" className="btn primary !rounded-r-none" aria-expanded={open === ways[0].key} onClick={() => { setMenu(""); setOpen((o) => (o === ways[0].key ? "" : ways[0].key)); }} data-new-idea-main>
                  <Plus className="w-4 h-4" /> New idea
                </button>
                <button type="button" className="btn primary !rounded-l-none !px-2 !border-l-white/40" aria-haspopup="menu" aria-expanded={menu === "new"}
                  aria-label="Other ways to add ideas" title="Other ways to add ideas" onClick={() => setMenu((m) => (m === "new" ? "" : "new"))} data-new-idea-toggle>
                  <ChevronDown className="w-4 h-4" />
                </button>
                {menu === "new" && (
                  <div role="menu" aria-label="Ways to add ideas" className={panel} style={{ background: "var(--bg)" }} data-new-idea-menu>
                    {ways.map((w) => w.href ? (
                      <Link key={w.key} href={w.href} role="menuitem" className={item} data-new-idea-way={w.key}>
                        <span className="text-sm font-semibold">{w.label}</span>
                        <span className="text-2xs text-[var(--mute)]">{w.hint}</span>
                      </Link>
                    ) : (
                      <button key={w.key} type="button" role="menuitem" className={item} onClick={() => { setOpen(w.key); setMenu(""); }} data-new-idea-way={w.key}>
                        <span className="text-sm font-semibold">{w.label}</span>
                        <span className="text-2xs text-[var(--mute)]">{w.hint}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {way && (
          <section className="card mt-3 flex flex-col gap-3" aria-label={way.label} data-new-idea-panel={way.key}>
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-sm font-bold m-0">{way.label}</h2>
              <span className="flex-1" />
              <button type="button" className="btn sm" onClick={() => setOpen("")}><X className="w-3.5 h-3.5" /> Close</button>
            </div>
            {way.body}
          </section>
        )}
      </div>
    </CloseCtx.Provider>
  );
}
