import { tellPostSettled } from "@/lib/outgoing/send";
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { pausedWorkspaceIds } from "@/lib/governance";
import { storage } from "@/lib/storage";
import { readJson } from "@/lib/db/json";
import { tagLinksForNetwork } from "@/lib/social/utm";
import { MADE_WITH_AI_KEY, buildPlatformData, firstLinkIn, readMadeWithAi, readTargetOptions, splitLinks, supportsFirstComment, wantsAiLabel } from "@/lib/social/platform-options";
import { sourceOf } from "@/lib/social/post-list-view";
import { getSetting } from "@/lib/settings";
import { normaliseWatermark, watermarkerFor } from "@/lib/social/watermark";
import {
  createZernioPost,
  getZernioPost,
  uploadZernioMedia,
  zernioConfigured,
  type ZernioMediaItem,
  type ZernioPostResult,
  type ZernioPostTargetSpec,
} from "@/lib/zernio";
import { v2UploadMedia } from "@/lib/zernio/v2";
import { zernioV2 } from "@/lib/zernio/version";
import { sendOnV2 } from "@/lib/social/send-v2";
import { wordsOf } from "@/lib/social/picture-words-data";
import { apiFor, keyFor, readAttempt, type SendAttempt, type SentFile, type ZernioApi } from "@/lib/social/send-attempt";
import { MAY_HAVE_POSTED, isUnanswered, legFailure } from "@/lib/social/unknown-outcome";
import { routesFor, sentThrough } from "@/lib/social/account-shares";
import { threadFor } from "@/lib/social/thread";
import { usualBoards } from "@/lib/social/pinterest-boards";
import {
  LEGACY_IN_FLIGHT_PREFIX,
  LEGACY_SETTLED_REASONS,
  ZERNIO_FAILED,
  ZERNIO_POSTED,
  inFlightNote,
  isInFlight,
  legacyInFlightStatus,
  rollUpPostStatus,
  sendOutcome,
} from "@/lib/social/leg-outcome";
import { legProblem, videosAmong } from "@/lib/social/validate";
import { legFiles } from "@/lib/social/post-extras";

/** Every leg was refused before sending — not an error to record on them again. */
class NothingToSend extends Error {}

/**
 * Publish one composed post to all its pending targets, through Zernio.
 *
 * ── One API call, not one per network ───────────────────────────────────────
 * The Unipile version looped and posted per target. Zernio takes the whole
 * fan-out in a single `POST /posts` with a `platforms[]` array and reports
 * per-platform status back — fewer round trips, and a better match for how
 * SocialPostTarget already models things. Per-network text and media overrides
 * map onto `content` / `customMedia` inside each platform entry.
 *
 * ── Not posting twice ───────────────────────────────────────────────────────
 * Four independent guards, because a duplicate here reaches a real audience:
 *   1. the scheduler lock (src/lib/lock.ts) — one replica sweeps at a time;
 *   2. the atomic status claim in `publishDueSocialPosts` below;
 *   3. Zernio's request-level idempotency, via a STABLE `x-request-id` derived
 *      from the post id and the exact targets+text being sent — a retry inside
 *      its 5-minute window returns the original post rather than creating one;
 *   4. its content-hash check (24h, HTTP 409), which we treat as success.
 * The request id changes if the content or targets change, so a genuine
 * edit-then-resend is never mistaken for a retry.
 *
 * On version 2 of Zernio's API (the "sending" switch, 2026-12-26) guard 3 is
 * an Idempotency-Key kept for a day on each leg with the version it went out
 * on, and a fifth joins them: this app's post id goes with the post, so a send
 * that got no answer is looked up before it is ever repeated. The rules are in
 * send-attempt.ts, the send in send-v2.ts.
 */

/** Storage keys → media Zernio can attach, uploaded once and reused per network. */
type MediaUploader = (keys: string[]) => Promise<ZernioMediaItem[]>;

function mediaTypeFor(key: string, contentType?: string | null): ZernioMediaItem["type"] {
  if (contentType?.startsWith("video/")) return "video";
  if (contentType === "application/pdf") return "document";
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  if (["mp4", "mov", "avi", "webm"].includes(ext)) return "video";
  if (ext === "pdf") return "document";
  return "image";
}

/**
 * ⚠ Trust the BYTES, not the key. Drive-stored media keys are extensionless
 * (`gdrive:<fileId>`), so an extension map alone returns
 * application/octet-stream — which Zernio's presign started REJECTING against
 * a content-type allowlist on 2026-08-05, failing every scheduled send of an
 * auto-generated image (the 08-04 manual send predated the validation). Same
 * rule as the images layer: dimensions/types come from the bytes.
 */
function sniffContentType(bytes: Uint8Array): string | null {
  if (bytes.length < 12) return null;
  const b = bytes;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return "video/mp4"; // ISO-BMFF "ftyp"
  // WebM/Matroska (EBML) and AVI (RIFF….AVI ) have no ftyp box, so without
  // these two an extensionless Drive-stored video sniffed to nothing.
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x41 && b[9] === 0x56 && b[10] === 0x49) return "video/x-msvideo";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  return null;
}

/**
 * Zernio's presign takes a fixed allowlist of MIME types (documented at
 * docs.zernio.com/media/get-media-presigned-url). `application/octet-stream` is
 * NOT on it — sending one is the 400 that broke every scheduled send on
 * 2026-08-05. Everything this map and `sniffContentType` can produce IS on it.
 */
