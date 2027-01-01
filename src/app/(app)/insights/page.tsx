import Link from "next/link";
import { TrendingUp, Info, Lightbulb, RefreshCw } from "lucide-react";
import { searchNote } from "@/lib/search-access";
import { searchAccess } from "@/lib/analytics/sync";
import { wrongVisitsHere } from "@/lib/analytics/ga4-site";
import { VisitsNotice } from "@/components/VisitsNotice";
import { Banner } from "@/components/SocialPostCard";
import { INSIGHT_SECTIONS, insightsHref, insightsShow, openRec, readInsightsState, recControls, type InsightSection } from "@/lib/measure-tabs-view";
import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { collectWorkspaceMetrics, type Metric, type Confidence } from "@/lib/metrics";
import { readingsForWorkspace, byNetwork } from "@/lib/social/performance";
import { networkFor } from "@/lib/social/networks";
import { openRecommendations, recentlyResolved, parseEvidence, SNOOZE_DAYS } from "@/lib/recommendations";
import { formatDay } from "@/lib/zoned-dates";
import { requestNow } from "@/lib/request-time";
import { SubmitButton } from "@/components/SubmitButton";
import {
  applyRecommendationAction,
  acceptRecommendationAction,
  dismissRecommendationAction,
  snoozeRecommendationAction,
  refreshRecommendationsAction,
} from "@/app/actions/recommendations";
import { EmptyState } from "@/components/EmptyState";
import { RangePicker } from "@/components/RangePicker";
import { measureRange, type RangeInput } from "@/lib/measure-range";
import { getPostingTimeZone } from "@/lib/social/slots";
import { CsvButton } from "@/components/CsvButton";

// Insights — the read-only face of the metrics spine (src/lib/metrics).
//
// Everything here comes from data the workspace already owns, so it works with
// no external connectors. The one rule the UI must never break: a metric with
// no data renders as “—” plus its reason, never as 0, and a low-confidence
// number is visibly labelled rather than presented as fact.
//
// One screen since 2026-12-11 (the owner's "2. Measures"): a head line (Re-check for editors), the range, chips for
// the seven sections — one shown at a time (`show`; Recommendations while any is open, else Pipeline) — and the
// recommendations as a list with the one pressed opened beside it (`open`, the first while none is), its buttons the
// old card's under the old conditions (`recControls`). Deciding one returns to /insights, which opens the next.

// Metrics that describe NOW or a fixed trailing window, not the chosen range —
// a previous-period figure for them would compare a thing with itself.
const NOT_RANGED = new Set(["weekly_cadence", "cadence_trend", "wip_open", "wip_stalled"]);

const CONF_HUE: Record<Confidence, string> = {
  none: "slate",
  low: "amber",
  medium: "blue",
  high: "green",
};

function formatValue(m: Metric): string {
  if (m.value === null) return "—";
  if (m.unit === "percent") return `${m.value}%`;
  if (m.unit === "days") return `${m.value}d`;
  return String(m.value);
}

/** The previous period beside a figure (E-MEA-01): an arrow and the change, only where both were measured. */
function CompareLine({ m, prev, label }: { m: Metric; prev: Metric | null; label: string }) {
  if (NOT_RANGED.has(m.key)) return <p className="text-micro text-[var(--mute)] m-0">Not compared — this one reads now, not the range.</p>;
  if (!prev || prev.value === null || m.value === null) {
    return <p className="text-micro text-[var(--mute)] m-0">{label}: {prev && prev.value !== null ? formatValue(prev) : "not measured"}</p>;
  }
  const d = Math.round((m.value - prev.value) * 10) / 10;
  const unit = m.unit === "percent" ? " pts" : m.unit === "days" ? "d" : "";
  return (
    <p className="text-micro m-0 font-mono" style={{ color: "var(--slate)" }} title={`${label}: ${formatValue(prev)}`}>
      {d > 0 ? "▲" : d < 0 ? "▼" : "="} {d === 0 ? "no change" : `${Math.abs(d)}${unit}`} vs the {label} ({formatValue(prev)})
    </p>
  );
}

