import { searchNote } from "@/lib/search-access";
import { searchAccess } from "@/lib/analytics/sync";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { getPostingTimeZone, zonedParts } from "@/lib/social/slots";
import { measureRange, type RangeInput } from "@/lib/measure-range";
import { Banner } from "@/components/SocialPostCard";
import { decayingPosts } from "@/lib/content-decay";
import { marksFor } from "@/lib/chart-annotations";
import { ChartMarkList } from "@/components/ChartMarks";
import { channelOverview, nearestAuditWindow } from "@/lib/channel-overview";
import { goalProgress } from "@/lib/goals";
import { cachedYoutubeAudit } from "@/lib/youtube/analytics";
import { requestNow } from "@/lib/request-time";
import { networkFor } from "@/lib/social/networks";
import {
  articleResults, auditForChart, engagementSeries, keyEventTotals, networkEngagement, searchSeries, socialResults, videoResults, viewsSeries,
} from "@/lib/measure-data";
import { getGa4Config } from "@/lib/analytics/ga4";
import { wrongVisitsHere } from "@/lib/analytics/ga4-site";
import { VisitsNotice } from "@/components/VisitsNotice";
import { keyEventsReason, marksNone, readKeyEventSetup } from "@/lib/key-events";
import { keywordMovers, posText } from "@/lib/keyword-positions";
import { readIndexStatus } from "@/lib/analytics/url-inspection";
import { indexedCount, isIndexed } from "@/lib/get-found";
import { followerSources, summarise } from "@/lib/social/followers";
import { followerSeries, growthChip, readingDay } from "@/lib/social/follower-growth";
import {
  METRICS, barsFor, bucketSpans, buildRows, channelRows, chartAlt, chartNote, chartPlan, chipCounts, emptyRowsLine, figuresFor, filterRows, openingMetric,
  goalsTitle, lettersFor, madeHref, madeNotice, measureHref, parseMade, parseView, productionLine, rangeLine, seriesEnd, shortDay, unmeasuredBars,
  type FigureInput, type MetricKey,
} from "@/lib/measure-summary";
import {
  BarChart, ChannelsBox, ChartEmpty, Figures, GoalsBox, KeywordMoversBox, MeasurePeriod, NotesBox, ReportButton, ResultsTable,
} from "@/components/MeasureSummary";

// Measure → Summary as one screen (2026-12-06, the "Measure" mock-up, the owner's "Build Measure"):
// six figures that pick the chart, the chart with what happened marked, one table of what worked
// and what is slipping with a next step per row, and the goals, the channels and the notes beside.
// It owns no data: the numbers are the collectors the Measure tabs use (lib/measure-data.ts), the
// words are lib/measure-summary.ts, and the view is the address (show, only, more, goals, made).

type SP = RangeInput & { ok?: string; err?: string; show?: string; only?: string; more?: string; goals?: string; made?: string };

