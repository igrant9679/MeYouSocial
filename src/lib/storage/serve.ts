import { NextResponse } from "next/server";
import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { localProvider } from "@/lib/storage";
import { GDRIVE_KEY_PREFIX, gdriveFetchMedia } from "@/lib/storage/gdrive";
import { BASE_CSP, STORED_FILE_CSP } from "@/lib/csp";

/**
 * A stored file as a response, streamed, with Range support so a video can be seeked. ⚠ It asks nobody's permission:
 * the route decides who may have the file BEFORE calling this (`mayOpen` for /uploads and /api/files, the client's open
 * link for /api/client-media).
 *
 * Tenant-uploaded bytes must never run as a page of this origin (audit SEC-14): nosniff so the browser keeps our type,
 * and a sandbox CSP so a file opened directly can't script. PDFs are left out of the sandbox (Chrome refuses to render a
 * sandboxed PDF) and get the general policy. ⚠ This is the WHOLE policy: next.config must leave each route that serves
 * files out of the general one, which would otherwise replace it (lib/csp.ts, OWN_CSP_PATHS).
 */
function storedFileHeaders(type: string): Record<string, string> {
  return { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": type.startsWith("application/pdf") ? BASE_CSP : STORED_FILE_CSP };
}

const PASSTHROUGH_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges"];

/** A file in Drive. It stays private there; Range is forwarded and Drive's 206 + Content-Range passed back. */
export async function serveDriveFile(key: string, range: string | null, cacheControl = "private, max-age=3600"): Promise<NextResponse> {
  if (!key.startsWith(GDRIVE_KEY_PREFIX)) return new NextResponse("Not found", { status: 404 });
  const fileId = key.slice(GDRIVE_KEY_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId)) return new NextResponse("Bad key", { status: 400 });
  let upstream: Response;
  try {
    upstream = await gdriveFetchMedia(fileId, range ?? undefined);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Drive fetch failed";
    return new NextResponse(msg, { status: 502 });
  }
  if (!upstream.ok && upstream.status !== 206) {
    return new NextResponse("Not found", { status: upstream.status === 404 ? 404 : 502 });
  }
  const headers = new Headers({ "Cache-Control": cacheControl });
  for (const h of PASSTHROUGH_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  for (const [h, v] of Object.entries(storedFileHeaders(headers.get("content-type") ?? ""))) headers.set(h, v);
  if (!headers.has("accept-ranges")) headers.set("accept-ranges", "bytes");
  return new NextResponse(upstream.body, { status: upstream.status, headers });
}

const EXT_TYPE: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".srt": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".json": "application/json",
  ".csv": "text/csv; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

/** A file on this machine's disk. Streamed, never loaded: a stored file can be 2,500 MB (E-ENG-13). */
export async function serveLocalFile(key: string, range: string | null, cacheControl = "private, max-age=86400, immutable"): Promise<NextResponse> {
  const file = localProvider.pathOf(key); // validates the key shape itself
  const stat = file ? await fs.stat(file).catch(() => null) : null;
  if (!file || !stat?.isFile()) return new NextResponse("Not found", { status: 404 });
  const size = stat.size;
  const body = (start: number, end: number) => Readable.toWeb(createReadStream(file, { start, end })) as unknown as ReadableStream<Uint8Array>;

  const ext = key.slice(key.lastIndexOf(".")).toLowerCase();
  const type = EXT_TYPE[ext] ?? "application/octet-stream";
  const headers = new Headers({
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": cacheControl,
    ...storedFileHeaders(type),
  });

  const m = range?.match(/^bytes=(\d*)-(\d*)$/);
  if (m && (m[1] || m[2])) {
    const start = m[1] ? parseInt(m[1], 10) : Math.max(0, size - parseInt(m[2], 10));
    const end = m[1] && m[2] ? Math.min(parseInt(m[2], 10), size - 1) : size - 1;
    if (start >= size || start > end) {
      headers.set("Content-Range", `bytes */${size}`);
      return new NextResponse(null, { status: 416, headers });
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new NextResponse(body(start, end), { status: 206, headers });
  }

  headers.set("Content-Length", String(size));
  // An empty file has no last byte to read up to.
  return new NextResponse(size ? body(0, size - 1) : null, { status: 200, headers });
}

/** Whichever backend holds the key. */
export function serveStoredFile(key: string, range: string | null, cacheControl: string): Promise<NextResponse> {
  return key.startsWith(GDRIVE_KEY_PREFIX) ? serveDriveFile(key, range, cacheControl) : serveLocalFile(key, range, cacheControl);
}
