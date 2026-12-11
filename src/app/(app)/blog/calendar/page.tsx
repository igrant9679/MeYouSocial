import Link from "next/link";
import { requireMembership, canAdmin } from "@/lib/acl";
import { canFollow } from "@/lib/role-links";
import { zoneLabel } from "@/lib/zoned-dates";
import { articleMonth } from "@/lib/article-calendar";
import { ArticleCalendarBody, ArticleMonthNav } from "@/components/ArticleCalendarView";

// The articles' publishing calendar (E-ART-07): a month in the POSTING
// timezone — what went out, what is scheduled and when, the publish day each
// week — with the articles waiting at final approval in one line above it.
// Admins drag one onto a day to schedule it, or press it and pick a day beside
// the month. Every scheduled or waiting article says what would stop it
// publishing: a failing check, or no website to publish to.
//
// The month itself is lib/article-calendar.ts since 2026-11-17: Social posts →
// Calendar shows the same one behind its "Articles" switch. One screen since
// 2026-12-10 (the "Articles' tabs" mock-ups): one head line, the article
// pressed opens beside the month (`?open=<id>` opens one from a link).

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default async function BlogCalendarPage({ searchParams }: { searchParams: Promise<{ month?: string; open?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const admin = canAdmin(membership.role);
  const sp = await searchParams;
  const m = await articleMonth(workspace.id, sp.month, "/blog/calendar");
  // "UTC (UTC)" said the zone twice; the short name only when it adds something (EST, CET).
  const zone = zoneLabel(m.timeZone, m.start);
  const open = typeof sp.open === "string" && /^[a-z0-9]{8,40}$/i.test(sp.open) ? sp.open : null;

  return (
    <main className="p-6 w-full flex flex-col gap-4">
      <div className="flex items-center gap-3 flex-wrap" data-calendar-head>
        <h1 className="font-mono font-bold text-2xl leading-tight m-0">Publishing calendar</h1>
        <ArticleMonthNav m={m} />
        <p className="text-sm text-[var(--mute)] m-0 flex-1 min-w-64">
          Times in <b className="text-[var(--ink)]">{m.timeZone}</b>{zone !== m.timeZone && <> ({zone})</>}.
          {m.publishDay !== null && <> {DAY_NAMES[m.publishDay]} is the publish day.</>}
          {admin ? " Drag an article to a day, or press it." : " An admin schedules articles."}
        </p>
        {/* One calendar, two kinds of thing: the posts' side is a click away, and shows these articles too. */}
        {canFollow("/social/calendar", membership.role) && <Link href="/social/calendar" className="text-sm underline" data-calendar-other="posts">Social posts&apos; calendar</Link>}
      </div>

      <ArticleCalendarBody m={m} admin={admin} open={open} />
    </main>
  );
}
