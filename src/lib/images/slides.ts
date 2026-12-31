import { contrast, footer, framePalette, inkOn, shade, textEl, textWidth, type FrameInput, type Placed } from "@/lib/images/social-frame";
import type { Slide } from "@/lib/slides-text";

/**
 * One slide as a picture (2026-12-31, lib/slides-text.ts): the words in type, the company's colours, logo, handle and web
 * address. No image model is asked, so it costs nothing and never misspells a name. Upright 4:5, the tallest a feed shows.
 * The cover and the last slide stand on the brand's colour, the ones between on a light tint of it.
 */
export const SLIDE_W = 1080;
export const SLIDE_H = 1350;

export type SlideBrand = Pick<FrameInput, "brandName" | "logo" | "handle" | "website" | "colors">;

const PAD = 90;
const FOOT = 118;

/** Lines no wider than `maxW`; a word too long for a line is broken, so nothing is ever cut off. */
export function linesOf(s: string, size: number, maxW: number, bold: boolean): string[] {
  const lines: string[] = [];
  let line = "";
  const put = (w: string) => {
    const next = line ? `${line} ${w}` : w;
    if (textWidth(next, size, bold) <= maxW) { line = next; return; }
    if (line) lines.push(line);
    line = "";
    for (const ch of w) {
      if (line && textWidth(line + ch, size, bold) > maxW) { lines.push(line); line = ""; }
      line += ch;
    }
  };
  s.split(/\s+/).filter(Boolean).forEach(put);
  if (line) lines.push(line);
  return lines;
}

/** The largest sizes at which the heading and its text fit `room`, and the heading breaks no word. */
export function layOut(slide: Slide, big: boolean, room: number) {
  const maxW = SLIDE_W - 2 * PAD;
  const words = slide.heading.split(/\s+/);
  const height = (h: number, hl: string[], t: number, tl: string[]) => hl.length * h * 1.14 + (tl.length ? 44 + tl.length * t * 1.4 : 0);
  let last = { head: 40, headLines: [] as string[], text: 28, textLines: [] as string[], height: 0 };
  for (let head = big ? 108 : 80; head >= 40; head -= 4) {
    const text = Math.max(30, Math.round(head * (big ? 0.44 : 0.56)));
    const headLines = linesOf(slide.heading, head, maxW, true), textLines = linesOf(slide.text, text, maxW, false);
    last = { head, headLines, text, textLines, height: height(head, headLines, text, textLines) };
    if (last.height <= room && headLines.length <= (big ? 5 : 4) && words.every((w) => textWidth(w, head, true) <= maxW)) break;
  }
  return last;
}

export async function drawSlide(slide: Slide, i: number, count: number, brand: SlideBrand): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const { primary, accent, footer: footerBg } = framePalette(brand.colors);
  const ends = i === 0 || i === count - 1;
  const bg = ends ? primary : shade(primary, 0.93);
  const ink = inkOn(bg);
  // On the tint the heading wears the brand's colour, where it can be read there.
  const headInk = !ends && contrast(primary, bg) >= 4.5 ? primary : ink;
  const out: Placed = { svg: [`<rect width="${SLIDE_W}" height="${SLIDE_H}" fill="${bg}"/>`], logo: null };

  // On the left: Instagram prints its own count over the top right corner.
  out.svg.push(textEl(`${i + 1}/${count}`, PAD, PAD + 22, 32, ink, { bold: true, opacity: 0.75 }));
  const top = PAD + 70, bottom = SLIDE_H - FOOT - 130;
  const l = layOut(slide, ends, bottom - top - 60);
  let y = top + (bottom - top - l.height - 48) / 2;
  out.svg.push(`<rect x="${PAD}" y="${y.toFixed(1)}" width="120" height="12" rx="6" fill="${contrast(accent, bg) >= 1.6 ? accent : ink}"/>`);
  y += 48;
  for (const line of l.headLines) { out.svg.push(textEl(line, PAD, y + l.head * 0.86, l.head, headInk, { bold: true })); y += l.head * 1.14; }
  y += 44;
  for (const line of l.textLines) { out.svg.push(textEl(line, PAD, y + l.text, l.text, ink)); y += l.text * 1.4; }
  // An arrow says there is more; the last slide has none.
  if (i < count - 1) {
    const x = SLIDE_W - PAD, ay = SLIDE_H - FOOT - 72;
    out.svg.push(`<path d="M${x - 92},${ay} H${x - 6} M${x - 34},${ay - 28} L${x - 6},${ay} L${x - 34},${ay + 28}" fill="none" stroke="${ink}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  await footer({ ...brand, layout: "footer", headline: null, networks: [] }, SLIDE_W, SLIDE_H, 1, ends ? footerBg : primary, accent, out);

  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SLIDE_W}" height="${SLIDE_H}" viewBox="0 0 ${SLIDE_W} ${SLIDE_H}">${out.svg.join("")}</svg>`);
  return sharp(svg).flatten({ background: bg }).composite(out.logo ? [out.logo] : []).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** The same pictures as a PDF, one a page: what LinkedIn shows as a swipeable document. */
export async function slidesPdf(pictures: Buffer[], title: string): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");
  const doc = new PDFDocument({ size: [SLIDE_W, SLIDE_H], margin: 0, autoFirstPage: false, info: { Title: title } });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((ok, bad) => {
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => ok(Buffer.concat(chunks)));
    doc.on("error", bad);
  });
  for (const p of pictures) doc.addPage().image(p, 0, 0, { width: SLIDE_W, height: SLIDE_H });
  doc.end();
  return done;
}
