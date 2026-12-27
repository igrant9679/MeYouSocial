import { NextRequest, NextResponse } from "next/server";
import { requireMembership } from "@/lib/acl";
import { mayOpen } from "@/lib/storage/owners";
import { serveLocalFile } from "@/lib/storage/serve";

// GET /uploads/<key> — serves locally-stored files (dev default, and any files
// that predate the Drive backend). This route did not exist before: local
// StoredFile URLs pointed here but nothing answered, so every locally stored
// voiceover/render/upload 404'd in production. Session-gated like /api/files.
// The streaming, the Range support and the file's own policy are lib/storage/serve.ts.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ key: string }> }) {
  const { user } = await requireMembership();
  const { key } = await params;
  // Another workspace's file is "not found", not "forbidden" — no confirmation it exists (E-SEC-11).
  if (!(await mayOpen(key, user))) return new NextResponse("Not found", { status: 404 });
  return serveLocalFile(key, req.headers.get("range"));
}
