import { brandingFor } from "@/lib/share-links";
import { openClientPage } from "@/lib/client-pages-data";
import { reportContent, renderReportPdf } from "@/lib/report-pdf";

/** GET /c/<token>/reports/<key>/pdf — that report's white-labelled PDF. The same gate as the page. */

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ token: string; key: string }> }) {
  const { token, key } = await ctx.params;
  const c = await openClientPage(token);
  const content = c?.reports.includes(key) ? await reportContent(c.workspaceId, c.workspaceName, key) : null;
  if (!c || !content) return new Response("This report doesn't open.", { status: 404, headers: { "Cache-Control": "no-store" } });
  const buf = await renderReportPdf(content, await brandingFor(c.workspaceId, c.workspaceName));
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${content.key.replace(/[^\w-]+/g, "-")}-report.pdf"`,
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
