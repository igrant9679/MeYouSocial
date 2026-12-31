import type { ReactNode } from "react";
import { nextTryLine, type Tried } from "@/lib/idea-tries";

/** Why an idea hasn't been made (lib/idea-tries.ts): a line on its card, and with `children` (its Draft now) a box on its page. */
export function IdeaTried({ tried, now, engine, day, what, children }: { tried: Tried; now: Date; engine: boolean; day: (d: Date) => string; what?: "post" | "article"; children?: ReactNode }) {
  const next = nextTryLine(tried, now, engine, day);
  if (children === undefined) {
    return (
      <p className="text-2xs mt-1 m-0 wrap-anywhere" style={{ color: "var(--amber-on)" }} data-idea-tried>
        <b>Tried, not used.</b> {tried.reason} {next}
      </p>
    );
  }
  return (
    <section className="card mb-4 text-sm flex flex-col gap-2" style={{ borderColor: "var(--amber)" }} data-idea-tried>
      <h2 className="font-mono font-bold text-sm m-0">{what === "post" ? "The post" : "The article"} was tried, but couldn&apos;t be used</h2>
      <p className="m-0 wrap-anywhere">{tried.reason}</p>
      <p className="m-0 text-xs text-[var(--mute)]">{next}</p>
      {children}
    </section>
  );
}
