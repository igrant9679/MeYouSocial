import { complianceFacts } from "@/lib/report-facts";
import Link from "next/link";
import { db } from "@/lib/db";
import { autopilotFeed, hasSeriesData, homeStats, postPerformance, unmeasuredWeeks, weeklySeries } from "@/lib/dashboard-data";
import { AreaChart, HBars } from "@/components/charts";
import { marksFor } from "@/lib/chart-annotations";
import { ChartMarkList } from "@/components/ChartMarks";
import { MOTIF_SEED_BY_KEY, parseMotifs } from "@/lib/motifs";
import type { BlockKey } from "@/lib/report-defs";
import { EmptyState } from "@/components/EmptyState";
import { daysAgo } from "@/lib/request-time";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";
import { CsvButton } from "@/components/CsvButton";

/**
 * Report blocks — each one is an async server component that loads its own
 * rows. Every block renders an honest empty state when the workspace has no
 * data for it; none of them invent numbers.
 */

const num = "font-mono tabular-nums";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card anim-rise">
      <h2 className="font-mono text-sm font-bold mb-2">{title}</h2>
      {children}
    </section>
  );
}

/**
 * ⚠ Every report block's blank panel used to be a muted sentence with nothing
 * to press — ten tiles all saying "no data" (audit B6). `to`/`cta` give each
 * one the single next step, through the shared EmptyState.
 */
/** Weeks with no measurement, named so their zeros are not read as real. */
function Gaps({ n, of }: { n: number; of: number }) {
  if (n === 0) return null;
  return (
    <p className="text-micro text-[var(--mute)] mt-1 mb-0">
      {n} of the {of} weeks recorded nothing — those points sit at zero for want of a measurement, not because the number was zero.
    </p>
  );
}

function Empty({ children, to, cta, canAct = true }: { children: React.ReactNode; to?: string; cta?: string; canAct?: boolean }) {
  return (
    <EmptyState
      variant="inline"
      plain
      line={<span className="text-xs text-[var(--mute)]">{children}</span>}
      // ⚠ `canAct` is not decoration. Reports are the one surface a VIEWER is
      // expected to live on, and every action these blocks offer needs EDITOR:
      // /social/compose is requireRole("EDITOR") and bounces them to
      // /forbidden, and /blog/analytics opens but hides the entry form. A
      // button that cannot work is worse than no button — EmptyState's own
      // contract says offer nothing and say who can instead.
      action={canAct && to && cta ? { label: cta, href: to } : null}
      note={!canAct && to ? "An editor can act on this." : undefined}
    />
  );
}

