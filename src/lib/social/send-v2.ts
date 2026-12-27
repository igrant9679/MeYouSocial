import { randomUUID } from "node:crypto";
import { MAY_HAVE_POSTED } from "@/lib/social/unknown-outcome";
import { sendOutcome } from "@/lib/social/leg-outcome";
import { rowsForAttempt } from "@/lib/social/send-attempt";
import { ZernioError, type ZernioListedPost, type ZernioPostResult } from "@/lib/zernio";
import { duplicateOf, v2CreatePost, v2GetPost, v2PostsByExternalId, type V2Create } from "@/lib/zernio/v2";

/**
 * One send on version 2 of Zernio's API, start to finish (2026-12-26). Three things differ from version 1:
 *
 *   · THE ANSWER COMES BEFORE THE POSTING. Version 2 says "taken" and publishes afterwards, so the post is read again
 *     for a while, and a leg still under way when that ends stays "still being sent" with Zernio's id — the notice or
 *     the minute pass settles it. Nobody is told "posted" for something only taken.
 *   · A SEND THAT GOT NO ANSWER IS SETTLED ON THE SPOT where it can be: repeated once under the same key, which gives
 *     the first answer again rather than a second post, then looked up by this app's own post id.
 *   · A POST ZERNIO ALREADY HAS is read, not assumed. The refusal is about one account, and turns down the whole send:
 *     the accounts that don't have it are told so, never marked posted.
 */
export type V2Sent = ZernioPostResult & {
  /** Why an account this send named isn't in the result, when Zernio said. */
  missing?: string;
};

export type V2Send = Omit<V2Create, "key"> & {
  key: string;
  /** When `key` was first used. */
  at: string;
  /** How long to wait for the legs to settle. */
  waitMs: number;
  /** Written before a request goes out under a key: how this send is recognised later, whatever happens to it. */
  remember: (key: string, at: string) => Promise<void>;
};

const unknown = () => new Error(`No answer from Zernio in time — this ${MAY_HAVE_POSTED}. Check the network before retrying.`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const timedOut = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
/** The connection was never made, so nothing can have been sent. */
const neverLeft = (e: unknown) => {
  const code = ((e as { cause?: { code?: string } } | null)?.cause?.code ?? "") as string;
  return ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"].includes(code);
};
/** A refusal that leaves no doubt: Zernio read the request and didn't make a post of it. */
const refused = (e: unknown) =>
  neverLeft(e) || (e instanceof ZernioError && e.status < 500 && e.status !== 408 && e.code !== "idempotency_conflict" && e.code !== "idempotency_key_reused");

/** The posts Zernio made for this send, by this app's post id. Null when it couldn't be asked. */
async function made(opts: V2Send, at: string): Promise<ZernioListedPost[] | null> {
  const rows = await v2PostsByExternalId(opts.externalId, opts.workspaceId).catch(() => null);
  if (!rows) return null;
  const found = new Set(opts.platforms.flatMap((p) => rowsForAttempt(rows, at, p.accountId)));
  return rows.filter((r) => found.has(r));
}

async function create(opts: V2Send): Promise<V2Sent> {
  let { key, at } = opts;
  for (let fresh = 0; ; fresh++) {
    await opts.remember(key, at);
    let error: unknown;
    // Our own time limit: the same request again under the same key, once.
    for (let go = 0; go < 2; go++) {
      try {
        return await v2CreatePost({ ...opts, key });
      } catch (e) {
        error = e;
        if (!timedOut(e)) break;
      }
    }
    const dup = duplicateOf(error);
    if (dup) return existing(dup, opts);
    if (refused(error)) throw error;

    const rows = await made(opts, at);
    if (rows?.length) return rows[0];
    // Zernio repeated an old error for this key, or holds the key for another request, and has no post of ours: what
    // that key stood for is over, and this send may take a new one.
    const spent = error instanceof ZernioError && (error.replayed || error.code === "idempotency_key_reused");
    if (!rows || !spent || fresh > 0) throw unknown();
    key = randomUUID();
    at = new Date().toISOString();
  }
}

/** Zernio already holds the same words and files for one of the accounts, from the last 24 hours. */
async function existing(dup: { postId: string; accountId: string | null }, opts: V2Send): Promise<V2Sent> {
  const missing = "Nothing was sent here: Zernio turned the whole send down because another account on it already had the same post. Retry sends to this one alone.";
  const held = await v2GetPost(dup.postId, opts.workspaceId).catch(() => null);
  if (held?.perPlatform.length) return { ...held, deduped: false, missing };
  // It couldn't be read. The account the refusal names has the post; with no account named, version 1's reading stands.
  const on = opts.platforms.find((p) => p.accountId === dup.accountId);
  return on
    ? { postId: dup.postId, status: "published", deduped: false, missing, perPlatform: [{ platform: on.platform, accountId: on.accountId, status: "published", url: null, error: null, publishedAt: null }] }
    : { postId: dup.postId, status: "published", deduped: true, perPlatform: [] };
}

const settled = (r: ZernioPostResult, accounts: string[]) =>
  r.perPlatform.length > 0 && r.perPlatform.filter((p) => p.accountId && accounts.includes(p.accountId)).every((p) => sendOutcome(p) !== "in_flight");

export async function sendOnV2(opts: V2Send): Promise<V2Sent> {
  let r = await create(opts);
  if (r.deduped && !r.perPlatform.length) return r;
  const accounts = opts.platforms.map((p) => p.accountId);
  const until = Date.now() + opts.waitMs;
  for (let step = 1_000; !settled(r, accounts) && Date.now() < until; step = Math.min(4_000, step + 1_000)) {
    await sleep(Math.min(step, Math.max(0, until - Date.now())));
    // A read that fails changes nothing: the send was taken, and its id is what matters.
    const now = await v2GetPost(r.postId, opts.workspaceId).catch(() => null);
    if (now?.perPlatform.length) r = { ...now, missing: r.missing };
  }
  return r;
}

