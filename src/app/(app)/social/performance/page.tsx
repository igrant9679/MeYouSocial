import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { SubmitButton } from "@/components/SubmitButton";
import { getPostingTimeZone, getQueue } from "@/lib/social/slots";
import { RangePicker } from "@/components/RangePicker";
import { measureRange, type RangeInput } from "@/lib/measure-range";
import { readingsForWorkspace, byNetwork } from "@/lib/social/performance";
import { networkFor } from "@/lib/social/networks";
import { followerSummary } from "@/lib/social/followers";
import { growthWords, totalWords } from "@/lib/social/follower-growth";
import { FollowersTable } from "@/components/FollowersTable";
import { WriterExamples } from "@/components/WriterExamples";
import { workedPosts } from "@/lib/social/feed-memory-data";
import { syncSocialPerformanceAction } from "@/app/actions/social-slots";
import { Banner, Empty, PostCard, listKeys } from "@/components/SocialPostCard";
import { videosAmong } from "@/lib/social/validate";
import { EmptyState } from "@/components/EmptyState";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { PERF_CHIPS, PERF_STATUSES, perfHref, perfPull, perfStatuses, pickOpen, readPerfState, type PerfChip } from "@/lib/measure-tabs-view";

// What went out, and what came back. Engagement is pulled on demand rather than
// polled, so an empty panel means "not asked yet" — and says so.
//
// One screen since 2026-12-11 (the owner's "2. Measures"): a head line with ONE filled Pull engagement (editors,
// once something went out — the old header button), the range, each network's figures as one row of small cards,
// then the history: chips All · Posted · Partly sent · Failed · Sending with counts, 25 rows a page (PRF-02), and the
// post pressed opens beside the list as the old card (`open`), with the card's own buttons under its own rules.

type SP = { ok?: string; err?: string; page?: string; only?: string; open?: string } & RangeInput;

const HISTORY_PAGE = 25;
const STATUS_HUE: Record<string, string> = { posted: "green", partial: "amber", failed: "rose", publishing: "blue" };
const STATUS_WORD: Record<string, string> = { posted: "posted", partial: "partly sent", failed: "failed", publishing: "sending" };

