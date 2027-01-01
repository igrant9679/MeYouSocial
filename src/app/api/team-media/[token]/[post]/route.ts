import { NextRequest, NextResponse } from "next/server";
import { serveStoredFile } from "@/lib/storage/serve";
import { openTeamPage, teamCards } from "@/lib/social/team-page-data";

/**
 * GET /api/team-media/<token>/<post> — the picture of a post the team's page lists (2027-01-01). No account: the signed
 * link is the permission, and only a post on that page opens; the address never carries a storage key.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; post: string }> }) {
  const { token, post } = await params;
  const share = await openTeamPage(token);
  const key = share ? (await teamCards(share.workspaceId)).on.find((p) => p.id === post)?.picture : null;
  if (!key) return new NextResponse("This link doesn't open.", { status: 404, headers: { "cache-control": "no-store" } });
  const res = await serveStoredFile(key, req.headers.get("range"), "private, max-age=600");
  res.headers.set("x-robots-tag", "noindex");
  res.headers.set("referrer-policy", "no-referrer");
  return res;
}
