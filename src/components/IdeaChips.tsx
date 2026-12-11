import type { IdeaFormat } from "@/lib/ideas-board";

// The two chips every idea surface shares — the board's cards and table
// (app/(app)/ideas/page.tsx) and the review screen (app/(app)/ideas/review).
// They lived inside the board's page until 2026-12-05; a page file can export
// nothing but its page, so the second screen moved them here. Server components.

/** Which of the three formats an idea is; a video's chip can name its channel. */
export function FormatChip({ format, channel }: { format: IdeaFormat; channel?: string }) {
  const hue = format === "article" ? "rose" : format === "video" ? "violet" : "blue";
  const label = format === "article" ? "Article" : format === "video" ? `Video${channel ? ` · ${channel}` : ""}` : "Post";
  return (
    <span className="font-mono text-micro font-bold uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0 inline-block max-w-[10rem] truncate align-middle" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }} title={format === "video" ? `Video idea${channel ? ` on ${channel}` : ""}` : format === "article" ? "Article idea" : "Social post idea"}>
      {label}
    </span>
  );
}

/** A small fact about an idea: grey by default, a hue when it means something. */
export function Tag({ children, hue, title }: { children: React.ReactNode; hue?: string; title?: string }) {
  return (
    <span
      className="font-mono text-micro px-1.5 py-0.5 rounded-full"
      style={hue ? { background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` } : { background: "var(--panel)", color: "var(--mute)" }}
      title={title}
    >
      {children}
    </span>
  );
}
