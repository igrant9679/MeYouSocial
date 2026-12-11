import { sumMeasured } from "@/lib/report-facts";
import Link from "next/link";
import { Lock, LockOpen } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { toggleProtectAction, recordSnapshotAction } from "@/app/actions/blog-analytics";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";
import { daysAgo } from "@/lib/request-time";
import { CsvButton } from "@/components/CsvButton";
import { ANALYTICS_CHIPS, analyticsCounts, analyticsHref, analyticsRows, pickOpen, readAnalyticsState } from "@/lib/measure-tabs-view";

// Article analytics ("Blog analytics" until 2026-11-19; Spark FR-14 port): manual snapshots per published post,
// aggregate tiles, refresh candidates (position > 10), top performers, and the
// protect-from-rewrite toggle. Numbers are operator-entered — never invented.
//
// One screen since 2026-12-11 (the owner's "2. Measures"): a head line, the four figures in one row, chips All ·
// Below 10th (the old "Refresh candidates", worst first) · Most clicks (the old "Top performers") · Protected · No
// numbers yet, ONE table (it is still the CSV), and the post pressed opens beside it (`open`) with Record one day (its
// Save the one filled button) and Protect — the old row's two forms, editors only, as before. Both come back to the
// same chip and post (`back` → `analyticsReturn`) and say what they did through the layout's FlashBanner (`flash` /
// `flashErr`, as the refusals already did) — Save with no number typed says so instead of doing nothing.

// A snapshot's `capturedAt` is a DAY stored at UTC midnight (the sync and the form alike): read it in UTC, or a zone west
// of Greenwich shows the day before (found 2026-12-11 — 10 Dec read as 09 Dec on a server in New York).
function fmt(n: number | null | undefined): string {
  return n == null ? "—" : n.toLocaleString("en-GB");
}

