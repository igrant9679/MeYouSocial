import { readJson } from "@/lib/db/json";
import { normaliseSubFormat, subFormatLabel } from "@/lib/social/sub-formats";
import { documentTitle, extrasData, pollRules, readPeople, readPoll, type PollOptions, type PostDocument } from "@/lib/social/post-extras";
import { readThreadOptions, takesThread, type ThreadOptions } from "@/lib/social/thread";

/**
 * Per-network posting options beyond text and media — the Socialmonials
 * composer's per-network cards (2026-10-17). One place builds Zernio's
 * `platformSpecificData`, because Zernio STORES UNKNOWN KEYS WITHOUT
 * COMPLAINT (see zernio/index.ts): a misspelt field does nothing and returns
 * a clean 201. Every field emitted here is one Zernio documents:
 *
 *   firstComment   facebook, instagram, linkedin, youtube — docs.zernio.com/
 *                  platforms/<network>. Not Stories (FB/IG say so). Not X or
 *                  TikTok (no such field documented).
 *   tiktokSettings tiktok — privacy_level, allow_comment, allow_duet,
 *                  allow_stitch, video_made_with_ai, commercialContentType,
 *                  draft, content_preview_confirmed, express_consent_given.
 *                  A per-entry `platformSpecificData.tiktokSettings`
 *                  overrides the request root, so it lives per target here.
 *   contentType    story | reel — via social/sub-formats.ts, as before.
 *   AI labels      "Made with AI" (roadmap step 3c, `aiLabelFields`): tiktokSettings.video_made_with_ai (video only —
 *                  photo posts reject true), youtube containsSyntheticMedia, instagram isAiGenerated (feed, reels,
 *                  stories, carousels), facebook isAiGenerated (video only — feed videos, reels, video stories),
 *                  pinterest isAiGenerated, twitter madeWithAi (with a picture or video; not for text). Zernio
 *                  documents none for LinkedIn or Threads, so nothing is sent there. Read in Zernio's docs 2026-12-18.
 *   its own fields (roadmap step 4, read 2026-12-25) youtube `title` (≤ 100; blank = the text's first line), pinterest
 *                  `boardId`, `title` (≤ 100) and `link`, facebook `title` (Reels only). Reddit has a subreddit and a
 *                  title too, but Reddit shut third-party apps out on 2026-10-19 and Zernio answers PLATFORM_DISABLED,
 *                  so nothing is offered for it.
 *   trialParams    instagram (2026-12-26): { graduationStrategy: MANUAL | SS_PERFORMANCE } makes a lone video a Trial
 *                  reel, shown to people who don't follow the account. ⚠ Where it can't apply Instagram posts a normal
 *                  Reel to followers and says nothing, so `trialProblem` refuses first (validate.ts).
 *   poll, documentTitle, collaborators, userTags (2026-12-30) — social/post-extras.ts, which says what each network takes.
 *   threadItems    twitter, threads, bluesky — cut in social/thread.ts; publish.ts adds the first post's pictures.
 */

// ── Made with AI (roadmap step 3c, 2026-12-18) ───────────────────────────────

/** `social:made_with_ai`: off · engine (posts an AI wrote — the default) · all (every post). */
export const MADE_WITH_AI_KEY = "social:made_with_ai";
export const MADE_WITH_AI_MODES = [
  { value: "off", label: "Off", means: "No post is labelled" },
  { value: "engine", label: "Posts the engine wrote", means: "The engine's, Elsie's, Caption Studio's and AI apps' posts (suggested)" },
  { value: "all", label: "Every post", means: "Every post, whoever wrote it" },
] as const;
export type MadeWithAiMode = (typeof MADE_WITH_AI_MODES)[number]["value"];

export function readMadeWithAi(raw: string | null | undefined): MadeWithAiMode {
  return raw === "off" || raw === "all" ? raw : "engine";
}

/**
 * The post sources an AI wrote (lib/social/post-list-view.ts `SOURCES`): the engine, Elsie, Caption Studio, an AI app.
 * Not a person's (manual), a CSV import, an RSS feed's title and link, or Producer Studio's video (a person's footage).
 * An evergreen repost takes the source of the post it repeats.
 */
