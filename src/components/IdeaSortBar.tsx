"use client";

import { useEffect, useRef, useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { pressText } from "@/lib/idea-words";

const radios = (bar: HTMLElement | null, value: string) => [...(bar?.closest("form")?.querySelectorAll<HTMLInputElement>(`input[type=radio][value="${value}"]`) ?? [])];
const counted = (bar: HTMLElement | null) => {
  const on = (value: string) => radios(bar, value).filter((r) => r.checked).length;
  return { yes: on("approve"), no: on("reject"), left: on("leave") };
};

/** The foot of "Sort the waiting ideas": the button says what it will do with the choices as they stand. */
export function IdeaSortBar() {
  const ref = useRef<HTMLDivElement>(null);
  const [n, setN] = useState({ yes: 0, no: 0, left: 0 });
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const count = () => setN(counted(ref.current));
    count();
    form.addEventListener("change", count);
    return () => form.removeEventListener("change", count);
  }, []);
  const leaveAll = () => {
    radios(ref.current, "leave").forEach((r) => { r.checked = true; });
    setN(counted(ref.current));
  };
  return (
    <div ref={ref} className="sticky -bottom-6 z-10 mt-3" data-sort-bar>
      <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg border border-[var(--line-2)] bg-[var(--card)] shadow-md">
        <SubmitButton pendingText="Deciding…" disabled={n.yes + n.no === 0} data-sort-decide>{pressText(n.yes, n.no)}</SubmitButton>
        <span className="text-xs text-[var(--mute)] flex-1 max-sm:sr-only" role="status">{n.left ? `${n.left} ${n.left === 1 ? "stays" : "stay"} waiting` : ""}</span>
        <button type="button" className="btn sm" onClick={leaveAll}>Leave them all</button>
      </div>
    </div>
  );
}