export default async function BlogAnalyticsPage({ searchParams }: { searchParams: Promise<{ only?: string; open?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const view = readAnalyticsState(sp);
  const posts = await db.blogPost.findMany({
    where: { workspaceId: workspace.id, status: "published" },
    include: { snapshots: { orderBy: { capturedAt: "desc" }, take: 2 } },
    orderBy: { publishedAt: "desc" },
  });

  const withLatest = posts.map((p) => ({ post: p, latest: p.snapshots[0] ?? null }));
  const yesterday = daysAgo(1).toISOString().slice(0, 10);
  const tracked = withLatest.filter((x) => x.latest);
  // Null when no post's latest snapshot measured it — a dash, not a 0 (MEA-04).
  const sum = (f: (s: NonNullable<(typeof tracked)[number]["latest"]>) => number | null) =>
    sumMeasured(tracked.map((x) => f(x.latest!)));
  const impressions = sum((s) => s.impressions);
  const clicks = sum((s) => s.clicks);
  const positions = tracked.map((x) => x.latest!.position).filter((p): p is number => p != null);
  const avgPos = positions.length ? positions.reduce((a, b) => a + b, 0) / positions.length : null;

  const rows = withLatest.map((x) => ({
    id: x.post.id,
    position: x.latest?.position ?? null,
    clicks: x.latest?.clicks ?? null,
    isProtected: x.post.protectedFromRewrite,
    recorded: !!x.latest,
    x,
  }));
  const counts = analyticsCounts(rows);
  const shown = analyticsRows(rows, view.only);
  const opened = pickOpen(rows, view.open)?.x ?? null;
  const back = analyticsHref({ only: view.only, open: opened?.post.id ?? null });

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Article analytics</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            Each published article&apos;s latest numbers — synced from Search Console and GA4 where connected, else typed in one day at a time. Never invented.
          </p>
        </div>
      </div>

      {/* The four figures, one row. */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3" data-analytics-figures>
        {[
          { label: "Published articles", value: fmt(posts.length) },
          { label: "Impressions (latest)", value: impressions == null ? "—" : fmt(impressions) },
          { label: "Clicks (latest)", value: clicks == null ? "—" : fmt(clicks) },
          { label: "Average position", value: avgPos == null ? "—" : avgPos.toFixed(1) },
        ].map((t) => (
          <div key={t.label} className="card !py-2">
            <div className="font-mono font-bold text-lg">{t.value}</div>
            <div className="text-2xs text-[var(--mute)]">{t.label}</div>
          </div>
        ))}
      </div>

      {posts.length === 0 ? (
        <EmptyState
          line="Nothing has been published yet, so there is no post to record numbers against."
          note="Analytics here are per published post — they start once something ships."
          action={{ label: "See what's waiting to publish", href: "/publish" }}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3" data-analytics-chips>
            {ANALYTICS_CHIPS.map(([k, label]) => (
              <Link key={k} href={analyticsHref({ only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}
                title={k === "slipping" ? "A recorded position worse than 10 — candidates for a refresh" : k === "top" ? "By clicks — consider protecting them from a rewrite" : undefined}>
                {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-start gap-3">
            <div className="card !py-1.5 flex-[1_1_28rem] min-w-0 overflow-x-auto" data-analytics-list>
              {shown.length === 0 ? (
                <p className="text-xs text-[var(--mute)] py-2 m-0">
                  {view.only === "slipping"
                    ? (tracked.some((x) => x.latest!.position != null) ? "None of the articles with a recorded position ranks worse than 10." : "No position has been recorded yet, so there is nothing to compare against 10.")
                    : view.only === "top" ? "Nothing ranked yet — record a day's numbers and the best performers appear here."
                    : view.only === "protected" ? "No article is protected from a rewrite."
                    : "Every published article has numbers."}
                </p>
              ) : (
                <>
                  <div className="flex justify-end"><CsvButton table="blog-analytics" filename="blog-analytics" /></div>
                  <table data-csv="blog-analytics" className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[var(--mute)] border-b border-[var(--line)]">
                        <th className="py-1.5 pr-3 font-semibold">Article</th>
                        <th className="py-1.5 pr-3 font-semibold text-right">Impr.</th>
                        <th className="py-1.5 pr-3 font-semibold text-right">Clicks</th>
                        <th className="py-1.5 pr-3 font-semibold text-right">Pos.</th>
                        <th className="py-1.5 font-semibold text-right">As of</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shown.map(({ x: { post, latest } }) => {
                        const on = opened?.post.id === post.id;
                        return (
                          <tr key={post.id} className="border-b border-[var(--line)] last:border-0" style={on ? { background: "var(--accent-soft)" } : undefined} data-analytics-row={post.id}>
                            <td className="py-1.5 pr-3 max-w-72">
                              <Link href={analyticsHref({ only: view.only, open: post.id })} scroll={false} aria-current={on ? "true" : undefined} className="font-semibold hover:underline line-clamp-2">{post.title}</Link>
                              {post.protectedFromRewrite && (
                                <span className="font-mono text-micro px-1.5 rounded-full" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>protected</span>
                              )}
                            </td>
                            <td className="py-1.5 pr-3 font-mono text-right">{fmt(latest?.impressions)}</td>
                            <td className="py-1.5 pr-3 font-mono text-right">{fmt(latest?.clicks)}</td>
                            <td className="py-1.5 pr-3 font-mono text-right">{latest?.position?.toFixed(1) ?? "—"}</td>
                            <td className="py-1.5 font-mono text-right whitespace-nowrap">{latest ? latest.capturedAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" }) : "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </div>

            <div className="card flex-[1_1_22rem] min-w-0 md:sticky md:under-strip" data-analytics-open={opened?.post.id ?? ""}>
              {!opened ? (
                <p className="text-xs text-[var(--mute)] m-0">
                  Press an article to see its numbers{editor ? ", record a day by hand or protect it from a rewrite" : ""}.
                  Position is Google&apos;s average for the day recorded; an article ranking worse than 10 is a refresh candidate.
                </p>
              ) : (
                <>
                  <div className="flex items-start gap-2 mb-2">
                    <h2 className="text-sm font-semibold flex-1 m-0">{opened.post.title}</h2>
                    <Link href={`/blog/${opened.post.id}`} className="text-2xs underline shrink-0" style={{ color: "var(--accent-on)" }}>Open the article</Link>
                  </div>
                  <p className="text-2xs text-[var(--mute)] mt-0 mb-3">
                    {opened.latest
                      ? <>Latest: {fmt(opened.latest.impressions)} impressions · {fmt(opened.latest.clicks)} clicks · position {opened.latest.position?.toFixed(1) ?? "—"}, recorded {opened.latest.capturedAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })}{opened.latest.source && opened.latest.source !== "manual" ? ` by ${opened.latest.source}` : ""}.</>
                      : "No numbers recorded yet."}
                  </p>
                  {editor ? (
                    <>
                      <form action={recordSnapshotAction} className="flex flex-col gap-2 mb-3" data-analytics-record>
                        <input type="hidden" name="postId" value={opened.post.id} />
                        <input type="hidden" name="back" value={back} />
                        <h3 className="text-xs font-semibold m-0">Record one day</h3>
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="text-2xs"><span className="block text-[var(--mute)] mb-0.5">Day</span>
                            <input name="day" type="date" required defaultValue={yesterday} max={yesterday} aria-label="The day these numbers are for" title="One day's numbers" className="w-36 font-mono" />
                          </label>
                          <label className="text-2xs"><span className="block text-[var(--mute)] mb-0.5">Impressions</span><input name="impressions" inputMode="numeric" className="w-20 font-mono" /></label>
                          <label className="text-2xs"><span className="block text-[var(--mute)] mb-0.5">Clicks</span><input name="clicks" inputMode="numeric" className="w-16 font-mono" /></label>
                          <label className="text-2xs"><span className="block text-[var(--mute)] mb-0.5">Position</span><input name="position" inputMode="decimal" className="w-16 font-mono" /></label>
                        </div>
                        <div><SubmitButton className="btn primary sm" pendingText="Saving…">Save</SubmitButton></div>
                        <p className="text-micro text-[var(--mute)] m-0">One day&apos;s figures, not a total. A day Search Console or GA4 already recorded for this article is refused, so nothing is counted twice.</p>
                      </form>
                      <form action={toggleProtectAction} data-analytics-protect>
                        <input type="hidden" name="postId" value={opened.post.id} />
                        <input type="hidden" name="back" value={back} />
                        <SubmitButton className="btn sm" pendingText="…" title={opened.post.protectedFromRewrite ? "Unprotect (allow regeneration)" : "Protect from rewrite"}>
                          {opened.post.protectedFromRewrite ? <><Lock className="w-3.5 h-3.5" /> Protected — allow rewrites</> : <><LockOpen className="w-3.5 h-3.5" /> Protect from rewrites</>}
                        </SubmitButton>
                      </form>
                    </>
                  ) : (
                    <p className="text-2xs text-[var(--mute)] m-0">An editor records numbers and protects articles.</p>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
