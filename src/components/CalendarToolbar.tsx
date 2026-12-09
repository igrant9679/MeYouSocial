import Link from "next/link";
import { ChevronLeft, ChevronRight, FileText, SlidersHorizontal } from "lucide-react";

/**
 * The Calendar's one line of controls (2026-12-08, the "Calendar" mock-up): the period with its stepper, Month ·
 * Week · Agenda, All · Posts · Articles, the Filters fold's button, and the articles' legend at the right.
 *
 * No hooks and no "use client": the posts' calendar (a client component) draws it with buttons, the articles' month
 * (a server page) with links. Each control is a link when it has `href`, else a button.
 */
export type ToolbarControl = { label: string; href?: string; onClick?: () => void; on?: boolean; aria?: string };

const SEG = "min-h-8 px-3 rounded-md text-xs font-semibold border whitespace-nowrap";
const segClass = (on: boolean | undefined) => `${SEG} ${on ? "bg-[var(--bg)] border-[var(--line-2)] text-[var(--ink)] shadow-sm" : "border-transparent text-[var(--mute)] hover:text-[var(--ink)]"}`;
const CHIP = "inline-flex items-center rounded-full border px-3 min-h-8 text-xs font-semibold whitespace-nowrap";
const chipClass = (on: boolean | undefined) => `${CHIP} ${on ? "bg-[var(--accent-strong)] border-[var(--accent-strong)] text-white" : "border-[var(--line-2)] text-[var(--ink)] hover:bg-[var(--zebra)]"}`;

function Control({ c, className, children, pressedAttr = true }: { c: ToolbarControl; className: string; children?: React.ReactNode; pressedAttr?: boolean }) {
  const body = children ?? c.label;
  if (c.href) {
    return (
      <Link href={c.href} scroll={false} className={className} aria-label={c.aria} aria-current={c.on ? "true" : undefined}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" className={className} onClick={c.onClick} aria-label={c.aria} aria-pressed={pressedAttr ? !!c.on : undefined}>
      {body}
    </button>
  );
}

export function CalendarToolbar({ prev, today, next, period, layout, show, filters, legend }: {
  /** The stepper; null where the view has no period (the agenda lists everything scheduled). */
  prev: ToolbarControl | null;
  today: ToolbarControl | null;
  next: ToolbarControl | null;
  period: string;
  layout: ToolbarControl[];
  show: ToolbarControl[];
  /** The Filters fold's button — the posts' views only; post filters never apply to the articles' month. */
  filters?: { label: string; open: boolean; onClick: () => void } | null;
  /** The articles' marks are on the grid: say what their colours mean. */
  legend?: boolean;
}) {
  return (
    <div role="toolbar" aria-label="Calendar view" className="flex flex-wrap items-center gap-2 mb-3" data-calendar-toolbar>
      {prev && next && (
        <div className="inline-flex items-center gap-1">
          <Control c={prev} className="btn sm !px-2" pressedAttr={false}><ChevronLeft className="w-3.5 h-3.5" /></Control>
          {today && <Control c={today} className="btn sm" pressedAttr={false} />}
          <Control c={next} className="btn sm !px-2" pressedAttr={false}><ChevronRight className="w-3.5 h-3.5" /></Control>
        </div>
      )}
      <h2 className="font-mono font-bold text-base m-0 mr-1 whitespace-nowrap" data-calendar-period>{period}</h2>
      <div role="group" aria-label="Layout" className="inline-flex gap-0.5 p-0.5 rounded-lg bg-[var(--zebra)]" data-calendar-layout>
        {layout.map((c) => <Control key={c.label} c={c} className={segClass(c.on)} />)}
      </div>
      <div role="group" aria-label="What the calendar shows" className="inline-flex flex-wrap gap-1.5" data-calendar-show>
        {show.map((c) => <Control key={c.label} c={c} className={chipClass(c.on)} />)}
      </div>
      {filters && (
        <button type="button" className="btn sm" aria-expanded={filters.open} onClick={filters.onClick} data-filters-toggle>
          <SlidersHorizontal className="w-3.5 h-3.5" /> {filters.label}
        </button>
      )}
      <span className="flex-1" />
      {legend && (
        <span className="inline-flex items-center gap-1.5 text-2xs text-[var(--mute)]" data-calendar-legend>
          <FileText className="w-3 h-3" /> Articles:
          <span className="px-2 py-0.5 rounded-full font-semibold" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>due</span>
          <span className="px-2 py-0.5 rounded-full font-semibold" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>out</span>
        </span>
      )}
    </div>
  );
}