export default async function MeasureStage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const view = parseView(sp);
  // One range for all of Measure (E-MEA-01): the URL's, else the one the picker saved, else 90 days.
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const range = await measureRange(sp, tz);
  const now = new Date(requestNow());
  const admin = canAdmin(membership.role);
  const editor = canEdit(membership.role);
  const plan = chartPlan(range.days);
  const ytDays = nearestAuditWindow(range.days);
  const back = measureHref(view, { more: null, goals: false, made: null });

  const [cards, goals, decaying, articles, social, networks, ytStored, keyTotals, ga4, keySetup, movers, keywordCount, followerRows] = await Promise.all([
    // E-MEA-18: every channel over the range against the period before — the same collectors as the tabs.
    channelOverview(workspace.id, range),
    // E-MEA-05: each goal's pace, to the data for search, to now for counts.
    goalProgress(workspace.id, tz),
    // E-MEA-15: articles losing clicks — fixed 28-day windows, not the picker's range.
    decayingPosts(workspace.id).catch(() => []),
    articleResults(workspace.id, range),
    socialResults(workspace.id, range),
    networkEngagement(workspace.id, range),
    // Stored only — a live read spends the channel's quota; that's the YouTube audit's job.
    cachedYoutubeAudit(workspace.id, ytDays).catch(() => ({ state: "none" as const })),
    // Roadmap step 1: what the articles led to (GA4 key events), and the keywords that moved week on week.
    keyEventTotals(workspace.id, range),
    getGa4Config(workspace.id).catch(() => null),
    readKeyEventSetup(workspace.id),
    keywordMovers(workspace.id).catch(() => null),
    db.keyword.count({ where: { workspaceId: workspace.id, status: "active" } }),
    followerSources(workspace.id),
  ]);
  const followers = summarise(followerRows, range, now).total;
  // Get found, part B (2026-12-19): how many live articles Google has indexed, as last asked (weekly).
  const [indexStatus, livePosts] = await Promise.all([
    readIndexStatus(workspace.id).catch(() => null),
    db.blogPost.findMany({ where: { workspaceId: workspace.id, status: "published", publishedUrl: { not: null }, retiredAt: null }, select: { id: true, title: true } }),
  ]);
  const inGoogle = indexStatus ? indexedCount(livePosts.map((p) => indexStatus.pages[p.id])) : null;
  const notInGoogle = indexStatus ? livePosts.filter((p) => isIndexed(indexStatus.pages[p.id]) === false) : [];

  const card = (k: string) => cards.find((c) => c.key === k)!;
  const search = card("search");
  const soc = card("social");
  const yt = card("youtube");
  const made = card("production");
  const sentInRange = soc.headline.value ?? 0;
  const engagement = soc.more.find((m) => m.label === "engagements") ?? { value: null, previous: null };
  const impressions = search.more.find((m) => m.label === "impressions") ?? { value: null, previous: null };
  const ytReason = ytStored.state === "not_connected" ? "No YouTube channel connected" : `Not read yet for ${ytDays} days`;
  const noSearch = searchNote(await searchAccess(workspace.id));
  const wrong = await wrongVisitsHere(workspace.id);
  const input: Record<MetricKey, FigureInput> = {
    impressions: { value: impressions.value, previous: impressions.previous, note: noSearch ?? "No Search Console readings in this period" },
    clicks: { value: search.headline.value, previous: search.headline.previous, note: noSearch ?? "No Search Console readings in this period" },
    keyEvents: marksNone(keySetup) && !wrong
      ? { value: null, previous: null, note: "This site marks no key events in GA4" }
      : { value: keyTotals.value, previous: keyTotals.previous, note: keyEventsReason({ ga4: !!ga4, setup: keySetup, measured: keyTotals.value != null, wrong }) || null, source: wrong ? `Not the website's visits. ${wrong}` : undefined },
    engagement: { value: engagement.value, previous: engagement.previous, note: sentInRange > 0 ? "Sent, but nothing pulled back from the networks yet" : "Nothing sent from here in this period" },
    followers: {
      value: followers.value, previous: null, chip: growthChip(followers),
      note: followerRows.length ? "No network has given a count for these days yet" : "No social account connected",
      source: followers.uncounted ? `${followers.counted} of ${followers.counted + followers.uncounted} accounts, since the period began` : undefined,
    },
    views: { value: yt.headline.value, previous: yt.headline.previous, note: ytReason },
  };
  // Nobody picked a figure: open on one that has something to draw.
  if (!view.chosen) view.show = openingMetric(input);
  const figures = figuresFor(input, view.show);

  // The chart: the picked figure over 12 or more bars, each series ending where its data does.
  let spans: Array<{ from: Date; to: Date }>;
  let values: Array<number | null>;
  let end: Date;
  // Accounts whose counting began inside the chart: their bar rises by everyone who already followed them.
  let joined: ReturnType<typeof followerSeries>["joined"] = [];
  if (view.show === "impressions" || view.show === "clicks" || view.show === "keyEvents") {
    const s = await searchSeries(workspace.id, plan, now);
    spans = s.spans; values = view.show === "keyEvents" && marksNone(keySetup) ? s.spans.map(() => null) : s[view.show]; end = s.end;
  } else if (view.show === "engagement") {
    const s = await engagementSeries(workspace.id, plan, now);
    spans = s.spans; values = s.values; end = s.end;
  } else if (view.show === "followers") {
    const latest = followerRows.flatMap((f) => f.readings.at(-1)?.day ?? []).reduce<Date | null>((a, d) => (!a || d > a ? d : a), null);
    end = seriesEnd(latest, now, plan);
    spans = bucketSpans(end, plan);
    const s = followerSeries(followerRows, spans);
    values = s.values; joined = s.joined;
  } else {
    const audit = await auditForChart(workspace.id, plan.count * plan.bucketDays);
    const lastDay = audit?.daily.length ? new Date(`${audit.daily.map((d) => d.date).sort().at(-1)}T00:00:00Z`) : null;
    end = seriesEnd(lastDay, now, plan);
    spans = bucketSpans(end, plan);
    values = viewsSeries(audit, spans);
  }
  const measured = values.some((v) => v !== null);
  // E-MEA-04: what happened in each bar — publishes, sends, automation changes, notes.
  const marks = await marksFor(workspace.id, spans);
  const bars = barsFor(spans, values, plan, tz, lettersFor(marks, spans.length));
  const gaps = unmeasuredBars(bars);
  // Notes from the chart's first bar to now — read directly, so a note on a day the series hasn't
  // reached yet (search trails by two days) is listed, and says it isn't drawn yet.
  const noteRows = await db.chartNote.findMany({
    where: { workspaceId: workspace.id, at: { gte: spans[0].from } },
    orderBy: { at: "desc" }, take: 6, select: { at: true, text: true },
  });
  const notes = noteRows.reverse().map((n) => ({ day: shortDay(n.at, tz), text: n.text, later: n.at >= end }));
  const unit = plan.bucketDays === 7 ? "weeks" : "four-week bars";
  const emptyChart = view.show === "views"
    ? { line: ytStored.state === "not_connected" ? "No YouTube channel is connected, so there are no video numbers to draw." : "YouTube hasn't been read for these weeks yet, so there is no curve to draw. The YouTube audit reads it, from the channel's daily allowance at Google.", action: { label: "Open the YouTube audit", href: `/youtube?days=${ytDays}` } }
    : view.show === "engagement"
      ? { line: `No engagement has been pulled back for posts sent in these ${plan.count} ${unit}.`, action: { label: "Open Social performance", href: "/social/performance" } }
      : view.show === "followers"
        ? followerRows.length
          ? { line: "No network has given a follower count for these weeks yet. Counts are read once a day.", action: { label: "Open Social performance", href: "/social/performance" } }
          : { line: "No social account is connected, so there are no followers to draw.", action: admin ? { label: "Open Connections", href: "/admin/connections" } : null }
      : view.show === "keyEvents"
        ? {
            line: !ga4
              ? "GA4 isn't connected, so there are no key events to draw."
              : wrong
                ? `${wrong} So there are no key events of the website to draw.`
              : marksNone(keySetup)
                ? "This site marks no key events in GA4, so there are none to draw. Mark one in GA4 → Admin → Events (a sign-up, a form sent, a purchase) and the next sync counts it."
                : `No key events have been read for visits that began on an article in these ${plan.count} ${unit}.`,
            action: admin ? { label: "Open Analytics settings", href: "/admin/analytics" } : null,
          }
        : {
          line: `No search numbers in these ${plan.count} ${unit}, so there is no curve to draw.`,
          // /admin/* needs ADMIN, so the connect button is an admin's; an editor can type readings in.
          action: admin ? { label: "Connect analytics", href: "/admin/analytics" } : editor ? { label: "Enter this week's numbers", href: "/blog/analytics" } : null,
        };

  // The table: each item's own numbers for the period, then what is slipping.
  const slipTopics = decaying.length
    ? new Map((await db.blogPost.findMany({ where: { workspaceId: workspace.id, id: { in: decaying.map((d) => d.postId) } }, select: { id: true, topic: { select: { name: true } } } })).map((p) => [p.id, p.topic?.name ?? null]))
    : new Map<string, string | null>();
  const allRows = buildRows({
    articles,
    social,
    videos: ytStored.state === "ok" ? videoResults(ytStored.audit) : [],
    slipping: decaying.map((d) => ({ ...d, topic: slipTopics.get(d.postId) ?? null })),
  }, { editor, tz, videoHref: `/youtube?days=${ytDays}` });
  const rows = filterRows(allRows, view.only);
  const counts = chipCounts(allRows);

  // Goals: who set them, for the name's hover.
  const setters = [...new Set(goals.map((g) => g.updatedById).filter((v): v is string => !!v))];
  const names = new Map(
    (setters.length ? await db.user.findMany({ where: { id: { in: setters } }, select: { id: true, name: true, email: true } }) : [])
      .map((u) => [u.id, u.name ?? u.email ?? "someone"]),
  );

  // The notice after an idea is made here.
  const madeKey = parseMade(view.made);
  const madeTitle = madeKey
    ? madeKey.kind === "social"
      ? (await db.socialIdea.findFirst({ where: { id: madeKey.id, workspaceId: workspace.id }, select: { hook: true } }))?.hook
      : (await db.blogIdea.findFirst({ where: { id: madeKey.id, workspaceId: workspace.id }, select: { title: true } }))?.title
    : undefined;

  const t = zonedParts(now, tz);
  const today = `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;

  return (
    <div className="flex flex-col gap-4" data-measure-summary>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-page-head>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 flex-1 basis-80 min-w-0">
          <h1 className="font-mono text-2xl font-bold m-0">Measure</h1>
          <p className="m-0 text-sm text-[var(--mute)]" data-range-line>{rangeLine(range, tz, now)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MeasurePeriod range={range} />
          <ReportButton editor={editor} />
        </div>
      </div>

      {sp.ok && <Banner kind="ok" text={sp.ok} />}
      {sp.err && <Banner kind="err" text={sp.err} />}
      {madeKey && madeTitle && (
        <div role="status" className="rounded-xl border px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" style={{ background: "var(--green-soft)", color: "var(--green-on)", borderColor: "var(--green-on)" }} data-measure-notice>
          <span className="flex-1 basis-60 min-w-0 text-sm font-semibold">{madeNotice(madeKey.kind, madeTitle)}</span>
          <Link href={madeHref(madeKey)} className="btn sm min-h-11 sm:min-h-9 inline-flex items-center">Open Ideas</Link>
          <Link href={measureHref(view, { made: null })} scroll={false} className="btn sm min-h-11 sm:min-h-9 inline-flex items-center">Dismiss</Link>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-[3_1_640px] min-w-0 flex flex-col gap-4">
          <Figures figures={figures} view={view} />

          <section className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4 min-w-0 flex flex-col gap-2.5" aria-label="Over time" data-measure-chart={view.show}>
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="m-0 text-base font-bold">{METRICS[view.show].label}, over time</h2>
              {measured && <span className="text-2xs text-[var(--mute)]">{chartNote(view.show, plan, end, tz)}</span>}
            </div>
            {view.show === "keyEvents" && measured && wrong && <VisitsNotice why={`These aren't the website's visits: ${wrong}`} admin={admin} />}
            {measured ? (
              <>
                <BarChart bars={bars} alt={chartAlt(view.show, bars, plan)} />
                {gaps > 0 && (
                  <p className="m-0 text-2xs text-[var(--mute)]" data-bar-gaps>
                    {gaps} of the {bars.length} bars measured nothing: they are empty because there is no reading, not because the number was zero.
                  </p>
                )}
                {view.show === "engagement" && <p className="m-0 text-2xs text-[var(--mute)]">Engagement keeps growing after a post is sent, so the latest bars are still filling in.</p>}
                {view.show === "followers" && (
                  <p className="m-0 text-2xs text-[var(--mute)]" data-follower-chart-note>
                    {joined.length > 0 && <>{joined.map((j) => `${networkFor(j.provider)?.label ?? j.provider} is counted from ${readingDay(j.day)}`).join(", ")}: its bar rises by everyone who already followed it. </>}
                    <Link href="/social/performance#followers" className="underline">See each account</Link>
                  </p>
                )}
                <ChartMarkList marks={marks} timeZone={tz} canDelete={editor} returnTo={back} />
              </>
            ) : (
              <ChartEmpty line={emptyChart.line} action={emptyChart.action} />
            )}
          </section>

          <ResultsTable
            rows={rows}
            all={allRows.length}
            counts={counts}
            view={view}
            editor={editor}
            back={back}
            period={range.label}
            emptyLine={emptyRowsLine(view.only, range.label)}
            csvName={`measure-${view.only}-${range.preset ? `${range.preset}-days` : "custom"}`}
          />
        </div>

        <aside aria-label="Goals and channels" className="flex-[1_1_300px] min-w-0 flex flex-col gap-3">
          <GoalsBox goals={goals} title={goalsTitle(goals, tz)} admin={admin} view={view} timeZone={tz} now={now} names={names} />
          <ChannelsBox
            rows={channelRows({
              search: { value: search.headline.value, previous: search.headline.previous },
              networks,
              youtube: { value: yt.headline.value, previous: yt.headline.previous, reason: ytStored.state === "not_connected" ? "No channel connected" : `Not read for ${ytDays} days` },
            })}
            production={productionLine({ articles: made.headline.value ?? 0, social: made.more[0]?.value ?? 0, videos: made.more[1]?.value ?? 0 })}
          />
          {keywordCount > 0 && (
            <KeywordMoversBox
              movers={movers ? {
                week: shortDay(movers.latest, "UTC"),
                fellOff: movers.fellOff.slice(0, 5).map((m) => ({ phrase: m.phrase, text: `${posText(m.before)} → ${posText(m.after)}`, change: null })),
                up: movers.up.map((m) => ({ phrase: m.phrase, text: `${posText(m.before)} → ${posText(m.after)}`, change: `▲ ${m.change!.toFixed(1)}` })),
                down: movers.down.map((m) => ({ phrase: m.phrase, text: `${posText(m.before)} → ${posText(m.after)}`, change: `▼ ${Math.abs(m.change!).toFixed(1)}` })),
              } : null}
            />
          )}
          {inGoogle && (
            <section className="rounded-xl border border-[var(--line)] bg-[var(--card)] p-4 flex flex-col gap-1.5" aria-label="In Google" data-in-google={`${inGoogle.indexed}/${inGoogle.of}`}>
              <h2 className="m-0 text-sm font-bold">{inGoogle.indexed} of {inGoogle.of} article{inGoogle.of === 1 ? "" : "s"} in Google</h2>
              <p className="m-0 text-xs text-[var(--mute)]">
                As Google&apos;s URL Inspection said, {shortDay(new Date(indexStatus!.at), tz)}.
                {inGoogle.unknown ? ` ${inGoogle.unknown} more weren't answered.` : ""}
              </p>
              {notInGoogle.length > 0 && (
                <ul className="m-0 pl-4 text-xs flex flex-col gap-0.5">
                  {notInGoogle.slice(0, 5).map((p) => (
                    <li key={p.id}><Link href={`/blog/${p.id}?open=results`} className="underline">{p.title}</Link></li>
                  ))}
                  {notInGoogle.length > 5 && <li className="text-[var(--mute)] list-none -ml-4">and {notInGoogle.length - 5} more</li>}
                </ul>
              )}
            </section>
          )}
          <NotesBox notes={notes} editor={editor} back={back} today={today} />
        </aside>
      </div>
    </div>
  );
}
