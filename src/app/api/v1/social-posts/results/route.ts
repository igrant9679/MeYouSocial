import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { getPublicUrl } from "@/lib/public-url";
import { parseResultIds, resultOf } from "@/lib/producer-results";

// GET /api/v1/social-posts/results?ids=producer:<exportId>,… — how videos sent from Producer Studio did
// (lib/producer-results.ts says what is given and why). Read only; an id this workspace has no post for is left out.

export async function GET(req: NextRequest) {
  const c = await apiCaller(req, "read");
  if ("denied" in c) return c.denied;
  const asked = parseResultIds(req.nextUrl.searchParams.get("ids"));
  if ("error" in asked) return NextResponse.json({ error: asked.error }, { status: 400 });
  const posts = await db.socialPost.findMany({
    where: { workspaceId: c.caller.workspaceId, externalId: { in: asked.ids } },
    select: {
      id: true, externalId: true, status: true, approval: true, scheduledAt: true,
      targets: {
        orderBy: { provider: "asc" },
        select: {
          id: true, provider: true, accountId: true, accountName: true, status: true, postedAt: true, platformPostUrl: true,
          snapshots: { select: { targetId: true, capturedAt: true, impressions: true, reach: true, likes: true, comments: true, shares: true, saves: true, clicks: true, views: true } },
        },
      },
    },
  });
  const base = await getPublicUrl();
  return NextResponse.json(
    { posts: posts.map((p) => resultOf(p, `${base}/social/approvals?open=${encodeURIComponent(p.id)}`)) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