export const AI_WRITTEN_SOURCES: ReadonlySet<string> = new Set(["engine", "assistant", "captions", "agent"]);

/** Does this post carry the networks' AI label? `source` is `sourceOf` of the post (of the original, for a repost). */
export function wantsAiLabel(mode: MadeWithAiMode, source: string): boolean {
  if (mode === "off") return false;
  if (mode === "all") return true;
  return AI_WRITTEN_SOURCES.has(source);
}

/** The networks Publisher can label, for the Help and the dial's words. */
export const AI_LABEL_NETWORKS = ["TikTok (videos)", "YouTube", "Instagram", "Facebook (videos)", "Pinterest", "X (with a picture or video)"] as const;

/**
 * The AI-label fields for one target, outside TikTok (whose flag rides in `tiktokSettings`). Empty when the network
 * takes none, or none for this kind of post.
 */
export function aiLabelFields(provider: string, i: { isVideo: boolean; hasMedia: boolean }): Record<string, unknown> {
  const p = provider.trim().toLowerCase();
  if (p === "youtube") return { containsSyntheticMedia: true };
  if (p === "instagram" || p === "pinterest") return { isAiGenerated: true };
  if (p === "facebook") return i.isVideo ? { isAiGenerated: true } : {};
  if (p === "twitter" || p === "x") return i.hasMedia ? { madeWithAi: true } : {};
  return {};
}

/** Networks Zernio documents a first comment for. */
export const FIRST_COMMENT_NETWORKS = new Set(["facebook", "instagram", "linkedin", "youtube"]);

export function supportsFirstComment(provider: string, subFormat?: string | null): boolean {
  const p = provider.trim().toLowerCase();
  if (!FIRST_COMMENT_NETWORKS.has(p)) return false;
  // Facebook and Instagram both document "not Stories".
  return normaliseSubFormat(p, subFormat ?? null) !== "story";
}

// ── TikTok ─────────────────────────────────────────────────────────────────

export const TIKTOK_PRIVACY = [
  { value: "PUBLIC_TO_EVERYONE", label: "Everyone" },
  { value: "MUTUAL_FOLLOW_FRIENDS", label: "Friends (mutual followers)" },
  { value: "FOLLOWER_OF_CREATOR", label: "Followers" },
  { value: "SELF_ONLY", label: "Only me" },
] as const;
export type TikTokPrivacy = (typeof TIKTOK_PRIVACY)[number]["value"];

export const TIKTOK_COMMERCIAL = [
  { value: "none", label: "Not commercial" },
  { value: "brand_organic", label: "Your own brand" },
  { value: "brand_content", label: "Branded content (a paid partnership)" },
] as const;
export type TikTokCommercial = (typeof TIKTOK_COMMERCIAL)[number]["value"];

export type TikTokOptions = {
  /** Null = not chosen. TikTok's rules: no default; the person picks. */
  privacy: TikTokPrivacy | null;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  aiGenerated: boolean;
  commercial: TikTokCommercial;
  /** Send to the creator's TikTok inbox to finish in the app, instead of publishing. */
  draft: boolean;
};

export const TIKTOK_DEFAULTS: TikTokOptions = {
  privacy: null,
  allowComment: false,
  allowDuet: false,
  allowStitch: false,
  aiGenerated: false,
  commercial: "none",
  draft: false,
};

/** One board on a Pinterest account; the name is kept to show, the id is what is sent. */
export type PinterestBoard = { id: string; name: string };
export type PinterestOptions = { board: PinterestBoard | null; title: string; link: string };

/** Who turns a Trial reel into a normal Reel, as Zernio's `graduationStrategy` names it. */
export const TRIAL_ENDS = [
  { value: "MANUAL", label: "you, in the Instagram app", then: "Someone with the account shares it with followers in the Instagram app, or leaves it a trial." },
  { value: "SS_PERFORMANCE", label: "Instagram, if it does well", then: "Instagram shares it with followers by itself if it does well." },
] as const;
export type TrialEnd = (typeof TRIAL_ENDS)[number]["value"];
export const readTrial = (v: unknown): TrialEnd | null => TRIAL_ENDS.find((t) => t.value === v)?.value ?? null;

