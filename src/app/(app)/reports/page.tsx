import Link from "next/link";
import { FileBarChart, Plus } from "lucide-react";
import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { SubmitButton } from "@/components/SubmitButton";
import { createCustomReportAction } from "@/app/actions/reports";
import { listReports } from "@/lib/report-defs";
import { db } from "@/lib/db";
import { HelpTip } from "@/components/HelpTip";
import { REPORT_TIPS } from "@/lib/help-tips";
import { EmptyState } from "@/components/EmptyState";

// The Reports hub: ten stock reports plus this workspace's custom ones. Every
// report is an ordered list of blocks — customizing writes a per-workspace
// override; stock defaults keep improving underneath untouched reports.

export default async function ReportsHubPage() {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const admin = canAdmin(membership.role);
  // One COUNT, not a series: all ten tiles read from BlogSnapshot, so "is
  // there a single recorded number anywhere" is the honest test for whether
  // this whole page is about to be a wall of dashes (audit B6).
  const [reports, snapshots] = await Promise.all([
    listReports(workspace.id),
    db.blogSnapshot.count({ where: { post: { workspaceId: workspace.id } } }),
  ]);
  const hasAnyData = snapshots > 0;

  return (
    <main className="w-full">
      <div className="flex items-center gap-3 mb-5">
        <span className="w-12 h-12 rounded-2xl grid place-items-center" style={{ background: "var(--indigo-soft)", color: "var(--indigo-on)" }}>
          <FileBarChart className="w-6 h-6" strokeWidth={2.25} />
        </span>
        <div className="min-w-40 flex-1">
          <h1 className="font-mono font-bold text-2xl leading-tight flex items-center gap-2">
            Reports <HelpTip text={REPORT_TIPS.reports} side="bottom" wide />
          </h1>
          <p className="text-xs text-[var(--mute)]">
            Ten stock reports, all customizable block by block — plus your own. Data is real rows only; blocks without
            data say so.
          </p>
        </div>
      </div>

      {/* ⚠ Ten tiles that will each read as dashes is worse than one honest
          sentence saying why (audit B6). Shown only when there is genuinely
          nothing recorded — it must not nag a workspace that has data. */}
      {!hasAnyData && (
        <EmptyState
          tone="attention"
          line="No search or click numbers have been recorded for this workspace yet, so the traffic and ranking panels in these reports will read as dashes."
          note={admin ? "A dash means not measured, never zero. Connecting Search Console and GA4 also needs someone to grant access on Google's side." : "A dash means not measured, never zero. An admin connects the analytics accounts."}
          action={admin ? { label: "Connect analytics", href: "/admin/analytics" } : editor ? { label: "Enter numbers by hand", href: "/blog/analytics" } : null}
        />
      )}

      <div className="grid grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4 gap-3">
        {reports.map((r) => (
          <Link key={r.key} href={`/reports/${r.key}`} className="card lift block">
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
            <p className="text-xs text-[var(--mute)]">{r.description}</p>
            <p className="font-mono text-micro text-[var(--mute)] mt-1.5">{r.blocks.length} blocks · opens at {r.dateRangeDays / 7}w</p>
          </Link>
        ))}

        {editor && (
          <form action={createCustomReportAction} id="new-report" className="card border-dashed flex flex-col gap-2 justify-center" style={{ borderStyle: "dashed" }}>
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--mute)]">
              <Plus className="w-4 h-4" /> New custom report
            </div>
            <input name="name" required placeholder="Report name" className="w-full text-xs" />
            <input name="description" placeholder="What it answers (optional)" className="w-full text-xs" />
            <div><SubmitButton className="btn sm">Create</SubmitButton></div>
          </form>
        )}
      </div>
    </main>
  );
}
