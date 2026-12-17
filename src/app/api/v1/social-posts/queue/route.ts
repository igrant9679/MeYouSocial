import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { getPublicUrl } from "@/lib/public-url";
import { QUEUE_MAX, WAITING_MAX, queueDays, queueItemOf } from "@/lib/producer-queue";
import { resolveTimeZone } from "@/lib/social/slots";

// GET /api/v1/social-posts/queue?days=14 — what is coming up here, for Producer Studio's Exports page
// (lib/producer-queue.ts says what is given and why). Read only.

const SELECT = { id: true, text: true, status: true, approval: true, scheduledAt: true, source: true, externalId: true, targets: { select: { provider: true, status: true } } } as const;

export async function GET(req: NextRequest) {
  const c = await apiCaller(req, "read");
  if ("denied" in c) return c.denied;
  const workspaceId = c.caller.workspaceId;
  const days = queueDays(req.nextUrl.searchParams.get("days"));
  const now = new Date();
  const until = new Date(now.getTime() + days * 86_400_000);
  const [scheduled, waiting, zone] = await Promise.all([
    db.socialPost.findMany({ where: { workspaceId, status: "scheduled", scheduledAt: { gte: now, lte: until } }, orderBy: { scheduledAt: "asc" }, take: QUEUE_MAX, select: SELECT }),
    db.socialPost.findMany({ where: { workspaceId, approval: { in: ["pending", "changes"] }, status: { in: ["draft", "scheduled"] } }, orderBy: { createdAt: "desc" }, take: WAITING_MAX, select: SELECT }),
    resolveTimeZone(workspaceId),
  ]);
  const base = await getPublicUrl();
  const link = (id: string, approvals: boolean) => (approvals ? `${base}/social/approvals?open=${encodeURIComponent(id)}` : `${base}/social/${encodeURIComponent(id)}/edit`);
  return NextResponse.json(
    {
      days,
      timeZone: zone.timeZone,
      calendar: `${base}/social/calendar`,
      scheduled: scheduled.filter((p) => !p.approval || p.approval === "approved").map((p) => queueItemOf(p, link(p.id, false))),
      waiting: waiting.map((p) => queueItemOf(p, link(p.id, true))),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