/** Why a post marked as a Trial reel can't be one, or null. Sent anyway it would reach followers as a normal post. */
export function trialProblem(i: { story: boolean; files: number; video: boolean }): string | null {
  if (i.story) return "A Trial reel can't also be a Story. Publish it as Feed or Reel, or turn Trial reel off.";
  if (i.files === 1 && i.video) return null;
  const has = i.files === 0 ? "no video" : i.files === 1 ? "a picture" : `${i.files} files`;
  return `A Trial reel is one video on its own, and this post has ${has}. Attach just the video, or turn Trial reel off.`;
}

export type TargetOptions = {
  tiktok?: TikTokOptions;
  /** `trial`: the video goes out as a Trial reel, and who ends the trial. The people: usernames, as they were typed. */
  instagram?: { trial?: TrialEnd; collaborators?: string[]; tags?: string[] };
  /** LinkedIn or X: a poll, sent with no file. */
  poll?: PollOptions;
  /** LinkedIn: a PDF, sent in place of the pictures. `key` is its storage key. */
  document?: PostDocument;
  /** The video's title. */
  youtube?: { title: string };
  /** The Reel's title; sent only when the post goes out as a Reel. */
  facebook?: { title: string };
  pinterest?: PinterestOptions;
  /** X, Threads, Bluesky: send a long post as a thread. */
  thread?: ThreadOptions;
};

/** The form field the server puts a stored PDF in, as [storage key, file name]. */
export const DOCUMENT_STORED = "linkedin_document_stored";

/** What YouTube, Pinterest and a Facebook Reel each take as a title. */
export const TITLE_MAX = 100;

const oneLine = (v: unknown, max: number): string => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max).trim();
const webAddress = (v: unknown): string => {
  const s = String(v ?? "").trim();
  return s.length <= 2000 && /^https?:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(s) ? s : "";
};

/** A board as a form or a setting holds it, or null. Pinterest's board ids are digits. */
export function readBoard(id: unknown, name: unknown): PinterestBoard | null {
  const i = String(id ?? "").trim();
  return /^\d{1,30}$/.test(i) ? { id: i, name: oneLine(name, 120) || "a board" } : null;
}

/**
 * A network's own fields from the composer, laid over what the leg already had. A network whose card wasn't on the form
 * (`fields_<PROVIDER>`) keeps its own. `accountRow`: a board belongs to one Pinterest account, so its field is named by it.
 */
export function networkOptionsFromForm(formData: FormData, provider: string, accountRow: string, before: TargetOptions = {}): TargetOptions {
  const up = provider.trim().toUpperCase();
  const p = up.toLowerCase();
  const out: TargetOptions = { ...before };
  if (p === "tiktok") {
    const t = tiktokOptionsFromForm(formData, up);
    if (t) out.tiktok = t;
  }
  if (formData.get(`fields_${up}`) == null) return out;
  if (p === "youtube") {
    const title = oneLine(formData.get("youtube_title"), TITLE_MAX);
    if (title) out.youtube = { title }; else delete out.youtube;
  }
  if (p === "instagram") {
    const trial = readTrial(formData.get("instagram_trial"));
    const collaborators = readPeople(String(formData.get("instagram_collaborators") ?? ""));
    const tags = readPeople(String(formData.get("instagram_tags") ?? ""));
    if (trial || collaborators.length || tags.length) {
      out.instagram = { ...(trial ? { trial } : {}), ...(collaborators.length ? { collaborators } : {}), ...(tags.length ? { tags } : {}) };
    } else delete out.instagram;
  }
  if (pollRules(p)) {
    const poll = formData.get(`poll_${up}`) === "1"
      ? readPoll(p, { question: formData.get(`poll_question_${up}`), choices: formData.getAll(`poll_choice_${up}`), days: formData.get(`poll_days_${up}`) })
      : null;
    if (poll) out.poll = poll; else delete out.poll;
  }
  if (p === "linkedin") {
    // `linkedin_document_stored` is the server's own, set once the file is stored (actions/social.ts): never the browser's.
    const stored = formData.get(DOCUMENT_STORED);
    const [key, name] = typeof stored === "string" && stored ? readJson<string[]>(stored, []) : [];
    const kept = formData.get("linkedin_document_keep") === "1" ? before.document : undefined;
    const file = key && name ? { key, name } : kept ? { key: kept.key, name: kept.name } : null;
    if (file) out.document = { ...file, title: documentTitle(formData.get("linkedin_document_title"), file.name) }; else delete out.document;
  }
  if (p === "facebook") {
    const title = oneLine(formData.get("facebook_title"), TITLE_MAX);
    if (title) out.facebook = { title }; else delete out.facebook;
  }
  if (p === "pinterest") {
    const board = readBoard(formData.get(`pinterest_board_${accountRow}`), formData.get(`pinterest_boardname_${accountRow}`));
    const title = oneLine(formData.get("pinterest_title"), TITLE_MAX);
    const link = webAddress(formData.get("pinterest_link"));
    if (board || title || link) out.pinterest = { board, title, link }; else delete out.pinterest;
  }
  if (takesThread(p)) {
    const thread = readThreadOptions({ split: formData.get(`thread_${up}`), number: formData.get(`threadnumber_${up}`) === "on" });
    if (thread) out.thread = thread; else delete out.thread;
  }
  return out;
}