const PRESIGN_ALLOWED = new Set([
  "image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/mpeg", "video/quicktime", "video/avi", "video/x-msvideo",
  "video/webm", "video/x-m4v", "application/pdf",
]);

function contentTypeFor(key: string): string | null {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
    mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", avi: "video/x-msvideo",
    mpeg: "video/mpeg", m4v: "video/x-m4v", pdf: "application/pdf",
  };
  // ⚠ null, never "application/octet-stream". Drive keys are extensionless, so
  // an unsniffable video (webm and avi have no ftyp box) used to fall through
  // to octet-stream and be rejected by presign — a 400 at SEND time, hours
  // after anyone could act on it. Failing here names the file instead.
  return map[ext] ?? null;
}

/** File extension for a content type, so extensionless keys upload with an honest filename. */
const EXT_FOR: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "application/pdf": "pdf",
};

/**
 * Re-encode image pixels at publish time, dropping embedded metadata
 * (EXIF/XMP/C2PA content credentials). gpt-image-1 stamps C2PA provenance
 * into every PNG, and Facebook auto-labels any image carrying that signal as
 * "AI info" — reported from the field 2026-08-07 on every published MYS post.
 * Re-encoding is presentation, not deception: the stored ORIGINAL keeps its
 * credentials, our audit rows name the generating provider, and Google's
 * SynthID lives in the pixels so Gemini images may still be detected.
 * `rotate()` bakes EXIF orientation into the pixels before EXIF is dropped,
 * so phone photos don't come out sideways. Any failure uploads the original
 * bytes — a metadata nicety must never block a send.
 */
async function stripImageMetadata(bytes: Uint8Array, contentType: string): Promise<Uint8Array> {
  if (!/^image\/(png|jpe?g|webp)$/i.test(contentType)) return bytes;
  try {
    const sharp = (await import("sharp")).default;
    // No explicit format: sharp keeps the input format, so contentType stays true.
    const out = await sharp(Buffer.from(bytes)).rotate().toBuffer();
    return new Uint8Array(out);
  } catch (e) {
    console.warn("[social] metadata strip failed — uploading original bytes:", e instanceof Error ? e.message : e);
    return bytes;
  }
}

type Watermarker = ((bytes: Uint8Array, contentType: string) => Promise<Uint8Array>) | null;

/** `cache`, by storage key: an image shared by three networks uploads once, and a repeated send names the same files. */
function makeUploader(workspaceId: string, via: string, watermark: Watermarker, api: ZernioApi, cache: Map<string, SentFile>): MediaUploader {
  return async (keys) => {
    const words = await wordsOf(workspaceId, keys.filter((k) => !cache.has(k)));
    const out: ZernioMediaItem[] = [];
    for (const key of keys) {
      if (!cache.has(key)) {
        // ⚠ An image that can't be read stops the send (SOC-09). A Drive 401,
        // 429 or timeout used to come back as "no bytes", and the post went out
        // text-only with every leg marked posted. Throwing here fails the legs
        // BEFORE anything reaches a network, with the reason, and Retry works.
        const buf = await storage.get(key).catch(() => null);
        if (!buf) {
          throw new Error(`Couldn't read the image ${key.split("/").pop() ?? key} from storage (the storage service didn't answer or the file is gone), so nothing was sent. Retry in a few minutes, or remove the image.`);
        }
        const raw = new Uint8Array(buf);
        const contentType = sniffContentType(raw) ?? contentTypeFor(key);
        if (!contentType || !PRESIGN_ALLOWED.has(contentType)) {
          // Say it here, naming the file, rather than letting presign 400
          // with a message about a type nobody chose.
          throw new Error(
            `Can't upload ${key}: its file type ${contentType ? `(${contentType}) ` : ""}isn't one Zernio accepts. Attach a JPEG, PNG, WebP, GIF, MP4, MOV, WebM or PDF.`,
          );
        }
        let bytes = await stripImageMetadata(raw, contentType);
        // The logo goes on the UPLOADED copy only — the stored original
        // stays clean, so a re-send without a watermark just works.
        if (watermark) bytes = await watermark(bytes, contentType);
        let filename = key.split("/").pop() || "media";
        if (!filename.includes(".") && EXT_FOR[contentType]) filename += `.${EXT_FOR[contentType]}`;
        const type = mediaTypeFor(key, contentType);
        // With the file, so a repeated send names the words it named the first time.
        const altText = type === "image" ? words.get(key) : undefined;
        cache.set(key, {
          url: await (api === "v2" ? v2UploadMedia : uploadZernioMedia)({ bytes, filename, contentType, workspaceId: via }),
          type,
          ...(altText ? { altText } : {}),
        });
      }
      const item = cache.get(key);
      if (item) out.push(item);
    }
    return out;
  };
}

/** Did this leg go out as a thread? Read from what is stored, for a failure recorded after the send. */
export function threadLeg(t: { provider: string; text: string | null; options: string | null }, postText: string): boolean {
  return threadFor(t.provider, t.text ?? postText, readTargetOptions(t.options).thread) !== null;
}

