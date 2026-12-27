import { getSetting } from "@/lib/settings";

/**
 * Where Zernio is and whose key asks it — shared by the version 1 client (index.ts) and the version 2 one (v2.ts).
 * The same key works on both, and both see the same team and data (docs.zernio.com, read 2026-12-26).
 */

const DEFAULT_BASE = "https://zernio.com/api/v1";
const DEFAULT_V2_BASE = "https://api.zernio.com/v2";
export const TIMEOUT_MS = 30_000;

export type ZernioConfig = { baseUrl: string; apiKey: string };

const trimmed = (s: string) => s.replace(/\/+$/, "");

export const v1Base = (): string => trimmed(process.env.ZERNIO_BASE_URL || DEFAULT_BASE);

/**
 * ⚠ When only ZERNIO_BASE_URL is set — a stand-in, in every check — version 2 is that same host under /v2, never the
 * real one: a check that turns a switch on must not reach Zernio.
 */
export function v2Base(): string {
  if (process.env.ZERNIO_V2_BASE_URL) return trimmed(process.env.ZERNIO_V2_BASE_URL);
  const own = process.env.ZERNIO_BASE_URL;
  return own ? `${trimmed(own).replace(/\/api\/v1$/, "")}/v2` : DEFAULT_V2_BASE;
}

/** `sk_` + 64 hex. Checked so an obviously-wrong paste fails with a clear reason. */
export function looksLikeApiKey(key: string): boolean {
  return /^sk_[0-9a-f]{64}$/i.test(key.trim());
}

export async function getZernioConfig(workspaceId?: string | null): Promise<ZernioConfig | null> {
  // ⚠ Was platform-level only ("one team key, many workspace profiles") —
  // Zernio broke that model on 2026-08-05: a key serves exactly ONE Zernio
  // user's accounts, and whichever tenant (re)connected last owned the key's
  // view while the other tenant's sends 403'd ("accounts do not belong to
  // this user"). Keys are per tenant now, like every other credential:
  // WorkspaceSetting → platform Setting → env, via getSetting's normal chain.
  const apiKey = (await getSetting("zernio:api_key", workspaceId)) || process.env.ZERNIO_API_KEY || "";
  if (!apiKey.trim()) return null;
  return { baseUrl: v1Base(), apiKey: apiKey.trim() };
}

export class ZernioError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: unknown,
    /** Version 2 repeated the answer it gave this idempotency key before: nothing was tried again. */
    readonly replayed = false,
  ) {
    super(message);
  }
  /** Version 2's stable name for the refusal (`duplicate_content`, `idempotency_key_reused`, …); null from version 1. */
  get code(): string | null {
    const e = (this.body as { error?: { code?: unknown } } | null | undefined)?.error;
    return e && typeof e === "object" && typeof e.code === "string" ? e.code : null;
  }
}

export const NOT_CONFIGURED =
  "Zernio isn't configured — the platform operator must add the API key under Settings → Connections.";