/**
 * The titles a post made without a person at the composer can give (roadmap step 4): the article's, the feed item's or
 * the video's own title, for the networks that show one. Null when there is none — then the network takes the first line.
 */
export function titledOptions(provider: string, title: string | null | undefined): string | null {
  const t = oneLine(title, TITLE_MAX);
  if (!t) return null;
  const p = provider.trim().toLowerCase();
  if (p === "youtube") return JSON.stringify({ youtube: { title: t } } satisfies TargetOptions);
  if (p === "pinterest") return JSON.stringify({ pinterest: { board: null, title: t, link: "" } } satisfies TargetOptions);
  return null;
}

export function readTargetOptions(raw: string | null | undefined): TargetOptions {
  const o = readJson<TargetOptions>(raw, {});
  if (!o || typeof o !== "object") return {};
  const thread = readThreadOptions(o.thread);
  const { thread: _was, ...rest } = o;
  return thread ? { ...rest, thread } : rest;
}

/** What a leg goes out as where that isn't the network's usual post: Story, Reel, Trial reel, Poll, PDF. */
export function formatLabel(provider: string, subFormat: string | null, options: string | null | undefined): string | null {
  const o = readTargetOptions(options);
  if (provider.trim().toLowerCase() === "instagram" && o.instagram?.trial) return "Trial reel";
  if (o.poll) return "Poll";
  if (o.document) return "PDF";
  return subFormatLabel(provider, subFormat);
}

/** The composer's tiktok_* fields for one provider (UPPERCASED slug), or null when absent. */
export function tiktokOptionsFromForm(formData: FormData, providerUpper: string): TikTokOptions | null {
  const k = (n: string) => `tiktok_${n}_${providerUpper}`;
  if (formData.get(k("present")) == null) return null;
  const privacyRaw = String(formData.get(k("privacy")) ?? "");
  const privacy = (TIKTOK_PRIVACY.find((p) => p.value === privacyRaw)?.value ?? null) as TikTokPrivacy | null;
  const commercialRaw = String(formData.get(k("commercial")) ?? "none");
  const commercial = (TIKTOK_COMMERCIAL.find((c) => c.value === commercialRaw)?.value ?? "none") as TikTokCommercial;
  const on = (n: string) => String(formData.get(k(n)) ?? "") === "on";
  return {
    privacy,
    allowComment: on("comment"),
    allowDuet: on("duet"),
    allowStitch: on("stitch"),
    aiGenerated: on("ai"),
    commercial,
    draft: on("draft"),
  };
}

/**
 * Why a TikTok target cannot SEND as configured, or null when it can. Drafts
 * (in our app) are exempt — they can be finished later.
 */
export function tiktokRefusal(o: TikTokOptions | undefined | null): string | null {
  if (!o) return "TikTok needs its posting options — choose who can view the video.";
  if (!o.privacy) return "Choose who can view the TikTok video — TikTok requires a deliberate choice, there is no default.";
  if (o.commercial === "brand_content" && o.privacy === "SELF_ONLY") {
    return "Branded content can't be posted as “Only me” on TikTok — pick a wider audience or untick branded content.";
  }
  return null;
}