function MetricCard({ m, reasonInBanner = false, cmp }: { m: Metric; reasonInBanner?: boolean; cmp?: { prev: Metric | null; label: string } }) {
  const hasData = m.value !== null;
  // A count is exact, so its confidence badge would be noise; only flag the
  // reliability of rates and medians, where sample size actually matters.
  const showConfidence = hasData && m.unit !== "count" && m.confidence !== "high";
  // ⚠ When the section above already carries this exact sentence AND the
  // button that fixes it, printing it again under all four tiles is noise,
  // not honesty — one reason, read four times, with nothing to do about it
  // three of them. The dash does NOT lose its reason: it moves onto the dash
  // itself, where a hover still finds it, and the banner states it once for
  // everyone. A tile that is blank for its OWN reason (say "snapshots exist
  // but none recorded a position") still prints it, because that is the case
  // the banner cannot speak for.
  const echoesBanner = reasonInBanner && !hasData;
  return (
    <div className="rounded-xl border border-[var(--line)] p-3 flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <span className="text-2xs text-[var(--mute)] flex-1 leading-tight">{m.label}</span>
        {m.source !== "owned" && (
          <span className="font-mono text-micro px-1.5 py-0.5 rounded-full shrink-0" style={{ background: "var(--zebra)", color: "var(--mute)" }}>
            {m.source}
          </span>
        )}
      </div>
      <div className="flex items-baseline gap-2">
        <span
          className={`font-mono font-bold ${hasData ? "text-2xl" : "text-xl text-[var(--mute)]"}`}
          title={echoesBanner ? m.evidence : undefined}
        >
          {formatValue(m)}
        </span>
        {showConfidence && (
          <span
            className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full"
            style={{ background: `var(--${CONF_HUE[m.confidence]}-soft)`, color: `var(--${CONF_HUE[m.confidence]}-on)` }}
            title="Confidence reflects how many items this number was computed from."
          >
            {m.confidence} confidence
          </span>
        )}
      </div>
      {!echoesBanner && <p className="text-micro text-[var(--mute)] leading-snug">{m.evidence}</p>}
      {cmp && <CompareLine m={m} prev={cmp.prev} label={cmp.label} />}
    </div>
  );
}

const SEVERITY_HUE: Record<string, string> = { warning: "rose", opportunity: "amber", info: "blue" };

