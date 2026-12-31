import { NextRequest, NextResponse } from "next/server";
import { articleFile, featuredFile, fileName, textPicture } from "@/lib/article-file";
import { handoffPage, noteCopied } from "@/lib/web-handoff-data";

/**
 * GET /api/article-handoff/<token>?as=body|file|picture[&n=1] — what someone needs to put a finished article on the website
 * (lib/web-handoff.ts). No account: the signed link is the permission, for the ONE article it names, and only while it
 * could be published. `body` is the article's HTML as plain text: the page copies it, and nothing of it runs here.
 */

export const dynamic = "force-dynamic";

const QUIET = { "cache-control": "private, no-store", "x-robots-tag": "noindex", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const no = () => new NextResponse("This link doesn't open.", { status: 404, headers: QUIET });

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const page = await handoffPage(token);
  if (page?.state !== "ready") return no();
  const as = req.nextUrl.searchParams.get("as");
  if (as === "picture") {
    // `n`: a picture inside the text, counted from 1; without it, the main one.
    const n = req.nextUrl.searchParams.get("n");
    const pic = n === null ? await featuredFile(page.workspace.id, page.post.id) : await textPicture(page.post, Number(n));
    if (!pic) return no();
    return new NextResponse(new Uint8Array(pic.bytes), { headers: { ...QUIET, "content-type": pic.mime, "content-disposition": `attachment; filename="${pic.name}"` } });
  }
  const file = as === "body" || as === "file" ? await articleFile(page.workspace, page.post.id) : null;
  if (!file) return no();
  await noteCopied(page.share.id, page.post);
  return as === "body"
    ? new NextResponse(file.body, { headers: { ...QUIET, "content-type": "text/plain; charset=utf-8" } })
    : new NextResponse(file.html, { headers: { ...QUIET, "content-type": "text/html; charset=utf-8", "content-disposition": `attachment; filename="${fileName(page.post)}.html"` } });
}
