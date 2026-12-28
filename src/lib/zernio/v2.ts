import { randomUUID } from "node:crypto";
import type { ZernioAccountInfo, ZernioAnalyticsRow, ZernioListedPost, ZernioMediaItem, ZernioPostResult, ZernioPostTargetSpec } from "@/lib/zernio";
import { getZernioConfig, NOT_CONFIGURED, TIMEOUT_MS, v2Base, ZernioError, type ZernioConfig } from "@/lib/zernio/config";
import { countOf, type FollowerCount } from "@/lib/zernio/counts";
import { accountOfV2, listedPostOfV2, metricsRowOfV2, platformOptionsFor, postOfV2 } from "@/lib/zernio/v2-shapes";

/**
 * The calls Publisher makes to Zernio's API version 2 (2026-12-26). Nothing outside lib/zernio and the send calls these:
 * the functions everyone uses (index.ts, inbox.ts) ask the stage's switch and come here when it is on.
 *
 * What is different from version 1, and matters:
 *   · an unknown field is refused (400), never stored and ignored;
 *   · a list is `{ data, pagination: { nextCursor, hasMore } }`, and a page can be short or empty while there is more;
 *   · an error is `{ error: { code, message } }`, and `code` is stable;
 *   · a write takes an `Idempotency-Key`, kept 24 hours: the same key and body get the first answer again.
 */

type Rec = Record<string, unknown>;
type Call = { method?: "GET" | "POST" | "PATCH" | "DELETE"; body?: Rec; key?: string; cfg?: ZernioConfig; workspaceId?: string | null };
export type V2Reply = { status: number; body: Rec; replayed: boolean };

