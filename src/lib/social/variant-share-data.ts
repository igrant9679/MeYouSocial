import { db } from "@/lib/db";
import { matchShares, shareKey, shareText, type Share, type ShareVariant } from "@/lib/social/variant-share";

/** Each of an article's Social variants with the social post it became, and where that stands (`variant-share.ts`). */
export async function variantShares(workspaceId: string, publishedUrl: string | null, variants: ShareVariant[]): Promise<Map<string, Share>> {
  if (variants.length === 0) return new Map();
  const texts = publishedUrl ? variants.map((v) => shareText(v.content, publishedUrl)) : [];
  const posts = await db.socialPost.findMany({
    where: { workspaceId, OR: [{ externalId: { in: variants.map((v) => shareKey(v.id)) } }, { externalId: null, text: { in: texts } }] },
    select: {
      id: true, status: true, text: true, externalId: true,
      targets: { select: { provider: true, status: true, error: true, providerPostId: true } },
    },
  });
  return matchShares(variants, posts, publishedUrl);
}
