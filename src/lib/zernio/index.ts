import { createHmac, timingSafeEqual } from "node:crypto";
import { getZernioConfig, looksLikeApiKey, NOT_CONFIGURED, TIMEOUT_MS, v1Base, ZernioError, type ZernioConfig } from "@/lib/zernio/config";
import { zernioV2 } from "@/lib/zernio/version";
import { countOf, type FollowerCount } from "@/lib/zernio/counts";
import { v2ConnectLink, v2CreateProfile, v2DeleteProfile, v2GetPost, v2ListAccounts, v2ListFollowers, v2ListMetrics, v2ListPosts, v2ListProfiles } from "@/lib/zernio/v2";

export { getZernioConfig, looksLikeApiKey, ZernioError, type ZernioConfig } from "@/lib/zernio/config";

/**
 * Zernio client — social publishing, account connection and analytics.
 *
 * Replaces Unipile for everything social (Unipile had dropped support for
 * networks this product needs, notably Facebook and Twitter/X). Unipile remains
 * wired up for EMAIL only: Zernio has no email channel, and Railway blocks
 * outbound SMTP, so the connected-mailbox path is still the only way real mail
 * leaves this host. See src/lib/email/index.ts.
 *
 * Dependency-free by choice, like `storage/gdrive.ts`, `branded-video/
 * heygen-cloud.ts` and `redis.ts`. There IS an official `@zernio/node` SDK; the
 * handful of endpoints used here are small and fully documented, and keeping
 * the surface hand-written avoids another package in the Next bundle graph.
 *
 * ── Multi-tenancy ───────────────────────────────────────────────────────────
 * Zernio's `profile` is a tenant boundary, which lines up exactly with a
 * workspace. One platform-level team API key serves every workspace; each
 * workspace gets its own profile, and accounts are connected into it. This is a
 * real improvement on the Unipile arrangement, where the workspace mapping was
 * smuggled through the hosted-auth `name` field and had no reconcile path —
 * here `account.connected` delivers `profileId` directly.
 *
 * ── Two versions ────────────────────────────────────────────────────────────
 * This file is version 1 of Zernio's API. Each function that has a version 2
 * twin (v2.ts) asks its stage's switch first (version.ts) and answers in the
 * same shape either way, so nothing that calls them knows which one replied.
 */

export async function zernioConfigured(workspaceId?: string | null): Promise<boolean> {
  return (await getZernioConfig(workspaceId)) !== null;
}

type FetchInit = RequestInit & { cfg?: ZernioConfig; requestId?: string; workspaceId?: string | null };

