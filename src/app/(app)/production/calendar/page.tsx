import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthHref, readMonth } from "@/lib/production-tabs-view";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";

// Content Calendar: month view of content by publish date, colored by status.
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): the head line every redesigned page has (the
// month, what it holds, the stepper); the grid stays. A month in the address that isn't one (`?m=13`, `?y=abc`) opens
// this month instead of failing (`readMonth`), and a day's cell is the theme's background, not white, in dark mode.

const STATUS_COLOR: Record<string, string> = {
  idea: "var(--amber)",
  research_writing: "var(--blue)",
  recording: "var(--violet)",
  editing: "var(--indigo)",
  scheduled: "var(--teal)",
  published: "var(--green)",
};

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ y?: string; m?: string }> }) {
  const { workspace } = await requireMembership();
  const sp = await searchParams;
  const now = new Date();
  const { y, m } = readMonth(sp, now);
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);

  const monthEnd = new Date(y, m + 1, 0, 23, 59, 59);
  const [projects, blogPosts] = await Promise.all([
    db.contentProject.findMany({
      where: {
        channel: { workspaceId: workspace.id },
        publishDate: { gte: first, lte: monthEnd },
      },
      include: { channel: { select: { name: true, accentColor: true } } },
      orderBy: { publishDate: "asc" },
    }),
    // Unified view: scheduled blog publishes land on the same grid.
    db.blogPost.findMany({
      where: { workspaceId: workspace.id, scheduledAt: { gte: first, lte: monthEnd } },
      select: { id: true, title: true, scheduledAt: true, status: true },
      orderBy: { scheduledAt: "asc" },
    }),
  ]);

  // Build day grid (Sunday-start)
  const startWeekday = first.getDay(); // 0 = Sun
  const daysInMonth = last.getDate();
  const cells: Array<{ date: Date | null }> = [];
  for (let i = 0; i < startWeekday; i++) cells.push({ date: null });
  for (let d = 1; d <= daysInMonth; d++) cells.push({ date: new Date(y, m, d) });
  while (cells.length % 7 !== 0) cells.push({ date: null });

  const projectsForDay = (date: Date) => projects.filter((p) => p.publishDate && new Date(p.publishDate).toDateString() === date.toDateString());
  const postsForDay = (date: Date) => blogPosts.filter((p) => p.scheduledAt && new Date(p.scheduledAt).toDateString() === date.toDateString());


  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Calendar — {first.toLocaleString("en-GB", { month: "long", year: "numeric" })}</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {projects.length + blogPosts.length === 0
              ? "Nothing is due this month."
              : `${projects.length} project${projects.length === 1 ? "" : "s"} and ${blogPosts.length} article${blogPosts.length === 1 ? "" : "s"} due this month, coloured by stage.`}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0" data-cal-stepper>
          <Link href={monthHref(y, m, -1)} className="btn sm" aria-label="The month before"><ChevronLeft className="w-4 h-4" /></Link>
          <Link href="/production/calendar" className="btn sm">Today</Link>
          <Link href={monthHref(y, m, 1)} className="btn sm" aria-label="The month after"><ChevronRight className="w-4 h-4" /></Link>
        </div>
      </div>

      <div className="card">
        <div className="grid grid-cols-7 gap-1 mb-1 text-micro font-mono uppercase tracking-wider text-[var(--mute)]">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="text-center">{d}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((cell, i) => {
            const isToday = cell.date && cell.date.toDateString() === new Date().toDateString();
            const items = cell.date ? projectsForDay(cell.date) : [];
            return (
              <div
                key={i}
                className="aspect-[5/4] border border-[var(--line)] rounded-lg p-1.5 flex flex-col gap-1 overflow-hidden"
                style={{ background: cell.date ? (isToday ? "var(--accent-soft)" : "var(--bg)") : "var(--zebra)" }}
              >
                {cell.date && <div className={"text-2xs font-mono " + (isToday ? "font-bold text-[var(--accent-on)]" : "text-[var(--mute)]")}>{cell.date.getDate()}</div>}
                {items.map((p) => (
                  <Link key={p.id} href={`/production?focus=${p.id}`} className="block text-micro font-mono px-1.5 py-0.5 rounded truncate hover:opacity-80" style={{ background: (STATUS_COLOR[p.status] ?? "var(--accent)") + "20", color: STATUS_COLOR[p.status] ?? "var(--accent)" }}>
                    {p.title}
                  </Link>
                ))}
                {cell.date && postsForDay(cell.date).map((p) => (
                  <Link key={p.id} href={`/blog/${p.id}`} className="block text-micro font-mono px-1.5 py-0.5 rounded truncate hover:opacity-80" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
                    ✍ {p.title}
                  </Link>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 mt-3 text-2xs font-mono text-[var(--mute)]">
        {Object.entries(STATUS_COLOR).map(([s, c]) => (
          <span key={s} className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />{s.replace("_", " ")}</span>
        ))}
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--rose)" }} />✍ blog publish (scheduled)</span>
      </div>
    </div>
  );
}
