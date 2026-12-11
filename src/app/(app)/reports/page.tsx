import Link from "next/link";
import { FileBarChart, Plus, X } from "lucide-react";
import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { SubmitButton } from "@/components/SubmitButton";
import { createCustomReportAction } from "@/app/actions/reports";
import { listReports } from "@/lib/report-defs";
import { db } from "@/lib/db";
import { HelpTip } from "@/components/HelpTip";
import { REPORT_TIPS } from "@/lib/help-tips";
import { EmptyState } from "@/components/EmptyState";
import { REPORT_CHIPS, readReportsState, reportAddOpen, reportCounts, reportShown, reportsHref, reportsSentence } from "@/lib/measure-tabs-view";

// The Reports hub: ten stock reports plus this workspace's custom ones. Every
// report is an ordered list of blocks — customizing writes a per-workspace
// override; stock defaults keep improving underneath untouched reports.
//
// One screen since 2026-12-11 (the owner's "2. Measures"): a head line with ONE filled New report (editors; it
// unfolds the form, `add=1` — the old dashed tile at the grid's end), chips All · Stock · Your own, the tiles.

export default async function ReportsHubPage({ searchParams }: { searchParams: Promise<{ only?: string; add?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const admin = canAdmin(membership.role);
  const view = readReportsState(await searchParams);
  // One COUNT, not a series: all ten tiles read from BlogSnapshot, so "is
  // there a single recorded number anywhere" is the honest test for whether
  // this whole page is about to be a wall of dashes (audit B6).
  const [reports, snapshots] = await Promise.all([
    listReports(workspace.id),
    db.blogSnapshot.count({ where: { post: { workspaceId: workspace.id } } }),
  ]);
  const hasAnyData = snapshots > 0;
  const counts = reportCounts(reports);
  const shown = reports.filter((r) => reportShown(r.isCustom, view.only));
  const addOpen = reportAddOpen(editor, view.add);

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0 flex items-center gap-1.5">
            Reports <HelpTip text={REPORT_TIPS.reports} side="bottom" wide />
          </h1>
          <p className="text-xs text-[var(--mute)] m-0">{reportsSentence(counts.stock, counts.custom)}</p>
        </div>
        {editor && !addOpen && (
          <Link href={reportsHref({ only: view.only, add: true })} scroll={false} className="btn primary sm whitespace-nowrap" data-report-add-open>
            <Plus className="w-3.5 h-3.5" /> New report
          </Link>
        )}
      </div>

      {addOpen && (
        <form action={createCustomReportAction} id="new-report" className="card mb-3 flex flex-wrap items-end gap-2" data-report-add>
          <label className="text-xs flex-1 min-w-48">
            <span className="block text-micro text-[var(--mute)] mb-1">Report name</span>
            <input name="name" required placeholder="Report name" className="w-full text-xs" />
          </label>
          <label className="text-xs flex-[2_1_16rem]">
            <span className="block text-micro text-[var(--mute)] mb-1">What it answers (optional)</span>
            <input name="description" placeholder="What it answers (optional)" className="w-full text-xs" />
          </label>
          <SubmitButton className="btn primary sm" pendingText="Creating…">Create</SubmitButton>
          <Link href={reportsHref({ only: view.only })} scroll={false} className="btn sm" aria-label="Close"><X className="w-3.5 h-3.5" /></Link>
        </form>
      )}

      {/* ⚠ Ten tiles that will each read as dashes is worse than one honest
          sentence saying why (audit B6). Shown only when there is genuinely
          nothing recorded — it must not nag a workspace that has data. */}
      {!hasAnyData && (
        <EmptyState
          tone="attention"
          line="No search or click numbers have been recorded for this workspace yet, so the traffic and ranking panels in these reports will read as dashes."
          note={admin ? "A dash means not measured, never zero. Connecting Search Console and GA4 also needs someone to grant access on Google's side." : "A dash means not measured, never zero. An admin connects the analytics accounts."}
          action={admin ? { label: "Connect analytics", href: "/admin/analytics" } : editor ? { label: "Enter numbers by hand", href: "/blog/analytics" } : null}
          plain
        />
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3" data-report-chips>
        {REPORT_CHIPS.map(([k, label]) => (
          <Link key={k} href={reportsHref({ only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
            className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
            {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
          </Link>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="card text-xs text-[var(--mute)]" data-report-none>
          {view.only === "custom" ? (editor ? "No report of your own yet — New report makes one, block by block." : "No report of your own yet — an editor makes them.") : "No report here."}
        </p>
      ) : (
        <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4 gap-3">
          {shown.map((r) => (
            <Link key={r.key} href={`/reports/${r.key}`} className="card lift block" data-report={r.key}>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0" style={{ background: `var(--${r.hue}-soft)`, color: `var(--${r.hue}-on)` }}>
                  <FileBarChart className="w-4 h-4" strokeWidth={2.5} />
                </span>
                <span className="font-semibold text-sm leading-tight flex-1">{r.name}</span>
                {/* `title` on the badge spans, not a <HelpTip>: these sit inside
                    the card's <Link>, and a button there would nest interactive
                    elements and let the anchor swallow the click. */}
                {r.isCustom && (
                  <span title={REPORT_TIPS.custom} className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full" style={{ background: "var(--indigo-soft)", color: "var(--indigo-on)" }}>custom</span>
                )}
                {!r.isCustom && r.customized && (
                  <span title={REPORT_TIPS.customized} className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full" style={{ background: "var(--panel)", color: "var(--mute)" }}>customized</span>
                )}
              </div>
              <p className="text-xs text-[var(--mute)] m-0">{r.description}</p>
              <p className="font-mono text-micro text-[var(--mute)] mt-1.5 mb-0">{r.blocks.length} block{r.blocks.length === 1 ? "" : "s"} · opens at {r.dateRangeDays / 7}w</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
