import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ArticleCalendar } from "@/components/ArticleCalendar";
import type { ArticleMonth } from "@/lib/article-calendar";

/**
 * The articles' publishing calendar as two pieces a page drops under its own
 * heading — the month stepper and the month itself with its warnings. Shared
 * by Publish → Article calendar and by Distribute → Calendar's "Articles" view
 * (2026-11-17), fed by lib/article-calendar.ts `articleMonth`.
 */

export function ArticleMonthNav({ m }: { m: ArticleMonth }) {
  return (
    <div className="flex items-center gap-1">
      <Link href={m.prevHref} className="btn sm" aria-label="Previous month"><ChevronLeft className="w-3.5 h-3.5" /></Link>
      <span className="font-mono text-sm font-bold px-2">{m.label}</span>
      <Link href={m.nextHref} className="btn sm" aria-label="Next month"><ChevronRight className="w-3.5 h-3.5" /></Link>
      {m.thisHref && <Link href={m.thisHref} className="btn sm">This month</Link>}
    </div>
  );
}

export function ArticleCalendarBody({ m, admin, open = null }: { m: ArticleMonth; admin: boolean; open?: string | null }) {
  return (
    <div className="flex flex-col gap-3">
      {!m.hasSite && m.pending > 0 && (
        <div className="card text-xs" style={{ borderColor: "var(--amber)", background: "var(--amber-soft)", color: "var(--amber-on)" }} data-calendar-by-hand>
          {"No website is connected, so nothing here publishes by itself: on an article's day the admins get a notice, and a person puts it on the website. "}
          {admin ? <><Link href="/admin/connections" className="underline">Connect WordPress</Link>{", and Publisher does it."}</> : "An admin connects WordPress under Settings → Connections."}
        </div>
      )}
      {m.hasSite && m.publishDay === null && <p className="text-2xs text-[var(--mute)] m-0">No publish day is set, so the autopilot publishes on any day; set one under Settings → Automation.</p>}
      <ArticleCalendar key={m.label} cells={m.cells} blanks={m.blanks} articles={m.articles} canSchedule={admin} initialOpen={open} />
    </div>
  );
}