/**
 * Send one post to its networks. `claimed` is true only for the scheduler,
 * which has already moved the row scheduled → publishing. Every other caller
 * (Post now, Retry, the assistant) gets the same atomic claim here, so two of
 * them — or one of them and the sweep — can no longer send the same post
 * twice. Returns quietly when someone else holds the claim or it's already out.
 * `decided`: an admin pressed send on this post now, which is the approval the
 * brand check would otherwise ask for (lib/social/brand-hold.ts).
 */
export async function publishSocialPost(postId: string, opts: { claimed?: boolean; only?: string[]; decided?: boolean } = {}): Promise<void> {
  const post = await db.socialPost.findUnique({
    where: { id: postId },
    include: { targets: true, campaign: { select: { utmCampaign: true } } },
  });
  if (!post) return;

  // No accounts: there is nowhere to send it. Before, a post with no targets
  // (RSS drafts, for one) was scheduled, claimed, and left in "publishing"
  // for good. Put it back in drafts where someone can pick accounts.
  if (post.targets.length === 0) {
    if (post.status !== "draft") {
      await db.socialPost.update({ where: { id: post.id }, data: { status: "draft", scheduledAt: null } });
    }
    return;
  }

  // ⚠ Unapproved content must never reach a network, whoever calls this and
  // however the post got here. The sweep's claim already excludes these; this
  // guard covers the direct paths (Post now, retry) and anything future. The
  // post drops back to draft — leaving it "scheduled" would make the sweep
  // retry a post it can never send.
  if (post.approval === "pending" || post.approval === "changes") {
    if (post.status !== "draft") {
      await db.socialPost.update({ where: { id: post.id }, data: { status: "draft" } });
    }
    return;
  }

  const pending = post.targets.filter((t) => t.status !== "posted");
  if (pending.length === 0) {
    // Nothing left to send. Returning bare would strand a post the scheduler
    // had already claimed (scheduled → publishing) in "publishing" for good, so
    // settle it here instead. Only when there ARE targets and they're all out —
    // a post with none was never sent anywhere and mustn't be called posted.
    if (post.targets.length > 0 && post.status !== "posted") {
      await db.socialPost.update({
        where: { id: post.id },
        data: { status: "posted", publishedAt: post.publishedAt ?? new Date() },
      });
    }
    return;
  }
  // ⚠ A leg Zernio is still sending is never sent again, whoever asks: its
  // outcome arrives by webhook or the reconcile pass, and a second request
  // for it is a second post on someone's real feed.
  const sendable = pending.filter((t) => !isInFlight(t));
  // Only the legs asked for, when a caller names them: a retry after a
  // reconnect sends what was waiting on that account, not every other failure
  // on the post (E-SOC-07). The roll-up below still reads every leg.
  const sending = opts.only ? sendable.filter((t) => opts.only!.includes(t.id)) : sendable;
  if (sending.length === 0) return;

  // The brand check (2026-12-26): a post that breaks a rule the company wrote
  // waits on Approvals instead of going out. Already read by now, as a rule;
  // this is for one scheduled for this very minute, or sent by an editor.
  if (!opts.decided) {
    const { holdIfItBreaks } = await import("@/lib/social/brand-hold");
    if (await holdIfItBreaks(post.id, opts.claimed === true)) return;
  }

  if (!opts.claimed) {
    // The claim for direct sends (the sweep claims before calling). Only one
    // caller moves an unsent post into "publishing"; anyone else stops here.
    const claim = await db.socialPost.updateMany({
      where: { id: post.id, status: { in: ["draft", "scheduled", "failed", "partial"] } },
      data: { status: "publishing" },
    });
    if (claim.count !== 1) return;
  }

  // An account another workspace lends goes out through that workspace's Zernio connection, so the legs are sent in one
  // request per connection (lib/social/account-shares.ts). Where a leg goes is looked up now: a share may have ended.
  const routeOf = await routesFor(post.workspaceId, sending.map((t) => t.accountId));
  const groups = new Map<string, Target[]>();
  for (const t of sending) {
    const { via, stop } = routeOf(t.accountId);
    if (stop) await db.socialPostTarget.update({ where: { id: t.id }, data: { status: "failed", error: (isUnanswered(t) ? `${stop} The send before this one ${MAY_HAVE_POSTED}.` : stop).slice(0, 500) } });
    else groups.set(via, [...(groups.get(via) ?? []), t]);
  }
  for (const [via, legs] of groups) await sendLegs(post, legs, via, opts.claimed === true);

  // Roll up the post status from its targets. A target left PENDING is still in
  // flight, not a failure: while one is, the post stays "publishing" — whether
  // or not other legs are already out — so the webhook or the reconcile pass
  // settles it, rather than it being called partly failed on no evidence.
  const fresh = await db.socialPostTarget.findMany({ where: { postId: post.id } });
  const posted = fresh.filter((t) => t.status === "posted").length;
  const status = rollUpPostStatus(fresh);
  await db.socialPost.update({
    where: { id: post.id },
    data: { status, publishedAt: posted > 0 ? new Date() : null },
  });
  // Say so now, not when someone next opens Sent (E-SOC-22).
  if (status === "failed" || status === "partial") {
    const { alertSendFailure } = await import("@/lib/social/send-alerts");
    await alertSendFailure(post.id);
  }
  await tellPostSettled(post.id);
}

type PostToSend = Prisma.SocialPostGetPayload<{ include: { targets: true; campaign: { select: { utmCampaign: true } } } }>;
type Target = PostToSend["targets"][number];