async function zernioFetch(path: string, init: FetchInit = {}): Promise<Response> {
  const cfg = init.cfg ?? (await getZernioConfig(init.workspaceId));
  if (!cfg) {
    throw new ZernioError(NOT_CONFIGURED, 0);
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${cfg.apiKey}`);
  headers.set("Accept", "application/json");
  // Request-level idempotency (5-minute window): an identical x-request-id
  // returns the ORIGINAL post with HTTP 200 instead of creating a second one.
  if (init.requestId) headers.set("x-request-id", init.requestId);
  return fetch(`${cfg.baseUrl}${path}`, {
    ...init,
    headers,
    signal: init.signal ?? AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function readJsonOrThrow(res: Response, what: string): Promise<unknown> {
  const text = await res.text().catch(() => "");
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* keep raw text below */ }
  if (!res.ok) {
    // The sentence, where it gives one: this is shown to people, and `{"error":"…"}` was shown to them whole.
    const o = (body && typeof body === "object" ? body : {}) as { message?: unknown; error?: unknown; param?: unknown };
    const said = typeof o.message === "string" ? o.message : typeof o.error === "string" ? `${o.error}${typeof o.param === "string" ? ` (${o.param})` : ""}` : "";
    const detail = said || text.slice(0, 300) || res.statusText;
    throw new ZernioError(`${what} failed (HTTP ${res.status}): ${detail}`, res.status, body);
  }
  return body;
}

// ── Platforms ────────────────────────────────────────────────────────────────

export { ZERNIO_PLATFORMS, platformFor, type ZernioPlatform } from "./platforms";

/** Ask one version whatever the switch says: comparing the two (compare.ts), and a post read back on the version it was sent on. */
type AskOf = { api?: "v1" | "v2" };
const onV2 = async (o: AskOf & { workspaceId?: string | null }) => (o.api ? o.api === "v2" : zernioV2("reads", o.workspaceId));

// ── Profiles (one per workspace) ─────────────────────────────────────────────

export type ZernioProfile = { id: string; name: string };

function profileOf(raw: Record<string, unknown>): ZernioProfile {
  return { id: String(raw._id ?? raw.id ?? ""), name: String(raw.name ?? "") };
}

export async function createZernioProfile(name: string, description?: string, workspaceId?: string | null): Promise<ZernioProfile> {
  if (await zernioV2("engage", workspaceId)) return v2CreateProfile(name, description, workspaceId);
  const res = await zernioFetch("/profiles", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, description }),
    workspaceId,
  });
  const body = (await readJsonOrThrow(res, "Creating a Zernio profile")) as Record<string, unknown>;
  // Documented as `profile._id`; accept a bare object too rather than break on
  // an envelope change.
  const raw = (body.profile ?? body) as Record<string, unknown>;
  return profileOf(raw);
}

export async function listZernioProfiles(workspaceId?: string | null): Promise<ZernioProfile[]> {
  if (await zernioV2("reads", workspaceId)) return v2ListProfiles(workspaceId);
  const res = await zernioFetch("/profiles", { workspaceId });
  const body = (await readJsonOrThrow(res, "Listing Zernio profiles")) as Record<string, unknown>;
  const items = (body.profiles ?? body.items ?? body.data ?? []) as Record<string, unknown>[];
  return Array.isArray(items) ? items.map(profileOf) : [];
}

/** Remove a profile. Zernio refuses while accounts are connected under it, on both versions, and that reason is thrown. */
export async function deleteZernioProfile(profileId: string, workspaceId: string | null): Promise<void> {
  if (await zernioV2("engage", workspaceId)) return v2DeleteProfile(profileId, workspaceId);
  await zernioDelete(`/profiles/${encodeURIComponent(profileId)}`, workspaceId);
}

/**
 * GET a Zernio path and return parsed JSON — or null when the path isn't a
 * route at all.
 *
 * ⚠ Zernio serves its marketing site from the same origin, and its catch-all
 * answers **HTTP 200 with text/html** for any API path it doesn't recognise.
 * `/comments`, `/inbox`, `/mentions` and `/engagements` all "succeed" that way
 * and none of them exist. A status check would call every one of them working,
 * so the CONTENT-TYPE is the only reliable evidence a route is real. Callers
 * treat null as "unsupported", which is a different answer from "empty".
 */
export async function zernioJson(
  path: string,
  workspaceId?: string | null,
): Promise<Record<string, unknown> | null> {
  const res = await zernioFetch(path, { workspaceId });
  if (!(res.headers.get("content-type") ?? "").includes("json")) {
    // ⚠ A gateway's error page is a failure, not an empty inbox.
    if (res.status >= 500) throw new ZernioError(`Zernio is not answering just now (HTTP ${res.status}).`, res.status);
    return null;
  }
  return (await readJsonOrThrow(res, `Reading ${path.split("?")[0]}`)) as Record<string, unknown>;
}

/**
 * DELETE at Zernio.
 *
 * Throws on a non-JSON reply for the same reason `zernioSend` does — the
 * marketing-site catch-all answers 200 for any unrouted path, so a silent
 * "success" would let the UI report a comment removed that is still on the
 * page.
 */
export async function zernioDelete(
  path: string,
  workspaceId?: string | null,
): Promise<Record<string, unknown>> {
  const res = await zernioFetch(path, { method: "DELETE", workspaceId });
  if (!(res.headers.get("content-type") ?? "").includes("json")) {
    throw new ZernioError(
      `Zernio has no endpoint at ${path.split("?")[0]} (it answered with its website, not JSON).`,
      res.status,
    );
  }
  return (await readJsonOrThrow(res, `Deleting via ${path.split("?")[0]}`)) as Record<string, unknown>;
}

/**
 * POST JSON to Zernio and return the parsed reply.
 *
 * Unlike `zernioJson` this THROWS when the path isn't a route: a write that
 * quietly did nothing is far worse than one that fails loudly — the caller is
 * about to tell someone their message was sent.
 */
export async function zernioSend(
  path: string,
  body: Record<string, unknown>,
  workspaceId?: string | null,
): Promise<Record<string, unknown>> {
  const res = await zernioFetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    workspaceId,
  });
  if (!(res.headers.get("content-type") ?? "").includes("json")) {
    throw new ZernioError(
      `Zernio has no endpoint at ${path.split("?")[0]} (it answered with its website, not JSON).`,
      res.status,
    );
  }
  return (await readJsonOrThrow(res, `Sending to ${path.split("?")[0]}`)) as Record<string, unknown>;
}

// ── Accounts ─────────────────────────────────────────────────────────────────

export type ZernioAccountInfo = {
  id: string;
  platform: string;
  username: string | null;
  displayName: string | null;
  profileUrl: string | null;
  profileId: string | null;
  isActive: boolean;
  // ── Health ────────────────────────────────────────────────────────────────
  /** Zernio's own verdict: this account can't publish until someone re-auths. */
  needsReconnection: boolean;
  /** "active", or whatever the network last reported. */
  platformStatus: string | null;
  /** The network's own words for why, when it gives any. `undefined`: version 2 doesn't say, so what is stored stays. */
  platformStatusReason: string | null | undefined;
  /**
   * ⚠ Informational ONLY — never alert on this alone. X and YouTube hand out
   * short-lived access tokens that Zernio refreshes; probed 2026-08-08, four
   * accounts sat 15–70 minutes from expiry in perfect health. Alerting on
   * imminent expiry means alerting hourly about nothing.
   */
  tokenExpiresAt: Date | null;
  /** Set when a human disconnected it deliberately — news, not a fault. `undefined` as above. */
  intentionalDisconnectAt: Date | null | undefined;
};

/** Parse an ISO date that may be absent, null, or unparseable. */
function dateOrNull(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function accountOf(raw: Record<string, unknown>): ZernioAccountInfo {
  // profileId is documented as an OBJECT ({_id,name,slug}) when populated, but
  // a bare id string is the obvious alternative; accept both.
  const p = raw.profileId as { _id?: string } | string | undefined;
  return {
    id: String(raw._id ?? raw.id ?? ""),
    platform: String(raw.platform ?? "").toLowerCase(),
    username: (raw.username as string) ?? null,
    displayName: (raw.displayName as string) ?? null,
    profileUrl: (raw.profileUrl as string) ?? null,
    profileId: typeof p === "string" ? p : (p?._id ?? null),
    isActive: raw.isActive !== false,
    needsReconnection: raw.needsReconnection === true,
    platformStatus: (raw.platformStatus as string) ?? null,
    platformStatusReason: (raw.platformStatusReason as string) ?? null,
    tokenExpiresAt: dateOrNull(raw.tokenExpiresAt),
    intentionalDisconnectAt: dateOrNull(raw.intentionalDisconnectAt),
  };
}

export async function listZernioAccounts(opts: { profileId?: string; cfg?: ZernioConfig; workspaceId?: string | null } & AskOf = {}): Promise<ZernioAccountInfo[]> {
  if (await onV2(opts)) return v2ListAccounts(opts);
  // ⚠ Zernio's API rejects `limit` without `page` ("page and limit must be
  // provided together", HTTP 400 — surfaced 2026-08-04; the old limit-only
  // call worked before). That 400 also silently broke REPLACING the API key:
  // the save-time probe runs through this listing, so the probe failed, the
  // save refused, and the old key stayed put — which read as a display bug.
  const PAGE_SIZE = 100;
  const out: ZernioAccountInfo[] = [];
  for (let page = 1; page <= 10; page++) {
    const qs = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (opts.profileId) qs.set("profileId", opts.profileId);
    const res = await zernioFetch(`/accounts?${qs}`, { cfg: opts.cfg, workspaceId: opts.workspaceId });
    const body = (await readJsonOrThrow(res, "Listing Zernio accounts")) as Record<string, unknown>;
    const items = (body.accounts ?? body.items ?? body.data ?? []) as Record<string, unknown>[];
    if (!Array.isArray(items) || items.length === 0) break;
    out.push(...items.map(accountOf));
    if (items.length < PAGE_SIZE) break;
  }
  return out;
}

/**
 * Start the OAuth flow for one platform, scoped to a workspace's profile.
 * Returns the URL to send the admin to.
 */
export async function zernioConnectLink(opts: {
  platform: string;
  profileId: string;
  redirectUrl: string;
  workspaceId?: string | null;
}): Promise<string> {
  if (await zernioV2("engage", opts.workspaceId)) return v2ConnectLink(opts);
  const qs = new URLSearchParams({ profileId: opts.profileId, redirect_url: opts.redirectUrl });
  const res = await zernioFetch(`/connect/${encodeURIComponent(opts.platform)}?${qs}`, { workspaceId: opts.workspaceId });
  const body = (await readJsonOrThrow(res, "Starting the connection")) as Record<string, unknown>;
  const url = (body.authUrl ?? body.url ?? body.redirectUrl) as string | undefined;
  if (!url) throw new ZernioError("Zernio didn't return an authUrl to redirect to.", 0, body);
  return url;
}

// ── Media ────────────────────────────────────────────────────────────────────

/**
 * Upload bytes and return the public URL to attach to a post.
 *
 * Two hops by design on Zernio's side: presign, then PUT straight to storage.
 * Note their 7-day expiry on temporary storage — media is copied to permanent
 * storage only when a post using it publishes, so a draft left for longer than
 * a week can lose its image. Scheduling far ahead is the risk case.
 */
export async function uploadZernioMedia(opts: {
  bytes: Uint8Array;
  filename: string;
  contentType: string;
  workspaceId?: string | null;
}): Promise<string> {
  const res = await zernioFetch("/media/presign", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ filename: opts.filename, contentType: opts.contentType }),
    workspaceId: opts.workspaceId,
  });
  const body = (await readJsonOrThrow(res, "Requesting a media upload URL")) as Record<string, unknown>;
  const uploadUrl = String(body.uploadUrl ?? "");
  const publicUrl = String(body.publicUrl ?? "");
  if (!uploadUrl || !publicUrl) throw new ZernioError("Zernio's presign reply had no upload/public URL.", 0, body);

  // Straight to object storage — NOT through zernioFetch: this URL is already
  // signed, and sending our API key to a storage host would leak it.
  const put = await fetch(uploadUrl, {
    method: "PUT",
    body: new Blob([new Uint8Array(opts.bytes)], { type: opts.contentType }),
    headers: { "content-type": opts.contentType },
    signal: AbortSignal.timeout(120_000),
  });
  if (!put.ok) {
    throw new ZernioError(`Uploading media failed (HTTP ${put.status}).`, put.status);
  }
  return publicUrl;
}

// ── Posts ────────────────────────────────────────────────────────────────────

/** `altText`: what a picture shows, for people who can't see it; Zernio leaves it out where a network takes none. */
export type ZernioMediaItem = { url: string; type: "image" | "video" | "document"; altText?: string };

export type ZernioPostTargetSpec = {
  platform: string;
  accountId: string;
  /** Per-network text/media override. */
  content?: string;
  customMedia?: ZernioMediaItem[];
  /**
   * Per-network options — `{ contentType: "story" | "reel" }` and friends.
   * ⚠ The shape is a `oneOf` chosen by `platform`, and Zernio STORES UNKNOWN
   * KEYS HERE WITHOUT COMPLAINT: a probe sent `postType: "reel"` and got it
   * echoed back intact while doing nothing. Build it through
   * `social/sub-formats.ts`, which only emits documented fields.
   */
  platformSpecificData?: Record<string, unknown>;
};

export type ZernioPostResult = {
  postId: string;
  status: string;
  perPlatform: {
    platform: string;
    accountId: string | null;
    status: string;
    url: string | null;
    error: string | null;
    /** When this network's copy went out, as Zernio records it; null when it doesn't say. */
    publishedAt: Date | null;
  }[];
  /** True when Zernio returned an existing post rather than creating one. */
  deduped: boolean;
};

function resultOf(body: Record<string, unknown>, deduped: boolean): ZernioPostResult {
  const post = (body.post ?? body) as Record<string, unknown>;
  const platforms = (post.platforms ?? []) as Record<string, unknown>[];
  return {
    postId: String(post._id ?? post.id ?? ""),
    status: String(post.status ?? "unknown"),
    deduped,
    perPlatform: (Array.isArray(platforms) ? platforms : []).map((p) => ({
      platform: String(p.platform ?? "").toLowerCase(),
      // A string id on the wire; tolerate a populated {_id} so a lookup by
      // account can never key on an object.
      accountId: typeof p.accountId === "string" ? p.accountId
        : p.accountId && typeof p.accountId === "object" ? String((p.accountId as Record<string, unknown>)._id ?? "") || null
          : null,
      status: String(p.status ?? "unknown"),
      url: (p.platformPostUrl as string) ?? null,
      error: (p.errorMessage as string) ?? (p.error as string) ?? null,
      publishedAt: pastInstant(p.publishedAt),
    })),
  };
}

/** A timestamp Zernio sent, if it is a real instant that has already happened; else null. */
function pastInstant(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) && d.getTime() <= Date.now() + 60_000 ? d : null;
}

/**
 * Create a post — publish now, schedule, or save as a draft.
 *
 * `requestId` engages Zernio's request-level idempotency. Passing a STABLE id
 * derived from what we're sending means a retry (or a duplicate sweep that
 * slipped past the scheduler lock) returns the original post instead of posting
 * twice to someone's real audience. Their content-hash guard is a second net:
 * an identical post to the same account inside 24h comes back 409 with
 * `existingPostId`, which we treat as success — because it means the content
 * IS already published, which is exactly the outcome we wanted.
 */
export async function createZernioPost(opts: {
  content: string;
  platforms: ZernioPostTargetSpec[];
  mediaItems?: ZernioMediaItem[];
  publishNow?: boolean;
  scheduledFor?: Date;
  isDraft?: boolean;
  timezone?: string;
  requestId?: string;
  /**
   * ⚠ Required in practice since ~2026-08-05: Zernio resolves the KEY'S
   * DEFAULT profile when this is absent and then 403s ("accounts do not
   * belong") for any account of another profile — which broke every LSI send
   * once a second profile existed. Always pass the workspace's profile.
   */
  profileId?: string;
  /** Resolves the workspace's own API key (falling back to the platform key). */
  workspaceId?: string | null;
}): Promise<ZernioPostResult> {
  const payload: Record<string, unknown> = {
    content: opts.content,
    ...(opts.profileId ? { profileId: opts.profileId } : {}),
    platforms: opts.platforms.map((p) => ({
      platform: p.platform,
      accountId: p.accountId,
      // ⚠ The per-platform text override is `customContent`, NOT `content` —
      // it pairs with `customMedia`. Zernio accepts unknown keys SILENTLY, so
      // sending `content` here published the base text every time while the
      // API returned a clean 201: UTM tags never reached a network (four
      // sessions of "why is this untagged?"), and per-network variants —
      // manual overrides AND the AI tailoring — were dropped on the floor.
      // Proven 2026-08-08 by a draft probe: of content / customContent / text
      // / platformContent sent together, only customContent came back stored.
      ...(p.content ? { customContent: p.content } : {}),
      ...(p.customMedia?.length ? { customMedia: p.customMedia } : {}),
      ...(p.platformSpecificData ? { platformSpecificData: p.platformSpecificData } : {}),
    })),
  };
  if (opts.mediaItems?.length) payload.mediaItems = opts.mediaItems;
  if (opts.publishNow) payload.publishNow = true;
  else if (opts.scheduledFor) {
    payload.scheduledFor = opts.scheduledFor.toISOString();
    payload.timezone = opts.timezone ?? "UTC";
  } else payload.isDraft = true;

  const res = await zernioFetch("/posts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    requestId: opts.requestId,
    workspaceId: opts.workspaceId,
  });

  if (res.status === 409) {
    // Content-hash duplicate: already posted. Report the existing id rather
    // than raising — retrying forever on a "you already did this" is worse.
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const existing = String(body.existingPostId ?? body.postId ?? "");
    if (existing) {
      return { postId: existing, status: "published", deduped: true, perPlatform: [] };
    }
  }
  const body = (await readJsonOrThrow(res, "Creating the post")) as Record<string, unknown>;
  // 200 (rather than 201) means the x-request-id matched an earlier call.
  return resultOf(body, res.status === 200);
}

/**
 * Read a post's current state back — what the stuck-send reconciler asks
 * before it settles anything. GET /posts/{id}, probed read-only 2026-10-27:
 * `{ post: { status, platforms: [{ platform, accountId, status,
 * platformPostUrl, … }] } }`, the same shape POST /posts answers with.
 * Null when Zernio has no such route (its website answers instead).
 */
export async function getZernioPost(postId: string, workspaceId?: string | null, api?: "v1" | "v2"): Promise<ZernioPostResult | null> {
  if (await onV2({ workspaceId, api })) return v2GetPost(postId, workspaceId);
  const body = await zernioJson(`/posts/${encodeURIComponent(postId)}`, workspaceId);
  return body ? resultOf(body, false) : null;
}

/** One post in Zernio's own list, read back for a send that never got an answer. */
export type ZernioListedPost = ZernioPostResult & {
  /** Null when Zernio no longer holds the words (a team can choose not to retain content). */
  content: string | null;
  createdAt: Date | null;
  scheduledFor: Date | null;
};

/**
 * The posts Zernio holds for a profile between two days — `GET /posts`. Reads
 * only. From its docs (read 2026-11-24): `profileId`, `fromDate` / `toDate` as
 * YYYY-MM-DD, `limit`, `offset` and `view=summary`; the rows are under `posts`,
 * each with `_id`, `content`, `status`, `scheduledFor`, `createdAt` and
 * `platforms[]`.
 *
 * Proven against the live key the same day: CommunityForce's 23 Oct post was
 * found and settled through it, so the rows do carry `_id`, the post's words,
 * and per platform `accountId`, `status`, `platformPostUrl` and `publishedAt`.
 * NOT observed: which of the request shapes below the live API accepted, and
 * whether the dated list or the walk back from the newest post found it.
 *
 * ⚠ An unknown query parameter is a 400 there, and "values above the maximum
 * return 400 rather than being clamped" — with the maximum unpublished. So the
 * first page is asked for in a few shapes, each simpler than the last, and a
 * 400 moves to the next one.
 *
 * ⚠ A reply that is not `{ posts: [...] }` THROWS. The caller concludes "Zernio
 * has no such post" from this list, and an empty list and a list we couldn't
 * read are different answers — returning [] for both is the failure-masking
 * trap. Without dates it walks back from the newest post.
 */
export async function listZernioPosts(opts: {
  profileId: string;
  fromDate?: Date;
  toDate?: Date;
  /** Stop after this many rows (default 300). */
  max?: number;
  workspaceId?: string | null;
} & AskOf): Promise<ZernioListedPost[]> {
  const max = Math.max(1, opts.max ?? 300);
  if (await onV2(opts)) return v2ListPosts({ ...opts, max });
  const shapes: Array<{ view?: string; limit?: number }> = [{ view: "summary", limit: 50 }, { limit: 50 }, { limit: 20 }, {}];
  const read = async (shape: { view?: string; limit?: number }, offset: number) => {
    const qs = new URLSearchParams({ profileId: opts.profileId });
    if (opts.fromDate) qs.set("fromDate", ymd(opts.fromDate));
    if (opts.toDate) qs.set("toDate", ymd(opts.toDate));
    if (shape.view) qs.set("view", shape.view);
    if (shape.limit) qs.set("limit", String(shape.limit));
    if (offset) qs.set("offset", String(offset));
    const body = await zernioJson(`/posts?${qs}`, opts.workspaceId);
    if (!body) throw new ZernioError("Zernio has no post list at /posts (it answered with its website, not JSON).", 404);
    if (!Array.isArray(body.posts)) throw new ZernioError("Zernio's post list came back in a shape this app doesn't know (no `posts` array).", 502, body);
    return body.posts as Record<string, unknown>[];
  };

  let shape = shapes[0];
  let rows: Record<string, unknown>[] | null = null;
  for (const candidate of shapes) {
    try {
      rows = await read(candidate, 0);
      shape = candidate;
      break;
    } catch (e) {
      if (!(e instanceof ZernioError) || e.status !== 400 || candidate === shapes[shapes.length - 1]) throw e;
    }
  }

  const out: ZernioListedPost[] = [];
  const seen = new Set<string>();
  let offset = 0;
  while (rows && rows.length) {
    let fresh = 0;
    for (const r of rows) {
      const base = resultOf(r, false);
      if (!base.postId || seen.has(base.postId)) continue;
      seen.add(base.postId);
      fresh++;
      out.push({
        ...base,
        content: typeof r.content === "string" ? r.content : null,
        createdAt: instantOf(r.createdAt),
        scheduledFor: instantOf(r.scheduledFor),
      });
    }
    offset += rows.length;
    // A page of nothing new means `offset` isn't being honoured: stop, don't loop.
    if (out.length >= max || fresh === 0 || (shape.limit && rows.length < shape.limit)) break;
    rows = await read(shape, offset);
  }
  return out;
}

function instantOf(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : null;
}

// ── Analytics ────────────────────────────────────────────────────────────────

/** Zernio's per-post metric block. All fields optional — a platform reports
 *  what it reports, and a missing figure must stay unknown rather than zero. */
export type ZernioMetrics = {
  impressions?: number; reach?: number; likes?: number; comments?: number;
  shares?: number; saves?: number; clicks?: number; views?: number; follows?: number;
  engagementRate?: number; lastUpdated?: string;
};

export type ZernioAnalyticsRow = {
  postId: string;
  status: string;
  publishedAt: string | null;
  perPlatform: {
    platform: string;
    accountId: string | null;
    platformPostId: string | null;
    platformPostUrl: string | null;
    syncStatus: string | null;
    metrics: ZernioMetrics;
  }[];
};

function metricsOf(raw: unknown): ZernioMetrics {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  return {
    impressions: num(r.impressions), reach: num(r.reach), likes: num(r.likes),
    comments: num(r.comments), shares: num(r.shares), saves: num(r.saves),
    clicks: num(r.clicks), views: num(r.views), follows: num(r.follows),
    engagementRate: num(r.engagementRate),
    lastUpdated: typeof r.lastUpdated === "string" ? r.lastUpdated : undefined,
  };
}

/**
 * Pull analytics. Numbers are CUMULATIVE LIFETIME totals per post — Zernio's
 * docs are explicit about this, and it's why SocialSnapshot aggregates
 * latest-per-target instead of summing days. `lastUpdated` reflects Zernio's
 * own sync, which trails the platform (~24h on Instagram).
 */
export async function getZernioAnalytics(opts: {
  profileId?: string;
  accountId?: string;
  postId?: string;
  fromDate?: Date;
  toDate?: Date;
  limit?: number;
  page?: number;
  workspaceId?: string | null;
}): Promise<ZernioAnalyticsRow[]> {
  const qs = new URLSearchParams();
  if (opts.profileId) qs.set("profileId", opts.profileId);
  if (opts.accountId) qs.set("accountId", opts.accountId);
  if (opts.postId) qs.set("postId", opts.postId);
  // ⚠ CALENDAR DATES ONLY. A full ISO 8601 timestamp is rejected outright —
  // `{"error":"Invalid ISO date","param":"fromDate"}`, HTTP 400 — despite the
  // message asking for exactly what we were sending. Proven 2026-08-08 by
  // trying all five plausible encodings against the live key: only YYYY-MM-DD
  // returns 200 (full ISO, ISO-without-millis, epoch ms and epoch seconds all
  // 400). This single line meant engagement sync had NEVER once succeeded.
  if (opts.fromDate) qs.set("fromDate", ymd(opts.fromDate));
  if (opts.toDate) qs.set("toDate", ymd(opts.toDate));
  qs.set("limit", String(Math.min(100, Math.max(1, opts.limit ?? 100))));
  if (opts.page) qs.set("page", String(opts.page));

  const res = await zernioFetch(`/analytics?${qs}`, { workspaceId: opts.workspaceId });
  const body = (await readJsonOrThrow(res, "Fetching analytics")) as Record<string, unknown>;
  // ⚠ The rows live under `posts`. The previous key list (analytics/data/items/
  // results) matched nothing in the real payload, so even a request that got a
  // 200 parsed to zero rows — a second, independent reason this never worked.
  // The alternatives are kept as fallbacks in case the shape shifts again.
  const rows = (body.posts ?? body.analytics ?? body.data ?? body.items ?? body.results ?? []) as unknown;
  const list = Array.isArray(rows) ? rows : Array.isArray(body) ? body : [];
  return (list as Record<string, unknown>[]).map((r) => {
    // `platforms` is the real per-network array; `platformAnalytics` was a guess.
    const per = (r.platforms ?? r.platformAnalytics ?? []) as Record<string, unknown>[];
    return {
      // ⚠ `_id` here is the ANALYTICS row's id, not the post's — matching on it
      // finds nothing. `latePostId` carries the id we stored as providerPostId.
      postId: String(r.latePostId ?? r.postId ?? r._id ?? ""),
      status: String(r.status ?? ""),
      publishedAt: typeof r.publishedAt === "string" ? r.publishedAt : null,
      perPlatform: (Array.isArray(per) ? per : []).map((p) => ({
        platform: String(p.platform ?? "").toLowerCase(),
        accountId: (p.accountId as string) ?? null,
        platformPostId: (p.platformPostId as string) ?? null,
        platformPostUrl: (p.platformPostUrl as string) ?? null,
        syncStatus: (p.syncStatus as string) ?? null,
        metrics: metricsOf(p.analytics),
      })),
    };
  });
}

/**
 * Every row of results for a profile since a day, up to `max`. Version 1 is read by numbered pages and a short one is the
 * last; version 2 follows its cursor, because a short page there is not the end. When a later page can't be read, the
 * rows before it come back with the error beside them.
 */
export async function listZernioAnalytics(opts: { profileId: string; fromDate: Date; max: number; workspaceId?: string | null } & AskOf): Promise<{ rows: ZernioAnalyticsRow[]; error: string | null }> {
  if (await onV2(opts)) return v2ListMetrics(opts);
  const out: ZernioAnalyticsRow[] = [];
  for (let page = 1; out.length < opts.max; page++) {
    try {
      const rows = await getZernioAnalytics({ profileId: opts.profileId, fromDate: opts.fromDate, limit: 100, page, workspaceId: opts.workspaceId });
      out.push(...rows);
      if (rows.length < 100) break;
    } catch (e) {
      if (page === 1) throw e;
      return { rows: out, error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { rows: out, error: null };
}

/** Zernio answers for at most this many accounts at once, on either version. */
const FOLLOWER_ACCOUNTS = 25;
/**
 * How many followers each account had, day by day, by Zernio's account id. Only the days somebody counted: an account
 * its network gives no count for is missing, never 0. At most a year. Throws when any of it couldn't be read.
 */
export async function listZernioFollowers(opts: { accountIds: string[]; fromDate: Date; toDate: Date; workspaceId?: string | null } & AskOf): Promise<Map<string, FollowerCount[]>> {
  if (await onV2(opts)) return v2ListFollowers(opts);
  const out = new Map<string, FollowerCount[]>();
  for (let i = 0; i < opts.accountIds.length; i += FOLLOWER_ACCOUNTS) {
    const ids = opts.accountIds.slice(i, i + FOLLOWER_ACCOUNTS);
    const qs = new URLSearchParams({ accountIds: ids.join(","), fromDate: ymd(opts.fromDate), toDate: ymd(opts.toDate), granularity: "daily" });
    const body = (await readJsonOrThrow(await zernioFetch(`/accounts/follower-stats?${qs}`, { workspaceId: opts.workspaceId }), "Fetching follower counts")) as { stats?: unknown } | null;
    const stats = body?.stats;
    if (!stats || typeof stats !== "object") throw new ZernioError("Fetching follower counts failed: the answer had none in it.", 502, body);
    for (const id of ids) {
      const rows = (stats as Record<string, unknown>)[id];
      const days = (Array.isArray(rows) ? rows : []).flatMap((r: { date?: unknown; followers?: unknown }) => countOf(r?.date, r?.followers) ?? []);
      if (days.length) out.set(id, days);
    }
  }
  return out;
}

/** Zernio's analytics window wants a calendar date, not an instant. */
function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ── Credential probe ─────────────────────────────────────────────────────────

/**
 * Verify an API key by calling Zernio with it, before it's stored.
 *
 * Same house pattern as Drive storage / GSC / GA4 — and the lesson from the
 * Unipile card, which saved unvalidated and so turned a typo into a mystery
 * failure somewhere else entirely.
 */
export async function probeZernioCredentials(
  apiKey: string,
): Promise<{ ok: boolean; message: string; accounts: ZernioAccountInfo[] }> {
  const key = apiKey.trim();
  if (!key) return { ok: false, accounts: [], message: "Paste the API key from your Zernio dashboard." };
  if (!looksLikeApiKey(key)) {
    return {
      ok: false,
      accounts: [],
      message: `That doesn't look like a Zernio key — they start with “sk_” followed by 64 hex characters (got ${key.length} characters).`,
    };
  }
  const baseUrl = v1Base();
  try {
    const accounts = await listZernioAccounts({ cfg: { baseUrl, apiKey: key } });
    return {
      ok: true,
      accounts,
      message: accounts.length
        ? `Connected. Zernio reports ${accounts.length} account${accounts.length === 1 ? "" : "s"}: ${accounts.map((a) => `${a.platform}${a.username ? ` (${a.username})` : ""}`).join(", ")}.`
        : "Connected — the key works. No social accounts on it yet; connect one below.",
    };
  } catch (e) {
    if (e instanceof ZernioError && (e.status === 401 || e.status === 403)) {
      return { ok: false, accounts: [], message: `Zernio rejected that key (HTTP ${e.status}). Re-copy it from your dashboard.` };
    }
    return { ok: false, accounts: [], message: e instanceof Error ? e.message : String(e) };
  }
}

// ── Webhooks ─────────────────────────────────────────────────────────────────

/**
 * Verify `X-Zernio-Signature`: lowercase hex HMAC-SHA256 of the RAW body.
 *
 * Must be given the raw text, not a re-serialised object — re-encoding JSON
 * changes bytes and the digest with it. Compared in constant time.
 */
export function verifyZernioSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const given = signature.trim().toLowerCase().replace(/^sha256=/, "");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
