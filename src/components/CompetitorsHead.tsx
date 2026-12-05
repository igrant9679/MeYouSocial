"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";

/**
 * The Competitors page's one-line head (2026-12-05, the "Competitors" mock-up):
 * the title and what is tracked (`lead`), the filter and the order (`toolbar`),
 * and ONE primary button, "Track a channel", which opens the panel under the
 * line. Everything inside is the page's own server-rendered markup.
 *
 * ⚠ The panel does not close when a channel is tracked: a person tracks several
 * from one search, and each result turns to "Tracked" where it stands. It
 * closes on Close, and a viewer (`canTrack` false) gets neither button nor panel.
 */
export function CompetitorsHead({ lead, toolbar, panel, canTrack, startOpen }: {
  lead: React.ReactNode;
  toolbar: React.ReactNode;
  panel: React.ReactNode;
  canTrack: boolean;
  /** Open on arrival: the address already holds a search. */
  startOpen: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className="mb-3" data-competitors-head>
      <div className="flex flex-wrap items-center gap-2" data-page-head>
        <div className="min-w-40 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">{lead}</div>
        {toolbar}
        {canTrack && (
          <button type="button" className="btn primary whitespace-nowrap" aria-expanded={open} aria-controls="track-a-channel" onClick={() => setOpen((o) => !o)} data-track-toggle>
            <Plus className="w-4 h-4" /> Track a channel
          </button>
        )}
      </div>
      {canTrack && open && (
        <section id="track-a-channel" className="card mt-3 flex flex-col gap-3" aria-label="Track a channel" data-track-panel>
          <div className="flex items-center gap-2">
            <h2 className="font-mono text-sm font-bold m-0">Track a channel</h2>
            <span className="flex-1" />
            <button type="button" className="btn sm" onClick={() => setOpen(false)}><X className="w-3.5 h-3.5" /> Close</button>
          </div>
          {panel}
        </section>
      )}
    </div>
  );
}
