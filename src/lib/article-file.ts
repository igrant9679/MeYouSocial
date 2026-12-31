import type { BlogImage } from "@prisma/client";
import { pictureMime } from "@/lib/article-preview";
import { buildJsonLd } from "@/lib/blog-jsonld";
import { renderForPublish, stripLeadingH1 } from "@/lib/blog-render";
import { db } from "@/lib/db";
import { isRenderProfile, parseRenderRules } from "@/lib/design-render";
import { getBrandKit } from "@/lib/motifs";
import { storage } from "@/lib/storage";
import { articleLanguage, slugOf } from "@/lib/writing-language";

/**
 * An article as files for a site that isn't connected: rendered as the WordPress path renders it (renderForPublish +
 * JSON-LD), with our stored pictures embedded, since the outside world can't read our session-gated addresses. Read by
 * /api/blog-export/<id> (members) and /api/article-handoff/<token> (whoever runs the website, lib/web-handoff.ts).
 *
 * ⚠ No og:image on purpose. Scrapers don't read data URIs and our storage URLs are private, so any og:image we could
 * emit here would be a lie that previews as a broken card. The pages say to set the preview image in the destination
 * CMS; og:title/description are real and included.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The bytes behind one of our stored addresses, with what kind of picture they are; null for anything else. */
async function picture(url: string): Promise<{ bytes: Buffer; mime: string } | null> {
  const m = url.match(/\/(?:uploads|api\/files)\/([^"'\s)]+)/);
  if (!m) return null;
  let key = m[1];
  try { key = decodeURIComponent(key); } catch { /* leave as-is */ }
  const buf = await storage.get(key).catch(() => null);
  const bytes = buf ? Buffer.from(buf) : null;
  const mime = bytes ? pictureMime(bytes) : null;
  return bytes && mime ? { bytes, mime } : null;
}
const dataUri = (p: { bytes: Buffer; mime: string }) => `data:${p.mime};base64,${p.bytes.toString("base64")}`;

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

/** The article's own name on disk, without an ending. */
export const fileName = (post: { slug: string | null; title: string; id: string }): string => slugOf(post.slug || post.title).slice(0, 80) || post.id;

export const featuredOf = <T extends Pick<BlogImage, "role" | "status">>(images: T[]): T | null => images.find((i) => i.role === "featured" && i.status === "approved") ?? null;

/** The article's main picture as a file; null when it has none we hold. */
export async function featuredFile(workspaceId: string, postId: string): Promise<{ bytes: Buffer; mime: string; name: string } | null> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: { id: true, slug: true, title: true, images: true } });
  const img = post ? featuredOf(post.images) : null;
  const file = img ? await picture(img.url) : null;
  return post && file ? { ...file, name: `${fileName(post)}.${EXT[file.mime]}` } : null;
}

/** Our own pictures inside the text, in order, once each, with their descriptions. */
export function textPictures(body: string | null): { url: string; alt: string }[] {
  const seen = new Map<string, string>();
  for (const [tag] of (body ?? "").matchAll(/<img\b[^>]*>/gi)) {
    const url = tag.match(/\ssrc\s*=\s*["']([^"']*\/(?:uploads|api\/files)\/[^"']+)["']/i)?.[1];
    if (url && !seen.has(url)) seen.set(url, (tag.match(/\salt\s*=\s*"([^"]*)"/i)?.[1] ?? "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  }
  return [...seen].map(([url, alt]) => ({ url, alt }));
}

/** The n-th of them as a file, counted from 1. */
export async function textPicture(post: { slug: string | null; title: string; id: string; body: string | null }, n: number): Promise<{ bytes: Buffer; mime: string; name: string } | null> {
  const one = Number.isInteger(n) && n > 0 ? textPictures(post.body)[n - 1] : undefined;
  const file = one ? await picture(one.url) : null;
  return file ? { ...file, name: `${fileName(post)}-${n}.${EXT[file.mime]}` } : null;
}

export async function articleFile(workspace: { id: string; name: string; defaultLanguage: string }, postId: string) {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId: workspace.id }, include: { images: true } });
  if (!post || !post.body) return null;

  const brand = await getBrandKit(workspace.id);
  // The expert the article speaks as is its author in the structured data (E-ART-14).
  const expert = post.smeProfileId ? await db.smeProfile.findFirst({ where: { id: post.smeProfileId, workspaceId: workspace.id }, select: { name: true, role: true, credentials: true } }) : null;
  // The file adds its own <h1> below: the body's leading h1 would duplicate it.
  const rendered = renderForPublish(stripLeadingH1(post.body), {
    headingSpec: brand.headingSpec,
    footerCredit: brand.footerCredit,
    renderProfile: isRenderProfile(brand.renderProfile) ? brand.renderProfile : "html",
    renderRules: parseRenderRules(brand.renderRules),
  });

  // Embed every stored image the body references; leave external URLs alone.
  let body = rendered.html;
  const stored = [...new Set(body.match(/(?:\/uploads|\/api\/files)\/[^"'\s)]+/g) ?? [])];
  for (const url of stored) {
    const file = await picture(url);
    if (file) body = body.split(url).join(dataUri(file));
  }

  const featured = featuredOf(post.images);
  const main = featured ? await picture(featured.url) : null;
  const hero = main
    ? `<figure style="margin:0 0 1.5rem"><img src="${dataUri(main)}" alt="${esc(featured!.altText ?? "")}" style="width:100%;height:auto;display:block"/></figure>\n`
    : "";

  const title = post.metaTitle ?? post.title;
  const html = [
    "<!doctype html>",
    `<html lang="${post.language ?? articleLanguage((post.body ?? "").replace(/<[^>]+>/g, " "), workspace.defaultLanguage)}">`,
    "<head>",
    `<meta charset="utf-8"/>`,
    `<meta name="viewport" content="width=device-width, initial-scale=1"/>`,
    `<title>${esc(title)}</title>`,
    post.metaDescription ? `<meta name="description" content="${esc(post.metaDescription)}"/>` : "",
    `<meta property="og:type" content="article"/>`,
    `<meta property="og:title" content="${esc(title)}"/>`,
    post.metaDescription ? `<meta property="og:description" content="${esc(post.metaDescription)}"/>` : "",
    "<!-- og:image deliberately absent: scrapers can't read embedded images. Set the preview image in your CMS. -->",
    `<script type="application/ld+json">${buildJsonLd(post, workspace.name, { expert })}</script>`,
    "</head>",
    `<body style="max-width:720px;margin:0 auto;padding:2rem 1rem;font-family:Georgia,serif;line-height:1.7">`,
    `<article>`,
    hero,
    `<h1>${esc(post.title)}</h1>`,
    body,
    `</article>`,
    "</body>",
    "</html>",
  ]
    .filter(Boolean)
    .join("\n");

  return { post, html, body, embedded: stored.length + (main ? 1 : 0) };
}
