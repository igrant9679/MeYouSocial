import type { Metadata } from "next";
import { brandingFor } from "@/lib/share-links";
import { openClientPage } from "@/lib/client-pages-data";
import { reportContent } from "@/lib/report-pdf";
import { SharedReport } from "@/components/SharedReport";
import { ClientNote } from "@/components/ClientNote";

/** One report on a client's page (2026-12-27): only one an admin ticked for this client, read-only. */

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Report", robots: { index: false, follow: false } };

export default async function ClientReportPage({ params }: { params: Promise<{ token: string; key: string }> }) {
  const { token, key } = await params;
  const c = await openClientPage(token);
  const content = c?.reports.includes(key) ? await reportContent(c.workspaceId, c.workspaceName, key) : null;
  if (!c || !content) return <ClientNote title="This report doesn't open" text="It may have been taken off your page, or the link was replaced. Ask whoever sent it." marker="closed" />;
  const here = `/c/${encodeURIComponent(token)}`;
  return (
    <SharedReport
      content={content}
      brand={await brandingFor(c.workspaceId, c.workspaceName)}
      pdfHref={`${here}/reports/${encodeURIComponent(key)}/pdf`}
      back={here}
      foot={`Read-only, for ${c.name}.`}
    />
  );
}
