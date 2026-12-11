import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A setting someone should change, as a small header button — never a band across every page
 * (2026-12-11, the owner's "make the Turn on two-factor notice less conspicuous … similar to the
 * Resume tour button (these type of config notices should all be like that)").
 *
 * The same shape as Elsie's Resume tour: 32 px high, `text-2xs`, the accent's text, no fill until
 * hovered. The words show from 90 rem, like Resume tour's; below that the icon says it, with the
 * sentence in the title and the aria-label. Not on phones — the drawer carries the same link.
 *
 * Bands stay for STATES that change what the app does for everyone looking (paused, an incident,
 * a support view, a trial or a hold). A nudge to set something up is one of these.
 */
export function HeaderNudge({
  href,
  label,
  sentence,
  icon,
  data,
}: {
  href: string;
  /** Two or three words, shown from 90 rem. */
  label: string;
  /** The whole reason, for the title and screen readers. */
  sentence: string;
  icon: ReactNode;
  /** A data-* name for checks, e.g. "two-factor" → data-nudge="two-factor". */
  data: string;
}) {
  return (
    <Link
      href={href}
      title={sentence}
      aria-label={sentence}
      data-nudge={data}
      className="shrink-0 hidden md:inline-flex items-center gap-1 h-8 px-2 rounded-lg text-2xs font-semibold hover:bg-[var(--zebra)]"
      style={{ color: "var(--accent-on)" }}
    >
      {icon} <span className="hidden @min-[90rem]:inline">{label}</span>
    </Link>
  );
}
