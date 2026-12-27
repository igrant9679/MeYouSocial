import { NextRequest, NextResponse } from "next/server";
import { openShare } from "@/lib/share-links";
import { clientPost } from "@/lib/social/client-post";
import { serveStoredFile } from "@/lib/storage/serve";

/**
 * GET /api/client-media/<token>/<n> — the nth video of the post a client's approval link names (2026-12-27). No account:
 * the signed link is the permission, as for /api/client-preview. It opens only while the link is open and the post still
 * waits, and only that post's own videos: the address carries a number, never a storage key. Not kept by the browser, so
 * a link that was answered or turned off stops playing.
 */

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; n: string }> }) {
  const { token, n } = await params;
  const post = /^\d{1,2}$/.test(n) ? await clientPost(await openShare(token)) : null;
  const video = post?.videos[Number(n)];
  if (!video) return new NextResponse("This link doesn't open.", { status: 404, headers: { "cache-control": "no-store" } });
  const res = await serveStoredFile(video.key, req.headers.get("range"), "private, no-store");
  res.headers.set("x-robots-tag", "noindex");
  res.headers.set("referrer-policy", "no-referrer");
  return res;
}
