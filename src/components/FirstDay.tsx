import Link from "next/link";
import { Check, Circle, ListChecks } from "lucide-react";
import type { FirstDayView } from "@/lib/first-day";
import { hideFirstDayAction } from "@/app/actions/first-day";
import { SubmitButton } from "@/components/SubmitButton";

/**
 * The Inbox's first-day list (lib/first-day.ts): the steps a new workspace needs, ticked by what it has, with ONE filled
 * button — the next step. A server component with a server-action form: no JavaScript.
 */
export function FirstDay({ list }: { list: FirstDayView }) {
  return (
    <section className="card mb-4" aria-labelledby="first-day-title" data-first-day={`${list.done}/${list.total}`}>
      <div className="flex items-baseline gap-x-3 gap-y-1 flex-wrap mb-2">
        <h2 id="first-day-title" className="font-mono text-base font-bold m-0 flex items-center gap-1.5">
          <ListChecks className="w-4 h-4" style={{ color: "var(--accent-on)" }} aria-hidden />{" "}Set up Publisher
        </h2>
        <span className="text-xs text-[var(--mute)]">{list.done} of {list.total} done. Steps tick themselves when they&apos;re done.</span>
        <span className="flex-1" />
        <form action={hideFirstDayAction}>
          <SubmitButton className="text-xs underline text-[var(--mute)]" pendingText="Hiding…">Hide this list</SubmitButton>
        </form>
      </div>
      <ol className="m-0 p-0 list-none flex flex-col">
        {list.steps.map((s) => (
          <li key={s.id} className="border-t border-[var(--line)] first:border-t-0 py-2 flex items-start gap-2.5 flex-wrap sm:flex-nowrap" data-first-day-step={s.id} data-done={s.done ? "" : undefined}>
            {s.done
              ? <Check className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--green-on)" }} aria-label="Done" />
              : <Circle className="w-4 h-4 mt-0.5 shrink-0 text-[var(--mute)]" aria-label="To do" />}
            <div className="flex-1 min-w-40">
              <div className={"text-sm font-semibold" + (s.done ? " text-[var(--mute)]" : "")}>
                {s.title}{s.optional && <span className="font-normal text-xs text-[var(--mute)]">{" "}(optional)</span>}
              </div>
              {!s.done && <p className="m-0 text-xs text-[var(--mute)]">{s.why}</p>}
            </div>
            {!s.done && <Link href={s.href} className={"btn sm shrink-0" + (s.id === list.next.id ? " primary" : "")}>{s.cta}</Link>}
          </li>
        ))}
      </ol>
    </section>
  );
}
