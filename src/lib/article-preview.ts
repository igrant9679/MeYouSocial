import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { getBrandKit } from "@/lib/motifs";
import { renderForPublish, stripLeadingH1 } from "@/lib/blog-render";
import { isRenderProfile, parseRenderRules } from "@/lib/design-render";
import { buildSitePreview, esc, inertHtml, onSite } from "@/lib/site-preview";

/**
 * An article as it will look on the connected site (E-ART-17): the body rendered exactly as publishing renders it,
 * placed in a real page of the site by lib/site-preview. Read by `/api/blog-preview/<id>` (members) and, since
 * roadmap step 2a (2026-12-17), by `/api/client-preview/<token>` (a client's approval link — no account).
 *
 * For a client, `inlineFiles` turns our own pictures (`/uploads/…`, `/api/files/…` — session-gated) into data
 * URIs so they show without a sign-in; anything over the caps stays a plain link that won't load. Nothing else
 * changes: a client sees what the team sees.
 */

const FILE_PATH = /^(?:https?:\/\/[^/"'\s]+)?\/(?:uploads|api\/files)\/([^"'\s?#]+)/i;
const ONE_FILE_BYTES = 6 * 1024 * 1024;
const ALL_FILES_BYTES = 16 * 1024 * 1024;

/** The MIME type of picture bytes, by their first bytes — null for anything that isn't a picture we show. */
export function pictureMime(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b[0] === 0x47 && b[1] === 0x49) return "image/gif";
  return null;
}

/** The storage key a URL of ours names, else null. `ownHost` limits absolute URLs to this install's host. */
export function storedKeyOf(url: string, ownHost: string | null): string | null {
  const m = url.match(FILE_PATH);
  if (!m) return null;
  if (/^https?:/i.test(url)) {
    try {
      if (!ownHost || new URL(url).host !== ownHost) return null;
    } catch {
      return null;
    }
  }
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/** Replace each `src="…"` of ours in `html` with its bytes; a budget shared across the page. */
async function inlineOwnFiles(html: string, ownHost: string | null, budget: { left: number }): Promise<string> {
  const srcs = [...new Set([...html.matchAll(/\ssrc\s*=\s*"([^"]+)"/gi)].map((m) => m[1]))];
  const map = new Map<string, string>();
  for (const src of srcs) {
    const key = storedKeyOf(src, ownHost);
    if (!key) continue;
    const data = await dataUri(key, budget);
    if (data) map.set(src, data);
  }
  if (!map.size) return html;
  return html.replace(/(\ssrc\s*=\s*")([^"]+)(")/gi, (all, a: string, src: string, z: string) => (map.has(src) ? `${a}${map.get(src)}${z}` : all));
}

async function dataUri(key: string, budget: { left: number }): Promise<string | null> {
  const bytes = await storage.get(key).catch(() => null);
  const b = bytes ? Buffer.from(bytes) : null;
  const mime = b ? pictureMime(b) : null;
  if (!b || !mime || b.byteLength > ONE_FILE_BYTES || b.byteLength > budget.left) return null;
  budget.left -= b.byteLength;
  return `data:${mime};base64,${b.toString("base64")}`;
}

export type ArticlePreview = { html: string; mode: string };

export async function articlePreview(workspaceId: string, postId: string, opts: { inlineFiles?: boolean; ownHost?: string | null } = {}): Promise<ArticlePreview | null> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, include: { images: true } });
  if (!post) return null;

  const brand = await getBrandKit(workspaceId);
  const rendered = post.body
    ? renderForPublish(stripLeadingH1(post.body), {
        headingSpec: brand.headingSpec,
        footerCredit: brand.footerCredit,
        renderProfile: isRenderProfile(brand.renderProfile) ? brand.renderProfile : "html",
        renderRules: parseRenderRules(brand.renderRules),
      }).html
    : "<p><em>This article has no body yet.</em></p>";
  // Embeds can't load under the preview's policy; say where each would be rather than leave a hole.
  let bodyHtml = inertHtml(
    rendered.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, (tag) => {
      const src = tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1];
      let host = "another site";
      try {
        if (src) host = new URL(src, "https://x.invalid").hostname;
      } catch {
        // keep "another site"
      }
      return `<div style="padding:24px;margin:1em 0;background:#f2f2f2;color:#555;font:14px/1.4 system-ui,sans-serif;text-align:center">Embed from ${esc(host)} — it shows on the live page, not in this preview.</div>`;
    }),
  );

  const conn = await db.wordPressConnection.findUnique({ where: { workspaceId }, select: { baseUrl: true } });
  let site = conn?.baseUrl ?? null;
  if (!site && post.publishedUrl) {
    try {
      site = new URL(post.publishedUrl).origin;
    } catch {
      site = null;
    }
  }
  // The page to borrow: this workspace's newest live articles on that site (two, in case one has gone), then the home page.
  const live = site
    ? await db.blogPost.findMany({
        where: { workspaceId, status: "published", publishedUrl: { not: null } },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        take: 8,
        select: { publishedUrl: true },
      })
    : [];
  const templates = site ? [...new Set([...live.map((l) => l.publishedUrl!).filter((u) => onSite(u, site!)).slice(0, 2), site])] : [];

  const img = post.images.find((i) => i.role === "featured" && i.status === "approved");
  let featured = img ? { url: img.url, alt: img.altText ?? "" } : null;
  const budget = { left: ALL_FILES_BYTES };
  if (opts.inlineFiles) {
    const ownHost = opts.ownHost ?? null;
    if (featured) {
      const key = storedKeyOf(featured.url, ownHost);
      const data = key ? await dataUri(key, budget) : null;
      if (data) featured = { ...featured, url: data };
    }
    bodyHtml = await inlineOwnFiles(bodyHtml, ownHost, budget);
  }
  const pv = await buildSitePreview({ title: post.title, bodyHtml, featured }, site, templates, !!opts.inlineFiles);
  return { html: pv.html, mode: pv.mode };
}
