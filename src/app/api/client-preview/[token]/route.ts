import { NextRequest, NextResponse } from "next/server";
import { openShare } from "@/lib/share-links";
import { articlePreview } from "@/lib/article-preview";
import { PREVIEW_CSP } from "@/lib/site-preview";
import { HANDOFF_KIND } from "@/lib/web-handoff";
import { handoffPage } from "@/lib/web-handoff-data";

/**
 * GET /api/client-preview/<token> — the article a client's approval link names, as it will look on the site
 * (roadmap step 2a). No account: the signed link is the permission, and it opens only while the link is open
 * (not expired, not turned off, not answered) and only the ONE article it names. Our own pictures come inlined —
 * the client can't open our session-gated files. Same policy as the members' preview: nothing in it runs.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const share = await openShare(token);
  // The person who runs the website sees it the same way (lib/web-handoff.ts), while it can be put up.
  const open = share?.kind === "article-approval" || (share?.kind === HANDOFF_KIND && (await handoffPage(token))?.state === "ready");
  if (!share || !open) return new NextResponse("This link doesn't open.", { status: 404, headers: { "cache-control": "no-store" } });
  const pv = await articlePreview(share.workspaceId, share.targetKey, { inlineFiles: true, ownHost: req.headers.get("x-forwarded-host") ?? req.headers.get("host") });
  if (!pv) return new NextResponse("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new NextResponse(pv.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": PREVIEW_CSP,
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
      "x-preview-mode": pv.mode,
    },
  });
}
