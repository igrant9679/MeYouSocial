import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { formatZonedMoment, zoneLabel } from "@/lib/zoned-dates";
import { articleMarks, articleMonth } from "@/lib/article-calendar";
import { requestNow } from "@/lib/request-time";
import { ArticleCalendarBody } from "@/components/ArticleCalendarView";
import { requireRole, canAdmin } from "@/lib/acl";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { storage } from "@/lib/storage";
import { networkFor } from "@/lib/social/networks";
import { formatLabel } from "@/lib/social/platform-options";
import { SocialCalendar, type CalendarPost } from "@/components/SocialCalendar";
import { CalendarToolbar } from "@/components/CalendarToolbar";
import { postsNextDoor } from "@/lib/social/next-door-data";
import { formatInZone, getQueue } from "@/lib/social/slots";
import { listKeys, SocialHeader } from "@/components/SocialPostCard";
import { videosAmong } from "@/lib/social/validate";
import { sourceOf } from "@/lib/social/post-list-view";
import { byWho } from "@/lib/social/approvals-view";
import { calendarHref, chipKind, panelMeta, queueAllTakes, readState } from "@/lib/social/calendar-view";

// The Calendar: everything scheduled or drafted, on a grid you can drag, the same data as an agenda by day, and the
// articles' publishing month — ONE screen since 2026-12-08 (the owner's "Build Calendar" after the mock-up): one line
// of controls, the drafts with no time in one line above the grid, and a pressed post in a panel beside it with Move
// to, Edit and Post now (components/SocialCalendar.tsx, decisions in lib/social/calendar-view.ts). The post card that
// listed the agenda and every draft under the grid is gone from here: its actions are the panel's, under the same
// conditions (`panelActions`, `npm run eval:calendar`).
//
// ONE calendar, a switch for what it shows (2026-11-17, the owner's "Yes, regroup tabs"); ONE GRID since 2026-11-18:
// Show: All puts articles on the posts' grid as read-only marks; `?show=posts` is the grid without them;
// `?show=articles` is the articles' publishing month, where an admin schedules.

type SP = Record<string, string | undefined>;

