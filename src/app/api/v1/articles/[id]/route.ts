import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-auth";
import { articleItem } from "@/lib/articles-api";
import { publishHold } from "@/lib/blog-gates";
import { db } from "@/lib/db";
import { getPublicUrl } from "@/lib/public-url";

// GET /api/v1/articles/<id> — one article: its text, its search fields, and what still holds it (lib/articles-api.ts).

const list = (json: string): string[] => {
  try { const v = JSON.parse(json) as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await apiCaller(req, "read");
  if ("denied" in c) return c.denied;
  const { id } = await params;
  const a = await db.blogPost.findFirst({
    where: { id, workspaceId: c.caller.workspaceId },
    select: {
      id: true, title: true, status: true, focusKeyword: true, slug: true, publishedUrl: true, publishedAt: true, scheduledAt: true,
      createdAt: true, updatedAt: true, retiredAt: true, topic: { select: { name: true } },
      body: true, metaTitle: true, metaDescription: true, canonicalUrl: true, ogTitle: true, ogDescription: true,
      secondaryKeywords: true, categories: true, tags: true, redirectTo: true,
    },
  });
  if (!a) return NextResponse.json({ error: "No such article in this workspace." }, { status: 404 });
  const live = a.status === "published";
  const hold = live || !a.body ? null : await publishHold(c.caller.workspaceId, a.id);
  return NextResponse.json({
    article: {
      ...articleItem(a, await getPublicUrl()),
      // As it is stored: a draft may still carry [NEEDS SOURCE], and its pictures need a sign-in until it is published.
      html: a.body,
      metaTitle: a.metaTitle, metaDescription: a.metaDescription, canonicalUrl: a.canonicalUrl,
      shareTitle: a.ogTitle, shareDescription: a.ogDescription,
      otherKeywords: list(a.secondaryKeywords), categories: list(a.categories), tags: list(a.tags),
      redirectTo: a.redirectTo,
      heldBy: hold ? hold.stops.map((s) => s.label) : [],
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}
