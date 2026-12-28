import type { Metadata } from "next";
import { db } from "@/lib/db";
import { openShare, brandingFor } from "@/lib/share-links";
import { reportContent } from "@/lib/report-pdf";
import { SharedReport } from "@/components/SharedReport";

/**
 * A shared report (E-MEA-14): one report, read-only, in the workspace's own
 * colours and logo, for someone without an account. No sign-in; a wrong,
 * expired or turned-off link says only that it doesn't open — never which.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Report", robots: { index: false, follow: false } };

function Closed() {
  return (
    <main className="min-h-screen grid place-items-center p-6" data-share-closed="">
      <div className="card max-w-md text-center">
        <h1 className="font-mono font-bold text-lg mb-1">This link doesn&apos;t open</h1>
        <p className="text-sm text-[var(--mute)] m-0">It may have expired or been turned off. Ask whoever sent it for a new one.</p>
      </div>
    </main>
  );
}

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await openShare(token);
  if (!share || share.kind !== "report") return <Closed />;
  const content = await reportContent(share.workspaceId, share.workspaceName, share.targetKey);
  if (!content) return <Closed />;
  const brand = await brandingFor(share.workspaceId, share.workspaceName);
  await db.shareLink.update({ where: { id: share.id }, data: { views: { increment: 1 }, lastViewedAt: new Date() } }).catch(() => {});
  return (
    <SharedReport
      content={content}
      brand={brand}
      pdfHref={`/r/${encodeURIComponent(token)}/pdf`}
      foot={`A read-only link${share.label ? ` for ${share.label}` : ""}, open until ${share.expiresAt.toISOString().slice(0, 10)}.`}
    />
  );
}
