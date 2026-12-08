"use client";

import { useEffect } from "react";
import { loadTicks, pruneTicks, tickKey, tickSummary, useTicks, withTick, type TickList } from "@/lib/social/ticked-posts";

/**
 * Remembers which rows of a server-rendered post list are ticked, so leaving
 * for another tab, a post's editor or the next page and coming back finds them
 * still ticked (lib/social/ticked-posts.ts has the rules).
 *
 * The row boxes stay plain uncontrolled inputs —
 * `<input type="checkbox" name={name} value={id} form={formId}>` — and this
 * keeps them and the stored ticks in step both ways. Ticked posts that aren't
 * on the page ride along in the form as hidden inputs, and the label says how
 * many, so a bulk action never acts on posts the person can't account for.
 *
 * `inList` is every post in the list, on every page and whatever the filters:
 * a tick on a post that left the list is dropped, never carried elsewhere.
 */
export function RememberTicks({
  workspaceId,
  list,
  formId,
  name,
  inList,
  onPage,
  label = true,
  bar,
}: {
  workspaceId: string;
  list: TickList;
  formId: string;
  name: string;
  inList: string[];
  onPage: string[];
  /** False where the page counts the ticks itself (Approvals' bar). */
  label?: boolean;
  /**
   * The bar this label heads (Queue and Drafts, 2026-12-08): drawn only once something is ticked — here or on
   * another page of the list — with the label first and `children` (the form's buttons) after it.
   */
  bar?: { className: string; children: React.ReactNode };
}) {
  const [ticked, save] = useTicks(workspaceId, list);
  const key = tickKey(workspaceId, list);
  const inListKey = inList.join(",");
  const onPageKey = onPage.join(",");

  // Stored ticks → the boxes: on arrival, after Clear, and whenever the rows change.
  // A change event goes out for each box flipped, so a counter listening for
  // ticks (Approvals' bar) counts what's restored.
  useEffect(() => {
    for (const b of document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"][form="${formId}"]`)) {
      const on = ticked.has(b.value);
      if (b.checked === on) continue;
      b.checked = on;
      b.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, [ticked, name, formId, onPageKey]);

  // A post that left the list leaves its ticks.
  useEffect(() => {
    const kept = pruneTicks(ticked, inListKey ? inListKey.split(",") : []);
    if (kept !== ticked) save(kept);
  }, [ticked, inListKey, save]);

  // The boxes → stored ticks. Read after every other change handler has run:
  // Approvals' "Select all" ticks the boxes inside its own handler.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = (e: Event) => {
      if (!(e.target instanceof HTMLInputElement) || e.target.type !== "checkbox") return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        let next = loadTicks(key);
        const before = next;
        for (const b of document.querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"][form="${formId}"]`)) {
          if (next.has(b.value) !== b.checked) next = withTick(next, b.value, b.checked);
        }
        if (next !== before) save(next);
      }, 0);
    };
    document.addEventListener("change", onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("change", onChange);
    };
  }, [key, name, formId, save]);

  const { count, offPage } = tickSummary(ticked, inList, onPage);

  const tag = label && (count === 0 ? (
      <span className="text-[var(--mute)]">With the ticked posts:</span>
    ) : (
      <span className="inline-flex items-center gap-1.5" data-ticked={count}>
        <b>{count} ticked</b>
        {offPage.length > 0 && (
          <span className="text-[var(--mute)]" title="On another page of this list, or hidden by the filters. The buttons act on them too." data-ticked-elsewhere={offPage.length}>
            ({offPage.length} not on this page)
          </span>
        )}
        <button type="button" className="btn sm" onClick={() => save(new Set())} title="Untick every post in this list">Clear</button>
        <span className="text-[var(--mute)]">— with them:</span>
      </span>
    ));

  return (
    <>
      {offPage.map((id) => <input key={id} type="hidden" name={name} value={id} form={formId} />)}
      {bar ? (
        // ⚠ Hidden, never left out: the off-page ticks above and the buttons must stay in the form.
        <div role="toolbar" aria-label="With the ticked posts" className={`${bar.className}${count === 0 ? " !hidden" : ""}`} data-ticked-bar={count}>
          {tag}
          {bar.children}
        </div>
      ) : tag}
    </>
  );
}
