import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import path from "node:path";
import { getReport } from "@/lib/report-defs";
import { autopilotFeed, homeStats, postPerformance, weeklySeries, hasSeriesData } from "@/lib/dashboard-data";
import { db } from "@/lib/db";
import { PRODUCT } from "@/lib/product";
import { complianceFacts, overrideSentence, searchConsoleLine } from "@/lib/report-facts";
import { auditSummary, autopilotBudget, followersFor, motifMix, pipelineCounts, pipelineVelocity, positionBuckets, reviewAwaitingImages, socialByNetwork } from "@/lib/report-readings";
import { activityWords, articleWords, auditWords, budgetWords, followerWords, motifWords, pipelineWords, plural, positionWords, socialWords, topicWords, velocityWords } from "@/lib/report-words";
import { daysAgo } from "@/lib/request-time";
import { networkFor } from "@/lib/social/networks";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatZonedMoment } from "@/lib/zoned-dates";

/**
 * A report as text — the client-deliverable version. Text only: a block the
 * app draws as bars or a table is written out (`lib/report-words.ts`, over the
 * same reading, `lib/report-readings.ts`), and one with no data says so.
 *
 * One reading, two renderings: the PDF download (`renderReportPdf`) and the
 * scheduled email (`renderReportEmail`, E-MEA-03) say exactly the same
 * things, because both are built from `reportContent`.
 */

export type ReportLine = { text: string; muted?: boolean };
export type ReportSection = { title: string; lines: ReportLine[] };
export type ReportContent = {
  key: string;
  name: string;
  workspaceName: string;
  weeks: number;
  generated: string; // YYYY-MM-DD
  sections: ReportSection[];
  dataNote: string;
};

