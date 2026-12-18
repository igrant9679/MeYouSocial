import { NextRequest, NextResponse } from "next/server";
import { requireMembership } from "@/lib/acl";
import { articlePreview } from "@/lib/article-preview";
import { PREVIEW_CSP } from "@/lib/site-preview";

/**
 * GET /api/blog-preview/<postId> — the article as it will look on the
 * connected site (E-ART-17), for the frame under the article's text (How it will look on the site).
 *
 * The body is rendered exactly as publishing renders it (the design-system
 * mapping, the heading spec, the leading h1 dropped because the theme prints
 * the headline), then placed into a real page of the site by lib/site-preview
 * (through lib/article-preview, which a client's approval link shares).
 * The response allows styles, fonts and images only and is sandboxed even when
 * opened on its own, so nothing on the borrowed page — or in the body — runs.
 * Any member may look; it changes nothing.
 */

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { workspace } = await requireMembership();
  const { id } = await params;
  const pv = await articlePreview(workspace.id, id);
  if (!pv) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(pv.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": PREVIEW_CSP,
      "x-robots-tag": "noindex",
      // What the frame shows, for the page and for checks — never anything secret.
      "x-preview-mode": pv.mode,
    },
  });
}