export async function ReportBlock({ block, workspaceId, weeks, canAct = true }: { block: BlockKey; workspaceId: string; weeks: number; canAct?: boolean }) {
  // ⚠ The report's range reaches EVERY block that has a window (MEA-11); the
  // rest say what they show instead ("this month", "today", "right now").
  const days = weeks * 7;
  const since = daysAgo(days);
  switch (block) {
    case "kpis": {
      const stats = await homeStats(workspaceId);
      const delta = stats.publishedThisMonth - stats.publishedLastMonth;
      return (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: "Published this month", value: String(stats.publishedThisMonth), note: `${delta >= 0 ? "▲ +" : "▼ "}${delta} vs the same days last month`, tone: delta >= 0 ? "var(--green-on)" : "var(--rose-on)" },
            { label: "Clicks this week", value: stats.clicksThisWeek == null ? "—" : String(stats.clicksThisWeek), note: stats.clicksThisWeek == null ? "not measured this week" : "from snapshots", tone: "var(--mute)" },
            { label: "Avg position", value: stats.avgPosition?.toFixed(1) ?? "—", note: "lower is better", tone: "var(--mute)" },
            { label: "Blockers", value: String(stats.unverifiedCitations + stats.postsMissingAssets), note: `${stats.unverifiedCitations} citations · ${stats.postsMissingAssets} assets`, tone: "var(--amber-on)" },
          ].map((k) => (
            <div key={k.label} className="card anim-rise">
              <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] font-bold">{k.label}</div>
              <div className={`${num} font-bold text-2xl leading-tight`}>{k.value}</div>
              <div className="text-2xs font-semibold" style={{ color: k.tone }}>{k.note}</div>
            </div>
          ))}
        </div>
      );
    }

    case "impressions_chart": {
      const series = await weeklySeries(workspaceId, weeks);
      const marks = hasSeriesData(series) ? await marksFor(workspaceId, series) : [];
      const tz = marks.length ? await getPostingTimeZone(workspaceId).catch(() => "UTC") : "UTC";
      return (
        <Card title={`Impressions — last ${weeks} weeks`}>
          {hasSeriesData(series) ? (
            <><AreaChart points={series.map((p) => ({ label: p.label, value: p.impressions }))} color="var(--blue)" title="Impressions" marks={marks} /><Gaps n={unmeasuredWeeks(series, "impressions")} of={series.length} /><ChartMarkList marks={marks} timeZone={tz} canDelete={false} returnTo="/reports" /></>
          ) : (
            <Empty canAct={canAct} to="/blog/analytics" cta="Add this week's numbers">No weekly impressions have been recorded, so there is no curve to draw — blank here means not measured, not zero.</Empty>
          )}
        </Card>
      );
    }

    case "clicks_chart": {
      const series = await weeklySeries(workspaceId, weeks);
      const marks = hasSeriesData(series) ? await marksFor(workspaceId, series) : [];
      const tz = marks.length ? await getPostingTimeZone(workspaceId).catch(() => "UTC") : "UTC";
      return (
        <Card title={`Clicks — last ${weeks} weeks`}>
          {hasSeriesData(series) ? (
            <><AreaChart points={series.map((p) => ({ label: p.label, value: p.clicks }))} color="var(--teal)" title="Clicks" marks={marks} /><Gaps n={unmeasuredWeeks(series, "clicks")} of={series.length} /><ChartMarkList marks={marks} timeZone={tz} canDelete={false} returnTo="/reports" /></>
          ) : (
            <Empty canAct={canAct} to="/blog/analytics" cta="Add this week's numbers">No weekly clicks have been recorded yet.</Empty>
          )}
        </Card>
      );
    }

    case "movers": {
      // Published-only in the query — see the note on postPerformance.
      const perf = await postPerformance(workspaceId, 40, { status: "published", days });
      const withDelta = perf
        .filter((p) => p.position != null && p.prevPosition != null)
        .map((p) => ({ ...p, delta: p.prevPosition! - p.position! }))
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 6);
      return (
        <Card title={`Biggest movers — last ${weeks} weeks vs the ${weeks} before`}>
          {withDelta.length === 0 ? (
            <Empty canAct={canAct} to="/blog/analytics" cta="Add this week's numbers">No post has positions in both windows yet, so there is no movement to compare.</Empty>
          ) : (
            <ul className="m-0 p-0">
              {withDelta.map((p) => (
                <li key={p.id} className="flex items-baseline gap-2 text-xs border-t border-[var(--line)] first:border-0 py-1.5">
                  <Link href={`/blog/${p.id}`} className="font-semibold hover:underline flex-1 truncate">{p.title}</Link>
                  <span className={num}>{p.position!.toFixed(1)}</span>
                  <b className={num} style={{ color: p.delta >= 0 ? "var(--green-on)" : "var(--rose-on)" }}>
                    {p.delta >= 0 ? "▲" : "▼"} {Math.abs(p.delta).toFixed(1)}
                  </b>
                </li>
              ))}
            </ul>
          )}
        </Card>
      );
    }

    case "posts_table": {
      const perf = await postPerformance(workspaceId, 10, { status: "published", days });
      return (
        <Card title={`Content — the latest ${perf.length} published, last ${weeks} weeks`}>
          {perf.length === 0 ? (
            <Empty canAct={canAct} to="/publish" cta="See what's waiting">Nothing has been published from this workspace yet, so there is no content to rank.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex justify-end mb-1"><CsvButton table="report-content" filename="report-content" /></div>
              <table data-csv="report-content" className="w-full text-xs border-collapse">
                <thead><tr className="text-left text-[var(--mute)]">
                  {["Post", "Keyword", "Pos", `Δ vs prior ${weeks}w`, "Clicks"].map((h, i) => (
                    <th key={h} className={`py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] ${i >= 2 ? "text-right" : ""}`}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {perf.map((p) => {
                    const d = p.position != null && p.prevPosition != null ? p.prevPosition - p.position : null;
                    return (
                      <tr key={p.id} className="odd:bg-[var(--zebra)]">
                        <td className="py-1.5 px-2 border-b border-[var(--line)]"><Link href={`/blog/${p.id}`} className="font-semibold hover:underline">{p.title}</Link></td>
                        <td className="py-1.5 px-2 border-b border-[var(--line)] text-[var(--mute)]">{p.focusKeyword ?? "—"}</td>
                        <td className={`py-1.5 px-2 border-b border-[var(--line)] text-right ${num}`}>{p.position?.toFixed(1) ?? "—"}</td>
                        <td className={`py-1.5 px-2 border-b border-[var(--line)] text-right ${num} font-bold`} style={{ color: d == null ? "var(--mute)" : d >= 0 ? "var(--green-on)" : "var(--rose-on)" }}>
                          {d == null ? "—" : `${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}`}
                        </td>
                        <td className={`py-1.5 px-2 border-b border-[var(--line)] text-right ${num}`}>{p.clicks ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      );
    }

    case "position_buckets": {
      const perf = await postPerformance(workspaceId, 60, { status: "published", days });
      const positions = perf.filter((p) => p.status === "published" && p.position != null).map((p) => p.position!);
      const rows = [
        { label: "Top 3", value: positions.filter((x) => x <= 3).length, color: "var(--blue-on)" },
        { label: "4 – 10", value: positions.filter((x) => x > 3 && x <= 10).length, color: "color-mix(in srgb, var(--blue) 70%, var(--bg))" },
        { label: "11 – 20", value: positions.filter((x) => x > 10 && x <= 20).length, color: "color-mix(in srgb, var(--blue) 42%, var(--bg))" },
        { label: "21 +", value: positions.filter((x) => x > 20).length, color: "color-mix(in srgb, var(--blue) 18%, var(--bg))" },
      ];
      return (
        <Card title={`Keyword positions — last ${weeks} weeks`}>
          {positions.length === 0 ? <Empty canAct={canAct} to="/blog/analytics" cta="Add this week's numbers">No post has a recorded search position yet.</Empty> : <HBars rows={rows} />}
        </Card>
      );
    }

    case "pipeline_bars": {
      const [byStatus, ideas] = await Promise.all([
        db.blogPost.groupBy({ by: ["status"], where: { workspaceId }, _count: { _all: true } }),
        db.blogIdea.count({ where: { workspaceId, status: { in: ["discovered", "approved"] } } }),
      ]);
      const c = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
      return (
        <Card title="Pipeline — right now">
          <HBars rows={[
            { label: "Ideas open", value: ideas, color: "var(--cyan-on)" },
            { label: "Drafting", value: c("drafting"), color: "var(--amber-on)" },
            { label: "In review", value: c("draft_review"), color: "var(--blue-on)" },
            { label: "Approval", value: c("final_approval"), color: "var(--violet-on)" },
            { label: "Published", value: c("published"), color: "var(--green-on)" },
          ]} />
        </Card>
      );
    }

    case "velocity": {
      const since = new Date();
      since.setDate(since.getDate() - weeks * 7);
      // MEA-15: ideas whose post published IN this window (it averaged 100
      // arbitrary ideas of any age), refresh ideas left out, as a median with n.
      const posts = await db.blogPost.findMany({
        where: { workspaceId, publishedAt: { gte: since } },
        select: { id: true, publishedAt: true },
      });
      const done = await db.blogIdea.findMany({
        where: { workspaceId, postId: { in: posts.map((p) => p.id) }, source: { not: "refresh" } },
        select: { createdAt: true, postId: true },
      });
      const byId = new Map(posts.map((p) => [p.id, p.publishedAt!]));
      const cycles = done
        .filter((d) => d.postId && byId.has(d.postId))
        .map((d) => (byId.get(d.postId!)!.getTime() - d.createdAt.getTime()) / 86400000)
        .filter((days) => days >= 0);
      const published = await db.blogPost.count({ where: { workspaceId, status: "published", publishedAt: { gte: since } } });
      const sorted = [...cycles].sort((a, b) => a - b);
      const avg = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;
      return (
        <Card title={`Pipeline velocity — last ${weeks} weeks`}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className={`${num} font-bold text-2xl`}>{avg != null ? avg.toFixed(1) : "—"}</div>
              <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] font-bold">median days idea → published</div>
              <div className="text-2xs text-[var(--mute)] mt-1">{avg == null ? `no idea published in the last ${weeks}w` : `n = ${sorted.length}, published in the last ${weeks}w`}</div>
            </div>
            <div>
              <div className={`${num} font-bold text-2xl`}>{(published / Math.max(1, weeks)).toFixed(1)}</div>
              <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] font-bold">published / week (last {weeks}w)</div>
            </div>
          </div>
        </Card>
      );
    }

    case "autopilot_budget": {
      // The autopilot's own count and limit (MEA-15: three actions against a
      // budget of five; MEA-20: the posting timezone's day, not the server's).
      const weekAgo = daysAgo(7);
      const { generationsToday, DAILY_AI_BUDGET } = await import("@/lib/blog-autopilot");
      const [today, failures] = await Promise.all([
        generationsToday(workspaceId),
        db.auditLog.count({ where: { workspaceId, action: { in: ["video.render_failed"] }, createdAt: { gte: weekAgo } } }),
      ]);
      return (
        <Card title="Autopilot budget — today">
          <div className="flex items-center gap-3 mb-2">
            <div className="flex-1 h-2.5 rounded-full bg-[var(--panel)] overflow-hidden">
              <div className="h-full rounded-full anim-grow" style={{ width: `${Math.min(100, (today / DAILY_AI_BUDGET) * 100)}%`, background: today >= DAILY_AI_BUDGET * 0.8 ? "var(--amber)" : "var(--green)" }} />
            </div>
            <span className={`${num} text-sm font-bold`}>{today}/{DAILY_AI_BUDGET}</span>
          </div>
          <p className="text-2xs text-[var(--mute)]">
            Unattended generations today (posting timezone) against the daily budget · {failures} render failure{failures === 1 ? "" : "s"} in 7 days
          </p>
        </Card>
      );
    }

    case "autopilot_feed": {
      const feedTz = await getPostingTimeZone(workspaceId).catch(() => "UTC");
      const feed = await autopilotFeed(workspaceId, 10);
      return (
        <Card title="Autopilot activity — the latest runs">
          {feed.length === 0 ? (
            <Empty canAct={canAct} to="/setup/automation" cta="Open Automation">No autopilot activity has been recorded. An idle sweep writes nothing on purpose, so this is also what a workspace with nothing to do looks like.</Empty>
          ) : (
            <ul className="m-0 p-0 text-xs">
              {feed.map((e, i) => (
                <li key={i} className="border-t border-[var(--line)] first:border-0 py-1.5 flex items-baseline gap-2">
                  <span className="font-mono text-micro text-[var(--mute)] w-24 shrink-0">
                    {formatZonedMoment(e.at, feedTz)}
                  </span>
                  <span className="flex-1">{e.label}</span>
                  {e.tone === "warn" && <span className="chip font-mono text-micro font-bold px-1.5 rounded-full" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>!</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      );
    }

    case "compliance": {
      const [citTotal, citVerified, reviewPosts] = await Promise.all([
        db.blogCitation.count({ where: { post: { workspaceId } } }),
        db.blogCitation.count({ where: { verified: true, post: { workspaceId } } }),
        db.blogPost.findMany({
          where: { workspaceId, status: { in: ["draft_review", "final_approval"] } },
          select: { images: { select: { role: true, status: true } } },
        }),
      ]);
      const awaitingAssets = reviewPosts.filter((p) => {
        const ok = (role: string) => p.images.some((i) => i.role === role && i.status === "approved");
        return !ok("featured") || !ok("og");
      }).length;
      const facts = await complianceFacts(workspaceId);
      return (
        <Card title="Editorial compliance — right now">
          <ul className="m-0 p-0 text-xs flex flex-col gap-2">
            <li className="flex items-center gap-2">
              <span className={`${num} font-bold`} style={{ color: facts.overridden ? "var(--amber-on)" : "var(--green-on)" }}>{facts.overridden}/{facts.published}</span>
              <span className="text-[var(--mute)]">published under an admin override of the required checks</span>
            </li>
            <li className="flex items-center gap-2">
              <span className={`${num} font-bold`} style={{ color: citVerified === citTotal ? "var(--green-on)" : "var(--amber-on)" }}>{citVerified}/{citTotal}</span>
              <span className="text-[var(--mute)]">✓ citations verified</span>
            </li>
            <li className="flex items-center gap-2">
              <span className={`${num} font-bold`} style={{ color: awaitingAssets ? "var(--amber-on)" : "var(--green-on)" }}>{awaitingAssets}</span>
              <span className="text-[var(--mute)]">⚠ posts in review awaiting images</span>
            </li>
          </ul>
        </Card>
      );
    }

    case "motif_mix": {
      const posts = await db.blogPost.findMany({ where: { workspaceId, status: "published", publishedAt: { gte: since } }, select: { motifs: true } });
      const counts = new Map<string, number>();
      let unset = 0;
      for (const p of posts) {
        const dom = parseMotifs(p.motifs)[0]?.key;
        if (dom) counts.set(dom, (counts.get(dom) ?? 0) + 1);
        else unset++;
      }
      const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({
        label: MOTIF_SEED_BY_KEY.get(k as never)?.label ?? k,
        value: v,
        color: "var(--violet-on)",
      }));
      return (
        <Card title={`Voice mix — dominant motif of posts published in the last ${weeks} weeks`}>
          {rows.length === 0 ? (
            <Empty canAct={canAct} to={unset ? "/blog?view=list" : "/publish"} cta={unset ? "Open Articles" : "See what's waiting"}>
              {unset
                ? `${unset} post${unset === 1 ? "" : "s"} published in the last ${weeks} weeks carr${unset === 1 ? "ies" : "y"} no motif blend, so there is no voice mix to show. A blend is stored on the article by its editor — the workspace default steers generation but is never saved onto the post.`
                : `Nothing was published in the last ${weeks} weeks, so there is no voice mix to show.`}
            </Empty>
          ) : (
            <div className="max-w-lg">
              <HBars rows={rows} />
              {unset > 0 && <p className="text-2xs text-[var(--mute)] mt-2">{unset} published without an explicit blend.</p>}
            </div>
          )}
        </Card>
      );
    }

    case "social_table": {
      // MEA-08: social goes out as SocialPost legs (SocialPostTarget) since
      // 21 Sep; the retired SocialVariant table only ever grew stale.
      const legs = await db.socialPostTarget.findMany({
        where: { post: { workspaceId, createdAt: { gte: since } } },
        select: { provider: true, status: true },
      });
      const platforms = [...new Set(legs.map((l) => l.provider))].sort();
      return (
        <Card title={`Social posts by network — made in the last ${weeks} weeks`}>
          {legs.length === 0 ? (
            <Empty canAct={canAct} to="/social/compose" cta="Compose a post">{`No social post was made in the last ${weeks} weeks.`}</Empty>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex justify-end mb-1"><CsvButton table="report-social" filename="report-social-by-network" /></div>
              <table data-csv="report-social" className="w-full text-xs border-collapse">
                <thead><tr className="text-left text-[var(--mute)]">
                  {["Network", "Waiting", "Posted", "Failed"].map((h, i) => (
                    <th key={h} className={`py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] ${i > 0 ? "text-right" : ""}`}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {platforms.map((p) => {
                    const of = (s: string) => legs.filter((v) => v.provider === p && v.status === s).length;
                    return (
                      <tr key={p} className="odd:bg-[var(--zebra)]">
                        <td className="py-1.5 px-2 border-b border-[var(--line)] font-semibold capitalize">{p}</td>
                        <td className={`py-1.5 px-2 border-b border-[var(--line)] text-right ${num}`}>{of("pending")}</td>
                        <td className={`py-1.5 px-2 border-b border-[var(--line)] text-right ${num}`}>{of("posted")}</td>
                        <td className={`py-1.5 px-2 border-b border-[var(--line)] text-right ${num}`}>{of("failed")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      );
    }

    case "video_table": {
      const renders = await db.videoRender.findMany({ where: { workspaceId, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 12 });
      const doneRenders = renders.filter((r) => r.status === "done");
      const priced = doneRenders.filter((r) => r.costEstimate != null);
      const spend = priced.reduce((a, r) => a + (r.costEstimate ?? 0), 0);
      return (
        <Card title={`Video renders — last ${weeks} weeks`}>
          {renders.length === 0 ? (
            <Empty canAct={canAct} to="/publish" cta="Open Articles">{`No render in the last ${weeks} weeks — a published article is packaged into one from its Going out group.`}</Empty>
          ) : (
            <>
              <p className="text-2xs text-[var(--mute)] mb-2">
                {priced.length
                  ? <>Estimated spend on completed renders: <b className={num}>${spend.toFixed(2)}</b> at the operator&apos;s prices — estimates, not invoices{priced.length < doneRenders.length ? `; ${doneRenders.length - priced.length} unpriced` : ""}</>
                  : <>{doneRenders.reduce((a, r) => a + r.seconds, 0)} seconds rendered — no price set, so no cost is shown</>}
              </p>
              <ul className="m-0 p-0 text-xs">
                {renders.map((r) => (
                  <li key={r.id} className="border-t border-[var(--line)] first:border-0 py-1.5 flex items-baseline gap-2">
                    <span className="chip font-mono text-micro font-bold px-1.5 rounded-full" style={{
                      background: r.status === "done" ? "var(--green-soft)" : r.status === "failed" ? "var(--rose-soft)" : "var(--panel)",
                      color: r.status === "done" ? "var(--green-on)" : r.status === "failed" ? "var(--rose-on)" : "var(--mute)",
                    }}>{r.status}</span>
                    <span className="flex-1 truncate font-semibold">{r.title}</span>
                    <span className={`${num} text-[var(--mute)]`}>{r.seconds}s · {r.costEstimate != null ? `$${r.costEstimate.toFixed(2)}` : "—"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      );
    }

    case "topics": {
      // The spine's far end (2026-09-21): one row per Topic, the three formats
      // side by side, every cell measured or a dash. The full table with its
      // reasons is Measure → By Topic; this is the report's compact reading.
      const { topicMeasure } = await import("@/lib/topic-measure");
      const m = await topicMeasure(workspaceId, Math.max(7, weeks * 7));
      const t = (v: number | null) => (v == null ? <span className="text-[var(--mute)]" title="Not measured">—</span> : <span className={num}>{v.toLocaleString()}</span>);
      return (
        <Card title={`Topics — what each earned, last ${weeks} weeks, per format`}>
          {m.rows.length === 0 ? (
            <Empty to="/ideas/topics" cta="Add a Topic" canAct={canAct}>No Topics yet, so nothing to measure by.</Empty>
          ) : (
            <>
              <div className="overflow-x-auto">
                <div className="flex justify-end mb-1"><CsvButton table="report-topics" filename="report-topics" /></div>
                <table data-csv="report-topics" className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="text-left text-[var(--mute)]">
                      <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">Topic</th>
                      <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right" title="Published / made · clicks">Articles</th>
                      <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right" title="Renders · views of the Topic's linked uploads, plus videos matched by keyword (kw)">Video</th>
                      <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right" title="Posted / made · engagement">Social</th>
                      <th className="py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right">Ideas waiting</th>
                    </tr>
                  </thead>
                  <tbody>
                    {m.rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-1.5 px-2 border-b border-[var(--line)]"><Link href={`/ideas/topics/${r.id}`} className="hover:underline">{r.name}</Link></td>
                        <td className="py-1.5 px-2 border-b border-[var(--line)] text-right"><span className={num}>{r.articles.published}/{r.articles.made}</span> · {t(r.articles.clicks)}</td>
                        <td className="py-1.5 px-2 border-b border-[var(--line)] text-right"><span className={num}>{r.video.renders}</span> · {t(r.video.views)}{r.video.views != null && r.video.matched > 0 && <span className="text-micro text-[var(--mute)] ml-0.5">kw</span>}</td>
                        <td className="py-1.5 px-2 border-b border-[var(--line)] text-right"><span className={num}>{r.social.posted}/{r.social.posts}</span> · {t(r.social.engagement)}</td>
                        <td className="py-1.5 px-2 border-b border-[var(--line)] text-right"><span className={num}>{r.ideasWaiting}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-micro text-[var(--mute)] mt-2 mb-0">
                A dash is not measured, never zero; <span className="font-mono">kw</span> = includes videos matched by keyword rather than linked to a project. Reasons and the full columns: <Link href="/measure/topics" className="underline">Measure → By Topic</Link>.
              </p>
            </>
          )}
        </Card>
      );
    }
    case "audit_summary": {
      const items = await db.contentAuditItem.findMany({ where: { workspaceId }, orderBy: { slopScore: "desc" } });
      const open = items.filter((i) => i.status === "open");
      const byRec = (r: string) => open.filter((i) => i.recommendation === r).length;
      return (
        <Card title="Content-audit summary — the latest audit">
          {items.length === 0 ? (
            <Empty canAct={canAct} to="/blog/audit" cta="Open Content audit">Nothing has been audited yet — a run scores your live posts with the pre-publish checks.</Empty>
          ) : (
            <>
              <HBars rows={[
                { label: "Rewrite", value: byRec("rewrite"), color: "var(--amber-on)" },
                { label: "Merge", value: byRec("merge"), color: "var(--blue-on)" },
                { label: "Retire", value: byRec("retire"), color: "var(--rose-on)" },
                { label: "Keep", value: byRec("keep"), color: "var(--green-on)" },
              ]} />
              {open.length > 0 && open[0].slopScore != null && (
                <p className="text-2xs text-[var(--mute)] mt-2">
                  Worst offender: <b>{open[0].title}</b> (score {open[0].slopScore})
                </p>
              )}
            </>
          )}
        </Card>
      );
    }
  }
}
