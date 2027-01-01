import { contrast, footer, framePalette, inkOn, textEl, type Placed } from "@/lib/images/social-frame";
import { linesOf, SLIDE_H, SLIDE_W, type SlideBrand } from "@/lib/images/slides";

/**
 * A customer's words as a picture for a post (2027-01-01, lib/customer-stories.ts): their sentence in type on the brand's colour, who said
 * it, and the strip with the logo along the bottom. No image model is asked, so it costs nothing and every word is theirs. Upright 4:5.
 */
const PAD = 90, FOOT = 118, MARK = 200;

export async function drawQuote(q: { text: string; name: string; under: string }, brand: SlideBrand): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const { primary, accent, footer: footerBg } = framePalette(brand.colors);
  const ink = inkOn(primary), mark = contrast(accent, primary) >= 1.6 ? accent : ink, maxW = SLIDE_W - 2 * PAD;
  const nameLines = linesOf(q.name, 42, maxW, true), underLines = q.under ? linesOf(q.under, 32, maxW, false) : [];
  const who = 62 + nameLines.length * 50 + underLines.length * 44;
  const room = SLIDE_H - FOOT - 2 * PAD - MARK * 0.62 - who;
  // The largest size at which it fits and no word is broken.
  let size = 92, lines = linesOf(q.text, size, maxW, true);
  const words = q.text.split(/\s+/).length;
  while (size > 30 && (lines.length * size * 1.2 > room || lines.join(" ").split(/\s+/).length !== words)) { size -= 2; lines = linesOf(q.text, size, maxW, true); }

  const out: Placed = { svg: [`<rect width="${SLIDE_W}" height="${SLIDE_H}" fill="${primary}"/>`], logo: null };
  const height = MARK * 0.62 + lines.length * size * 1.2 + who;
  let y = PAD + Math.max(0, (SLIDE_H - FOOT - 2 * PAD - height) / 2);
  out.svg.push(textEl("“", PAD - 10, y + MARK * 0.72, MARK, mark, { bold: true }));
  y += MARK * 0.62;
  for (const l of lines) { out.svg.push(textEl(l, PAD, y + size * 0.86, size, ink, { bold: true })); y += size * 1.2; }
  out.svg.push(`<rect x="${PAD}" y="${(y + 24).toFixed(1)}" width="120" height="10" rx="5" fill="${mark}"/>`);
  y += 62;
  for (const l of nameLines) { out.svg.push(textEl(l, PAD, y + 38, 42, ink, { bold: true })); y += 50; }
  for (const l of underLines) { out.svg.push(textEl(l, PAD, y + 32, 32, ink, { opacity: 0.9 })); y += 44; }
  await footer({ ...brand, layout: "footer", headline: null, networks: [] }, SLIDE_W, SLIDE_H, 1, footerBg, accent, out);

  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_W}" height="${SLIDE_H}" viewBox="0 0 ${SLIDE_W} ${SLIDE_H}">${out.svg.join("")}</svg>`);
  return sharp(svg).flatten({ background: primary }).composite(out.logo ? [out.logo] : []).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
}
