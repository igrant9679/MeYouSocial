// Packs Publisher's WordPress helper plugin for the Website page's download (2026-12-10).
//
//   npx tsx scripts/make-wp-helper.mts        (npm run make:wp-helper)
//
// Reads every file in wordpress/publisher-seo-fields/ and writes public/downloads/publisher-seo-fields.zip, the file
// WordPress takes under Plugins → Add New Plugin → Upload Plugin (a folder named after the plugin, its files inside).
// Stored, not compressed, with a fixed date, so the same files always give the same bytes: rerun it in the same commit
// as any change to the plugin — `npm run eval:seo-detect` fails while the zip and the source differ.

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 } from "node:zlib";

const SOURCE = "wordpress/publisher-seo-fields";
const FOLDER = "publisher-seo-fields";
const OUT = "public/downloads/publisher-seo-fields.zip";
// 10 Dec 2026 00:00 in MS-DOS form: the zip says nothing about when it was built.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (12 << 5) | 10;

/** Text files with LF line ends; anything else as it is. */
function lf(b: Buffer): Buffer {
  return b.includes(0) ? b : Buffer.from(b.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
}

const files = readdirSync(SOURCE)
  .filter((f) => statSync(join(SOURCE, f)).isFile())
  .sort()
  // LF whatever the checkout did (git on Windows may write CRLF): the same plugin always gives the same zip.
  .map((f) => ({ name: `${FOLDER}/${f}`, data: lf(readFileSync(join(SOURCE, f))) }));
if (!files.length) throw new Error(`Nothing in ${SOURCE}`);

const entries = [{ name: `${FOLDER}/`, data: Buffer.alloc(0), dir: true }, ...files.map((f) => ({ ...f, dir: false }))];
const locals: Buffer[] = [];
const centrals: Buffer[] = [];
let offset = 0;
for (const e of entries) {
  const name = Buffer.from(e.name, "utf8");
  const crc = e.dir ? 0 : crc32(e.data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(10, 4); // version needed: stored
  local.writeUInt16LE(0, 6); // flags
  local.writeUInt16LE(0, 8); // method: stored
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(e.data.length, 18);
  local.writeUInt32LE(e.data.length, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  locals.push(local, name, e.data);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4); // made by: MS-DOS, 2.0
  central.writeUInt16LE(10, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(DOS_TIME, 12);
  central.writeUInt16LE(DOS_DATE, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(e.data.length, 20);
  central.writeUInt32LE(e.data.length, 24);
  central.writeUInt16LE(name.length, 28);
  central.writeUInt16LE(0, 30); // extra
  central.writeUInt16LE(0, 32); // comment
  central.writeUInt16LE(0, 34); // disk
  central.writeUInt16LE(0, 36); // internal attributes
  central.writeUInt32LE(e.dir ? 0x10 : 0x20, 38); // MS-DOS directory / archive
  central.writeUInt32LE(offset, 42);
  centrals.push(central, name);
  offset += 30 + name.length + e.data.length;
}
const cd = Buffer.concat(centrals);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(entries.length, 8);
end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(cd.length, 12);
end.writeUInt32LE(offset, 16);

mkdirSync("public/downloads", { recursive: true });
const zip = Buffer.concat([...locals, cd, end]);
writeFileSync(OUT, zip);
console.log(`wrote ${OUT} (${zip.length} bytes, ${files.length} file${files.length === 1 ? "" : "s"})`);
