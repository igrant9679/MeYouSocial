import { headers } from "next/headers";
import { getRedis } from "@/lib/redis";
import { env } from "@/lib/env";

/**
 * Rate limits on the public and auth endpoints (E-SEC-10): sign-in, sign-up,
 * password reset, email verification, the webhooks and /api/v1. A fixed
 * window per bucket and caller, counted in Redis so every replica shares it,
 * and in this process when Redis isn't there (one replica — still a limit).
 * `RATE_LIMIT_PER_MINUTE` (default 60) sets the API's; the auth limits are
 * tighter and fixed here.
 */
export const LIMITS = {
  signinPerIp: { limit: 30, windowSec: 60 },
  signinPerEmail: { limit: 10, windowSec: 60 },
  signupPerIp: { limit: 10, windowSec: 60 },
  resetPerIp: { limit: 10, windowSec: 60 },
  resetPerEmail: { limit: 3, windowSec: 900 },
  tokenPerIp: { limit: 20, windowSec: 60 },
  resendPerUser: { limit: 3, windowSec: 900 },
  webhookPerIp: { limit: env.RATE_LIMIT_PER_MINUTE * 5, windowSec: 60 },
  apiPerUser: { limit: env.RATE_LIMIT_PER_MINUTE, windowSec: 60 },
  // Six digits is a million guesses; ten tries per five minutes per account.
  totpPerUser: { limit: 10, windowSec: 300 },
  // The public topic form (E-SET-08): five suggestions per address per channel per ten minutes.
  submitPerIp: { limit: 5, windowSec: 600 },
  // Attaching files (E-ENG-13): one person's new uploads, which can each be 2,500 MB of someone's Drive.
  uploadsPerUser: { limit: 60, windowSec: 3600 },
  // The composer's preview reading a linked page for its card (2026-11-21): outside fetches, one person's.
  linkCardsPerUser: { limit: 60, windowSec: 600 },
  // Hashtag suggestions (2026-11-21): each is a model call on the workspace's key.
  hashtagsPerUser: { limit: 40, windowSec: 600 },
  // What the page policy blocked (2026-11-24): a browser's reports, logged — one page can send several.
  cspReportsPerIp: { limit: 30, windowSec: 60 },
  // The website's signed membership calls (2026-11-26): one server, bursts when a sale lands.
  membershipPerIp: { limit: 120, windowSec: 60 },
  // Free trials started from one address (2026-11-26): each is a workspace on the platform's keys.
  trialSignupPerIp: { limit: 3, windowSec: 86_400 },
  // Signing in an AI app (2026-12-12). Every person's ChatGPT calls from the same few addresses, so these are roomy;
  // what protects a code or a token is its 256 bits, not the count.
  appSignInPerIp: { limit: 600, windowSec: 60 },
  appRegisterPerIp: { limit: 60, windowSec: 3600 },
  // A recording written down into an article's notes (2027-01-01): up to two hours of AI listening each.
  recordingsPerUser: { limit: 20, windowSec: 3600 },
  // The same by someone without an account, answering through a link an admin sent them: half an hour each.
  recordingsPerLink: { limit: 12, windowSec: 86_400 },
  // Opening /connect makes this server read the app's own document: not endlessly, for one person.
  // Turning alerts on for a device and sending it a test (2026-12-30).
  alertsPerUser: { limit: 20, windowSec: 600 },
  /** An example post is written by the AI, up to four calls each, and kept nowhere. */
  examplesPerUser: { limit: 20, windowSec: 3600 },
  appAsksPerUser: { limit: 60, windowSec: 600 },
} as const;
export type LimitName = keyof typeof LIMITS;

const memory = new Map<string, { n: number; resetAt: number }>();

/** Count one hit; `ok: false` once the window's limit is passed. Never throws — a broken counter lets the request through. */
export async function hit(name: LimitName, id: string): Promise<{ ok: boolean; retryAfter: number }> {
  const { limit, windowSec } = LIMITS[name];
  const now = Date.now();
  const slot = Math.floor(now / (windowSec * 1000));
  const retryAfter = Math.max(1, Math.ceil(((slot + 1) * windowSec * 1000 - now) / 1000));
  const key = `rl:${name}:${id.toLowerCase().slice(0, 200)}:${slot}`;
  const redis = getRedis();
  if (redis) {
    try {
      const n = Number(await redis.command("INCR", key));
      if (n === 1) await redis.command("EXPIRE", key, windowSec + 5);
      return { ok: n <= limit, retryAfter };
    } catch {
      // Fall through to this process's own count.
    }
  }
  if (memory.size > 10_000) for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  const cur = memory.get(key);
  const n = cur && cur.resetAt > now ? cur.n + 1 : 1;
  memory.set(key, { n, resetAt: (slot + 1) * windowSec * 1000 });
  return { ok: n <= limit, retryAfter };
}

/** The caller's address as Railway's proxy passes it — the first x-forwarded-for hop. */
export function ipFrom(h: Headers): string {
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

export async function requestIp(): Promise<string> {
  return ipFrom(await headers());
}

/** A JSON 429 with Retry-After, for route handlers. */
export function tooMany(retryAfter: number): Response {
  return Response.json({ error: "Too many requests — try again shortly." }, { status: 429, headers: { "retry-after": String(retryAfter) } });
}
