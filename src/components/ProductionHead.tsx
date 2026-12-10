"use client";

import { usePathname } from "next/navigation";
import { KanbanSquare } from "lucide-react";

/**
 * Production's head on its pages other than the board (2026-12-10). The pages' own tab bar (ProductionSubNav) is
 * gone: since Production became a group of the Video stage, its nine pages are the stage strip's second row. The
 * board draws its own head — a sentence and its ONE New project button — so this stays off `/production` itself.
 * Client-side purely for usePathname: a layout is not told which page it wraps.
 */
export function ProductionHead() {
  const pathname = usePathname() ?? "";
  if (pathname === "/production") return null;
  return (
    <div className="flex items-center gap-3 mb-4" data-production-head>
      <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--teal-soft)", color: "var(--teal-on)" }}>
        <KanbanSquare className="w-5 h-5" strokeWidth={2.25} aria-hidden />
      </span>
      <div className="flex-1 min-w-0 flex items-baseline gap-x-3 flex-wrap">
        <h1 className="font-mono font-bold text-xl leading-tight m-0">Production</h1>
        <p className="text-sm text-[var(--mute)] m-0">Run the channel. Writer&apos;s Room → Film Queue → Edit Bay → Calendar.</p>
      </div>
    </div>
  );
}
