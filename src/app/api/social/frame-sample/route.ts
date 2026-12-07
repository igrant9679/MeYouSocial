import { requireMembership } from "@/lib/acl";
import { frameDetails, type FrameOverrides } from "@/lib/social/post-image";
import { frameSocialImage, sampleBackdrop } from "@/lib/images/social-frame";
import { parseFrameLayout } from "@/lib/social/frame";

/**
 * A sample of this workspace's branded frame on a stand-in picture (Brand → Post images), so an admin sees the
 * frame with their own logo, colours, handle and website before any post gets it — no render, nothing spent,
 * nothing stored. GET ?layout=footer|headline|bands (default: the saved layout) &shape=square|wide.
 *
 * Brand's preview (2026-12-06) also sends the values it hasn't saved: primary, secondary, accent, handle, website
 * and icons=1|0. Each one present replaces the stored value before the frame's own fallbacks (lib/social/
 * post-image.ts frameDetails), so a blank one shows what the frame falls back to; one the frame can't use is
 * ignored the same way a stored one would be. bare=1 is the stand-in picture with no frame at all.
 * Members only, like every file route.
 */

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { workspace } = await requireMembership();
  const q = new URL(req.url).searchParams;
  const wide = q.get("shape") === "wide";
  const [w, h] = wide ? [960, 540] : [720, 720];
  const backdrop = await sampleBackdrop(w, h);
  const headers = { "cache-control": "private, no-store" };
  if (q.get("bare") === "1") {
    const sharp = (await import("sharp")).default;
    const bytes = await sharp(backdrop).jpeg({ quality: 82 }).toBuffer();
    return new Response(new Uint8Array(bytes), { headers: { ...headers, "content-type": "image/jpeg" } });
  }

  const text = (k: string) => (q.has(k) ? String(q.get(k) ?? "").slice(0, 200) : undefined);
  const over: FrameOverrides = {
    handle: text("handle"),
    website: text("website"),
    icons: q.has("icons") ? q.get("icons") === "1" : undefined,
    colors: { primary: text("primary"), secondary: text("secondary"), accent: text("accent") },
  };
  const details = await frameDetails(workspace.id, over);
  const asked = parseFrameLayout(q.get("layout"));
  const layout = asked !== "off" ? asked : details.layout !== "off" ? details.layout : "footer";
  const framed = await frameSocialImage(backdrop, {
    layout,
    headline: "Your post's headline goes here",
    brandName: details.brandName,
    logo: details.logo,
    handle: details.handle,
    website: details.website,
    networks: details.networks,
    colors: details.colors,
  });
  return new Response(new Uint8Array(framed.bytes), {
    headers: { ...headers, "content-type": framed.contentType },
  });
}