export async function v2Call(path: string, what: string, call: Call = {}): Promise<V2Reply> {
  const cfg = call.cfg ?? (await getZernioConfig(call.workspaceId));
  if (!cfg) throw new ZernioError(NOT_CONFIGURED, 0);
  const headers = new Headers({ Authorization: `Bearer ${cfg.apiKey}`, Accept: "application/json" });
  if (call.body) headers.set("content-type", "application/json");
  if (call.key) headers.set("Idempotency-Key", call.key);
  const res = await fetch(`${v2Base()}${path}`, {
    method: call.method ?? "GET",
    headers,
    body: call.body ? JSON.stringify(call.body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* said below */ }
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Rec) : null;
  if (!res.ok) {
    const e = (obj?.error ?? null) as { message?: unknown } | null;
    const detail = (e && typeof e.message === "string" && e.message) || text.slice(0, 300) || res.statusText;
    throw new ZernioError(`${what} failed (HTTP ${res.status}): ${detail}`, res.status, body, res.headers.get("Idempotent-Replayed") === "true");
  }
  // A success that isn't an object proves nothing was read, or done.
  if (!obj && res.status !== 204) throw new ZernioError(`${what} failed: Zernio's answer wasn't readable.`, 502, text.slice(0, 300));
  return { status: res.status, body: obj ?? {}, replayed: res.headers.get("Idempotent-Replayed") === "true" };
}

/**
 * Every row of a list, up to `max`, following the cursor. ⚠ With `whole`, a list that goes on past the page limit
 * THROWS: the caller is about to conclude something from what is missing (an account that is gone, a post that never
 * went out), and part of a list can't say that. With `partial`, a later page that can't be read leaves the ones before
 * it, with the error beside them.
 */
async function v2List(path: string, what: string, query: Record<string, string | undefined>, opts: { max: number; pages?: number; whole?: boolean; partial?: boolean } & Pick<Call, "cfg" | "workspaceId">): Promise<{ rows: Rec[]; meta: Rec; error?: string }> {
  const rows: Rec[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  let meta: Rec = {};
  for (let page = 0; page < (opts.pages ?? 20); page++) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v) qs.set(k, v);
    qs.set("limit", String(Math.min(100, Math.max(1, opts.whole ? 100 : opts.max - rows.length))));
    if (cursor) qs.set("cursor", cursor);
    let body: Rec;
    try {
      body = (await v2Call(`${path}?${qs}`, what, { cfg: opts.cfg, workspaceId: opts.workspaceId })).body;
    } catch (e) {
      if (!opts.partial || page === 0) throw e;
      return { rows, meta, error: e instanceof Error ? e.message : String(e) };
    }
    if (!Array.isArray(body.data)) throw new ZernioError(`${what} failed: the list came back in a shape this app doesn't know (no \`data\`).`, 502, body);
    rows.push(...(body.data as Rec[]));
    if (page === 0) meta = (body.meta ?? {}) as Rec;
    const p = (body.pagination ?? {}) as { nextCursor?: unknown; hasMore?: unknown };
    const next = typeof p.nextCursor === "string" ? p.nextCursor : null;
    if (!opts.whole && rows.length >= opts.max) return { rows: rows.slice(0, opts.max), meta };
    if (p.hasMore !== true || !next) return { rows, meta };
    if (seen.has(next)) throw new ZernioError(`${what} failed: the list repeated itself.`, 502);
    seen.add(next);
    cursor = next;
  }
  if (opts.whole) throw new ZernioError(`${what} failed: the list is longer than this app reads.`, 502);
  return { rows, meta };
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const seg = encodeURIComponent;

// ── Profiles and accounts ────────────────────────────────────────────────────

export async function v2ListProfiles(workspaceId?: string | null): Promise<{ id: string; name: string }[]> {
  // Also the ones past the plan's limit: a workspace's profile that isn't listed would be made a second time.
  const { rows } = await v2List("/profiles", "Listing Zernio profiles", { includeOverLimit: "true" }, { max: 100, whole: true, workspaceId });
  return rows.map((r) => ({ id: String(r.id ?? ""), name: String(r.name ?? "") }));
}

/** A repeat can't make a second one: the name is this app's own for the workspace, and Zernio keeps names unique. */
export async function v2CreateProfile(name: string, description: string | undefined, workspaceId?: string | null): Promise<{ id: string; name: string }> {
  const { body } = await v2Call("/profiles", "Creating a Zernio profile", { method: "POST", body: { name, ...(description ? { description } : {}) }, key: randomUUID(), workspaceId });
  return { id: String(body.id ?? ""), name: String(body.name ?? name) };
}

export async function v2DeleteProfile(profileId: string, workspaceId: string | null): Promise<void> {
  await v2Call(`/profiles/${seg(profileId)}`, "Deleting the Zernio profile", { method: "DELETE", key: randomUUID(), workspaceId });
}

export async function v2ListAccounts(opts: { profileId?: string; cfg?: ZernioConfig; workspaceId?: string | null }): Promise<ZernioAccountInfo[]> {
  const { rows } = await v2List("/accounts", "Listing Zernio accounts", { profileId: opts.profileId }, { max: 100, pages: 50, whole: true, cfg: opts.cfg, workspaceId: opts.workspaceId });
  return rows.map(accountOfV2);
}

export async function v2ListBoards(accountId: string, workspaceId: string): Promise<{ id: unknown; name: unknown }[]> {
  const { rows } = await v2List(`/accounts/${seg(accountId)}/destinations`, "Reading the boards", {}, { max: 500, workspaceId });
  return rows.map((r) => ({ id: r.id, name: r.name }));
}

/** The networks whose login version 2 can finish on Zernio's own picker, when it reaches several Pages or boards. */
const NO_PICKER = new Set(["bluesky", "telegram"]);

export async function v2ConnectLink(opts: { platform: string; profileId: string; redirectUrl: string; workspaceId?: string | null }): Promise<string> {
  const platform = opts.platform.toLowerCase();
  const body: Rec = { platform, profileId: opts.profileId };
  if (platform !== "telegram") body.redirectUrl = opts.redirectUrl;
  // ⚠ Without this, a login that reaches several Pages comes back here unfinished, with a token to finish it with.
  if (!NO_PICKER.has(platform)) body.hostedSelection = true;
  const r = await v2Call("/connections", "Starting the connection", { method: "POST", body, workspaceId: opts.workspaceId });
  if (typeof r.body.authUrl === "string" && r.body.authUrl) return r.body.authUrl;
  throw new ZernioError(
    typeof r.body.accessCode === "string"
      ? "Telegram is connected by sending a code to Zernio's bot. Do it in your Zernio dashboard, then press Refresh here."
      : "Zernio didn't return a page to sign in on.",
    0, r.body,
  );
}

// ── The webhook (notice-setup.ts) ────────────────────────────────────────────

export type V2Webhook = { id: string; url: string; events: string[]; isActive: boolean; payloadVersion: number };

export async function v2ListWebhooks(cfg: ZernioConfig): Promise<V2Webhook[]> {
  const { rows } = await v2List("/webhooks", "Listing the webhooks", {}, { max: 100, whole: true, cfg });
  return rows.map((r) => ({
    id: String(r.id ?? ""), url: String(r.url ?? ""), events: Array.isArray(r.events) ? r.events.map(String) : [],
    isActive: r.isActive === true, payloadVersion: Number(r.payloadVersion ?? 1),
  }));
}

/** Its signing secret, or null when the key's owner may not read it. */
export async function v2WebhookSecret(cfg: ZernioConfig, id: string): Promise<string | null> {
  const { body } = await v2Call(`/webhooks/${seg(id)}/credentials`, "Reading the webhook's secret", { cfg });
  return typeof body.secret === "string" && body.secret ? body.secret : null;
}

export async function v2CreateWebhook(cfg: ZernioConfig, w: { name: string; url: string; secret: string; events: string[] }): Promise<string> {
  const { body } = await v2Call("/webhooks", "Creating the webhook", { method: "POST", body: { ...w, isActive: true }, key: randomUUID(), cfg });
  if (typeof body.id !== "string" || !body.id) throw new ZernioError("Creating the webhook failed: Zernio's answer named none.", 502, body);
  return body.id;
}

export async function v2UpdateWebhook(cfg: ZernioConfig, id: string, w: { events: string[]; isActive: boolean }): Promise<void> {
  await v2Call(`/webhooks/${seg(id)}`, "Changing the webhook", { method: "PATCH", body: w, cfg });
}

/** Zernio sends one test notice to the address and says whether it was taken. */
export async function v2TestWebhook(cfg: ZernioConfig, id: string): Promise<{ delivered: boolean; error: string | null }> {
  const { body } = await v2Call(`/webhooks/${seg(id)}/tests`, "Testing the webhook", { method: "POST", body: { event: "post.published" }, cfg });
  return { delivered: body.delivered === true, error: typeof body.errorMessage === "string" ? body.errorMessage : null };
}

// ── Results ──────────────────────────────────────────────────────────────────

export async function v2ListMetrics(opts: { profileId: string; fromDate: Date; max: number; workspaceId?: string | null }): Promise<{ rows: ZernioAnalyticsRow[]; error: string | null }> {
  const { rows, error } = await v2List("/metrics/posts", "Fetching analytics", { profileId: opts.profileId, fromDate: day(opts.fromDate), syncStatus: "synced" }, { max: opts.max, partial: true, workspaceId: opts.workspaceId });
  return { rows: rows.map(metricsRowOfV2), error: error ?? null };
}

/**
 * Follower counts by day. Read whole: a year cut short would be kept as if nobody had counted the rest. Five accounts at
 * a time, since a year of days is a row each and a page holds 100.
 */
export async function v2ListFollowers(opts: { accountIds: string[]; fromDate: Date; toDate: Date; workspaceId?: string | null }): Promise<Map<string, FollowerCount[]>> {
  const out = new Map<string, FollowerCount[]>();
  for (let i = 0; i < opts.accountIds.length; i += 5) {
    const ids = opts.accountIds.slice(i, i + 5);
    const query = { accountId: ids.join(","), metrics: "followers", granularity: "day", fromDate: day(opts.fromDate), toDate: day(opts.toDate) };
    const { rows } = await v2List("/metrics/accounts", "Fetching follower counts", query, { max: 100, pages: 60, whole: true, workspaceId: opts.workspaceId });
    for (const r of rows) {
      const count = countOf(r.date, ((r.metrics ?? {}) as Rec).followers);
      if (typeof r.accountId !== "string" || !ids.includes(r.accountId) || !count) continue;
      const days = out.get(r.accountId);
      if (days) days.push(count); else out.set(r.accountId, [count]);
    }
  }
  return out;
}

// ── Posts ────────────────────────────────────────────────────────────────────

export async function v2GetPost(postId: string, workspaceId?: string | null): Promise<ZernioPostResult> {
  return postOfV2((await v2Call(`/posts/${seg(postId)}`, "Reading the post", { workspaceId })).body);
}

const POST_FIELDS = "status,content,contentNotRetained,externalId,scheduledFor,createdAt,platforms";

export async function v2ListPosts(opts: { profileId: string; fromDate?: Date; toDate?: Date; max: number; workspaceId?: string | null }): Promise<ZernioListedPost[]> {
  const query = { profileId: opts.profileId, fromDate: opts.fromDate?.toISOString(), toDate: opts.toDate?.toISOString(), sort: "created-desc", fields: POST_FIELDS };
  return (await v2List("/posts", "Listing Zernio posts", query, { max: opts.max, workspaceId: opts.workspaceId })).rows.map(listedPostOfV2);
}

/**
 * Every post Zernio holds under this app's own post id, newest first — the exact answer to "did that send arrive?".
 * Throws when the whole list couldn't be read: "none" may only mean none.
 */
export async function v2PostsByExternalId(externalId: string, workspaceId?: string | null): Promise<ZernioListedPost[]> {
  const { rows } = await v2List("/posts", "Looking the post up", { externalId, includeHidden: "true", sort: "created-desc", fields: POST_FIELDS }, { max: 100, whole: true, workspaceId });
  // ⚠ Checked again here: a filter that went unread would hand back every post of the team as this one.
  return rows.filter((r) => r.externalId === externalId).map(listedPostOfV2);
}

/** Two hops, as in version 1: ask where the bytes go, then PUT them there. Kept 7 days. */
export async function v2UploadMedia(opts: { bytes: Uint8Array; filename: string; contentType: string; workspaceId?: string | null }): Promise<string> {
  const { body } = await v2Call("/media/uploads", "Requesting a media upload URL", {
    method: "POST", body: { filename: opts.filename, contentType: opts.contentType, size: opts.bytes.byteLength }, key: randomUUID(), workspaceId: opts.workspaceId,
  });
  const uploadUrl = String(body.uploadUrl ?? ""), url = String(body.url ?? "");
  if (!uploadUrl || !url) throw new ZernioError("Zernio's upload reply had no upload/public URL.", 0, body);
  // The storage host never gets the API key: this address is already signed.
  const put = await fetch(uploadUrl, {
    method: "PUT",
    body: new Blob([new Uint8Array(opts.bytes)], { type: opts.contentType }),
    headers: { "content-type": opts.contentType },
    signal: AbortSignal.timeout(120_000),
  });
  if (!put.ok) throw new ZernioError(`Uploading media failed (HTTP ${put.status}).`, put.status);
  return url;
}

export type V2Create = {
  content: string;
  platforms: ZernioPostTargetSpec[];
  mediaItems?: ZernioMediaItem[];
  /** This app's SocialPost id: how the send is found again. */
  externalId: string;
  key: string;
  workspaceId?: string | null;
};

/** The body of a "publish now", exactly as sent — the same send must always give the same bytes, or its key is refused. */
export function v2PostBody(opts: Pick<V2Create, "content" | "platforms" | "mediaItems" | "externalId">): Rec {
  return {
    content: opts.content,
    ...(opts.mediaItems?.length ? { mediaItems: opts.mediaItems } : {}),
    platforms: opts.platforms.map((p) => {
      const options = platformOptionsFor(p.platform, p.platformSpecificData);
      return {
        platform: p.platform,
        accountId: p.accountId,
        ...(p.content ? { customContent: p.content } : {}),
        ...(p.customMedia?.length ? { customMedia: p.customMedia } : {}),
        ...(options ? { platformOptions: options } : {}),
      };
    }),
    publishNow: true,
    externalId: opts.externalId,
  };
}

/**
 * Create a post that publishes now. Version 2 answers before anything is published: its legs are read again afterwards
 * (lib/social/send-v2.ts, the only caller).
 */
export async function v2CreatePost(opts: V2Create): Promise<ZernioPostResult> {
  const r = await v2Call("/posts", "Creating the post", { method: "POST", body: v2PostBody(opts), key: opts.key, workspaceId: opts.workspaceId });
  const post = postOfV2((r.body.post ?? r.body) as Rec, r.replayed);
  if (!post.postId) throw new ZernioError("Creating the post failed: Zernio's answer named no post.", 502, r.body);
  return post;
}

/** What a `duplicate_content` refusal names: the post that already holds this content, and the account it is on. */
export function duplicateOf(e: unknown): { postId: string; accountId: string | null } | null {
  if (!(e instanceof ZernioError) || e.status !== 409 || e.code !== "duplicate_content") return null;
  const d = (((e.body as Rec).error as Rec).details ?? {}) as Rec;
  return typeof d.existingPostId === "string" && d.existingPostId ? { postId: d.existingPostId, accountId: typeof d.accountId === "string" ? d.accountId : null } : null;
}

// ── Engage ───────────────────────────────────────────────────────────────────

/** One list of Engage: the newest `max` rows, with what the reply said beside them (accounts it couldn't read). */
export async function v2EngageList(path: string, query: Record<string, string | undefined>, max: number, workspaceId: string): Promise<{ rows: Rec[]; meta: Rec }> {
  return v2List(path, `Reading ${path.split("?")[0]}`, query, { max, pages: 5, workspaceId });
}

/**
 * A reply that reaches people. ⚠ Each press is its own send, so each gets its own key: the same words twice can be
 * meant. The key only protects this one request from going out twice.
 */
export async function v2EngageSend(path: string, body: Rec, workspaceId: string): Promise<void> {
  await v2Call(path, `Sending to ${path.split("/")[1]}`, { method: "POST", body, key: randomUUID(), workspaceId });
}

export async function v2DeleteComment(commentId: string, workspaceId: string): Promise<void> {
  await v2Call(`/comments/${seg(commentId)}`, "Deleting the comment", { method: "DELETE", workspaceId });
}
