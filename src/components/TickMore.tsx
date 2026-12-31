"use client";

import { useRef, useState } from "react";

/** The ticks of a link that covers several articles (components/MoreArticles.tsx). Nothing is ticked until a person does it. */
export function TickMore({ head, rows }: { head: string; rows: { id: string; title: string; note: string | null }[] }) {
  const box = useRef<HTMLFieldSetElement>(null);
  const [n, setN] = useState(0);
  const all = () => [...(box.current?.querySelectorAll<HTMLInputElement>("input[name=more]") ?? [])];
  const count = () => setN(all().filter((i) => i.checked).length);
  return (
    <fieldset ref={box} onChange={count} className="w-full min-w-0 border border-[var(--line)] rounded-lg p-2.5 m-0" data-tick-more={rows.length}>
      <legend className="text-xs font-semibold px-1">{head}</legend>
      <div className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <label key={r.id} className="flex items-start gap-2 text-xs cursor-pointer">
            <input type="checkbox" name="more" value={r.id} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{r.title}{r.note && <span className="text-[var(--mute)]"> · {r.note}</span>}</span>
          </label>
        ))}
      </div>
      {rows.length > 1 && (
        <button type="button" className="btn sm mt-2" onClick={() => { const on = n < rows.length; all().forEach((i) => { i.checked = on; }); count(); }}>
          {n < rows.length ? `Tick all ${rows.length}` : "Tick none"}
        </button>
      )}
    </fieldset>
  );
}
