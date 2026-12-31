import { NextResponse, type NextRequest } from "next/server";
import { requireMembership } from "@/lib/acl";
import { slidePicture, slidesFile } from "@/lib/slides";

// GET /api/blog/<article>/slides/1.jpg — one slide as it will go out; …/slides.pdf — all of them, to download. For this
// workspace's members. The card asks with ?v=<the slides' version>, so a kept picture is never an older one.

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { workspace } = await requireMembership();
  const { id, file } = await params;
  const missing = () => new NextResponse("Not found", { status: 404 });
  if (file === "slides.pdf") {
    const f = await slidesFile(workspace.id, id);
    if (!f) return missing();
    const name = f.title.replace(/[^\w -]+/g, "").trim().slice(0, 80) || "slides";
    return new NextResponse(new Uint8Array(f.pdf), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
  }
  const n = file.match(/^(\d{1,2})\.jpg$/)?.[1];
  const picture = n ? await slidePicture(workspace.id, id, Number(n) - 1) : null;
  if (!picture) return missing();
  return new NextResponse(new Uint8Array(picture), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=600", "x-content-type-options": "nosniff" } });
}
