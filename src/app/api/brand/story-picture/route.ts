import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/acl";
import { storyPicture } from "@/lib/customer-stories-run";

// GET /api/brand/story-picture?id=<story>&line=<line> — one line of a customer's story as its picture will be (lib/images/quote.ts).
// For those who can make a post of it. Never kept by the browser: a colour changed on Brand shows at once.

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { workspace } = await requireRole("EDITOR");
  const q = req.nextUrl.searchParams;
  const made = await storyPicture(workspace.id, q.get("id") ?? "", q.get("line") ?? "");
  if (!made) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(made.picture), { headers: { "content-type": "image/jpeg", "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
}
