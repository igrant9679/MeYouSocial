import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { db } from "@/lib/db";
import { safeFetch } from "@/lib/net/safe-fetch";
import { PRODUCT } from "@/lib/product";

/**
 * Signing in an AI app (2026-12-12, the owner's "Yes, build it"): WHO IS ASKING. An app names itself with the address
 * of a public document about itself (a Client ID Metadata Document: what ChatGPT, Claude and Claude Code do) or with an
 * id it got by registering here (RFC 7591, for the apps that still do).
 *
 * ⚠ Anyone can write such a document or register, under any name. All it decides is which addresses a person may be
 * sent back to. Its name is shown, never trusted: the page leads with the site the person goes back to.
 */

export type AskingApp = { id: string; name: string; redirectUris: string[] };

/** What is wrong with the app, in words for the person looking at the page. They are never sent to it. */
export class AppRefused extends Error {}

const THIS_COMPUTER = new Set(["localhost", "127.0.0.1", "[::1]"]);
const URI_MAX = 2000;
const URIS_MAX = 20;

/** An address a person may be sent back to: https, or their own computer (an app that runs there). */
export function returnAddress(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > URI_MAX || raw.includes("#")) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.username || u.password) return null;
  if (u.protocol === "https:") return u;
  return u.protocol === "http:" && THIS_COMPUTER.has(u.hostname) ? u : null;
}

export const onThisComputer = (host: string): boolean => THIS_COMPUTER.has(host);

/** Exactly one the app gave. On the person's computer any port will do: an app there takes whichever is free (RFC 8252). */
export function mayReturnTo(given: string, registered: string[]): boolean {
  const g = returnAddress(given);
  if (!g) return false;
  if (registered.includes(given)) return true;
  if (g.protocol !== "http:") return false;
  return registered.some((r) => {
    const x = returnAddress(r);
    return !!x && x.protocol === "http:" && x.hostname === g.hostname && x.pathname === g.pathname && x.search === g.search;
  });
}

/** The apps whose own sites we know: the one case where the page can say who it is. By host, never by what it says. */
const KNOWN: Record<string, string> = { "chatgpt.com": "ChatGPT", "claude.ai": "Claude", "claude.com": "Claude" };
export const knownApp = (host: string): string | null => (Object.hasOwn(KNOWN, host) ? KNOWN[host] : null);

/** A name as one short line: no control, invisible or direction-changing characters. */
export function plainName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return raw.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).trim() || null;
}

/** Throws AppRefused when where it sends people back to isn't acceptable. */
export function appFrom(id: string, doc: { client_name?: unknown; redirect_uris?: unknown }): AskingApp {
  const uris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris : [];
  if (!uris.length || uris.length > URIS_MAX || !uris.every((u) => returnAddress(u))) throw new AppRefused("This app doesn't say where to send you back to in a way Publisher accepts.");
  return { id, name: plainName(doc.client_name) ?? returnAddress(uris[0])!.hostname, redirectUris: uris as string[] };
}

// ── An app that is a public document ────────────────────────────────────────

const DOC_MAX = 32 * 1024;
const DOC_MS = 5_000;
const KEEP_MIN_MS = 60_000;
const KEEP_MAX_MS = 24 * 3_600_000;
const KEPT_MAX = 200;
const kept = new Map<string, { app: AskingApp; until: number }>();

/** An https address with a path, spelled the one way it can be: no port, dots, fragment or sign-in details. */
export function documentAddress(id: string): URL | null {
  if (id.length > URI_MAX || id.includes("#")) return null;
  let u: URL;
  try {
    u = new URL(id);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port || u.pathname === "/" || isIP(u.hostname.replace(/^\[|\]$/g, ""))) return null;
  return u.href === id ? u : null;
}

export type ReadDocument = (url: URL) => Promise<{ text: string; maxAgeMs: number }>;

/** Reads a small public document: public addresses only (`safeFetch`), no redirects, 5 seconds, 32 KB. */
export const readDocument: ReadDocument = async (url) => {
  const res = await safeFetch(url.href, { maxRedirects: 0, signal: AbortSignal.timeout(DOC_MS), headers: { accept: "application/json", "user-agent": PRODUCT }, cache: "no-store" });
  if (res.status !== 200 || !res.body) {
    await res.body?.cancel().catch(() => {});
    throw new AppRefused(`It answered ${res.status}.`);
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > DOC_MAX) {
      await reader.cancel().catch(() => {});
      throw new AppRefused("It is too big.");
    }
    parts.push(value);
  }
  return { text: Buffer.concat(parts).toString("utf8"), maxAgeMs: Number(/\bmax-age=(\d+)/i.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 0) * 1000 };
};

/** The app a document describes. It has to be about itself: the address it is at is the id it gives. */
export async function appAt(id: string, read: ReadDocument = readDocument, now = Date.now()): Promise<AskingApp> {
  const had = kept.get(id);
  if (had && had.until > now) return had.app;
  const url = documentAddress(id);
  if (!url) throw new AppRefused("This app's address isn't one Publisher can check.");
  let got: Awaited<ReturnType<ReadDocument>>;
  try {
    got = await read(url);
  } catch (e) {
    throw new AppRefused(`Publisher couldn't check who this app is at ${url.hostname}.${e instanceof AppRefused ? ` ${e.message}` : ""}`);
  }
  let doc: Record<string, unknown> | null;
  try {
    doc = JSON.parse(got.text) as Record<string, unknown> | null;
  } catch {
    throw new AppRefused(`What ${url.hostname} says about this app can't be read.`);
  }
  if (!doc || typeof doc !== "object" || doc.client_id !== id) throw new AppRefused(`What ${url.hostname} says about this app doesn't match it.`);
  const app = appFrom(id, doc);
  if (kept.size >= KEPT_MAX) kept.delete(kept.keys().next().value!);
  kept.set(id, { app, until: now + Math.min(KEEP_MAX_MS, Math.max(KEEP_MIN_MS, got.maxAgeMs)) });
  return app;
}

// ── An app that registered itself ───────────────────────────────────────────

const UNUSED_MS = 24 * 3_600_000;

/** Gives an app an id. Throws AppRefused when where it sends people back to isn't acceptable. */
export async function registerApp(doc: { client_name?: unknown; redirect_uris?: unknown }): Promise<AskingApp & { createdAt: Date }> {
  const app = appFrom(`mysapp_${randomBytes(16).toString("base64url")}`, doc);
  const row = await db.mcpClient.create({ data: { id: app.id, name: app.name, redirectUris: app.redirectUris } });
  return { ...app, createdAt: row.createdAt };
}

/** Apps that registered and never had anyone say yes go after a day. */
export async function dropUnusedApps(now: Date): Promise<void> {
  await db.mcpClient.deleteMany({ where: { usedAt: null, createdAt: { lt: new Date(now.getTime() - UNUSED_MS) } } });
}

export async function askingApp(id: string | null): Promise<AskingApp> {
  if (!id) throw new AppRefused("The app didn't say who it is.");
  if (id.startsWith("https://")) return appAt(id);
  const row = await db.mcpClient.findUnique({ where: { id } });
  if (!row) throw new AppRefused("Publisher doesn't know this app. Remove Publisher in the app you came from and add it again.");
  return { id: row.id, name: row.name, redirectUris: row.redirectUris };
}