/**
 * Send some of a post's legs in one request, through `via`'s Zernio connection: the post's own workspace, or the one
 * that lends these accounts. What is written and how (text, links, labels, marks) stays the post's own workspace's.
 * Never throws: each leg keeps what came of it.
 */
async function sendLegs(post: PostToSend, legs: Target[], via: string, claimed: boolean): Promise<void> {
  let sending = legs;
  const sentVia = via === post.workspaceId ? null : via;
  // Legs refused before sending, with the reason each would have failed for.
  const refused = new Map<string, string>();
  try {
    if (!(await zernioConfigured(via))) throw new Error("Zernio is not configured");

    // A leg whose last send got no answer: asked about first where Zernio can say, and sent again on the version it went
    // out on. Everything else goes where the switch points.
    const { settleBeforeResend } = await import("@/lib/social/unanswered");
    const before = await settleBeforeResend(post, sending);
    sending = before.send;
    if (sending.length === 0) throw new NothingToSend();
    const legsNow = () => sending.filter((t) => !refused.has(t.id)).map((t) => ({ unanswered: before.unanswered.has(t.id), attempt: readAttempt(t.sendAttempt) }));
    const api = apiFor(legsNow(), await zernioV2("sending", via));
    const remember = async (key: string, fp: string, at: string, files?: Record<string, SentFile>) => {
      for (const t of sending) {
        if (refused.has(t.id)) continue;
        // In flight from here: one that dies on the way is "interrupted", never the failure it had before, and the id of
        // an earlier, dead try doesn't stand for this one.
        const attempt: SendAttempt = { api, key, fp, at, account: t.accountId, ...(files && Object.keys(files).length ? { files } : {}) };
        await db.socialPostTarget.update({ where: { id: t.id }, data: { sendAttempt: JSON.stringify(attempt), sentVia, status: "pending", providerPostId: null, error: null } });
      }
    };

    const watermark = normaliseWatermark(post.watermark);
    const files = new Map<string, SentFile>();
    const upload = makeUploader(post.workspaceId, via, await watermarkerFor(post.workspaceId, watermark), api, files);
    const baseKeys = readJson<string[]>(post.mediaKeys, []);
    // Which keys are videos, and how long — Drive keys have no extension (E-SOC-08).
    const videos = await videosAmong(post.workspaceId, [...baseKeys, ...sending.flatMap((t) => (t.mediaKeys ? readJson<string[]>(t.mediaKeys, []) : []))]);

    // One platform entry per pending target, tagging links PER NETWORK so GA4
    // can tell the sources apart. Tagging happens here, at send, so the stored
    // text stays the author's and re-editing can't accumulate params.
    // Built in two goes: what is sent first, the files after, since a repeated version 2 send reuses the ones it named.
    const specs: ZernioPostTargetSpec[] = [];
    const drafts: (() => Promise<ZernioPostTargetSpec>)[] = [];
    // A leg with a poll sends no file, and Zernio gives the post's files to every leg that names none of its own. So then
    // the post carries none, and each other leg names what it sends.
    const filesPerLeg = baseKeys.length > 0 && sending.some((t) => readTargetOptions(t.options).poll);
    // What the request id is made of: the same legs with STORAGE KEYS where
    // the specs carry upload URLs. Every attempt uploads afresh and gets new
    // URLs, so an id over the specs changed on every retry and Zernio's
    // duplicate guard never matched one (audit SOC-12).
    const fingerprint: unknown[] = [];
    // Made with AI (roadmap step 3c): the workspace's dial and who wrote the post — for a repost, who wrote the
    // original. The label goes on each network that takes one, as platform-options.ts builds it.
    const aiMode = readMadeWithAi(await getSetting(MADE_WITH_AI_KEY, post.workspaceId).catch(() => ""));
    const original = post.recycledFromId && aiMode === "engine"
      ? await db.socialPost.findUnique({ where: { id: post.recycledFromId }, select: { source: true, recycledFromId: true, createdById: true } }).catch(() => null)
      : null;
    const aiLabel = wantsAiLabel(aiMode, sourceOf(original ?? post));
    // Roadmap step 4: the board a pin goes to when the post names none.
    const boards = sending.some((t) => t.provider.toLowerCase() === "pinterest") ? { ...(sentVia ? await usualBoards(via) : {}), ...(await usualBoards(post.workspaceId)) } : {};
    for (const t of sending) {
      let text = await tagLinksForNetwork(
        t.text ?? post.text, post.workspaceId, t.provider, post.campaign?.utmCampaign,
      );
      const ownKeys = t.mediaKeys ? readJson<string[]>(t.mediaKeys, []) : null;
      // First comment: the target's own, else the post's — tagged per network
      // like the caption. "Move link to first comment" runs AFTER tagging, so
      // a moved link keeps its UTM, and only where a first comment exists
      // (never a Story, never X or TikTok); elsewhere the link stays put.
      const ownComment = (t.firstComment ?? post.firstComment ?? "").trim();
      let firstComment = ownComment
        ? await tagLinksForNetwork(ownComment, post.workspaceId, t.provider, post.campaign?.utmCampaign)
        : null;
      if (post.linkToFirstComment && supportsFirstComment(t.provider, t.subFormat)) {
        const { caption, links } = splitLinks(text);
        if (links.length && caption) {
          text = caption;
          firstComment = [links.join("\n"), firstComment].filter(Boolean).join("\n\n");
        }
      }
      // A leg its network is certain to reject (no video for YouTube, no image
      // for Instagram, no TikTok audience, past the length limit with links
      // tagged) fails here with the reason; the other legs still go (SOC-13/14).
      const problem = legProblem(t, { ...post, videos }, text);
      if (problem) {
        refused.set(t.id, problem);
        continue;
      }
      const options = readTargetOptions(t.options);
      const effectiveKeys = legFiles(options, ownKeys?.length ? ownKeys : baseKeys);
      const namesFiles = effectiveKeys.length > 0 && (Boolean(ownKeys?.length) || Boolean(options.document) || filesPerLeg);
      const isVideo = effectiveKeys.length > 0 && effectiveKeys.every((k) => k in videos || (contentTypeFor(k) ?? "").startsWith("video/"));
      // Story/Reel, first comment, TikTok settings — one documented builder.
      // Null when the network's defaults are wanted (a plain feed post).
      const isPin = t.provider.toLowerCase() === "pinterest";
      const thread = threadFor(t.provider, text, options.thread);
      const built = buildPlatformData({
        provider: t.provider,
        subFormat: t.subFormat,
        firstComment,
        options,
        text,
        // A caption's link isn't tappable on a pin: the pin itself leads somewhere, the text's first link unless a person said.
        pinLink: !isPin ? null : options.pinterest?.link
          ? await tagLinksForNetwork(options.pinterest.link, post.workspaceId, t.provider, post.campaign?.utmCampaign)
          : firstLinkIn(text),
        usualBoard: boards[t.accountId] ?? null,
        isVideo,
        hasMedia: effectiveKeys.length > 0,
        aiLabel,
      });
      // A thread carries every post of it, and the pictures on the first (roadmap step 4): Zernio publishes the items and
      // neither the text nor the media beside them.
      drafts.push(async () => {
        const platformSpecificData = thread
          ? {
              ...built,
              threadItems: await Promise.all(thread.map(async (content, i) => ({
                content,
                ...(i === 0 && effectiveKeys.length ? { mediaItems: await upload(effectiveKeys) } : {}),
              }))),
            }
          : built;
        return {
          platform: t.provider.toLowerCase(),
          accountId: t.accountId,
          // Only send an override when it differs; otherwise let the base apply.
          ...(text !== post.text ? { content: text } : {}),
          ...(namesFiles ? { customMedia: await upload(effectiveKeys) } : {}),
          ...(platformSpecificData ? { platformSpecificData } : {}),
        };
      });
      fingerprint.push([t.provider.toLowerCase(), t.accountId, text, ownKeys ?? null, built ?? null, ...(thread ? [thread] : []), ...(options.document ? [options.document.key] : [])]);
    }

    for (const [id, reason] of refused) {
      await db.socialPostTarget.update({ where: { id }, data: { status: "failed", error: reason.slice(0, 500) } });
    }
    // Nothing left that could succeed: don't call Zernio at all — not even to
    // upload the images, which is why that waits until now.
    if (drafts.length === 0) throw new NothingToSend();

    const requestId = createHash("sha256")
      .update(JSON.stringify({ id: post.id, text: post.text, media: baseKeys, legs: fingerprint }))
      .digest("hex")
      .slice(0, 40);
    const fp = `${requestId}:${watermark ?? ""}`;
    const v2Key = api === "v2" ? keyFor(legsNow(), fp, new Date(), randomUUID) : null;
    for (const [k, f] of Object.entries(v2Key?.files ?? {})) files.set(k, f);
    for (const draft of drafts) specs.push(await draft());
    const baseMedia = baseKeys.length && !filesPerLeg ? await upload(baseKeys) : [];

    // The Zernio profile of the workspace whose accounts these are scopes them — without it Zernio
    // resolves the key's default profile and refuses other profiles' accounts.
    const ws = await db.workspace.findUnique({
      where: { id: via },
      select: { zernioProfileId: true },
    });

    // From here the request may reach Zernio. A timeout or abort after this
    // point is NOT a failure we know of: the post may be live (CF, 23 Oct —
    // three legs "aborted due to timeout" and offered for Retry).
    let result: Awaited<ReturnType<typeof createZernioPost>> & { missing?: string };
    if (v2Key) {
      result = await sendOnV2({
        content: post.text,
        platforms: specs,
        mediaItems: baseMedia,
        externalId: post.id,
        workspaceId: via,
        key: v2Key.key,
        at: v2Key.at,
        // The minute pass has other posts to send; a person at the page waits a little longer for a real answer.
        waitMs: claimed ? V2_WAIT_MS.sweep : V2_WAIT_MS.person,
        remember: (key, at) => remember(key, fp, at, Object.fromEntries(files)),
      });
    } else try {
      await remember(requestId, fp, new Date().toISOString());
      result = await createZernioPost({
        content: post.text,
        platforms: specs,
        mediaItems: baseMedia,
        publishNow: true,
        requestId,
        profileId: ws?.zernioProfileId ?? undefined,
        workspaceId: via,
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      if (name === "TimeoutError" || name === "AbortError") {
        throw new Error(`No answer from Zernio in time — this ${MAY_HAVE_POSTED}. Check the network before retrying.`);
      }
      throw e;
    }

    // Match Zernio's per-platform report back onto our targets. Fall back to
    // platform alone when accountId is absent from the reply.
    const byAccount = new Map(result.perPlatform.filter((p) => p.accountId).map((p) => [p.accountId!, p]));
    const byPlatform = new Map(result.perPlatform.map((p) => [p.platform, p]));

    for (const t of sending) {
      if (refused.has(t.id)) continue;
      const leg = byAccount.get(t.accountId) ?? byPlatform.get(t.provider.toLowerCase());
      // A 409 (content-hash duplicate) carries no per-platform detail, but it
      // means the content IS out — recording it as failed would be a lie.
      // ⚠ A 200 replay of an earlier request DOES carry the legs, and each
      // keeps its own outcome: marking every leg of a replay posted turned a
      // leg that had failed into "posted" (audit SOC-12).
      const outcome = leg ? sendOutcome(leg) : null;
      const posted = leg ? outcome === "posted" : result.deduped;
      // ⚠ A MISSING leg is not a success. Zernio accepting the request says
      // nothing about a platform it then didn't report on, and marking that
      // "posted" with a postedAt invents an outcome we were never told — the
      // one thing this codebase doesn't do. Leave it pending, keep the post id
      // so `post.published` can still reconcile it, and say why.
      const unreported = !result.deduped && !leg;
      if (!leg && result.missing) {
        await db.socialPostTarget.update({ where: { id: t.id }, data: { status: "failed", error: result.missing } });
        continue;
      }
      // ⚠ Nor is a leg Zernio is STILL SENDING a failure ("processing" —
      // Instagram, while it takes in the picture). It was recorded as one, and
      // without the post id, so nothing could correct it and Retry would have
      // posted it twice (LSI, 19 Nov 2026). Pending, with the id, like the
      // unreported leg: the webhook or the reconcile pass settles both, and
      // the roll-up keeps the post "publishing" until then.
      await db.socialPostTarget.update({
        where: { id: t.id },
        data: posted
          ? {
              status: "posted",
              providerPostId: result.postId,
              platformPostUrl: leg?.url ?? null,
              postedAt: (api === "v2" ? leg?.publishedAt : null) ?? new Date(),
              error: null,
            }
          : unreported
            ? {
                status: "pending",
                providerPostId: result.postId || null,
                error: "Zernio accepted the post but reported nothing for this account — status unknown.",
              }
            : outcome === "in_flight"
              ? { status: "pending", providerPostId: result.postId || null, error: inFlightNote(leg!.status) }
              : {
                  status: "failed",
                  error: legFailure(leg?.error ?? `Zernio reported status “${leg?.status}”`, threadLeg(t, post.text)),
                  // Zernio has it and has said so: it is not a send that got no answer (lib/social/unanswered.ts).
                  ...(threadLeg(t, post.text) ? { providerPostId: result.postId || null } : {}),
                },
      });
    }
  } catch (e) {
    // The whole call failed, so every leg we tried to send failed with it. The
    // refused ones already carry their own reason.
    if (!(e instanceof NothingToSend)) {
      await db.socialPostTarget.updateMany({
        where: { id: { in: sending.filter((t) => !refused.has(t.id)).map((t) => t.id) } },
        data: { status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 500) },
      });
    }
  }
}

/**
 * Scheduler entry point: publish every scheduled post that's now due. Claims
 * each row (scheduled → publishing) in a guarded update before publishing so a
 * second sweep can't grab the same post.
 */
export async function publishDueSocialPosts(): Promise<number> {
  // ⚠ The global pause is the emergency brake; scheduled sends used to ignore
  // it entirely. A paused social queue (E-SOC-06) holds sends the same way.
  // (notIn is safe here: workspaceId is never NULL.)
  const { socialQueuePausedIds } = await import("@/lib/social/queue-pause");
  const paused = [...(await pausedWorkspaceIds()), ...(await socialQueuePausedIds())];
  const due = await db.socialPost.findMany({
    // ⚠ The approval filter is spelled as an OR over the two sendable values,
    // NOT `notIn: ["pending","changes"]` — SQL's NOT IN excludes NULL rows,
    // which would silently stop every normal (approval = null) post from ever
    // publishing. `approval` only ever holds null|pending|approved|changes.
    where: {
      workspaceId: { notIn: paused },
      status: "scheduled",
      scheduledAt: { lte: new Date() },
      OR: [{ approval: null }, { approval: "approved" }],
    },
    select: { id: true, mediaKeys: true, scheduledAt: true, targets: { select: { provider: true, status: true, mediaKeys: true } } },
    take: 50,
  });
  // A post the app wrote for Instagram or Pinterest waits for its picture (lib/social/picture-networks.ts): while its
  // auto-image job is still queued or running, and at most PICTURE_HOLD_MS past its time, it stays scheduled.
  const { awaitingPicture } = await import("@/lib/social/picture-networks");
  const now = new Date();
  const imageJobs = await db.job.findMany({
    where: { name: "social.autoimage", state: { in: ["queued", "running"] }, refId: { in: due.map((p) => p.id) } },
    select: { refId: true },
  });
  const picturing = new Set(imageJobs.map((j) => j.refId));
  let published = 0;
  for (const post of due) {
    if (awaitingPicture(post, picturing.has(post.id), now)) continue;
    const { id } = post;
    // Atomic claim: only proceed if it's still scheduled.
    const claim = await db.socialPost.updateMany({
      where: { id, status: "scheduled" },
      data: { status: "publishing" },
    });
    if (claim.count === 0) continue; // another sweep took it
    try {
      await publishSocialPost(id, { claimed: true });
      published++;
    } catch {
      await db.socialPost.updateMany({ where: { id, status: "publishing" }, data: { status: "failed" } });
    }
  }
  return published;
}

/** How long a version 2 send is read back before its legs are left as "still being sent". */
const V2_WAIT_MS = { person: 20_000, sweep: 6_000 };

/** A post sent on version 2 is read back there, wherever the reading switch points. */
const sentOn = (legs: { sendAttempt: string | null }[]) => (legs.some((t) => readAttempt(t.sendAttempt)?.api === "v2") ? "v2" as const : undefined);

const STUCK_AFTER_MS = 15 * 60_000;
/** A version 2 send is answered before it is published, so its open legs are looked at from the next minute on. */
const V2_LOOK_AFTER_MS = 45_000;
const GIVE_UP_AFTER_MS = 24 * 3_600_000;

/**
 * Settle posts stuck in "publishing" (audit SOC-11). A container killed
 * mid-send, or a leg Zernio accepted and never reported on, left "Publishing
 * now" for good — and the only way out was a re-send.
 *
 * Nothing here sends. After 15 quiet minutes:
 *   · a leg Zernio knows about (it has our providerPostId) takes the status
 *     Zernio reports for it now — published or failed; still in flight, it
 *     waits (and after a day it's settled as unknown, said in those words);
 *   · a leg with no Zernio id was interrupted before we heard back, so it may
 *     or may not be live — failed, with the warning Retry shows.
 * Then the post rolls up from its legs, as after a send.
 */
export async function reconcileStuckSocialPosts(): Promise<number> {
  // Rows from before 2026-11-23 first, so this pass (or the next) settles them.
  await adoptLegacyInFlightLegs().catch((e) => {
    console.error("[social] adopting legacy in-flight legs failed:", e instanceof Error ? e.message : e);
  });
  const now = Date.now();
  const stuck = await db.socialPost.findMany({
    where: {
      status: "publishing",
      OR: [
        { updatedAt: { lt: new Date(now - STUCK_AFTER_MS) } },
        { updatedAt: { lt: new Date(now - V2_LOOK_AFTER_MS) }, targets: { some: { status: "pending", providerPostId: { not: null }, sendAttempt: { contains: '"api":"v2"' } } } },
      ],
    },
    include: { targets: true },
    orderBy: { updatedAt: "asc" },
    take: 20,
  });
  let settled = 0;
  for (const post of stuck) {
    const open = post.targets.filter((t) => t.status === "pending");
    const stale = now - post.updatedAt.getTime() > GIVE_UP_AFTER_MS;
    const quiet = now - post.updatedAt.getTime() > STUCK_AFTER_MS;
    const byZernioPost = new Map<string, typeof open>();
    for (const t of open) {
      if (!t.providerPostId) {
        // Another send of this post may be on its way right now: only a quiet one was interrupted.
        if (!quiet) continue;
        await db.socialPostTarget.updateMany({
          where: { id: t.id, status: "pending" },
          data: { status: "failed", error: `The send was interrupted before Zernio answered — this ${MAY_HAVE_POSTED}. Check the network before retrying.` },
        });
        continue;
      }
      byZernioPost.set(t.providerPostId, [...(byZernioPost.get(t.providerPostId) ?? []), t]);
    }
    for (const [zernioPostId, legs] of byZernioPost) {
      const remote = await getZernioPost(zernioPostId, sentThrough(legs[0], post.workspaceId), sentOn(legs)).catch(() => null);
      const byAccount = new Map((remote?.perPlatform ?? []).filter((p) => p.accountId).map((p) => [p.accountId!, p]));
      const byPlatform = new Map((remote?.perPlatform ?? []).map((p) => [p.platform, p]));
      for (const t of legs) {
        const leg = byAccount.get(t.accountId) ?? byPlatform.get(t.provider.toLowerCase());
        if (leg && ZERNIO_POSTED.has(leg.status)) {
          await db.socialPostTarget.updateMany({
            where: { id: t.id, status: "pending" },
            data: { status: "posted", postedAt: leg.publishedAt ?? new Date(), error: null, ...(leg.url ? { platformPostUrl: leg.url } : {}) },
          });
        } else if (leg && ZERNIO_FAILED.has(leg.status)) {
          await db.socialPostTarget.updateMany({
            where: { id: t.id, status: "pending" },
            data: { status: "failed", error: legFailure(leg.error ?? `Zernio reports this ${leg.status}.`, threadLeg(t, post.text)) },
          });
        } else if (stale) {
          await db.socialPostTarget.updateMany({
            where: { id: t.id, status: "pending" },
            data: { status: "failed", error: `Zernio hasn't reported on this account in a day — status unknown; this ${MAY_HAVE_POSTED}. Check the network before retrying.` },
          });
        }
      }
    }
    // Roll up from the legs, exactly as a send does. A leg still in flight
    // keeps the post "publishing" for the next pass.
    const fresh = await db.socialPostTarget.findMany({ where: { postId: post.id }, select: { status: true } });
    if (fresh.length === 0) continue;
    const posted = fresh.filter((t) => t.status === "posted").length;
    const status = rollUpPostStatus(fresh);
    if (status === "publishing") continue;
    const moved = await db.socialPost.updateMany({
      where: { id: post.id, status: "publishing" },
      data: { status, publishedAt: posted > 0 ? post.publishedAt ?? new Date() : null },
    });
    settled += moved.count;
    if (moved.count && (status === "failed" || status === "partial")) {
      const { alertSendFailure } = await import("@/lib/social/send-alerts");
      await alertSendFailure(post.id);
    }
    if (moved.count) await tellPostSettled(post.id);
  }
  return settled;
}

/**
 * Repair for rows written before 2026-11-23 (the fix is `leg-outcome.ts`).
 * Nothing here sends, and nothing here decides an outcome: it only puts a
 * leg back where the pass above can read Zernio's own record for it.
 *
 *   · A leg Zernio was still sending was recorded as FAILED, with the reason
 *     "Zernio reported status “processing”" and without the Zernio post's id.
 *     It takes the id its sibling legs got from the same request and goes back
 *     to pending. With no sibling to take one from (or two different ones), the
 *     outcome can't be read back, so its reason becomes the may-have-posted
 *     warning Retry shows — never a blind re-send.
 *   · A leg Zernio never reported on sat pending inside a post rolled up as
 *     "partial", where no pass looked at it again and Retry would re-send it.
 *
 * Either way the post goes to "publishing": the state that pass reads, and
 * one Retry can't claim. Returns how many legs were put back.
 */
async function adoptLegacyInFlightLegs(): Promise<number> {
  const rows = await db.socialPostTarget.findMany({
    where: {
      status: "failed",
      providerPostId: null,
      error: { startsWith: LEGACY_IN_FLIGHT_PREFIX, notIn: LEGACY_SETTLED_REASONS },
    },
    select: { id: true, postId: true, error: true },
    take: 50,
  });
  let adopted = 0;
  for (const t of rows) {
    const was = legacyInFlightStatus(t.error);
    if (!was) continue;
    const siblings = await db.socialPostTarget.findMany({
      where: { postId: t.postId, providerPostId: { not: null } },
      select: { providerPostId: true },
    });
    const ids = [...new Set(siblings.map((s) => s.providerPostId!))];
    if (ids.length !== 1) {
      await db.socialPostTarget.updateMany({
        where: { id: t.id, status: "failed", providerPostId: null },
        data: { error: `Zernio was still sending this (“${was}”) when it answered, and what became of it was never recorded — this ${MAY_HAVE_POSTED}. Check the network before retrying.` },
      });
      continue;
    }
    const moved = await db.socialPostTarget.updateMany({
      where: { id: t.id, status: "failed", providerPostId: null },
      data: { status: "pending", providerPostId: ids[0], error: inFlightNote(was) },
    });
    adopted += moved.count;
  }
  // Every post holding a leg in flight is "publishing" — the ones just put
  // back, and the older "partial" ones with a leg Zernio never reported on.
  await db.socialPost.updateMany({
    where: {
      status: { in: ["partial", "failed"] },
      targets: { some: { status: "pending", providerPostId: { not: null } } },
    },
    data: { status: "publishing" },
  });
  return adopted;
}

/**
 * Settle every leg of one Zernio post from Zernio's own record (GET only —
 * nothing is sent). For webhook events that don't say which leg they mean,
 * like `post.partial` (audit SOC-15): reading the post beats guessing from
 * the event's name. A leg already posted is never moved back; a leg Zernio
 * still reports in flight is left alone. Returns how many legs changed.
 * `record`: the post as a version 2 notice carried it, which saves the read.
 */
export async function settleLegsFromZernio(zernioPostId: string, workspaceId: string, record?: ZernioPostResult): Promise<number> {
  const legs = await db.socialPostTarget.findMany({
    where: { providerPostId: zernioPostId, status: { not: "posted" }, post: { workspaceId } },
    select: { id: true, accountId: true, provider: true, text: true, options: true, sendAttempt: true, sentVia: true, post: { select: { text: true } } },
  });
  if (!legs.length) return 0;
  const remote = record ?? (await getZernioPost(zernioPostId, sentThrough(legs[0], workspaceId), sentOn(legs)).catch(() => null));
  if (!remote) return 0;
  const byAccount = new Map(remote.perPlatform.filter((p) => p.accountId).map((p) => [p.accountId!, p]));
  const byPlatform = new Map(remote.perPlatform.map((p) => [p.platform, p]));
  let changed = 0;
  for (const t of legs) {
    const leg = byAccount.get(t.accountId) ?? byPlatform.get(t.provider.toLowerCase());
    if (leg && ZERNIO_POSTED.has(leg.status)) {
      changed += (await db.socialPostTarget.updateMany({
        where: { id: t.id, status: { not: "posted" } },
        data: { status: "posted", postedAt: leg.publishedAt ?? new Date(), error: null, ...(leg.url ? { platformPostUrl: leg.url } : {}) },
      })).count;
    } else if (leg && ZERNIO_FAILED.has(leg.status)) {
      changed += (await db.socialPostTarget.updateMany({
        where: { id: t.id, status: { not: "posted" } },
        data: { status: "failed", error: legFailure(leg.error ?? `Zernio reports this ${leg.status}.`, threadLeg(t, t.post.text)) },
      })).count;
    }
  }
  return changed;
}
