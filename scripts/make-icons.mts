/**
 * Makes the files drawn from the MeYouSocial Publisher mark (lib/brand-mark.ts).
 * Run it after changing the mark:
 *
 *   npm run make:icons
 *
 * - src/app/favicon.ico: three PNG images, 16, 32 and 48 px, in one .ico (every
 *   current browser reads PNG inside .ico). app/icon.tsx draws the same mark for
 *   the <link rel="icon"> tags; this file is for whatever asks for /favicon.ico
 *   by name (old bookmarks, some readers).
 * - public/brand/publisher-mark.svg and publisher-mark-1024.png: the mark to
 *   download or link from elsewhere (the website, a slide).
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { markSvg } from "../src/lib/brand-mark";

const SIZES = [16, 32, 48];

const pngs = await Promise.all(SIZES.map((px) => sharp(Buffer.from(markSvg(px))).png().toBuffer()));

// ICONDIR (6 bytes), one ICONDIRENTRY (16 bytes) per image, then the images.
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // 1 = icon
header.writeUInt16LE(SIZES.length, 4);

let offset = 6 + 16 * SIZES.length;
const entries = SIZES.map((px, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(px >= 256 ? 0 : px, 0); // width (0 means 256)
  e.writeUInt8(px >= 256 ? 0 : px, 1); // height
  e.writeUInt8(0, 2); // no palette
  e.writeUInt8(0, 3); // reserved
  e.writeUInt16LE(1, 4); // colour planes
  e.writeUInt16LE(32, 6); // bits per pixel
  e.writeUInt32LE(pngs[i].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
  return e;
});

const out = path.join(process.cwd(), "src", "app", "favicon.ico");
const ico = Buffer.concat([header, ...entries, ...pngs]);
writeFileSync(out, ico);
console.log(`wrote ${out} (${SIZES.join(", ")} px, ${ico.length} bytes)`);

const brand = path.join(process.cwd(), "public", "brand");
writeFileSync(path.join(brand, "publisher-mark.svg"), markSvg(512) + "\n");
await sharp(Buffer.from(markSvg(1024))).png().toFile(path.join(brand, "publisher-mark-1024.png"));
console.log(`wrote ${brand}: publisher-mark.svg, publisher-mark-1024.png`);
