import { NextRequest, NextResponse } from "next/server";
import { requireMembership } from "@/lib/acl";
import { articleFile } from "@/lib/article-file";
import { writeAudit } from "@/lib/governance";

/**
 * GET /api/blog-export/<postId> — the article as ONE standalone HTML file, for
 * publishing on any site that isn't WordPress ("publish anywhere" on the
 * Website page). Built by lib/article-file.ts.
 */

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { workspace, user } = await requireMembership();
  const { id } = await params;
  const file = await articleFile(workspace, id);
  if (!file) return new NextResponse("Not found", { status: 404 });

  await writeAudit({
    workspaceId: workspace.id,
    actorId: user.id,
    action: "blog.html_exported",
    entityType: "blog_post",
    entityId: file.post.id,
    meta: { bytes: file.html.length, imagesEmbedded: file.embedded },
  });

  const filename = `${file.post.slug || file.post.id}.html`;
  return new NextResponse(file.html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
