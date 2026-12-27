import { NextRequest, NextResponse } from "next/server";
import { requireMembership } from "@/lib/acl";
import { GDRIVE_KEY_PREFIX } from "@/lib/storage/gdrive";
import { mayOpen } from "@/lib/storage/owners";
import { serveDriveFile } from "@/lib/storage/serve";

// GET /api/files/gdrive:<fileId> — streams a Drive-stored file to signed-in
// members. Files stay private in Drive; the Range header is forwarded so
// <video> seeking works (Drive answers 206 + Content-Range and we pass both
// through). Each view streams through this server — the honest cost of not
// making files public-by-link. The streaming and the file's own policy are
// lib/storage/serve.ts.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { user } = await requireMembership();
  const raw = (await params).key;
  let key = raw;
  try {
    key = decodeURIComponent(raw);
  } catch {
    // leave as-is
  }
  if (!key.startsWith(GDRIVE_KEY_PREFIX)) return new NextResponse("Not found", { status: 404 });
  // Another workspace's file is "not found" (E-SEC-11).
  if (!(await mayOpen(key, user))) return new NextResponse("Not found", { status: 404 });
  return serveDriveFile(key, req.headers.get("range"));
}
