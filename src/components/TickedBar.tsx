"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A bulk form's bar that stays hidden until something is ticked (All articles' list, 2026-12-09, the "Articles"
 * mock-ups — the same rule as the Social posts lists): it counts the `name` checkboxes ticked in its own form,
 * says how many, and Clear unticks them. The bar's buttons are plain fields of that form, so nothing else needs the
 * browser. "Select all on this page" (SelectAllBox) ticks boxes without firing their change events, so the count is
 * taken after any change in the form has run.
 */
export function TickedBar({ name = "ids", children }: { name?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const count = () => setN(form.querySelectorAll(`input[type=checkbox][name="${name}"]:checked`).length);
    const later = () => setTimeout(count, 0);
    form.addEventListener("change", later);
    count();
    return () => form.removeEventListener("change", later);
  }, [name]);
  const clear = () => {
    const form = ref.current?.closest("form");
    form?.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name="${name}"], input[type=checkbox][data-select-all]`).forEach((b) => { b.checked = false; });
    setN(0);
  };
  return (
    <div ref={ref} hidden={n === 0} className="sticky under-strip z-10 mb-3" data-ticked-bar={n}>
      <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg border border-[var(--line)] bg-[var(--card)] shadow-md text-xs">
        <span className="font-semibold" data-ticked-count>{n} ticked</span>
        <button type="button" className="btn sm" onClick={clear}>Clear</button>
        {children}
      </div>
    </div>
  );
}