export default async function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string; show?: string; open?: string } & RangeInput>;
}) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const { ok, err } = sp;
  const view = readInsightsState(sp);
  // One range for all of Measure (E-MEA-01); the previous period only when asked for.
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const range = await measureRange(sp, tz);
  const now = requestNow();
  // How long a finding has been open (E-MEA-13).
  const openDays = (d: Date) => { const n = Math.floor((now - d.getTime()) / 86_400_000); return n <= 0 ? "since today" : n === 1 ? "1 day" : `${n} days`; };
  const editor = canEdit(membership.role);
  const admin = canAdmin(membership.role);
  const [data, recs, resolved, socialReadings, prevData] = await Promise.all([
    collectWorkspaceMetrics(workspace.id, range),
    openRecommendations(workspace.id),
    recentlyResolved(workspace.id),
    readingsForWorkspace(workspace.id, range.since, range.until),
    range.compare ? collectWorkspaceMetrics(workspace.id, range.previous) : Promise.resolve(null),
  ]);
  const prevByKey = new Map((prevData?.metrics ?? []).map((m) => [m.key, m]));
  const cmpFor = (m: Metric) => (prevData ? { prev: prevByKey.get(m.key) ?? null, label: range.previous.label } : undefined);
  const networks = byNetwork(socialReadings);

  const byKey = new Map(data.metrics.map((m) => [m.key, m]));
  const pick = (...keys: string[]) => keys.map((k) => byKey.get(k)).filter((m): m is Metric => Boolean(m));

  const pipeline = pick("posts_published", "idea_approval_rate", "idea_to_draft_rate", "cycle_time_days");
  const momentum = pick("weekly_cadence", "cadence_trend", "wip_open", "wip_stalled");
  const distribution = pick("social_follow_through", "video_follow_through", "ai_generations", "generations_per_publish");
  const performance = pick("search_clicks", "search_impressions", "search_ctr", "avg_position", "sessions");
  const social = pick("social_impressions", "social_engagement", "social_engagement_rate", "social_clicks");
  const hasSocial = social.some((m) => m.value !== null);

  const maxFunnel = Math.max(1, ...data.funnel.map((s) => s.count));
  const maxWeek = Math.max(1, ...data.cadence.map((p) => p.published));
  const hasPerformance = performance.some((m) => m.value !== null);
  // ⚠ When every tile in a section is blank they share one `evidence` string
  // (lib/metrics), and it is the PRECISE reason — "Nothing was posted to
  // social in the last 90 days" is a different fact from "no account is
  // connected", and the banner must not assert the wrong one. Show that exact
  // sentence once, at the top, instead of four times underneath.
  const sharedReason = (list: Metric[]) =>
    list.length > 0 && list.every((m) => m.value === null && m.evidence === list[0].evidence) ? list[0].evidence : null;
  const performanceReason = sharedReason(performance);
  const socialReason = sharedReason(social);

  const show = insightsShow(view.show, recs.length);
  const [noSearch, wrong] = show === "search" ? await Promise.all([searchAccess(workspace.id).then(searchNote), wrongVisitsHere(workspace.id)]) : [null, null];
  const opened = openRec(recs, view.open);
  const counts: Partial<Record<InsightSection, number>> = { recommendations: recs.length, topics: data.topics.length };

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Insights</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            What this workspace actually produced, {data.range.label}. Computed from your own content — no external
            connectors required. A dash means <b>no data</b>, never zero.
          </p>
        </div>
        {editor && (
          <form action={refreshRecommendationsAction}>
            <SubmitButton className="btn sm whitespace-nowrap" pendingText="Checking…" title="Run the recommendation rules again now"><RefreshCw className="w-3.5 h-3.5" /> Re-check</SubmitButton>
          </form>
        )}
      </div>

      <RangePicker range={range} path="/insights" note="Weekly cadence and work in progress read now, whatever the range." />

      {ok && <Banner kind="ok" text={ok} />}
      {err && <Banner kind="err" text={err} />}

      {data.empty && (
        <EmptyState
          line="Nothing has been published from this workspace yet, so there is nothing here to measure."
          note="This page reports; it does not generate. It fills in on its own once something has shipped."
          action={{ label: "Find something to write", href: "/ideas" }}
        />
      )}

      {/* One section at a time (2026-12-11): the chip names it. */}
      <div className="flex flex-wrap items-center gap-2 mb-3" data-insights-chips>
        {INSIGHT_SECTIONS.map(([k, label]) => (
          <Link key={k} href={insightsHref({ show: k })} scroll={false} aria-current={show === k ? "true" : undefined}
            className="btn sm !rounded-full" style={show === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
            {k === "recommendations" && <Lightbulb className="w-3.5 h-3.5" />}{label}
            {counts[k] != null && <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>}
          </Link>
        ))}
      </div>

      {show === "recommendations" && (
        <div data-insights-section="recommendations">
          {recs.length === 0 ? (
            <EmptyState
              line="Nothing to suggest right now."
              // Two different silences: nothing cleared the bar, or everything did
              // and was dealt with. Saying the first when the second is true reads
              // as "the rules are not working".
              note={resolved.length > 0
                ? "The last findings were applied or dismissed — a dismissed one stays quiet for a while before it can return."
                : "Rules stay silent unless the data clears their threshold — a thin sample produces no recommendation rather than a confident guess."}
              action={editor ? { label: "Re-check now", run: refreshRecommendationsAction, pendingText: "Checking…" } : null}
            />
          ) : (
            <div className="flex flex-wrap items-start gap-3 mb-4">
              {/* The list: one row a finding; the one pressed opens beside it (`open`), the first while none is. */}
              <div className="card !py-1.5 flex-[1_1_24rem] min-w-0" data-rec-list>
                {recs.map((r) => {
                  const hue = SEVERITY_HUE[r.severity] ?? "blue";
                  const on = opened?.id === r.id;
                  return (
                    <Link key={r.id} href={insightsHref({ show: "recommendations", open: r.id })} scroll={false} aria-current={on ? "true" : undefined}
                      className="flex items-center gap-2 py-2 px-2 -mx-2 rounded-lg border-b border-[var(--line)] last:border-0 hover:bg-[var(--zebra)]"
                      style={on ? { background: "var(--accent-soft)" } : undefined} data-rec-row={r.id}>
                      <span className="font-mono text-micro font-bold px-2 py-0.5 rounded-full shrink-0" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{r.severity}</span>
                      <span className="text-sm font-semibold flex-1 min-w-0 truncate">{r.title}</span>
                      {r.status === "accepted" && <span className="font-mono text-micro px-1.5 py-0.5 rounded-full shrink-0" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>accepted</span>}
                      <span className="font-mono text-micro text-[var(--mute)] shrink-0" data-open-since title={formatDay(r.createdAt, tz)}>open {openDays(r.createdAt)}</span>
                    </Link>
                  );
                })}
              </div>
              {opened && (() => {
                const r = opened;
                const evidence = parseEvidence(r.evidence);
                const hue = SEVERITY_HUE[r.severity] ?? "blue";
                const controls = recControls({ editor, status: r.status, actionKey: r.actionKey });
                return (
                  <div className="card flex-[1_1_26rem] min-w-0 md:sticky md:under-strip" style={{ borderLeft: `3px solid var(--${hue})` }} data-rec-open={r.id}>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span className="font-mono text-micro font-bold px-2 py-0.5 rounded-full" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{r.severity}</span>
                      <h2 className="text-sm font-semibold flex-1 min-w-40 m-0">{r.title}</h2>
                      <span className="font-mono text-micro text-[var(--mute)]" title="Confidence is inherited from the weakest metric behind this.">{r.confidence} confidence</span>
                    </div>
                    <p className="text-xs mb-1.5">{r.detail}</p>
                    <p className="text-2xs text-[var(--mute)] leading-relaxed mb-2">{r.rationale}</p>
                    {evidence.length > 0 && (
                      <div className="mb-3" data-rec-evidence>
                        <h3 className="text-2xs font-semibold text-[var(--mute)] mb-1">Evidence ({evidence.length})</h3>
                        <ul className="m-0 p-0 list-none flex flex-col gap-1">
                          {evidence.map((e) => (
                            <li key={e.key} className="text-2xs pl-2" style={{ borderLeft: "2px solid var(--line)" }}>
                              <b className="font-mono">{e.value === null ? "—" : e.value}</b> {e.label}
                              <span className="text-[var(--mute)]"> · n={e.sample} · {e.evidence}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {controls.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2" data-rec-controls>
                        {controls.includes("apply") && (
                          <form action={applyRecommendationAction}>
                            <input type="hidden" name="id" value={r.id} />
                            <SubmitButton className="btn primary sm" pendingText="Applying…">{r.actionLabel ?? "Apply"}</SubmitButton>
                          </form>
                        )}
                        {controls.includes("accept") && (
                          <form action={acceptRecommendationAction}>
                            <input type="hidden" name="id" value={r.id} />
                            <SubmitButton className={controls[0] === "accept" ? "btn primary sm" : "btn sm"} pendingText="…">I&apos;ll handle it</SubmitButton>
                          </form>
                        )}
                        {controls.includes("snooze") && (
                          <form action={snoozeRecommendationAction}>
                            <input type="hidden" name="id" value={r.id} />
                            <SubmitButton className="btn sm" pendingText="…" title="Hide it for a week; it comes back only if it's still true">Snooze a week</SubmitButton>
                          </form>
                        )}
                        {controls.includes("dismiss") && (
                          <form action={dismissRecommendationAction} className="flex items-center gap-1">
                            <input type="hidden" name="id" value={r.id} />
                            <input name="reason" placeholder="reason (optional)" aria-label="Why it doesn't apply (optional)" className="text-2xs w-40" />
                            <SubmitButton className="btn sm" pendingText="…">Dismiss</SubmitButton>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {resolved.length > 0 && (
            <details className="card mb-4">
              <summary className="cursor-pointer text-xs text-[var(--mute)]">Recently resolved ({resolved.length})</summary>
              <ul className="mt-2 flex flex-col gap-1">
                {resolved.map((r) => (
                  <li key={r.id} className="text-2xs flex items-start gap-2">
                    <span className="font-mono text-micro px-1.5 py-0.5 rounded-full shrink-0" style={{ background: "var(--zebra)", color: "var(--mute)" }}>
                      {r.status === "resolved" ? "cleared on its own" : r.status === "snoozed" ? `snoozed to ${formatDay(new Date(r.updatedAt.getTime() + SNOOZE_DAYS * 86_400_000), tz)}` : r.status}
                    </span>
                    <span className="flex-1">
                      {r.title}
                      {r.appliedBy === "auto" && <span className="text-[var(--mute)]"> · applied automatically</span>}
                      {r.dismissedReason && <span className="text-[var(--mute)]"> · “{r.dismissedReason}”</span>}
                      <span className="text-[var(--mute)]"> · open {formatDay(r.createdAt, tz)} → {formatDay(r.updatedAt, tz)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

        </div>
      )}

      {show === "pipeline" && (
        <div data-insights-section="pipeline">
      {/* Pipeline */}
      <div className="card mb-3">
        <div className="flex flex-col gap-2">
          {data.funnel.map((s) => (
            <div key={s.key} className="flex items-center gap-3">
              <span className="text-2xs text-[var(--mute)] w-36 shrink-0">{s.label}</span>
              <div className="flex-1 h-5 rounded-lg bg-[var(--panel)] overflow-hidden">
                <div
                  className="h-full rounded-lg anim-grow"
                  style={{ width: `${Math.max(2, (s.count / maxFunnel) * 100)}%`, background: "var(--accent)" }}
                />
              </div>
              <span className="font-mono text-xs font-bold tabular-nums w-8 text-right">{s.count}</span>
            </div>
          ))}
        </div>
        <p className="text-micro text-[var(--mute)] mt-2">
          Counts of items that entered each stage in the window. Stages aren&apos;t a strict cohort — an idea captured
          before this window can still publish inside it.
        </p>
      </div>
      <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-4 gap-3 mb-4">
        {pipeline.map((m) => <MetricCard key={m.key} m={m} cmp={cmpFor(m)} />)}
      </div>

        </div>
      )}

      {show === "momentum" && (
        <div data-insights-section="momentum">
      {/* Momentum */}
      <div className="card mb-3">
        <div className="flex items-end gap-1 h-20">
          {data.cadence.map((p) => (
            <div key={p.weekStart} className="flex-1 flex flex-col justify-end items-center gap-1" title={`Week of ${p.weekStart}: ${p.published} published`}>
              <div
                className="w-full rounded-t"
                style={{
                  height: `${(p.published / maxWeek) * 100}%`,
                  minHeight: p.published ? "4px" : "2px",
                  background: p.published ? "var(--green)" : "var(--line)",
                }}
              />
            </div>
          ))}
        </div>
        <p className="text-micro text-[var(--mute)] mt-1.5 flex items-center gap-1">
          <TrendingUp className="w-3 h-3" /> Posts published per week, last 12 weeks.
        </p>
      </div>
      <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-4 gap-3 mb-3">
        {momentum.map((m) => <MetricCard key={m.key} m={m} cmp={cmpFor(m)} />)}
      </div>
      {data.wip.length > 0 && (
        <div className="card mb-4">
          <h3 className="font-mono text-2xs font-bold mb-2">Work in progress by stage</h3>
          <div className="flex flex-wrap gap-2">
            {data.wip.map((b) => (
              <span key={b.status} className="text-2xs px-2.5 py-1 rounded-lg" style={{ background: "var(--panel)" }}>
                <b className="font-mono">{b.count}</b> {b.status}
                {b.oldestDays !== null && <span className="text-[var(--mute)]"> · oldest {b.oldestDays}d</span>}
              </span>
            ))}
          </div>
        </div>
      )}

        </div>
      )}

      {show === "topics" && (
        <div data-insights-section="topics">
      {/* Topics */}
      <div className="card mb-4">
        {data.topics.length === 0 ? (
          <EmptyState
            variant="inline"
            line="No active Topics yet, so there is nothing to compare."
            note={editor ? "Define them under Ideas → Topics and tag content with them; this table then shows which ones actually reach publication." : "An editor defines them under Ideas → Topics; this table then shows which ones actually reach publication."}
            action={editor ? { label: "Add topics", href: "/ideas/topics" } : null}
          />
        ) : (
          <div className="overflow-x-auto">
            <div className="flex justify-end mb-1"><CsvButton table="insights-topics" filename="insights-topics" /></div>
            <table data-csv="insights-topics" className="w-full text-xs">
              <thead>
                <tr className="text-micro uppercase tracking-wider text-[var(--mute)] text-left">
                  <th className="py-1 pr-3">Topic</th>
                  <th className="py-1 pr-3 text-right" title="All three formats">Ideas</th>
                  <th className="py-1 pr-3 text-right" title="Published / made">Articles</th>
                  <th className="py-1 pr-3 text-right" title="Posted / made">Social</th>
                  <th className="py-1 pr-3 text-right" title="Finished renders">Renders</th>
                  <th className="py-1 text-right" title="What went out, of the articles and social posts made">Out rate</th>
                </tr>
              </thead>
              <tbody>
                {data.topics.map((t) => (
                  <tr key={t.topicId} className="border-t border-[var(--line)]">
                    <td className="py-1.5 pr-3">{t.name}</td>
                    <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{t.ideas}</td>
                    <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{t.published} / {t.posts}</td>
                    <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{t.socialPosted} / {t.socialPosts}</td>
                    <td className="py-1.5 pr-3 text-right font-mono tabular-nums">{t.videoRenders}</td>
                    <td className="py-1.5 text-right font-mono tabular-nums">
                      {t.publishRate === null ? (
                        <span className="text-[var(--mute)]">—</span>
                      ) : (
                        <>
                          {t.publishRate}%
                          {t.confidence === "low" && <span className="text-micro text-[var(--amber-on)] ml-1">low n</span>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

        </div>
      )}

      {show === "distribution" && (
        <div data-insights-section="distribution">
      {/* Distribution */}
      <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-4 gap-3 mb-4">
        {distribution.map((m) => <MetricCard key={m.key} m={m} cmp={cmpFor(m)} />)}
      </div>

        </div>
      )}

      {show === "search" && (
        <div data-insights-section="search">
      {/* Performance */}
      {wrong && <VisitsNotice why={`${hasPerformance ? "The sessions below aren't the website's: " : ""}${wrong}`} admin={admin} className="mb-3" />}
      {!hasPerformance && (
        <EmptyState
          tone="attention"
          icon={<Info className="w-5 h-5" style={{ color: "var(--amber-on)" }} />}
          line={(noSearch && `${noSearch}.`) || performanceReason || "No search performance has been recorded yet, so the tiles below stay blank rather than showing zeros."}
          note={admin ? "The tiles stay blank rather than showing zeros. Connecting Search Console and GA4 also needs someone to grant access on Google's side." : "The tiles stay blank rather than showing zeros. An admin connects Search Console and GA4."}
          action={admin ? { label: "Connect analytics", href: "/admin/analytics" } : null}
        />
      )}
      <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-4 gap-3 mb-4">
        {performance.map((m) => <MetricCard key={m.key} m={m} reasonInBanner={!hasPerformance} cmp={cmpFor(m)} />)}
      </div>

        </div>
      )}

      {show === "social" && (
        <div data-insights-section="social">
      {/* Social performance — the distribution side of the same question */}
      {!hasSocial && (
        <EmptyState
          tone="attention"
          icon={<Info className="w-5 h-5" style={{ color: "var(--amber-on)" }} />}
          // ⚠ The fallback must NOT name a cause: it runs when the tiles disagree
          // about why they are blank, which is exactly when we do not know.
          line={socialReason ?? "No social engagement figures for this window."}
          note="Blank here means unknown, never zero. Engagement syncs on its own once an account is connected and posts have actually gone out."
          action={{ label: "Open Social posts", href: "/distribute" }}
        />
      )}
      <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-4 gap-3 mb-3">
        {social.map((m) => <MetricCard key={m.key} m={m} reasonInBanner={!hasSocial} cmp={cmpFor(m)} />)}
      </div>

      {/* Per-network split — the reason UTM tagging separates the sources. */}
      {networks.length > 0 && (
        <div className="card mb-4 overflow-x-auto">
          <h3 className="font-mono text-2xs font-bold mb-2">By network</h3>
          <div className="flex justify-end mb-1"><CsvButton table="insights-networks" filename="insights-by-network" /></div>
          <table data-csv="insights-networks" className="w-full text-xs">
            <thead>
              <tr className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] text-left">
                <th className="pb-1">Network</th>
                <th className="pb-1 text-right">Posts</th>
                <th className="pb-1 text-right">Impressions</th>
                <th className="pb-1 text-right">Engagements</th>
                <th className="pb-1 text-right">Rate</th>
                <th className="pb-1 text-right">Clicks</th>
              </tr>
            </thead>
            <tbody>
              {networks.map((n) => {
                const net = networkFor(n.provider);
                // A dash is a fact here: the network didn't report it.
                const cell = (v: number | null, suffix = "") =>
                  v === null ? <span className="text-[var(--mute)]">—</span> : `${v.toLocaleString()}${suffix}`;
                return (
                  <tr key={n.provider} className="border-t border-[var(--line)]">
                    <td className="py-1.5">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
                        {net?.label ?? n.provider}
                      </span>
                    </td>
                    <td className="text-right font-mono">{n.posts}</td>
                    <td className="text-right font-mono">{cell(n.impressions)}</td>
                    <td className="text-right font-mono">{cell(n.engagement)}</td>
                    <td className="text-right font-mono">{cell(n.engagementRate, "%")}</td>
                    <td className="text-right font-mono">{cell(n.clicks)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-micro text-[var(--mute)] mt-2">
            Lifetime totals for posts sent in the {range.label}, as last pulled from each network — not
            engagement earned within the window, which a lifetime counter can&apos;t tell us. A dash means the network
            didn&apos;t report that figure.
          </p>
        </div>
      )}

        </div>
      )}

      <p className="text-micro text-[var(--mute)]">
        Every figure states where it came from. Rates and medians carry a confidence based on how many items produced
        them; counts are exact. Point-in-time values are snapshotted daily so trends survive.
      </p>
    </div>
  );
}