function money(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** Read a report's blocks into sections of lines. Null when the report doesn't exist in this workspace. */
export async function reportContent(workspaceId: string, workspaceName: string, key: string, opts: { weeks?: number } = {}): Promise<ReportContent | null> {
  const report = await getReport(workspaceId, key);
  if (!report) return null;
  // The range the person was looking at (MEA-11), else the report's default.
  const weeks = opts.weeks && opts.weeks > 0 ? opts.weeks : Math.max(1, Math.round(report.dateRangeDays / 7));
  const [stats, series, perf] = await Promise.all([
    homeStats(workspaceId),
    weeklySeries(workspaceId, weeks),
    postPerformance(workspaceId, 40, { status: "published", days: weeks * 7 }),
  ]);
  const sections: ReportSection[] = [];
  const section = (title: string) => {
    const s: ReportSection = { title, lines: [] };
    sections.push(s);
    return (text: string, muted = false) => s.lines.push(muted ? { text, muted } : { text });
  };

  for (const block of report.blocks) {
    switch (block) {
      case "kpis": {
        const line = section("Key numbers");
        line(`Published this month: ${stats.publishedThisMonth} (${stats.publishedThisMonth - stats.publishedLastMonth >= 0 ? "+" : ""}${stats.publishedThisMonth - stats.publishedLastMonth} vs the same days last month)`);
        line(`Clicks this week: ${stats.clicksThisWeek ?? "not measured"}`);
        line(`Average position, last 28 days (weighted by impressions): ${stats.avgPosition != null ? stats.avgPosition.toFixed(1) : "not measured"} (lower is better)`);
        line(`Open blockers: ${plural(stats.unverifiedCitations, "unverified citation")}, ${plural(stats.postsMissingAssets, "article")} waiting for pictures`);
        break;
      }
      case "impressions_chart":
      case "clicks_chart": {
        const isImp = block === "impressions_chart";
        const line = section(isImp ? "Impressions by week" : "Clicks by week");
        if (!hasSeriesData(series)) {
          line("No analytics snapshots recorded yet.", true);
        } else {
          // A week nobody measured says so; it isn't a zero (MEA-04).
          for (const p of series) line(`Week of ${p.label}:  ${(isImp ? p.impressionsMeasured : p.clicksMeasured) ? (isImp ? p.impressions : p.clicks) : "not measured"}`);
        }
        break;
      }
      case "movers": {
        const line = section(`Biggest movers — last ${weeks} weeks vs the ${weeks} before`);
        const movers = perf
          .filter((p) => p.position != null && p.prevPosition != null)
          .map((p) => ({ t: p.title, d: p.prevPosition! - p.position!, pos: p.position! }))
          .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
          .slice(0, 6);
        if (!movers.length) line("No article has a search position in both periods yet, so there is no movement to show.", true);
        for (const m of movers) line(`${m.d >= 0 ? "▲" : "▼"} ${Math.abs(m.d).toFixed(1)}  ${m.t} (now ${m.pos.toFixed(1)})`);
        break;
      }
      case "posts_table": {
        const line = section(`Published content — clicks and position over the last ${weeks} weeks`);
        if (!perf.length) line("Nothing published yet.", true);
        for (const p of perf.slice(0, 12)) {
          line(articleWords(p));
        }
        break;
      }
      case "compliance": {
        const [facts, awaiting] = await Promise.all([complianceFacts(workspaceId), reviewAwaitingImages(workspaceId)]);
        const line = section("Editorial compliance");
        line(overrideSentence(facts));
        line(`Citations verified: ${facts.citationsVerified}/${facts.citationsTotal}.`);
        line(`Articles in review waiting for pictures: ${awaiting}.`);
        break;
      }
      case "video_table": {
        const renders = await db.videoRender.findMany({ where: { workspaceId, createdAt: { gte: daysAgo(weeks * 7) } }, take: 12, orderBy: { createdAt: "desc" } });
        const line = section(`Video renders — last ${weeks} weeks`);
        if (!renders.length) line(`No video was rendered in the last ${weeks} weeks.`, true);
        const done = renders.filter((r) => r.status === "done");
        const priced = done.filter((r) => r.costEstimate != null);
        const spend = priced.reduce((a, r) => a + (r.costEstimate ?? 0), 0);
        if (renders.length) line(priced.length
          ? `Estimated spend on completed renders: ${money(spend)} at the operator's prices (estimates, not invoices).`
          : `${done.reduce((a, r) => a + r.seconds, 0)} seconds rendered — no price set, so no cost is shown.`);
        for (const r of renders) line(`[${r.status}] ${r.title} — ${r.seconds}s`);
        break;
      }
      case "position_buckets":
        sections.push(positionWords(await positionBuckets(workspaceId, weeks), weeks));
        break;
      case "pipeline_bars":
        sections.push(pipelineWords(await pipelineCounts(workspaceId)));
        break;
      case "velocity":
        sections.push(velocityWords(await pipelineVelocity(workspaceId, weeks), weeks));
        break;
      case "autopilot_budget":
        sections.push(budgetWords(await autopilotBudget(workspaceId)));
        break;
      case "autopilot_feed": {
        const [events, tz] = await Promise.all([autopilotFeed(workspaceId, 10), getPostingTimeZone(workspaceId).catch(() => "UTC")]);
        sections.push(activityWords(events.map((e) => ({ when: formatZonedMoment(e.at, tz), label: e.label }))));
        break;
      }
      case "motif_mix":
        sections.push(motifWords(await motifMix(workspaceId, weeks), weeks));
        break;
      case "social_table":
        sections.push(socialWords(await socialByNetwork(workspaceId, weeks), weeks, (p) => networkFor(p)?.label ?? p));
        break;
      case "followers":
        sections.push(followerWords(await followersFor(workspaceId, weeks), weeks, (p) => networkFor(p)?.label ?? p));
        break;
      case "topics": {
        const { topicMeasure } = await import("@/lib/topic-measure");
        sections.push(topicWords((await topicMeasure(workspaceId, Math.max(7, weeks * 7), { storedVideo: true })).rows, weeks));
        break;
      }
      case "audit_summary":
        sections.push(auditWords(await auditSummary(workspaceId)));
        break;
      default: {
        // A new block doesn't compile until its words are written: a client can't "see it in the app".
        const missing: never = block;
        throw new Error(`No words for the report block ${String(missing)}`);
      }
    }
  }

  return {
    key: report.key,
    name: report.name,
    workspaceName,
    weeks,
    generated: new Date().toISOString().slice(0, 10),
    sections,
    dataNote: `Data note: figures come from snapshots recorded in ${PRODUCT} and cover posts published through it (${await searchConsoleLine(workspaceId)}). Nothing in this report is estimated; "not measured" is not zero.`,
  };
}

/**
 * The font the PDF is set in: Geist, the TTF that ships inside Next — a
 * Unicode font, so names with accents and non-Latin text print (the built-in
 * Helvetica is Latin-1 only). Missing (an unusual install) → Helvetica.
 */
const PDF_FONT = path.join(process.cwd(), "node_modules", "next", "dist", "compiled", "@vercel", "og", "Geist-Regular.ttf");

/** Who the PDF is for (E-MEA-14): the workspace's name, colour and logo. */
export type PdfBranding = { name: string; color: string; logo: Buffer | null };

/**
 * The PDF, white-labelled (E-MEA-14): a cover page with the workspace's logo,
 * name and colour; the report; page numbers on every page. No app branding on
 * the cover — the client's report is the client's.
 */
export async function renderReportPdf(c: ReportContent, brand?: PdfBranding): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: 48, bufferPages: true, info: { Title: c.name, Author: brand?.name ?? c.workspaceName } });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  let regular = "Helvetica";
  let bold = "Helvetica-Bold";
  if (existsSync(PDF_FONT)) {
    doc.registerFont("Geist", PDF_FONT);
    regular = "Geist";
    bold = "Geist"; // one weight ships; size and colour carry the hierarchy
  }
  const ink = "#15181D";
  const mute = "#6B7280";
  const accent = brand?.color ?? ink;

  // Cover
  doc.rect(0, 0, doc.page.width, 14).fill(accent);
  let y = 150;
  if (brand?.logo) {
    try {
      doc.image(brand.logo, 48, 90, { fit: [240, 96] });
      y = 220;
    } catch {
      y = 150;
    }
  }
  doc.fillColor(accent).font(bold).fontSize(28).text(c.name, 48, y, { width: 499 });
  doc.moveDown(0.4);
  doc.fillColor(ink).font(regular).fontSize(14).text(brand?.name ?? c.workspaceName, { width: 499 });
  doc.moveDown(0.3);
  doc.fillColor(mute).fontSize(11).text(`The last ${c.weeks} weeks · prepared ${c.generated}`, { width: 499 });

  // The report
  doc.addPage();
  doc.fillColor(accent).font(bold).fontSize(18).text(c.name, 48, 48);
  doc.moveTo(48, doc.y + 6).lineTo(547, doc.y + 6).strokeColor("#E7E9EE").stroke();
  doc.y += 14;
  for (const s of c.sections) {
    doc.moveDown(0.8);
    doc.fillColor(accent).font(bold).fontSize(13).text(s.title);
    doc.moveDown(0.3);
    for (const l of s.lines) doc.fillColor(l.muted ? mute : ink).font(regular).fontSize(10).text(l.text);
  }
  doc.moveDown(1.2);
  doc.fillColor(mute).font(regular).fontSize(8).text(c.dataNote);

  // Page numbers on every page, cover included.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing in the margin must not open a new page
    doc.fillColor(mute).font(regular).fontSize(8).text(`${brand?.name ?? c.workspaceName} · ${c.name} · page ${i - range.start + 1} of ${range.count}`, 48, doc.page.height - 32, { width: 499, align: "center", lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The email: the same sections as the PDF, with links to the report and its
 * PDF in the app (recipients are members, so they can open both). Inline
 * styles only — mail clients drop <style>.
 */
/** `client`: for someone without an account (2026-12-27) the links open on their own page, `page`, with no sign-in. */
export function renderReportEmail(c: ReportContent, opts: { origin: string; cadence: string; client?: { page: string } }): { subject: string; html: string; text: string } {
  const reportUrl = `${opts.client?.page ?? opts.origin}/reports/${encodeURIComponent(c.key)}`;
  const stop = opts.client ? `Sent to you by ${c.workspaceName}. Ask them if you'd rather not get it.` : "";
  const pdfUrl = `${reportUrl}/pdf`;
  const subject = `${c.name} — ${c.workspaceName}, ${c.generated}`;
  const sections = c.sections
    .map(
      (s) =>
        `<h2 style="font-size:15px;margin:22px 0 6px;color:#15181D">${esc(s.title)}</h2>` +
        s.lines.map((l) => `<p style="margin:2px 0;font-size:13px;line-height:1.5;color:${l.muted ? "#6B7280" : "#15181D"}">${esc(l.text)}</p>`).join(""),
    )
    .join("");
  const html = `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:640px;margin:0 auto;color:#15181D">
<h1 style="font-size:20px;margin:0 0 4px">${esc(c.name)}</h1>
<p style="margin:0 0 12px;font-size:12px;color:#6B7280">${esc(c.workspaceName)} · last ${c.weeks} weeks · ${esc(c.generated)} · your ${esc(opts.cadence)} report</p>
<p style="margin:0 0 4px;font-size:13px"><a href="${esc(reportUrl)}" style="color:#E5482F">Open the report</a> · <a href="${esc(pdfUrl)}" style="color:#E5482F">Download the PDF</a>${opts.client ? ` · <a href="${esc(opts.client.page)}" style="color:#E5482F">Your page</a>` : " (sign in to open)"}</p>
${sections}
<p style="margin:24px 0 0;font-size:11px;color:#6B7280">${esc(c.dataNote)}</p>${stop ? `
<p style="margin:6px 0 0;font-size:11px;color:#6B7280">${esc(stop)}</p>` : ""}
</div>`;
  const text = [
    c.name,
    `${c.workspaceName} · last ${c.weeks} weeks · ${c.generated} · your ${opts.cadence} report`,
    `Open the report: ${reportUrl}`,
    `Download the PDF: ${pdfUrl}`,
    ...(opts.client ? [`Your page: ${opts.client.page}`] : []),
    ...c.sections.flatMap((s) => ["", s.title, ...s.lines.map((l) => `  ${l.text}`)]),
    "",
    c.dataNote,
    ...(stop ? [stop] : []),
  ].join("\n");
  return { subject, html, text };
}