export default async function SocialCalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership, user } = await requireRole("EDITOR");
  const sp = await searchParams;
  const state = readState(sp);
  const isAdmin = canAdmin(membership.role);
  const layout = (v: "month" | "week" | "agenda") => ({
    label: v === "month" ? "Month" : v === "week" ? "Week" : "Agenda",
    href: calendarHref({ ...state, show: "all", view: v }),
    on: false,
  });

  // The articles' month: its own queries only — none of the posts' below run. Its stepper is the toolbar's.
  if (state.show === "articles") {
    const m = await articleMonth(workspace.id, sp.month, "/social/calendar?show=articles");
    return (
      <div className="p-6 w-full">
        <SocialHeader
          icon={<CalendarClock className="w-6 h-6" strokeWidth={2.25} />}
          title="Calendar"
          blurb={`Articles: what went out, what's scheduled, and each week's publish day. Days and times in ${m.timeZone} (${zoneLabel(m.timeZone, m.start)}).${isAdmin ? " Drag an article to a day to schedule it; the checks run again when it falls due." : " An admin schedules articles."}`}
        />
        <CalendarToolbar
          prev={{ label: "Previous", aria: "Previous month", href: m.prevHref }}
          today={m.thisHref ? { label: "This month", href: m.thisHref } : null}
          next={{ label: "Next", aria: "Next month", href: m.nextHref }}
          period={m.label}
          layout={[layout("month"), layout("week"), layout("agenda")]}
          show={[
            { label: "All", href: calendarHref({ ...state, show: "all" }) },
            { label: "Posts", href: calendarHref({ ...state, show: "posts" }) },
            { label: "Articles", href: "/social/calendar?show=articles", on: true },
          ]}
        />
        <ArticleCalendarBody m={m} admin={isAdmin} />
      </div>
    );
  }

  // ⚠ Two queries, not one. This was a single `status in [draft, scheduled]` read ordered by createdAt with
  // `take: 200`, split client-side — so 200 freshly created drafts pushed every scheduled post out of the window and
  // the agenda announced "Nothing is scheduled" while the queue was full. It is easy to reach: autogen creates its
  // posts as drafts, and under the approval workflow they pile up as `pending`.
  const include = {
    targets: true,
    topic: { select: { name: true } },
    campaign: { select: { name: true, color: true } },
    recycledFrom: { select: { id: true } },
  } as const;
  const [scheduled, drafts, queue, requireApproval, nextDoor] = await Promise.all([
    db.socialPost.findMany({
      where: { workspaceId: workspace.id, status: "scheduled" },
      orderBy: { scheduledAt: "asc" },
      include,
      take: 200,
    }),
    db.socialPost.findMany({
      // Held posts live on Approvals, not here — the calendar is for things that can actually move.
      // ⚠ `OR [null, not pending]`, never a bare `not` — SQL `<> 'pending'` drops NULL rows, and an un-reviewed draft
      // has approval NULL. This is the documented trap that once silently stopped every normal post.
      where: {
        workspaceId: workspace.id,
        status: "draft",
        OR: [{ approval: null }, { approval: { not: "pending" } }],
      },
      orderBy: { createdAt: "desc" },
      include,
      take: 200,
    }),
    getQueue(workspace.id),
    getSetting("social:require_approval", workspace.id).catch(() => "").then((v) => v === "true"),
    // What other workspaces send to the accounts shared with them (lib/social/next-door.ts).
    postsNextDoor(workspace.id, user.id),
  ]);
  // Posts awaiting approval, for the calendar only: ghosts that show where review is holding things up (E-SOC-12).
  // They open on Approvals.
  const pending = await db.socialPost.findMany({
    where: { workspaceId: workspace.id, status: "draft", approval: "pending" },
    orderBy: { createdAt: "desc" },
    include,
    take: 100,
  });
  // Show: All — the articles that have an instant, and how many don't. Posts alone runs neither query.
  const articles = state.show === "all" ? await articleMarks(workspace.id) : null;
  const now = requestNow();
  const tz = queue.timeZone;
  const articlesAhead = (articles?.marks ?? [])
    .filter((a) => a.kind === "scheduled" && new Date(a.at).getTime() >= now)
    .map((a) => ({ id: a.id, title: a.title, when: formatZonedMoment(new Date(a.at), tz) }));
  const hasSlots = queue.slots.some((s) => s.enabled);
  // Queue all's count is what it will take (`queueAllTakes`, the action's own rule); a parked draft is named in its
  // title (SOC-04).
  const queueable = drafts.filter((d) => queueAllTakes(d, requireApproval && !isAdmin)).length;
  const heldDrafts = drafts.filter((d) => d.heldAt).length;
  // Every slot instant ahead, taken or free: a scheduled post on one is "Queued" in its panel, else "Scheduled".
  const slotMinutes = new Set(queue.upcoming.map((s) => Math.floor(s.at.getTime() / 60_000)));

  const all = [...scheduled, ...drafts, ...pending];
  const creatorIds = [...new Set(all.map((p) => p.createdById).filter((v): v is string => !!v))];
  const creators = creatorIds.length ? await db.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true, email: true } }) : [];
  const nameOf = new Map(creators.map((u) => [u.id, u.name ?? u.email]));

  const videos = await videosAmong(workspace.id, all.flatMap((p) => listKeys(p.mediaKeys).slice(0, 1)));

  const toCalendar = (p: (typeof all)[number]): CalendarPost => {
    const pics = listKeys(p.mediaKeys);
    return {
      id: p.id,
      text: p.text,
      scheduledAt: p.scheduledAt ? p.scheduledAt.toISOString() : null,
      accountIds: p.targets.map((t) => t.accountId),
      providers: [...new Set(p.targets.map((t) => t.provider.toUpperCase()))],
      status: p.status,
      kind: chipKind(p),
      held: p.approval === "pending" ? "pending" : p.approval === "changes" ? "changes" : undefined,
      category: p.category,
      campaign: p.campaign && p.campaignId ? { id: p.campaignId, name: p.campaign.name, color: p.campaign.color } : null,
      approval: p.approval,
      onSlot: !!p.scheduledAt && slotMinutes.has(Math.floor(p.scheduledAt.getTime() / 60_000)),
      picture: pics[0] ? storage.url(pics[0]) : null,
      video: !!pics[0] && pics[0] in videos,
      pictures: pics.length,
      networks: p.targets.map((t) => {
        const net = networkFor(t.provider);
        return { key: t.id, label: `${net?.label ?? t.provider}${t.accountName ? ` (${t.accountName})` : ""}`, color: net?.color ?? null, sub: formatLabel(t.provider, t.subFormat, t.options), custom: !!(t.text || t.mediaKeys) };
      }),
      ownText: p.targets.filter((t) => t.text).map((t) => ({ key: t.id, label: networkFor(t.provider)?.label ?? t.provider, text: t.text! })),
      meta: panelMeta({
        by: byWho(sourceOf(p), (p.createdById && nameOf.get(p.createdById)) || null),
        added: formatInZone(p.createdAt, tz),
        category: p.category,
        topic: p.topic?.name ?? null,
        campaign: p.campaign?.name ?? null,
        evergreen: p.evergreen,
        recycled: !!p.recycledFrom,
      }),
      reviewNote: p.reviewNote,
    };
  };

  // Slot instants are resolved here (the server owns the posting time zone) and handed to the calendar as ISO, which
  // buckets them by the VIEWER's local day.
  const freeSlotIso = queue.free.slice(0, 60).map((s) => s.at.toISOString());
  const flash = sp.err ? { kind: "err" as const, text: sp.err } : sp.ok ? { kind: "ok" as const, text: sp.ok } : null;

  return (
    <div className="p-6 w-full">
      <SocialHeader
        icon={<CalendarClock className="w-6 h-6" strokeWidth={2.25} />}
        title="Calendar"
        blurb={`Scheduled and draft posts${articles ? ", with articles on the day they went out or are due" : ""}. Times shown in ${tz}${queue.timeZoneConfigured ? "" : " (no timezone set)"}.`}
      >
        <Link href="/social/compose" className="btn sm primary">New post</Link>
      </SocialHeader>

      <SocialCalendar
        workspaceId={workspace.id}
        posts={all.map(toCalendar)}
        freeSlots={freeSlotIso}
        articles={articles?.marks}
        articlesAhead={articlesAhead}
        nextDoor={nextDoor}
        initial={state}
        ctx={{ admin: isAdmin, approvalOn: requireApproval, canQueue: hasSlots }}
        queueable={queueable}
        heldDrafts={heldDrafts}
        timeZone={tz}
        flash={flash}
        notes={(!hasSlots || (articles && articles.waiting > 0)) ? (
          <>
            {!hasSlots && (
              <p className="card !py-2 mb-3 text-xs" style={{ borderColor: "var(--amber)" }} data-calendar-no-slots>
                No posting slots set, so nothing can be queued automatically — every post needs a hand-picked time.{" "}
                <Link href="/setup/schedule" className="underline">Set your posting schedule</Link>.
              </p>
            )}
            {/* An article with no time has no day to sit on — say so rather than leave it out silently. */}
            {articles && articles.waiting > 0 && (
              <p className="text-2xs text-[var(--mute)] mb-3" data-calendar-waiting={articles.waiting}>
                {articles.waiting} article{articles.waiting === 1 ? " is" : "s are"} at final approval with no publish date, so {articles.waiting === 1 ? "it is" : "they are"} not on this grid.{" "}
                <Link href="/social/calendar?show=articles" className="underline">Show: Articles</Link> lists {articles.waiting === 1 ? "it" : "them"}{isAdmin ? " and is where you give one a date" : ""}.
              </p>
            )}
          </>
        ) : null}
      />
    </div>
  );
}
