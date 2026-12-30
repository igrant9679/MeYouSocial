import type { ZernioAccountInfo, ZernioAnalyticsRow, ZernioListedPost, ZernioMetrics, ZernioPostResult } from "@/lib/zernio";
import type { FailedAccount, InboxComment, InboxCommentablePost, InboxConversation, InboxMessage, InboxReview } from "@/lib/zernio/inbox";

/**
 * Zernio API version 2, read into the shapes the rest of Publisher already uses, and Publisher's requests written the
 * way version 2 takes them (its guide and its OpenAPI file, read 2026-12-26). No network and no database here, so
 * `npm run eval:zernio-v2` reads every translation directly.
 *
 * ⚠ IDS STAY WHAT PUBLISHER HAS STORED. A post, an account and a profile keep their id across the versions. Two do not:
 *   · a conversation's `id` is Zernio's own in version 2; what version 1 called `id` is `platformConversationId`, and
 *     version 2's calls take either — so ours stays that one (who has a thread is stored under it);
 *   · a review's `id` is `{account}:{review}`; what version 1 called `id` is `name` — a saved draft is under that.
 * A comment's id is version 2's own (`{account}:{post}:{comment}`, each part URL-encoded), because the parts it is made
 * of can't always be told from outside. An answer waiting for an admin can outlive a switch, so each version's calls
 * read the other's comment ids (`commentIdForV1`, `commentIdForV2`).
 */

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const list = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : []);
const instant = (v: unknown): Date | null => {
  const d = typeof v === "string" && v ? new Date(v) : null;
  return d && Number.isFinite(d.getTime()) ? d : null;
};
/** LinkedIn's own markup for a hashtag, as inbox.ts reads it. */
const readable = (s: string): string => s.replace(/\{hashtag\|\\?#\|([^}]+)\}/g, "#$1");

// ── Accounts ─────────────────────────────────────────────────────────────────

/**
 * ⚠ Version 2 doesn't say why a network is unhappy, or that a person disconnected the account on purpose. Those two are
 * `undefined` — not said — while the account is in trouble, so what is stored about it stays; a healthy account has
 * neither, and that clears them.
 */
export function accountOfV2(r: Rec): ZernioAccountInfo {
  // `status` also calls an expired token "disconnected"; `isActive` is what version 1 answered, and what a send needs.
  const active = r.isActive !== false;
  const broken = r.needsReconnection === true || !active || (str(r.platformStatus) !== null && r.platformStatus !== "active");
  return {
    id: String(r.id ?? ""),
    platform: String(r.platform ?? "").toLowerCase(),
    username: str(r.username),
    displayName: str(r.displayName),
    profileUrl: str(r.profileUrl),
    profileId: str(r.profileId),
    isActive: active,
    needsReconnection: r.needsReconnection === true,
    platformStatus: str(r.platformStatus),
    platformStatusReason: broken ? undefined : null,
    tokenExpiresAt: instant(r.tokenExpiresAt),
    intentionalDisconnectAt: active ? null : undefined,
  };
}

// ── Posts ────────────────────────────────────────────────────────────────────

/** Why a leg failed, in Zernio's words, with the network's own when they add something. */
export function legErrorOfV2(leg: Rec): string | null {
  const said = str(rec(leg.error).message) ?? str(leg.error);
  const theirs = str(rec(leg.platformError).message);
  if (!said) return theirs;
  return theirs && !said.includes(theirs) ? `${said} (${theirs})` : said;
}

export function postOfV2(r: Rec, deduped = false, now = Date.now()): ZernioPostResult {
  return {
    postId: String(r.id ?? ""),
    status: String(r.status ?? "unknown"),
    deduped,
    perPlatform: list(r.platforms).map((p) => {
      const at = instant(p.publishedAt);
      return {
        platform: String(p.platform ?? "").toLowerCase(),
        accountId: str(p.accountId),
        status: String(p.status ?? "unknown"),
        url: str(p.platformPostUrl),
        error: legErrorOfV2(p),
        publishedAt: at && at.getTime() <= now + 60_000 ? at : null,
      };
    }),
  };
}

export function listedPostOfV2(r: Rec): ZernioListedPost {
  return {
    ...postOfV2(r),
    // A team can choose not to have its words kept: then they are null, and this row can't be told by them.
    content: r.contentNotRetained === true ? null : typeof r.content === "string" ? r.content : null,
    createdAt: instant(r.createdAt),
    scheduledFor: instant(r.scheduledFor),
  };
}

/**
 * The options each network takes in version 2, by the names it takes them under (its OpenAPI file, 2026-12-26). Unlike
 * version 1, which stored a wrong name and did nothing, version 2 refuses the WHOLE post for one — so the check holds
 * every option Publisher can send against this list.
 */
export const V2_OPTIONS: Record<string, readonly string[]> = {
  facebook: ["contentType", "title", "firstComment", "isAiGenerated", "pageId", "albumId", "geoRestriction", "collaborators", "draft", "carouselCards", "carouselLink", "textFormatPresetId"],
  instagram: ["contentType", "shareToFeed", "collaborators", "firstComment", "trialParams", "userTags", "productTags", "audioName", "audioConfiguration", "muteAudio", "thumbOffset", "thumbnailUrl", "isAiGenerated", "isPaidPartnership", "brandedContentSponsors", "commentsEnabled", "locationId", "poll"],
  linkedin: ["documentTitle", "organizationUrn", "firstComment", "disableLinkPreview", "audience", "reshareUrl", "geoRestriction", "poll"],
  twitter: ["article", "replyToTweetId", "quoteTweetId", "communityId", "replySettings", "threadItems", "poll", "longVideo", "geoRestriction", "paidPartnership", "madeWithAi", "sensitiveMedia", "mediaTaggedUsers"],
  threads: ["topicTag", "firstComment", "isAiGenerated", "threadItems"],
  bluesky: ["langs", "threadItems"],
  pinterest: ["title", "boardId", "boardSectionId", "link", "thumbnailUrl", "coverImageKeyFrameTime", "isAiGenerated"],
  youtube: ["title", "visibility", "madeForKids", "firstComment", "containsSyntheticMedia", "notifySubscribers", "categoryId", "playlistId", "tags", "thumbnailUrl", "defaultLanguage", "defaultAudioLanguage", "localizations"],
  tiktok: ["draft", "privacyLevel", "allowComment", "allowDuet", "allowStitch", "commercialContentType", "brandPartnerPromote", "isBrandOrganicPost", "contentPreviewConfirmed", "expressConsentGiven", "videoCoverTimestampMs", "thumbnailUrl", "photoCoverIndex", "autoAddMusic", "musicSoundInfo", "videoOriginalSoundVolume", "videoMadeWithAi", "locationId", "locationName", "isAdsOnly", "description"],
  googlebusiness: ["locationId", "languageCode", "topicType", "callToAction", "event", "offer"],
};

const TIKTOK_NAMES: Record<string, string> = {
  privacy_level: "privacyLevel", allow_comment: "allowComment", allow_duet: "allowDuet", allow_stitch: "allowStitch",
  video_made_with_ai: "videoMadeWithAi", content_preview_confirmed: "contentPreviewConfirmed", express_consent_given: "expressConsentGiven",
};

/** Version 1's `platformSpecificData` as version 2's `platformOptions`: the same names, but TikTok's settings are flat and spelled its way, and so are an X poll's minutes. */
export function platformOptionsFor(platform: string, data: Rec | undefined): Rec | null {
  if (!data) return null;
  const { tiktokSettings, ...rest } = data;
  const out: Rec = { ...rest };
  const poll = rec(rest.poll);
  if (platform.toLowerCase() === "twitter" && poll.duration_minutes !== undefined) {
    const { duration_minutes, ...asked } = poll;
    out.poll = { ...asked, durationMinutes: duration_minutes };
  }
  if (platform.toLowerCase() === "tiktok") for (const [k, v] of Object.entries(rec(tiktokSettings))) out[TIKTOK_NAMES[k] ?? k] = v;
  return Object.keys(out).length ? out : null;
}

// ── Results ──────────────────────────────────────────────────────────────────

/** One row of version 2 is one account's copy of a post. A figure the network doesn't report is null there, and absent here. */
export function metricsRowOfV2(r: Rec): ZernioAnalyticsRow {
  const m = rec(r.metrics);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);
  const metrics: ZernioMetrics = {
    impressions: n(m.impressions), reach: n(m.reach), likes: n(m.likes), comments: n(m.comments), shares: n(m.shares),
    saves: n(m.saves), clicks: n(m.clicks), views: n(m.views), follows: n(m.follows), engagementRate: n(m.engagementRate),
    lastUpdated: str(r.lastSyncedAt) ?? undefined,
  };
  return {
    postId: str(r.postId) ?? str(r.externalPostId) ?? "",
    status: "published",
    publishedAt: str(r.publishedAt),
    perPlatform: [{
      platform: String(r.platform ?? "").toLowerCase(),
      accountId: str(r.accountId),
      platformPostId: str(r.platformPostId),
      platformPostUrl: str(r.platformPostUrl),
      syncStatus: str(r.syncStatus),
      metrics,
    }],
  };
}

// ── Engage ───────────────────────────────────────────────────────────────────

export function conversationOfV2(r: Rec): InboxConversation {
  const last = str(r.lastMessage);
  return {
    id: str(r.platformConversationId) ?? String(r.id ?? ""),
    accountId: String(r.accountId ?? ""),
    accountUsername: str(r.accountUsername),
    platform: String(r.platform ?? "").toLowerCase(),
    participantName: str(r.participantName),
    participantUsername: str(r.participantUsername),
    participantPicture: str(r.participantPicture),
    lastMessage: last === null ? null : readable(last),
    updatedTime: str(r.updatedTime),
    unreadCount: num(r.unreadCount),
    url: str(r.url),
  };
}

export function messageOfV2(r: Rec): InboxMessage {
  return {
    id: String(r.id ?? ""),
    conversationId: String(r.conversationId ?? ""),
    platform: String(r.platform ?? "").toLowerCase(),
    message: r.contentNotRetained === true ? "(Zernio doesn't keep this team's messages)" : readable(String(r.message ?? "")),
    senderName: str(r.senderName),
    direction: String(r.direction ?? "incoming"),
    createdAt: str(r.createdAt) ?? str(r.sentAt),
    attachmentCount: Array.isArray(r.attachments) ? r.attachments.length : 0,
    isDeleted: r.isDeleted === true,
  };
}

export function commentablePostOfV2(r: Rec): InboxCommentablePost {
  return {
    id: String(r.id ?? ""),
    accountId: String(r.accountId ?? ""),
    accountUsername: str(r.accountUsername),
    platform: String(r.platform ?? "").toLowerCase(),
    content: readable(String(r.content ?? "")),
    createdTime: str(r.createdTime),
    permalink: str(r.permalink),
    picture: str(r.picture),
    commentCount: num(r.commentCount),
    likeCount: num(r.likeCount),
  };
}

/** The accounts version 2 couldn't read. Its error may be words or an object with them; either way they are said. */
export function failedAccountOf(f: Rec): FailedAccount {
  const e = rec(f.error);
  return {
    platform: String(f.platform ?? "").toLowerCase(),
    name: str(f.accountUsername) ?? str(f.username),
    error: (str(f.error) ?? str(e.message) ?? str(f.message) ?? str(e.code) ?? str(f.code) ?? "no reason given").slice(0, 200),
  };
}

export function commentOfV2(r: Rec): InboxComment {
  const from = rec(r.from);
  return {
    id: String(r.id ?? ""),
    message: readable(String(r.message ?? "")),
    createdTime: str(r.createdTime),
    authorName: str(from.name),
    authorUsername: str(from.username),
    authorIsOwner: from.isOwner === true,
    likeCount: num(r.likeCount),
    replyCount: num(r.replyCount),
    url: str(r.url),
    canReply: r.canReply === true,
    canDelete: r.canDelete === true,
    replies: list(r.replies).slice(0, 10).map((a) => {
      const by = rec(a.from);
      return { id: String(a.id ?? ""), message: readable(String(a.message ?? "")), authorName: str(by.name), authorIsOwner: by.isOwner === true, createdTime: str(a.createdTime) };
    }),
  };
}

/** Version 2 gives no link to a review and no name for its location: both are blank, never guessed. */
export function reviewOfV2(r: Rec): InboxReview & { v2Id: string } {
  return {
    v2Id: String(r.id ?? ""),
    id: str(r.name) ?? String(r.id ?? ""),
    platform: String(r.platform ?? "").toLowerCase(),
    accountId: String(r.accountId ?? ""),
    accountUsername: str(r.accountUsername),
    reviewerName: str(rec(r.reviewer).name),
    text: readable(String(r.text ?? "")),
    created: str(r.createdAt),
    rating: typeof r.rating === "number" && Number.isFinite(r.rating) ? r.rating : null,
    hasReply: r.hasReply === true,
    replyText: str(rec(r.reply).text),
    reviewUrl: str(r.reviewUrl),
    locationName: str(r.locationName),
  };
}

/** The three parts of a version 2 comment id, or null when it is a version 1 one (the network's own). */
export function splitCommentId(id: string): { accountId: string; postId: string; commentId: string } | null {
  const parts = id.split(":");
  if (parts.length !== 3 || !/^[0-9a-f]{24}$/i.test(parts[0]) || !parts[1] || !parts[2]) return null;
  try {
    return { accountId: decodeURIComponent(parts[0]), postId: decodeURIComponent(parts[1]), commentId: decodeURIComponent(parts[2]) };
  } catch {
    return null;
  }
}
export const commentIdForV1 = (id: string): string => splitCommentId(id)?.commentId ?? id;
/** `postId` is the network's id of the post, as Engage's lists give it on both versions. */
export const commentIdForV2 = (id: string, on: { accountId: string; postId: string }): string =>
  splitCommentId(id) ? id : [on.accountId, on.postId, id].map(encodeURIComponent).join(":");
/** The same comment, whichever version named it. */
export const sameComment = (a: string, b: string): boolean => a === b || commentIdForV1(a) === commentIdForV1(b);
