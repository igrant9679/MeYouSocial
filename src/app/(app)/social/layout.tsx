/**
 * Social shell. The sticky Social tab bar that used to live here is gone
 * (One-Loop step 4b): Compose, Calendar, Engage and — since 2026-11-18 —
 * Approvals are tabs of Distribute, Performance of Measure — and the persistent
 * StageStrip in the app shell shows those. The full-bleed wrapper stays because
 * every /social page pads itself. `-mt-5` cancels the strip's `mb-5`: the page's own top padding is the gap under the
 * strip (24 px, as before 2026-12-08 — when the strip sat 24 px down it hid that margin; flush, it would have doubled it).
 */
export default function SocialLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="-mx-6 -mt-5 -mb-6 min-h-full flex flex-col">
      <div className="flex-1">{children}</div>
    </div>
  );
}