function tiktokSettings(o: TikTokOptions, isVideo: boolean, aiLabel = false): Record<string, unknown> {
  return {
    privacy_level: o.privacy,
    allow_comment: o.allowComment,
    // Duet and stitch do not apply to photo carousels.
    ...(isVideo ? { allow_duet: o.allowDuet, allow_stitch: o.allowStitch } : {}),
    // "Direct photo posts reject true" — only send the disclosure for video.
    // The person's tick on the TikTok card, or the workspace's Made with AI dial (roadmap step 3c).
    ...(isVideo && (o.aiGenerated || aiLabel) ? { video_made_with_ai: true } : {}),
    commercialContentType: o.commercial,
    ...(o.draft ? { draft: true } : {}),
    // TikTok legal requirements, both must be true. They are true because the
    // composer shows TikTok's declaration beside the TikTok card and the
    // person chose to send with it.
    content_preview_confirmed: true,
    express_consent_given: true,
  };
}

/**
 * The whole `platformSpecificData` for one target, or null when the network's
 * defaults are wanted. The ONLY builder — publish.ts never hand-assembles it.
 */
export function buildPlatformData(input: {
  provider: string;
  subFormat: string | null;
  firstComment: string | null;
  options: TargetOptions;
  /** True when every media item this target sends is a video. */
  isVideo: boolean;
  /** The target sends a picture or a video. */
  hasMedia?: boolean;
  /** Pinterest: where the pin leads (tagged), and the board when the post names none. */
  pinLink?: string | null;
  usualBoard?: PinterestBoard | null;
  /** What this network is sent as text: a LinkedIn poll with no question of its own asks its first line. */
  text?: string;
  /** The workspace's Made with AI dial says this post carries the networks' AI label (`wantsAiLabel`). */
  aiLabel?: boolean;
}): Record<string, unknown> | null {
  const p = input.provider.trim().toLowerCase();
  const out: Record<string, unknown> = {};
  const sf = normaliseSubFormat(p, input.subFormat);
  if (sf) out.contentType = sf;
  const fc = (input.firstComment ?? "").trim();
  if (fc && supportsFirstComment(p, sf)) out.firstComment = fc.slice(0, 2000);
  if (p === "tiktok" && input.options.tiktok) out.tiktokSettings = tiktokSettings(input.options.tiktok, input.isVideo, input.aiLabel === true);
  if (p === "instagram" && input.options.instagram?.trial) out.trialParams = { graduationStrategy: input.options.instagram.trial };
  Object.assign(out, extrasData(p, input.options, input.text ?? "", sf === "story"));
  if (p === "youtube" && input.options.youtube?.title) out.title = input.options.youtube.title;
  if (p === "facebook" && sf === "reel" && input.options.facebook?.title) out.title = input.options.facebook.title;
  if (p === "pinterest") {
    const pin = input.options.pinterest;
    const board = pin?.board ?? input.usualBoard;
    if (board) out.boardId = board.id;
    if (pin?.title) out.title = pin.title;
    if (input.pinLink) out.link = input.pinLink;
  }
  if (input.aiLabel) Object.assign(out, aiLabelFields(p, { isVideo: input.isVideo, hasMedia: input.hasMedia === true }));
  return Object.keys(out).length ? out : null;
}

// ── Links → first comment ───────────────────────────────────────────────────

const URL_RE = /\bhttps?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/gi;

/** The first link in a text, or null — where a pin leads when nobody said. */
export const firstLinkIn = (text: string): string | null => text.match(URL_RE)?.[0] ?? null;

/**
 * Take the links out of a caption and hand them to the first comment.
 * Returns the caption without them (blank lines tidied) and the links, in
 * order, de-duplicated. A caption with no links comes back unchanged.
 */
export function splitLinks(text: string): { caption: string; links: string[] } {
  const links = [...new Set(text.match(URL_RE) ?? [])];
  if (links.length === 0) return { caption: text, links: [] };
  const caption = text
    .replace(URL_RE, "")
    // "See https://x.com/a. Then…" must not leave "See . Then…" behind.
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { caption, links };
}