export default async function SocialPerformancePage({ searchParams }: { searchParams: Promise<SP> }) {
  // A read page (MEA-10): it bounced viewers to /forbidden. Its actions are
  // the editors' — Pull engagement and each card's buttons.
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const { ok, err } = sp;
  const view = readPerfState(sp);
  // One range for all of Measure (E-MEA-01): the per-network rollup follows it.
  const range = await measureRange(sp, await getPostingTimeZone(workspace.id).catch(() => "UTC"));
  const isAdmin = canAdmin(membership.role);
  const editor = canEdit(membership.role);

  const allWhere = { workspaceId: workspace.id, status: { in: [...PERF_STATUSES] } };
  const historyWhere = { workspaceId: workspace.id, status: { in: perfStatuses(view.only) } };
  const [history, byStatus, queue, requireApproval, readings, followers, worked] = await Promise.all([
    db.socialPost.findMany({
      where: historyWhere,
      orderBy: { createdAt: "desc" },
      include: {
        targets: true,
        topic: { select: { name: true } },
        campaign: { select: { name: true, color: true } },
        recycledFrom: { select: { id: true } },
      },
      skip: (view.page - 1) * HISTORY_PAGE,
      take: HISTORY_PAGE,
    }),
    db.socialPost.groupBy({ by: ["status"], where: allWhere, _count: { _all: true } }),
    getQueue(workspace.id),
    getSetting("social:require_approval", workspace.id).catch(() => "").then((v) => v === "true"),
    readingsForWorkspace(workspace.id, range.since, range.until),
    followerSummary(workspace.id, range),
    workedPosts(workspace.id),
  ]);
  const counts = Object.fromEntries(PERF_CHIPS.map(([k]) => [k, 0])) as Record<PerfChip, number>;
  for (const g of byStatus) {
    counts.all += g._count._all;
    if (g.status in counts) counts[g.status as PerfChip] += g._count._all;
  }
  const total = counts[view.only];
  // The post opened: on this page of the list, else looked up on its own (an older one linked from elsewhere).
  const opened = pickOpen(history, view.open) ?? (view.open
    ? await db.socialPost.findFirst({
        where: { id: view.open, workspaceId: workspace.id, status: { in: [...PERF_STATUSES] } },
        include: { targets: true, topic: { select: { name: true } }, campaign: { select: { name: true, color: true } }, recycledFrom: { select: { id: true } } },
      })
    : null);
  const videos = opened ? await videosAmong(workspace.id, [opened.mediaKeys, ...opened.targets.map((t) => t.mediaKeys)].flatMap(listKeys)) : {};
  const here = perfHref({ only: view.only, page: view.page, open: opened?.id ?? null });

  const networks = byNetwork(readings);

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Social performance</h1>
          <p className="text-xs text-[var(--mute)] m-0">Every published post, per network, with the engagement each one reported back.</p>
        </div>
        {perfPull(editor, counts.all) && (
          <form action={syncSocialPerformanceAction}>
            <SubmitButton className="btn primary sm whitespace-nowrap" pendingText="Pulling…" title="Pull likes, comments, shares, impressions and follower counts back from each network">
              <BarChart3 className="w-3.5 h-3.5" /> Pull engagement
            </SubmitButton>
          </form>
        )}
      </div>

      {ok && <Banner kind="ok" text={ok} />}
      {err && <Banner kind="err" text={err} />}

      <RangePicker range={range} path="/social/performance" note="The post history below lists every published post, whatever the range." />

      {/* Per-network rollup — over the range. */}
      {networks.length === 0 ? (
        <div className="mb-4">
          <EmptyState
            line={`No engagement has been recorded for any network in the ${range.label}.`}
            note="Blank is not zero. Figures are synced from posts that have actually gone out, and anything a network does not report stays blank rather than becoming a number."
            action={{ label: "Open Social posts", href: "/distribute" }}
          />
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 mb-4" data-perf-networks>
          {networks.map((n) => {
            const net = networkFor(n.provider);
            return (
              <div key={n.provider} className="card !py-2">
                <div className="flex items-center gap-1.5 mb-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
                  <span className="text-sm font-semibold">{net?.label ?? n.provider}</span>
                  <span className="flex-1" />
                  <span className="font-mono text-micro text-[var(--mute)]">{n.posts} post{n.posts === 1 ? "" : "s"}</span>
                </div>
                {/* As wide as their words, wrapping before they touch: four equal columns ran the labels into each other (2026-12-27). */}
                <div className="flex flex-wrap justify-between gap-x-3 gap-y-1" data-perf-figures>
                  <Metric label="impressions" value={n.impressions} />
                  <Metric label="engagement" value={n.engagement} />
                  <Metric label="clicks" value={n.clicks} />
                  <Metric label="eng. rate" value={n.engagementRate} suffix="%" />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {followers.accounts.length > 0 && (
        <section id="followers" className="card !py-2.5 mb-4 scroll-mt-24" aria-label="Followers">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h2 className="text-sm font-semibold m-0">Followers</h2>
            {followers.total.value !== null && <span className="text-xs text-[var(--mute)]" data-follower-total>{totalWords(followers.total)}{growthWords(followers.total) && `, ${growthWords(followers.total)} over the ${range.label}`}</span>}
          </div>
          <FollowersTable rows={followers.accounts} end={followers.end} csv="followers" />
          <p className="text-2xs text-[var(--mute)] mt-2 mb-0">Counted once a day from each network, for the whole account. Someone who follows two of your accounts is counted in both.</p>
        </section>
      )}

      {counts.all > 0 && <WriterExamples worked={worked} editor={editor} timeZone={queue.timeZone} back={here} />}

      {counts.all === 0 ? (
        <Empty text="No posts have gone out from this workspace yet." note="Each post appears here once it sends, with its own status per network." to="/social/compose" cta="Compose a post" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3" data-perf-chips>
            <h2 className="text-sm font-semibold m-0 mr-1">History</h2>
            {PERF_CHIPS.map(([k, label]) => (
              <Link key={k} href={perfHref({ only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-start gap-3">
            <div className="card !py-1.5 flex-[1_1_26rem] min-w-0" data-perf-list>
              {history.length === 0 ? (
                <p className="text-xs text-[var(--mute)] py-2 m-0">No post {view.only === "all" ? "here" : `is ${STATUS_WORD[view.only]}`}.</p>
              ) : history.map((p) => {
                const on = opened?.id === p.id;
                const when = p.publishedAt ?? p.scheduledAt ?? p.createdAt;
                return (
                  <Link key={p.id} href={perfHref({ only: view.only, page: view.page, open: p.id })} scroll={false} aria-current={on ? "true" : undefined}
                    className="flex items-center gap-2 py-2 px-2 -mx-2 rounded-lg border-b border-[var(--line)] last:border-0 hover:bg-[var(--zebra)]"
                    style={on ? { background: "var(--accent-soft)" } : undefined} data-perf-row={p.id}>
                    <span className="flex gap-0.5 shrink-0" aria-hidden>
                      {[...new Set(p.targets.map((t) => t.provider))].slice(0, 5).map((prov) => (
                        <span key={prov} className="w-2 h-2 rounded-full" style={{ background: networkFor(prov)?.color ?? "var(--mute)" }} title={networkFor(prov)?.label ?? prov} />
                      ))}
                    </span>
                    <span className="text-xs flex-1 min-w-0 truncate">{p.text.trim() || "(no text)"}</span>
                    <span className="font-mono text-micro text-[var(--mute)] shrink-0 hidden sm:inline">{formatZonedMoment(when, queue.timeZone)}</span>
                    <span className="font-mono text-micro px-1.5 py-0.5 rounded-full shrink-0" style={{ background: `var(--${STATUS_HUE[p.status] ?? "slate"}-soft)`, color: `var(--${STATUS_HUE[p.status] ?? "slate"}-on)` }}>
                      {STATUS_WORD[p.status] ?? p.status}
                    </span>
                  </Link>
                );
              })}
              {total > HISTORY_PAGE && (
                <div className="flex items-center gap-2 text-xs pt-2" data-perf-pager>
                  {view.page > 1 && <Link href={perfHref({ only: view.only, page: view.page - 1 })} className="btn sm">Newer</Link>}
                  <span className="text-[var(--mute)]">
                    {(view.page - 1) * HISTORY_PAGE + 1}–{Math.min(view.page * HISTORY_PAGE, total)} of {total}
                  </span>
                  {view.page * HISTORY_PAGE < total && <Link href={perfHref({ only: view.only, page: view.page + 1 })} className="btn sm">Older</Link>}
                </div>
              )}
            </div>

            <div className="flex-[1_1_28rem] min-w-0 md:sticky md:under-strip" data-perf-open={opened?.id ?? ""}>
              {opened ? (
                <PostCard post={opened} videos={videos} returnTo={here} timeZone={queue.timeZone} isAdmin={isAdmin} approvalOn={requireApproval} readOnly={!editor} />
              ) : (
                <p className="card text-xs text-[var(--mute)] m-0">
                  Press a post to see it as sent, each network&apos;s status and what it reported back{editor ? ", with the post's own buttons" : ""}.
                </p>
              )}
            </div>
          </div>
        </>
      )}

      <p className="text-2xs text-[var(--mute)] mt-4">
        Looking for search and traffic instead? That lives on{" "}
        <Link href="/insights?show=search" className="underline">Insights</Link>, which joins these numbers to GA4 and Search Console.
      </p>
    </div>
  );
}

/** A measured figure, or a dash. Never a zero standing in for "unknown". */
function Metric({ label, value, suffix = "" }: { label: string; value: number | null; suffix?: string }) {
  return (
    <div>
      <div className="text-sm font-bold leading-tight">
        {value === null
          ? <span className="text-[var(--mute)]" title="Not reported by this network">—</span>
          : `${value.toLocaleString("en-GB")}${suffix}`}
      </div>
      <div className="font-mono text-micro text-[var(--mute)] whitespace-nowrap">{label}</div>
    </div>
  );
}
