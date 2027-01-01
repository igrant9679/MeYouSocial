"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Send, CalendarClock, ImagePlus, X, Pencil, RotateCcw, Tags, Plus, ListPlus, Megaphone, Recycle, Sparkles, Loader2, Eye, Wand2, Check, Hash, Link2, RefreshCw, ChevronDown } from "lucide-react";
import { PictureWords, type DescribedPicture } from "@/components/PictureWords";
import { PostPreviewDialog, type PreviewMedia, type PreviewPost } from "@/components/PostPreview";
import { fileId, reheaded, slideWords } from "@/lib/social/picture-words";
import { ComposerNetworkFields } from "@/components/ComposerNetworkFields";
import { threadFor, tooLong } from "@/lib/social/thread";
import { suggestHashtagsAction, type HashtagSuggestion } from "@/app/actions/social-hashtags";
import { TAG_RE, tagsIn, appendTags, removeTag, insertLinkAt } from "@/lib/social/hashtag-text";
import { SubmitButton } from "@/components/SubmitButton";
import { createSocialPostAction, updateSocialPostAction } from "@/app/actions/social";
import { frameStoredPhotoAction, frameUploadedPhotoAction, generateComposerImageAction, reframeComposerImageAction } from "@/app/actions/social-image-gen";
import { IMAGE_STYLES, imageStyleLabel, type ImageStyleSetting } from "@/lib/social/image-styles";
import { frameHasHeadline, frameLabel, HEADLINE_MAX, type FrameLayout } from "@/lib/social/frame";
import { tailorPostForNetworksAction } from "@/app/actions/social-tailor";
import { saveMyDefaultAccountsAction } from "@/app/actions/social-defaults";
import { networkFor } from "@/lib/social/networks";
import { subFormatsFor, AUTOMATIC_SUB_FORMAT } from "@/lib/social/sub-formats";
import { FIRST_COMMENT_NETWORKS, TIKTOK_COMMERCIAL, TIKTOK_DEFAULTS, TIKTOK_PRIVACY, splitLinks, supportsFirstComment, type TikTokOptions } from "@/lib/social/platform-options";
import { applyUtm, type UtmConfig } from "@/lib/social/utm-apply";
import { lengthNote, postLength } from "@/lib/social/text-length";
import { WATERMARK_POSITIONS } from "@/lib/social/watermark-options";
import { HelpTip, WithTip } from "@/components/HelpTip";
import { SOCIAL_TIPS } from "@/lib/help-tips";
import { closeLine, closeTo } from "@/lib/social/next-door";
import { extrasLines, extrasProblem } from "@/lib/social/post-extras";
import { AiAssist } from "@/components/AiAssist";
import {
  entryToKeep, expiredKeys, filesLine, fitKept, keepStorageKey, offerLine, parseKept, restoreCase, restoredLine,
  stableJson, STALE_LINE, WHEN_ORDER, whenAllowed, extrasFromFields, NO_FIELDS, type ComposerFields, type KeptEntry, type KeptState, type WhenContext,
} from "@/lib/social/composer-keep";

/** A composer-generated AI image, already stored server-side. */
type GenImage = {
  key: string; url: string; provider: string; video?: boolean;
  /** AI images since 2026-11-23: the picture without its frame (for a new headline), the frame, its headline, the style. */
  baseKey?: string; frame?: FrameLayout; headline?: string | null; style?: string;
};

const IMAGE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp";
const MEDIA_ACCEPT = `${IMAGE_ACCEPT},video/mp4,video/quicktime,video/webm`;
/** A post's files travel in one request, capped at 64 MB on the server
 *  (next.config); VIDEO_BYTES in lib/media-probe, which can't load here. */
const UPLOAD_LIMIT = 60 * 1024 * 1024;
const isVideoFile = (f?: File) => !!f?.type.startsWith("video/");

/**
 * An attached file as a picture of itself (tracker #14: a bare file name was
 * confusing), with its name underneath and a remove button. `url` is the
 * object URL the previews already use.
 */
function FileThumb({ file, url, onRemove, onFrame, framing = false }: { file: File; url: string | undefined; onRemove: () => void; onFrame?: () => void; framing?: boolean }) {
  return (
    <span className="relative inline-flex flex-col items-center gap-0.5 w-20" data-attached-file title={file.name}>
      {url && isVideoFile(file) ? (
        <video src={url} muted preload="metadata" className="h-20 w-20 rounded-lg object-cover border border-[var(--line)] bg-black" />
      ) : url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt={file.name} className="h-20 w-20 rounded-lg object-cover border border-[var(--line)]" />
      ) : (
        <span className="h-20 w-20 rounded-lg border border-[var(--line)] grid place-items-center text-micro text-[var(--mute)]">file</span>
      )}
      <span className="font-mono text-micro text-[var(--mute)] truncate w-full text-center">{file.name}</span>
      {/* "Add frame" (2026-11-24): the workspace's branded frame on the author's own photo. */}
      {onFrame && (
        <button type="button" onClick={onFrame} disabled={framing} data-add-frame
          className="font-mono text-micro px-1 rounded border border-[var(--line-2)]" style={{ background: "var(--panel)" }}
          title="Put this workspace's branded frame on this photo (the headline box above, or one written from the post)">
          {framing ? "Framing…" : "Add frame"}
        </button>
      )}
      <button type="button" aria-label={`Remove ${file.name}`} onClick={onRemove}
        className="absolute -top-1.5 -right-1.5 rounded-full p-0.5 border border-[var(--line-2)]" style={{ background: "var(--panel)" }}>
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}

/** What this browser kept under `storeKey`, read as the screen opens; kept posts past their days are cleared first. */
function openKept(storeKey: string): { entry: KeptEntry | null; now: number } {
  const now = Date.now();
  const stored: Array<[string, string | null]> = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k) stored.push([k, localStorage.getItem(k)]);
  }
  for (const k of expiredKeys(stored, now)) localStorage.removeItem(k);
  return { entry: parseKept(localStorage.getItem(storeKey), now), now };
}

/** "2 images, 1 video". Pure. */
function mediaWords(items: PreviewMedia[]): string {
  const v = items.filter((m) => m.video).length;
  const i = items.length - v;
  return [i ? `${i} image${i > 1 ? "s" : ""}` : "", v ? `${v} video${v > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
}

/** `handle` is the account's username on the network, for "Preview as posted". */
export type ComposerAccount = { id: string; provider: string; name: string | null; handle?: string | null; /** The workspace that lends it, when it isn't this one's own. */ from?: string | null };
/** A published article "Add link" can put in the post. */
export type ComposerArticle = { title: string; url: string };

const TAG_KIND: Record<HashtagSuggestion["kind"], string> = { brand: "The brand's own tag", topic: "From the Topic", post: "From what the post says" };

export type ComposerTopic = { id: string; name: string; keywords: string[] };
export type ComposerCampaign = { id: string; name: string; color: string | null; utmCampaign?: string | null };

/** An existing post being edited. Absent = composing a new one. */
export type ComposerInitial = {
  id: string;
  text: string;
  topicId: string | null;
  campaignId: string | null;
  category: string | null;
  evergreen: boolean;
  recycleEveryDays: number;
  /** The scheduled time as a `datetime-local` value in the workspace's POSTING
   *  timezone — the zone the action reads it back in (SOC-03). Converting in the
   *  browser shifted it by the viewer's offset on every save. */
  scheduledAtLocal: string | null;
  accountIds: string[];
  /** Per-provider text overrides already saved on the post. */
  variants: Record<string, string>;
  /** Per-provider "publish as" already saved, keyed by UPPERCASED slug. */
  subFormats?: Record<string, string>;
  /** How many images the post already has (per base / per provider). */
  existingMedia: number;
  firstComment?: string | null;
  linkToFirstComment?: boolean;
  watermark?: string | null;
  /** Per-provider first comments, keyed by UPPERCASED slug. */
  firstComments?: Record<string, string>;
  /** UPPERCASED slugs whose target has its own images. */
  ownMedia?: string[];
  tiktok?: TikTokOptions | null;
  /** The networks' own fields already saved: titles, boards, threads. */
  fields?: ComposerFields;
  /** The post's own pictures and videos, for "Preview as posted" (kept unless replaced or removed). */
  existingMediaPreview?: PreviewMedia[];
  /** Each network's own saved pictures, keyed by UPPERCASED slug. */
  ownMediaPreview?: Record<string, PreviewMedia[]>;
};

/** The measured best time for "Optimal", or why there isn't one (social/optimal.ts). */
export type ComposerOptimal = { label: string; why: string; /** Wall clock, as in `scheduledAtLocal`. */ at: string } | { reason: string };

/** A post of another workspace on an account this one shares with it (lib/social/next-door.ts): `at` is the posting zone's wall clock, `accountIds` are this composer's. */
export type ComposerBeside = { at: string; accountIds: string[]; where: string; who: string };
/** Both clocks are the posting zone's own, so read as UTC they are as far apart as they look. */
const wall = (local: string) => new Date(`${local.slice(0, 16)}:00Z`);

/**
 * Unicode bold / italic (Mathematical Sans-Serif) — what Socialmonials' B and I
 * buttons do, since no network takes markup. Letters and digits only; anything
 * else passes through. Screen readers may spell styled letters out, so the
 * buttons say "sparingly".
 */
export function styleText(s: string, kind: "bold" | "italic"): string {
  const A = kind === "bold" ? 0x1d5d4 : 0x1d608; // 𝗔 / 𝘈
  const a = kind === "bold" ? 0x1d5ee : 0x1d622; // 𝗮 / 𝘢
  const zero = kind === "bold" ? 0x1d7ec : null; // 𝟬 (no italic digits exist)
  return Array.from(s).map((ch) => {
    const c = ch.codePointAt(0)!;
    if (c >= 65 && c <= 90) return String.fromCodePoint(A + c - 65);
    if (c >= 97 && c <= 122) return String.fromCodePoint(a + c - 97);
    if (zero && c >= 48 && c <= 57) return String.fromCodePoint(zero + c - 48);
    return ch;
  }).join("");
}

/** State of the workspace's posting schedule, for the "Add to queue" option. */
export type ComposerQueue = {
  /** The next free slot, already formatted in the workspace's posting zone. */
  nextFree: string | null;
  /** The same, as the zone's wall clock. */
  nextAt?: string | null;
  /** Whether a schedule exists at all — distinguishes "no slots" from "all full". */
  hasSlots: boolean;
  /** The posting timezone a typed date-time is read in, shown beside the field. */
  timeZone?: string;
};

// Buffer/Hootsuite-style composer: pick accounts, write a base post once, then
// optionally customize text AND images per network. Each network shows its own
// live character count against its own limit.

/** Rewrite a file input's FileList so removing a chip actually drops the upload. */
function syncInput(input: HTMLInputElement | null, files: File[]) {
  if (!input) return;
  const dt = new DataTransfer();
  for (const f of files) dt.items.add(f);
  input.files = dt.files;
}

/**
 * Where the composer keeps what is being written (lib/social/composer-keep.ts): `key` is person + workspace + post
 * ("new" on Compose), `version` the edited post's updatedAt, `failed` that Compose came back with an error.
 */
export type ComposerKeep = { key: string; version?: string; failed?: boolean };

type ComposerProps = Parameters<typeof ComposerForm>[0];

/** The composer, started again from the screen as it opened when a kept post is discarded. */
export function SocialComposer(props: Omit<ComposerProps, "onDiscard">) {
  const [round, setRound] = useState(0);
  return <ComposerForm key={round} {...props} onDiscard={() => setRound((r) => r + 1)} />;
}

function ComposerForm({
  accounts,
  topics = [],
  campaigns = [],
  categories = [],
  approvalNotice = false,
  initial,
  queue,
  watermarkAvailable = false,
  optimal,
  beside = [],
  preloadMedia = [],
  snippets = [],
  seed,
  utm,
  defaultAccountIds = [],
  articles = [],
  pages = [],
  unlinkedArticles = 0,
  avatarUrl = null,
  brandName = "",
  imageStyle = "editorial",
  frameLayout = "off",
  back,
  keep,
  onDiscard,
  canKeepBoard = false,
}: {
  /** An admin: the Pinterest card offers to keep a board for every post that names none. */
  canKeepBoard?: boolean;
  /** Editing: the list the editor was opened from, where saving returns (lib/social/list-back.ts). */
  back?: string;
  /** Keep what is written in this browser, and bring it back (2026-12-18). Absent = nothing kept. */
  keep?: ComposerKeep;
  /** Discard on a kept post: the wrapper starts the composer again. */
  onDiscard?: () => void;
  /** The workspace's image style (Brand → Post images); the AI image button starts from it. */
  imageStyle?: ImageStyleSetting;
  /** The workspace's branded frame ("off" = none); the AI image button can leave it off one image. */
  frameLayout?: FrameLayout;
  /** The website's pages posts lead to (lib/social/lead-to.ts), for "Add link"; `title` is empty when the page has no name. */
  pages?: ComposerArticle[];
  /** The workspace's published articles, newest first, for "Add link". */
  articles?: ComposerArticle[];
  /** With no article to offer: how many published articles have no live web address (the panel says why). */
  unlinkedArticles?: number;
  /** The brand's logo, drawn as the accounts' picture in "Preview as posted". */
  avatarUrl?: string | null;
  brandName?: string;
  accounts: ComposerAccount[];
  topics?: ComposerTopic[];
  /** Active campaigns this post can join. */
  campaigns?: ComposerCampaign[];
  /** The workspace's post categories (social/categories.ts), slot lanes included. */
  categories?: string[];
  /** True when this user's posts are held for approval before sending. */
  approvalNotice?: boolean;
  initial?: ComposerInitial;
  queue?: ComposerQueue;
  /** A usable logo is on file, so the watermark can be offered. */
  watermarkAvailable?: boolean;
  optimal?: ComposerOptimal;
  /** What other workspaces have scheduled on the accounts shared with them. */
  beside?: ComposerBeside[];
  /** Library images picked on Distribute → Media, attached as base media. */
  preloadMedia?: Array<{ key: string; url: string; video?: boolean; words?: string }>;
  /** Saved hashtag sets and snippets (E-SOC-10); a category narrows where one is offered. */
  snippets?: Array<{ id: string; name: string; body: string; category: string | null }>;
  /** A template's content to start a NEW post from (E-SOC-23) — unlike `initial`, this isn't editing. */
  seed?: { text: string; firstComment: string | null; category: string | null; accountIds?: string[]; fields?: ComposerFields };
  /** The workspace's link tagging (E-SOC-09): previews show links as the send will tag them. */
  utm?: UtmConfig;
  /** This person's saved starting selection (tracker #32), already narrowed to connected accounts. */
  defaultAccountIds?: string[];
}) {
  // Editing reuses this component wholesale rather than a parallel form — a
  // second implementation would drift from the composer's per-network rules.
  const editing = Boolean(initial);
  const [selected, setSelected] = useState<Set<string>>(
    new Set(initial ? initial.accountIds : seed?.accountIds ? seed.accountIds : defaultAccountIds.length ? defaultAccountIds : accounts.length === 1 && !accounts[0].from ? [accounts[0].id] : []),
  );
  // "Make this my default": saved without leaving the page, so the post being written survives.
  const [defaultNote, setDefaultNote] = useState<string | null>(null);
  const [savingDefault, setSavingDefault] = useState(false);
  const saveDefault = async () => {
    setSavingDefault(true);
    setDefaultNote(null);
    try {
      const r = await saveMyDefaultAccountsAction([...selected]);
      setDefaultNote(r.message);
    } catch {
      setDefaultNote("Couldn't save the default — try again.");
    } finally {
      setSavingDefault(false);
    }
  };
  const [text, setText] = useState(initial?.text ?? seed?.text ?? "");
  const [topicId, setTopicId] = useState(initial?.topicId ?? "");
  const [campaignId, setCampaignId] = useState(initial?.campaignId ?? "");
  const [evergreen, setEvergreen] = useState(initial?.evergreen ?? false);
  const [variants, setVariants] = useState<Record<string, string>>(initial?.variants ?? {});
  // A network with its own first comment or images opens customized too: its
  // fields live in that section, and a field that isn't rendered isn't
  // submitted — the edit used to wipe them (SOC-18).
  const [customizing, setCustomizing] = useState<Set<string>>(
    new Set([...Object.keys(initial?.variants ?? {}), ...Object.keys(initial?.firstComments ?? {}), ...(initial?.ownMedia ?? [])]),
  );
  const [when, setWhen] = useState<"now" | "schedule" | "draft" | "queue" | "optimal">(
    // A new post starts on "Add to queue" when the queue has a free slot (2026-12-05, the owner's new layout):
    // the one button then files it in the next slot, and "Post now" is a deliberate pick from its menu.
    initial ? (initial.scheduledAtLocal ? "schedule" : "draft") : accounts.length === 0 ? "draft" : queue?.nextFree ? "queue" : "now",
  );
  // The send button's menu: open, and closed again by a click elsewhere or Escape.
  const [menuOpen, setMenuOpen] = useState(false);
  const sendMenu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => { if (!sendMenu.current?.contains(e.target as Node)) setMenuOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key);
    };
  }, [menuOpen]);
  const [category, setCategory] = useState(initial?.category ?? seed?.category ?? "");
  const [firstComment, setFirstComment] = useState(initial?.firstComment ?? seed?.firstComment ?? "");
  // Controlled so the previews follow them (E-SOC-09): moving links to the first
  // comment, each network's own first comment, and Story / Reel / feed.
  const [linkToComment, setLinkToComment] = useState(initial?.linkToFirstComment ?? false);
  const [ownComments, setOwnComments] = useState<Record<string, string>>(initial?.firstComments ?? {});
  const [subFormats, setSubFormats] = useState<Record<string, string>>(initial?.subFormats ?? {});
  const [tiktok, setTiktok] = useState<TikTokOptions>(initial?.tiktok ?? TIKTOK_DEFAULTS);
  // The networks' own fields (roadmap step 4): components/ComposerNetworkFields.tsx draws them on each card.
  const [fields, setFields] = useState<ComposerFields>(initial?.fields ?? seed?.fields ?? NO_FIELDS);
  // Held as state since 2026-12-18 (they were defaultValue fields), so they are kept and brought back with the rest.
  const [watermark, setWatermark] = useState(watermarkAvailable ? (initial?.watermark ?? "") : "");
  const [recycleEveryDays, setRecycleEveryDays] = useState(String(initial?.recycleEveryDays ?? 30));
  const [scheduledAt, setScheduledAt] = useState(initial?.scheduledAtLocal ?? "");
  const [categoryNew, setCategoryNew] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);
  const optimalPick = optimal && "label" in optimal ? optimal : null;
  const [clearMedia, setClearMedia] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [variantFiles, setVariantFiles] = useState<Record<string, File[]>>({});
  // AI-generated base images: stored server-side the moment they're generated,
  // attached to the post only on submit (hidden generatedKeys inputs).
  // Library images arrive like AI images: already stored, attached on submit
  // through the same hidden generatedKeys inputs (and the same server check).
  const [genImages, setGenImages] = useState<GenImage[]>(preloadMedia.slice(0, 4).map((m) => ({ key: m.key, url: m.url, provider: "library", video: m.video })));
  // What each picture shows (2026-12-31), as typed, by storage key or `fileId`; a saved post's own words are in its preview data.
  const [words, setWords] = useState<Record<string, string>>(Object.fromEntries(preloadMedia.flatMap((m) => (m.words ? [[m.key, m.words]] : []))));
  const say = (id: string, w: string) => setWords((prev) => ({ ...prev, [id]: w }));
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genGuidance, setGenGuidance] = useState("");
  // Style and frame for the next AI image (2026-11-23): "" = the workspace's style.
  const [genStyle, setGenStyle] = useState("");
  const [genFrame, setGenFrame] = useState(true);
  const [genHeadline, setGenHeadline] = useState("");
  const [genNote, setGenNote] = useState<string | null>(null);
  // A new headline on a framed image: framed again from its stored picture, nothing spent.
  const [headlineEdit, setHeadlineEdit] = useState<{ key: string; value: string; busy: boolean; error: string | null } | null>(null);
  // "Add frame" on the author's own photo (2026-11-24): which attachment is being framed ("file:<i>" or a stored key).
  const [framing, setFraming] = useState<string | null>(null);
  // "Preview as posted" (2026-11-21): a window with one tab per network.
  const [previewOpen, setPreviewOpen] = useState(false);
  // Hashtag suggestions: asked once by themselves when the post has enough to go on, again on Refresh.
  const [tagBusy, setTagBusy] = useState(false);
  const [tagList, setTagList] = useState<HashtagSuggestion[]>([]);
  const [tagNote, setTagNote] = useState<string | null>(null);
  const [tagAdvice, setTagAdvice] = useState<{ text: string; count: number } | null>(null);
  const tagAsked = useRef(false);
  // "Add link": a link typed or one of the workspace's published articles, put where the cursor was.
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkQuery, setLinkQuery] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  /** Where the cursor last was in the base text (null = never there): a link goes there. */
  const caret = useRef<number | null>(null);
  // AI per-network tailoring: PROPOSED variants awaiting accept/discard.
  const [tailorBusy, setTailorBusy] = useState(false);
  const [tailorError, setTailorError] = useState<string | null>(null);
  const [proposed, setProposed] = useState<Record<string, string>>({});
  // What a proposed version states that the post itself doesn't, by network.
  const [proposedAdds, setProposedAdds] = useState<Record<string, string[]>>({});
  const [tailorNote, setTailorNote] = useState<string | null>(null);

  const baseInput = useRef<HTMLInputElement>(null);
  const variantInputs = useRef<Record<string, HTMLInputElement | null>>({});

  // Object URLs for uploaded files, for the preview frames. Revoked on change.
  const fileUrls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  const variantFileUrls = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const [p, fs] of Object.entries(variantFiles)) out[p] = fs.map((f) => URL.createObjectURL(f));
    return out;
  }, [variantFiles]);
  useEffect(() => () => { fileUrls.forEach((u) => URL.revokeObjectURL(u)); }, [fileUrls]);
  useEffect(() => () => { Object.values(variantFileUrls).flat().forEach((u) => URL.revokeObjectURL(u)); }, [variantFileUrls]);

  // Distinct providers among the selected accounts — one customization row each.
  const selectedProviders = useMemo(() => {
    const set = new Set<string>();
    for (const a of accounts) if (selected.has(a.id)) set.add(a.provider.toUpperCase());
    return [...set];
  }, [accounts, selected]);

  // What a network will actually post — its override when customizing and
  // non-empty, else the base. Mirrors the server's fallback exactly. AI images
  // are BASE media (they attach to the post, not a variant).
  const effectiveText = (p: string) =>
    customizing.has(p) && (variants[p] ?? "").trim() ? variants[p] : text;
  const effectiveMediaCount = (p: string) =>
    customizing.has(p) && (variantFiles[p]?.length ?? 0) > 0
      ? variantFiles[p].length
      : files.length + genImages.length;
  /** What a network's preview should show, mirroring effectiveMediaCount. */
  const previewImagesFor = (p: string): PreviewMedia[] =>
    customizing.has(p) && (variantFiles[p]?.length ?? 0) > 0
      ? (variantFileUrls[p] ?? []).map((url, i) => ({ url, video: isVideoFile(variantFiles[p][i]), alt: words[fileId(variantFiles[p][i])] }))
      : [...fileUrls.map((url, i) => ({ url, video: isVideoFile(files[i]), alt: words[fileId(files[i])] })), ...genImages.map((g) => ({ url: g.url, video: !!g.video, alt: words[g.key] }))];
  /** A saved post's own files, with what was typed here since. */
  const saved = (list: PreviewMedia[]): PreviewMedia[] => list.map((m) => (m.key && m.key in words ? { ...m, alt: words[m.key] } : m));
  /** The pictures this post will carry, each once: what "What the pictures show" asks about. */
  const described: DescribedPicture[] = [];
  const ask = (id: string, url: string, shown: string | undefined, more: { file?: File; where?: string } = {}) => {
    if (!described.some((d) => d.id === id)) described.push({ id, url, words: words[id] ?? shown ?? "", ...more });
  };
  const askSaved = (list: PreviewMedia[] | undefined, where?: string) => (list ?? []).forEach((m) => { if (m.key && !m.video) ask(m.key, m.url, m.alt, { where }); });
  files.forEach((f, i) => { if (!isVideoFile(f)) ask(fileId(f), fileUrls[i], undefined, { file: f }); });
  genImages.forEach((g) => { if (!g.video) ask(g.key, g.url, undefined); });
  if (editing && !clearMedia && !files.length && !genImages.length) askSaved(initial?.existingMediaPreview);
  for (const p of selectedProviders) {
    if (!customizing.has(p)) continue;
    const where = networkFor(p)?.label ?? p, mine = variantFiles[p] ?? [];
    if (mine.length) mine.forEach((f, i) => { if (!isVideoFile(f)) ask(fileId(f), variantFileUrls[p]?.[i] ?? "", undefined, { file: f, where }); });
    else askSaved(initial?.ownMediaPreview?.[p], where);
  }
  /** Posted with the form: what was typed here, by stored picture and by each upload's place in its field. */
  const typedFor = (fs: File[]) => fs.filter((f) => f.size > 0).map((f) => words[fileId(f)] ?? "");
  const wordsField = JSON.stringify({
    stored: Object.fromEntries(described.flatMap((d) => (!d.file && d.id in words ? [[d.id, words[d.id]]] : []))),
    files: { media: typedFor(files), ...Object.fromEntries(Object.entries(variantFiles).map(([p, fs]) => [`media_${p}`, typedFor(fs)])) },
  });
  // Said before the upload starts: over the server's cap the whole save fails.
  const uploadBytes = [...files, ...[...customizing].flatMap((p) => variantFiles[p] ?? [])].reduce((n, f) => n + f.size, 0) + (fields.documentPicked?.bytes ?? 0);
  const tooBig = uploadBytes > UPLOAD_LIMIT;

  /** Accept one proposed variant: turn on that network's override and fill it. */
  function acceptProposal(providerUpper: string) {
    const key = providerUpper.toLowerCase();
    const text = proposed[key];
    if (!text) return;
    setCustomizing((prev) => new Set(prev).add(providerUpper));
    setVariants((v) => ({ ...v, [providerUpper]: text }));
    setProposed((p) => { const c = { ...p }; delete c[key]; return c; });
  }

  async function tailorForNetworks() {
    setTailorBusy(true);
    setTailorError(null);
    setTailorNote(null);
    try {
      const providers = accounts.filter((a) => selected.has(a.id)).map((a) => a.provider.toLowerCase());
      const res = await tailorPostForNetworksAction({ text, providers, guidance: genGuidance || undefined });
      if (!res.ok) {
        setTailorError(res.error);
        return;
      }
      setProposed(res.variants);
      setProposedAdds(res.added);
      const notes: string[] = [];
      if (Object.keys(res.variants).length === 0) {
        notes.push("Nothing needed rewriting — the base post already suits every selected network.");
      }
      if (res.skipped.length) {
        notes.push(`Left on the base text: ${res.skipped.map((p) => networkFor(p)?.label ?? p).join(", ")}.`);
      }
      if (res.stillOver.length) {
        notes.push(`⚠ Still over the limit after rewriting: ${res.stillOver.map((p) => networkFor(p)?.label ?? p).join(", ")} — shorten by hand.`);
      }
      setTailorNote(notes.join(" ") || null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      setTailorError(
        /server action|older or newer deployment/i.test(msg)
          ? "This page is out of date after an update — reload it, then try again."
          : "Couldn't reach the model. Try again.",
      );
    } finally {
      setTailorBusy(false);
    }
  }

  // An attached photo framed: it's stored, framed, and the framed copy replaces the attachment (attached on submit like
  // an AI image, with the Headline button to change its words).
  async function frameFile(i: number) {
    const f = files[i];
    if (!f) return;
    setFraming(`file:${i}`);
    setGenError(null);
    try {
      const fd = new FormData();
      fd.set("file", f);
      fd.set("headline", genHeadline);
      fd.set("text", text);
      const res = await frameUploadedPhotoAction(fd);
      if (!res.ok) { setGenError(res.error); return; }
      const next = files.filter((_, j) => j !== i);
      setFiles(next);
      syncInput(baseInput.current, next);
      say(res.key, slideWords({ heading: res.headline ?? "", text: words[fileId(f)] ?? "" }));
      setGenImages((g) => [...g, { key: res.key, url: res.url, provider: "your photo", baseKey: res.baseKey, frame: res.frame, headline: res.headline }].slice(0, 4));
    } catch {
      setGenError("Couldn't add the frame — try again.");
    } finally {
      setFraming(null);
    }
  }

  // A picture Compose already holds (a Media library image, or an AI image made without its frame) framed in place.
  async function frameStored(key: string) {
    setFraming(key);
    setGenError(null);
    try {
      const res = await frameStoredPhotoAction({ key, headline: genHeadline, text });
      if (!res.ok) { setGenError(res.error); return; }
      say(res.key, slideWords({ heading: res.headline ?? "", text: words[key] ?? "" }));
      setGenImages((prev) => prev.map((g) => (g.key === key ? { ...g, key: res.key, url: res.url, baseKey: res.baseKey, frame: res.frame, headline: res.headline } : g)));
    } catch {
      setGenError("Couldn't add the frame — try again.");
    } finally {
      setFraming(null);
    }
  }

  async function saveHeadline() {
    if (!headlineEdit) return;
    const img = genImages.find((g) => g.key === headlineEdit.key);
    if (!img?.baseKey) return;
    setHeadlineEdit({ ...headlineEdit, busy: true, error: null });
    try {
      const res = await reframeComposerImageAction({ baseKey: img.baseKey, headline: headlineEdit.value });
      if (res.ok) {
        say(res.key, reheaded(words[img.key] ?? "", img.headline, res.headline));
        setGenImages((prev) => prev.map((g) => (g.key === img.key ? { ...g, key: res.key, url: res.url, frame: res.frame, headline: res.headline } : g)));
        setHeadlineEdit(null);
      } else {
        setHeadlineEdit((h) => (h ? { ...h, busy: false, error: res.error } : h));
      }
    } catch {
      setHeadlineEdit((h) => (h ? { ...h, busy: false, error: "Couldn't change the headline — try again." } : h));
    }
  }

  async function generateAiImage() {
    setGenBusy(true);
    setGenError(null);
    setGenNote(null);
    try {
      const squareFirst = new Set(["instagram", "pinterest", "tiktok"]);
      const square = accounts.some((a) => selected.has(a.id) && squareFirst.has(a.provider.toLowerCase()));
      const res = await generateComposerImageAction({ text, guidance: genGuidance, square, style: genStyle, frame: genFrame, headline: genHeadline });
      if (res.ok) {
        // Its headline is known; what the picture itself shows is for a person, or "Describe it".
        if (res.headline) say(res.key, slideWords({ heading: res.headline, text: "" }));
        setGenImages((g) => [...g, { key: res.key, url: res.url, provider: res.provider, baseKey: res.baseKey, frame: res.frame, headline: res.headline, style: res.style }].slice(0, 4));
        setGenNote(res.note);
      } else {
        setGenError(res.error);
      }
    } catch {
      setGenError("Image generation failed — try again.");
    } finally {
      setGenBusy(false);
    }
  }

  // What each network will be SENT (E-SOC-09), built the way lib/social/publish.ts
  // builds it: links tagged (the campaign's own tag first), then — where a first
  // comment exists — links moved out of the caption into it. Counting and the
  // previews read this, so a counter can't pass a post the send would refuse.
  const campaignUtm = campaigns.find((c) => c.id === campaignId)?.utmCampaign?.trim() ?? "";
  const utmCfg = utm ? (campaignUtm ? { ...utm, campaign: campaignUtm } : utm) : null;
  const tag = (t: string, p: string) => (utmCfg ? applyUtm(t, utmCfg, p) : t);
  const sendFor = (p: string): { text: string; comment: string | null } => {
    let out = tag(effectiveText(p), p);
    const takesComment = supportsFirstComment(p, subFormats[p] || null);
    const own = ((customizing.has(p) ? ownComments[p] : "") || firstComment).trim();
    let comment = takesComment && own ? tag(own, p) : null;
    if (linkToComment && takesComment) {
      const { caption, links } = splitLinks(out);
      if (links.length && caption) {
        out = caption;
        comment = [links.join("\n"), comment].filter(Boolean).join("\n\n");
      }
    }
    return { text: out, comment };
  };
  const anyOver = selectedProviders.some((p) => tooLong(p, sendFor(p).text, fields.threads[p]));
  // Over-limit blocks SENDING (the network would refuse) but never PARKING:
  // "save as draft and trim later" is the whole point of drafts. Editing an
  // existing post with when="draft" is the same parking action.
  const overBlocks = anyOver && when !== "draft";
  // TikTok has no default audience by its own rules — a send without one is
  // refused here AND on the server (platform-options.tiktokRefusal).
  const tiktokSelected = selectedProviders.includes("TIKTOK");
  const tiktokBlocks = tiktokSelected && when !== "draft" && !tiktok.privacy;
  const brandedSelfOnly = tiktokSelected && tiktok.commercial === "brand_content" && tiktok.privacy === "SELF_ONLY";
  // A poll with one choice, a username that isn't one: said here, since a refused save loses the files picked.
  const extrasBlock = when === "draft" ? null : selectedProviders
    .map((p) => extrasProblem(p, networkFor(p)?.label ?? p, { ...extrasFromFields(fields, p), thread: fields.threads[p] }, sendFor(p).text, subFormats[p] === "story"))
    .find(Boolean) ?? null;
  const firstCommentProviders = selectedProviders.filter((p) => FIRST_COMMENT_NETWORKS.has(p.toLowerCase()));
  const topic = topics.find((t) => t.id === topicId);

  // ── Hashtags (2026-11-21) ──
  // The networks the suggestions are pitched at: the ticked ones, else every connected one.
  const tagProviders = (selectedProviders.length ? selectedProviders : [...new Set(accounts.map((a) => a.provider.toUpperCase()))]).map((p) => p.toLowerCase());
  const tagWords = text.replace(TAG_RE, " ").replace(/https?:\/\/\S+/g, " ").trim();
  const enoughForTags = tagWords.length >= 40 || Boolean(topicId);
  async function suggestTags() {
    tagAsked.current = true;
    setTagBusy(true);
    setTagNote(null);
    try {
      const r = await suggestHashtagsAction({ text, topicId: topicId || null, providers: tagProviders });
      if (r.ok) {
        setTagList(r.tags);
        setTagAdvice({ text: r.advice, count: r.addCount });
      } else {
        setTagNote(r.error);
      }
    } catch {
      setTagNote("Hashtags couldn't be suggested — try Refresh.");
    } finally {
      setTagBusy(false);
    }
  }
  // Asked once by themselves, a moment after typing pauses with enough to go on; Refresh asks again.
  useEffect(() => {
    if (tagAsked.current || !enoughForTags) return;
    const t = setTimeout(() => { if (!tagAsked.current) void suggestTags(); }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the pause restarts on every edit; suggestTags reads the latest text
  }, [enoughForTags, text, topicId]);

  // ── Preview as posted (2026-11-21) ──
  /** What a network's post shows: its own new files, else its own saved ones, else the base — new, then the post's own. */
  const previewMediaFor = (p: string): PreviewMedia[] => {
    if (customizing.has(p) && (variantFiles[p]?.length ?? 0) > 0) return previewImagesFor(p);
    const ownSaved = customizing.has(p) ? initial?.ownMediaPreview?.[p] : undefined;
    if (ownSaved?.length) return saved(ownSaved);
    const fresh = previewImagesFor(p);
    if (fresh.length) return fresh;
    return editing && !clearMedia ? saved(initial?.existingMediaPreview ?? []) : [];
  };
  /** One post per network: the ticked ones, else every connected one, else the main networks (nothing connected yet). */
  const previewPosts = (): PreviewPost[] => {
    const connected = [...new Set(accounts.map((a) => a.provider.toUpperCase()))];
    const list = selectedProviders.length ? selectedProviders : connected.length ? connected : ["LINKEDIN", "FACEBOOK", "INSTAGRAM", "TWITTER"];
    return list.map((p) => {
      const account = accounts.find((a) => a.provider.toUpperCase() === p && selected.has(a.id)) ?? accounts.find((a) => a.provider.toUpperCase() === p);
      const sent = sendFor(p);
      const fmt = subFormats[p];
      const extras = extrasFromFields(fields, p);
      const alone = Boolean(extras.poll || extras.document);
      return {
        provider: p,
        accountName: account?.name ?? null,
        handle: account?.handle ?? null,
        text: sent.text,
        ownText: customizing.has(p) && !!variants[p]?.trim() && variants[p].trim() !== text.trim(),
        comment: sent.comment,
        media: alone ? [] : previewMediaFor(p),
        extras: extrasLines(p, extras, sent.text),
        subFormat: fmt === "story" || fmt === "reel" ? fmt : p === "INSTAGRAM" && fields.instagramTrial ? "reel" : null,
        trial: p === "INSTAGRAM" && !!fields.instagramTrial && fmt !== "story",
        title: p === "YOUTUBE" ? fields.youtubeTitle.trim() || null : p === "PINTEREST" ? fields.pinterestTitle.trim() || null : null,
        thread: threadFor(p, sent.text, fields.threads[p]),
        unselected: accounts.length > 0 && !selectedProviders.includes(p),
      };
    });
  };

  // ── Add link (2026-11-21) ──
  function insertLink(raw: string) {
    const url = raw.trim();
    if (!/^https?:\/\/[^\s<>"']+\.[^\s<>"']+$/i.test(url)) {
      setLinkError("Paste a full address, starting with https://");
      return;
    }
    // Where the cursor was, or at the end — above a closing line of hashtags, so the tags stay last.
    const at = caret.current;
    setText((prev) => insertLinkAt(prev, url, at));
    setLinkOpen(false);
    setLinkUrl("");
    setLinkQuery("");
    setLinkError(null);
  }

  /** B / I on the base text: style the selection, or the whole text when nothing is selected. */
  function applyStyle(kind: "bold" | "italic") {
    const el = textRef.current;
    const start = el?.selectionStart ?? 0;
    const end = el?.selectionEnd ?? 0;
    if (start === end) {
      setText((t) => styleText(t, kind));
      return;
    }
    setText((t) => t.slice(0, start) + styleText(t.slice(start, end), kind) + t.slice(end));
  }

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const toggleCustom = (provider: string) =>
    setCustomizing((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) {
        next.delete(provider);
        setVariants((v) => { const c = { ...v }; delete c[provider]; return c; });
        setVariantFiles((v) => { const c = { ...v }; delete c[provider]; return c; });
        syncInput(variantInputs.current[provider], []);
      } else {
        next.add(provider);
        setVariants((v) => ({ ...v, [provider]: text })); // seed from base
      }
      return next;
    });

  // No accounts connected: the composer still works, in DRAFT-ONLY mode — the
  // CSV import and autogen already create account-less drafts, and the page's
  // own banner promises "you can still write and save drafts" (it used to lie:
  // this early-returned a dead card, caught in the 2026-08-25 walkthrough).
  // Send/schedule/queue need somewhere to send, so only Save-as-draft is
  // offered until an account exists.
  const noAccounts = accounts.length === 0;

  // ── The one send button (2026-12-05) ──
  // The ticked networks the post is too long for, named under the message.
  const overNames = selectedProviders
    .filter((p) => tooLong(p, sendFor(p).text, fields.threads[p]))
    .map((p) => networkFor(p)?.label ?? p);
  // What the button's menu offers — the same choices, on the same conditions, the radios had: a new post can go
  // out now or on a date once an account exists; an existing post is saved, never sent from here; the queue only
  // when it has a free slot; the best time only when one was measured.
  type When = typeof when;
  const whenCtx: WhenContext = { editing, hasAccounts: !noAccounts, hasFreeSlot: Boolean(queue?.nextFree), hasOptimal: Boolean(optimalPick) };
  const whenWords: Record<When, { label: string; hint: string }> = {
    queue: { label: "Add to queue", hint: `The next free slot: ${queue?.nextFree ?? ""}` },
    now: { label: "Post now", hint: "Sent to the ticked profiles straight away" },
    schedule: { label: "Schedule", hint: "On a date and time you pick" },
    optimal: { label: "Schedule at the best time", hint: optimalPick?.label ?? "" },
    draft: { label: editing ? "Keep as draft" : "Save as draft", hint: "Nothing is sent" },
  };
  const sendChoices: Array<{ value: When; label: string; hint: string }> = WHEN_ORDER
    .filter((w) => whenAllowed(w, whenCtx))
    .map((w) => ({ value: w, ...whenWords[w] }));
  // ── Kept in this browser (2026-12-18, lib/social/composer-keep.ts) ──
  // Everything a person changed, saved as it changes and on leaving; brought back when the screen opens again.
  const deviceFiles = files.length + (fields.documentPicked ? 1 : 0) + Object.values(variantFiles).reduce((n, fs) => n + fs.length, 0);
  // A picture taken off the post takes its words along; a file from the device may be picked again, and finds them.
  const typedWords = Object.fromEntries(Object.entries(words).filter(([id]) => id.startsWith("file:") || described.some((d) => d.id === id)));
  const snapshot: KeptState = {
    selected: [...selected], text, topicId, campaignId, evergreen, recycleEveryDays, variants,
    customizing: [...customizing], when, scheduledAt, category, categoryNew, firstComment, linkToComment, ownComments,
    subFormats, tiktok, fields, watermark, clearMedia, images: genImages.map((g) => ({ ...g })), deviceFiles,
    ...(Object.keys(typedWords).length ? { words: typedWords } : {}),
  };
  // The screen as it opened: nothing is kept until something differs from it.
  const [start] = useState(snapshot);
  const storeKey = keep ? keepStorageKey(keep.key) : null;
  const latest = useRef(snapshot);
  useEffect(() => { latest.current = snapshot; });
  /** When the form was sent: a kept post marked so is let go on the next visit, unless that visit is an error. */
  const sentAt = useRef<number | null>(null);
  /** This screen wrote what is kept, so going back to how it opened removes it (never someone else's offer). */
  const wrote = useRef(false);
  /** Discarded: nothing more is written by this screen. */
  const dropped = useRef(false);
  const [keptNote, setKeptNote] = useState<
    | { kind: "restored"; line: string; files: string | null }
    | { kind: "offer"; entry: KeptEntry; line: string }
    | { kind: "stale" }
    | null
  >(null);
  const keepVersion = keep?.version;
  const keepFailed = keep?.failed;
  const saveKept = useCallback(() => {
    if (!storeKey || dropped.current) return;
    try {
      const e = entryToKeep(latest.current, start, { now: Date.now(), version: keepVersion, sentAt: sentAt.current });
      if (e) {
        localStorage.setItem(storeKey, JSON.stringify(e));
        wrote.current = true;
      } else if (wrote.current) {
        localStorage.removeItem(storeKey);
        wrote.current = false;
      }
    } catch { /* storage full or blocked: nothing is kept */ }
  }, [storeKey, start, keepVersion]);
  /** A kept state put back on the screen, fitted to it as it is now. */
  const applyKept = (k: KeptState) => {
    const s = fitKept(k, {
      accountIds: accounts.map((a) => a.id), topicIds: topics.map((t) => t.id), campaignIds: campaigns.map((c) => c.id),
      when: whenCtx, startWhen: start.when,
    });
    setSelected(new Set(s.selected)); setText(s.text); setTopicId(s.topicId); setCampaignId(s.campaignId);
    setEvergreen(s.evergreen); setRecycleEveryDays(s.recycleEveryDays); setVariants(s.variants);
    setCustomizing(new Set(s.customizing)); setWhen(s.when as When); setScheduledAt(s.scheduledAt); setCategory(s.category);
    setCategoryNew(s.categoryNew); setFirstComment(s.firstComment); setLinkToComment(s.linkToComment);
    setOwnComments(s.ownComments); setSubFormats(s.subFormats); setTiktok(s.tiktok); setFields(s.fields ?? NO_FIELDS);
    setWatermark(watermarkAvailable ? s.watermark : ""); setClearMedia(s.clearMedia);
    setGenImages(s.images.map((g) => ({ ...g, frame: g.frame as FrameLayout | undefined })));
    setFiles([]); setVariantFiles({}); setWords(s.words ?? {});
  };
  const restoredNote = (entry: KeptEntry, now: number) => ({
    kind: "restored" as const,
    line: restoredLine(entry, { editing, now }),
    files: filesLine(entry.state.deviceFiles),
  });
  // As the screen opens: what was kept is read before anything is written.
  useEffect(() => {
    if (!storeKey) return;
    try {
      const { entry, now } = openKept(storeKey);
      const seeded = Boolean(seed) || preloadMedia.length > 0;
      const c = restoreCase(entry, { start, version: keepVersion, failed: keepFailed, seeded });
      if (c === "drop" || c === "stale") localStorage.removeItem(storeKey);
      // Reading what this browser kept can only happen after the screen is on it (the server has no storage), so the
      // state is set here, once, as the screen opens.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
      if (c === "stale") setKeptNote({ kind: "stale" });
      if (c === "restore" && entry) {
        applyKept(entry.state);
        setKeptNote(restoredNote(entry, now));
      }
      if (c === "offer" && entry) setKeptNote({ kind: "offer", entry, line: offerLine(entry, now) });
    } catch { /* storage blocked: nothing to bring back */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the screen opens
  }, []);
  // Saved a moment after each change; a change after sending means the send didn't take it away.
  const snapJson = stableJson(snapshot);
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) { opened.current = true; return; }
    sentAt.current = null;
    const t = setTimeout(saveKept, 400);
    return () => clearTimeout(t);
  }, [snapJson, saveKept]);
  // Compose came back with an error while still on screen: what was sent stays kept.
  useEffect(() => {
    if (keepFailed && sentAt.current) { sentAt.current = null; saveKept(); }
  }, [keepFailed, saveKept]);
  // And on leaving: another tab, another page, or the browser closing.
  useEffect(() => {
    const flush = () => saveKept();
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [saveKept]);
  const discardKept = () => {
    dropped.current = true;
    try { if (storeKey) localStorage.removeItem(storeKey); } catch { /* nothing to remove */ }
    onDiscard?.();
  };

  // A shared account: another workspace's post within the hour of the time picked here.
  const besideWall = beside.map((b) => ({ ...b, at: wall(b.at).toISOString() }));
  const goesAt = when === "schedule" ? scheduledAt : when === "optimal" ? optimalPick?.at ?? "" : "";
  const close = goesAt ? closeTo(wall(goesAt), [...selected], besideWall) : null;
  const sendTip = when === "now" ? SOCIAL_TIPS.postNow : when === "schedule" ? SOCIAL_TIPS.schedule : when === "queue" ? SOCIAL_TIPS.queue : null;
  const whenLine =
    when === "queue" ? (queue?.nextAt && closeTo(wall(queue.nextAt), [...selected], besideWall)
      ? "Goes out in the next free slot an hour or more away from another workspace's post on the same account."
      : `Goes out in the next free slot: ${queue?.nextFree ?? "none is free"}.`)
    : when === "now" ? "Goes out to the ticked profiles as soon as you press the button."
    : when === "schedule" ? `Goes out on the date and time you set${queue?.timeZone ? `, in ${queue.timeZone}` : ""}.`
    : when === "optimal" ? `Goes out at the best measured time: ${optimalPick?.label ?? "not measured yet"}.`
    : editing ? "Stays a draft. Nothing is sent." : "Saved to Drafts. Nothing is sent.";

  return (
    <form data-elsie="social-composer" action={editing ? updateSocialPostAction : createSocialPostAction} className="card mb-4 @container"
      onSubmit={(e) => {
        if (tooBig) { e.preventDefault(); return; }
        sentAt.current = Date.now();
        saveKept();
      }}>
      {editing && <input type="hidden" name="id" value={initial!.id} />}
      {editing && back && <input type="hidden" name="back" value={back} />}
      {/* Tells the save which networks are customized, so "Use base" can clear a
          network's own image (SOC-18). Older tabs without it keep the old rule. */}
      {editing && <input type="hidden" name="perNetworkMarks" value="1" />}
      {keptNote && (
        <div className="mb-3 rounded-lg px-3 py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1" role="status" data-kept-note={keptNote.kind}
          style={{ background: keptNote.kind === "stale" ? "var(--amber-soft)" : "var(--blue-soft)", color: keptNote.kind === "stale" ? "var(--amber-on)" : "var(--blue-on)" }}>
          {keptNote.kind === "restored" && (
            <>
              <span>{keptNote.line}{keptNote.files ? ` ${keptNote.files}` : ""}</span>
              <button type="button" className="underline font-semibold" onClick={discardKept} data-kept-discard>
                {editing ? "Discard these changes" : "Discard it"}
              </button>
            </>
          )}
          {keptNote.kind === "offer" && (
            <>
              <span>{keptNote.line}</span>
              <button type="button" className="underline font-semibold" data-kept-open
                onClick={() => { applyKept(keptNote.entry.state); setKeptNote(restoredNote(keptNote.entry, Date.now())); }}>
                Open it instead
              </button>
            </>
          )}
          {keptNote.kind === "stale" && <span>{STALE_LINE}</span>}
          <button type="button" aria-label="Close this note" className="ml-auto" onClick={() => setKeptNote(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1fr)_22rem] items-start">
      {/* LEFT — the writing, top to bottom: who it goes to, the message, what to attach, the options, and the one
          button that sends it. */}
      <div className="flex flex-col gap-3 min-w-0" data-composer-write>
      {/* Account picker */}
      <div>
        <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] mb-1.5 flex items-center gap-1.5">
          Post to <HelpTip text={SOCIAL_TIPS.postTo} side="bottom" wide />
          {accounts.length > 1 && (
            <span className="normal-case tracking-normal inline-flex items-center gap-2 ml-2">
              <button type="button" className="underline" onClick={() => setSelected(new Set(accounts.map((a) => a.id)))}>Select all</button>
              <button type="button" className="underline" onClick={() => setSelected(new Set())}>Clear all</button>
            </span>
          )}
          {accounts.length > 1 && !editing && (
            <button type="button" className="normal-case tracking-normal underline ml-2 disabled:opacity-50" onClick={() => void saveDefault()} disabled={savingDefault}
              title="New posts you write here start with these accounts ticked — just for you" data-save-default>
              {savingDefault ? "Saving…" : selected.size ? "Make this my default" : "Clear my default"}
            </button>
          )}
          {defaultNote && <span className="normal-case tracking-normal ml-2" style={{ color: "var(--green-on)" }} role="status">{defaultNote}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {accounts.map((a) => {
            const net = networkFor(a.provider);
            const on = selected.has(a.id);
            return (
              <label key={a.id} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer text-xs font-semibold transition-colors"
                style={on ? { borderColor: net?.color ?? "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)" } : { borderColor: "var(--line-2)" }}>
                <input type="checkbox" name="accountIds" value={a.id} checked={on} onChange={() => toggle(a.id)} className="sr-only" />
                <span className="w-2 h-2 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
                {net?.label ?? a.provider}
                <span className="text-[var(--mute)] font-normal truncate max-w-[140px]">{a.name}</span>
                {a.from && <span className="text-micro font-normal px-1 py-0.5 rounded" style={{ background: "var(--panel)", color: "var(--slate)" }} title={`${a.from} shares this account: the post goes out as theirs, and comments are answered there`} data-lent>from {a.from}</span>}
              </label>
            );
          })}
        </div>
      </div>

      {/* The message — FIRST since 2026-12-05 (the owner's "I love the new design"): it is what a person came to
          write, so only "Post to" sits above it. Topic, campaign, category, watermark and evergreen are the Options
          row under it. */}
      <div>
        <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] mb-1 flex items-center gap-2">
          Message
          {selectedProviders.length > 1 && <span className="normal-case tracking-normal font-sans">the base post — every network you don&apos;t customize uses it</span>}
          <span className="flex-1" />
          {/* type="button" is load-bearing — these sit inside the form. */}
          <button type="button" className="btn sm !px-2 !py-0.5 normal-case tracking-normal inline-flex items-center gap-1" aria-expanded={linkOpen}
            onClick={() => { setLinkOpen((o) => !o); setLinkError(null); }} title="Put a link in the post — any address, or one of your published articles" data-add-link-toggle>
            <Link2 className="w-3.5 h-3.5" /> Add link
          </button>
          <button type="button" className="btn sm !px-1.5 !py-0.5 font-bold normal-case" onClick={() => applyStyle("bold")} title="Bold the selection (or all the text). No network takes markup, so this uses styled Unicode letters — sparingly: screen readers may spell them out.">B</button>
          <button type="button" className="btn sm !px-1.5 !py-0.5 italic normal-case" onClick={() => applyStyle("italic")} title="Italicise the selection (or all the text), as styled Unicode letters — sparingly.">I</button>
        </div>
        <textarea
          ref={textRef}
          name="text"
          value={text}
          // The cursor is remembered on every edit and selection, so "Add link" puts the link where the person was.
          onChange={(e) => { setText(e.target.value); caret.current = e.target.selectionStart; }}
          onSelect={(e) => { caret.current = e.currentTarget.selectionStart; }}
          rows={6}
          placeholder="What do you want to share?"
          className="w-full border border-[var(--line-2)] rounded-lg p-2.5 text-sm resize-y"
        />
        {/* What was typed, and which ticked network it is too long for — the cards beside it count each one as sent. */}
        <div className="flex justify-end gap-2 font-mono text-2xs text-[var(--mute)]" data-message-count>
          <span>{text.length} typed</span>
          {overNames.length > 0 && <span style={{ color: "var(--rose-on)" }}>over the limit on {overNames.join(", ")}</span>}
        </div>
        {/* Add link (2026-11-21): typed, or one of the workspace's published articles; it goes where the cursor
            was, or at the end (before a closing line of hashtags). Tagging and "move links to the first comment"
            apply to it at send like any link. */}
        {linkOpen && (
          <div className="mt-1.5 mb-1 p-2.5 rounded-lg border border-[var(--line-2)] flex flex-col gap-2" data-add-link>
            <div className="flex flex-wrap items-center gap-2">
              <input type="url" inputMode="url" value={linkUrl} onChange={(e) => { setLinkUrl(e.target.value); setLinkError(null); }} autoFocus
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); insertLink(linkUrl); } if (e.key === "Escape") { e.preventDefault(); setLinkOpen(false); } }}
                placeholder="https://…" aria-label="Link address" className="flex-1 min-w-[200px] border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs" data-add-link-url />
              <button type="button" className="btn sm" onClick={() => insertLink(linkUrl)} disabled={!linkUrl.trim()} data-add-link-insert>Insert</button>
              <button type="button" className="text-2xs underline" onClick={() => setLinkOpen(false)}>Cancel</button>
            </div>
            {linkError && <p className="text-2xs m-0" style={{ color: "var(--rose-on)" }} role="alert">{linkError}</p>}
            {pages.length > 0 && (
              <div data-add-link-pages>
                <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Or a page of your website</span>
                <div className="flex flex-col gap-0.5 max-h-40 overflow-y-auto mt-1">
                  {pages.map((p) => (
                    <button key={p.url} type="button" onClick={() => insertLink(p.url)} className="text-left px-2 py-1 rounded-md hover:bg-[var(--zebra)] text-xs min-w-0" title={p.url}>
                      {p.title && <span className="font-semibold">{p.title}</span>} <span className="text-[var(--mute)] text-2xs">{p.url.replace(/^https?:\/\//, "")}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {articles.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Or one of your articles</span>
                  {articles.length > 6 && (
                    <input value={linkQuery} onChange={(e) => setLinkQuery(e.target.value)} placeholder="Find an article" aria-label="Find an article"
                      className="border border-[var(--line-2)] rounded-lg px-2 py-0.5 text-2xs w-44" />
                  )}
                </div>
                <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto" data-add-link-articles>
                  {articles.filter((a) => !linkQuery.trim() || a.title.toLowerCase().includes(linkQuery.trim().toLowerCase())).slice(0, 12).map((a) => (
                    <button key={a.url} type="button" onClick={() => insertLink(a.url)} className="text-left px-2 py-1 rounded-md hover:bg-[var(--zebra)] text-xs min-w-0" title={a.url}>
                      <span className="font-semibold">{a.title}</span> <span className="text-[var(--mute)] text-2xs">{a.url.replace(/^https?:\/\//, "")}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* Why there's no list (2026-11-22): the picker offers only articles with a live web address saved;
                since 2026-11-23 the note names Add live link, which saves a missing one. */}
            {articles.length === 0 && (
              <p className="text-2xs text-[var(--mute)] m-0" data-add-link-none>
                {unlinkedArticles > 0
                  ? `None of your ${unlinkedArticles === 1 ? "published article has" : `${unlinkedArticles} published articles have`} a web address in Publisher yet, so there's none to pick. An admin can add the address with Add live link, under Articles or in the article's Going out group, and it's offered here from then on.`
                  : "Your published articles are offered here once one has a web address, so you can link to it in a click."}
              </p>
            )}
            <p className="text-micro text-[var(--mute)] m-0">
              {utmCfg?.enabled ? "Tracking tags are added when the post goes out. " : ""}X, LinkedIn, Facebook and Threads turn a link into a card when the post has no picture —
              Preview shows the card.
            </p>
          </div>
        )}
        {/* Saved snippets (E-SOC-10): one click puts the text where the cursor is
            (or at the end). Those for another category are left out. */}
        {snippets.some((s) => !s.category || s.category === category) && (
          <div className="flex flex-wrap items-center gap-1" data-snippets>
            <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Insert</span>
            {snippets.filter((s) => !s.category || s.category === category).map((s) => (
              <button key={s.id} type="button" title={s.body.slice(0, 200)}
                onClick={() => {
                  const el = textRef.current;
                  const at = el && document.activeElement === el ? el.selectionStart : null;
                  setText((prev) => (at == null ? (prev ? `${prev.replace(/\s+$/, "")}${/\n/.test(s.body) ? "\n\n" : " "}${s.body}` : s.body) : prev.slice(0, at) + s.body + prev.slice(at)));
                }}
                className="inline-flex items-center gap-1 text-2xs font-mono px-1.5 py-0.5 rounded-full border border-[var(--line-2)] hover:border-[var(--accent)]">
                <Plus className="w-2.5 h-2.5" /> {s.name}
              </button>
            ))}
          </div>
        )}
        {/* Hashtags from the brand and the Topic (2026-11-21): suggested by themselves once the post has a sentence
            or two (or a Topic), as chips — nothing goes into the post until one is clicked or "Add top N". */}
        <div className="flex flex-wrap items-center gap-1 mt-1.5" data-hashtags>
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] inline-flex items-center gap-1">
            <Hash className="w-3 h-3" /> Hashtags
          </span>
          {tagBusy && (
            <span className="text-2xs text-[var(--mute)] inline-flex items-center gap-1" role="status">
              <Loader2 className="w-3 h-3 animate-spin" /> Suggesting from your brand{topic ? ` and “${topic.name}”` : ""}…
            </span>
          )}
          {!tagBusy && tagList.map((t) => {
            const on = tagsIn(text).has(t.tag.toLowerCase());
            return (
              <button key={t.tag} type="button" aria-pressed={on} data-hashtag={t.tag}
                onClick={() => setText((prev) => (on ? removeTag(prev, t.tag) : appendTags(prev, [t.tag])))}
                title={on ? "In the post — click to take it out" : `${TAG_KIND[t.kind]} — click to add it at the end`}
                className="inline-flex items-center gap-1 text-2xs font-mono px-1.5 py-0.5 rounded-full border"
                style={on ? { borderColor: "var(--accent)", background: "var(--accent-soft)", color: "var(--accent-on)" } : { borderColor: "var(--line-2)" }}>
                {on ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />} {t.tag}
                {t.kind === "brand" && <span className="text-micro opacity-70">brand</span>}
              </button>
            );
          })}
          {!tagBusy && tagList.length > 0 && tagAdvice && (
            <button type="button" className="btn sm !px-2 !py-0.5" title={tagAdvice.text} data-hashtags-add
              onClick={() => setText((prev) => appendTags(prev, tagList.slice(0, tagAdvice.count).map((t) => t.tag)))}>
              Add top {tagAdvice.count}
            </button>
          )}
          {!tagBusy && (enoughForTags || tagList.length > 0) && (
            <button type="button" className="text-2xs underline inline-flex items-center gap-1" onClick={() => void suggestTags()} data-hashtags-refresh>
              {tagList.length ? <><RefreshCw className="w-3 h-3" /> Refresh</> : "Suggest"}
            </button>
          )}
          {!tagBusy && !enoughForTags && tagList.length === 0 && (
            <span className="text-2xs text-[var(--mute)]">suggested from your brand once the post has a sentence or two, or a Topic</span>
          )}
        </div>
        {tagNote && <p className="text-micro m-0" style={{ color: "var(--amber-on)" }} role="status">{tagNote}</p>}
        {!tagBusy && tagAdvice && tagList.length > 0 && (
          <p className="text-micro text-[var(--mute)] m-0">{tagAdvice.text}. They go on the base post; a network you customize keeps its own text.</p>
        )}
        {/* This textarea is CONTROLLED, so accepting a draft has to go through
            the prototype value setter — see the note in AiAssist.accept(). */}
        <AiAssist field="social.post" target="text" label="Draft this post" />
        {/* Base media */}
        <div className="flex items-center gap-2 flex-wrap mt-2">
          <label className="btn sm cursor-pointer">
            <ImagePlus className="w-4 h-4" /> Add image or video
            <input ref={baseInput} type="file" name="media" accept={MEDIA_ACCEPT} multiple className="sr-only"
              onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))} />
          </label>
          {/* AI image — generated from the post text, PROPOSED as a removable
              chip; nothing attaches until the form is submitted. type="button"
              is load-bearing (inside the form), and it is a SIBLING of the
              label above, never nested. */}
          <button
            type="button"
            className="btn sm"
            disabled={genBusy || genImages.length >= 4}
            onClick={generateAiImage}
            title="Generate an image from the post text"
          >
            {genBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {genBusy ? "Generating…" : "AI image"}
          </button>
          <input
            value={genGuidance}
            onChange={(e) => setGenGuidance(e.target.value)}
            maxLength={300}
            placeholder="Optional style hint (e.g. flat illustration, brand colors)"
            className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs min-w-56 flex-1 max-w-md"
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!genBusy) void generateAiImage(); } }}
          />
        </div>
        {/* The next AI image's style and frame (2026-11-23, Brand → Post images). Selects and inputs are siblings, never inside a label. */}
        <div className="flex items-center gap-2 flex-wrap mt-1.5 text-xs" data-ai-image-options>
          <select value={genStyle} onChange={(e) => setGenStyle(e.target.value)} aria-label="Style of the AI image"
            className="border border-[var(--line-2)] rounded-lg px-1.5 py-1 text-xs">
            <option value="">Style: {imageStyleLabel(imageStyle)} (this workspace&apos;s)</option>
            {IMAGE_STYLES.map((st) => <option key={st.id} value={st.id}>Style: {st.label}</option>)}
          </select>
          {frameLayout !== "off" && (
            <>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={genFrame} onChange={(e) => setGenFrame(e.target.checked)} />
                Branded frame <span className="text-[var(--mute)]">({frameLabel(frameLayout).toLowerCase()})</span>
              </label>
              {genFrame && frameHasHeadline(frameLayout) && (
                <input value={genHeadline} onChange={(e) => setGenHeadline(e.target.value)} maxLength={HEADLINE_MAX}
                  placeholder="Headline on the image (blank = written from the post)" aria-label="Headline on the image"
                  className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs min-w-56 flex-1 max-w-md" />
              )}
            </>
          )}
        </div>
        {files.length > 0 && (
          <div className="flex items-start gap-2 flex-wrap mt-2">
            {files.map((f, i) => (
              <FileThumb key={i} file={f} url={fileUrls[i]}
                onRemove={() => { const next = files.filter((_, j) => j !== i); setFiles(next); syncInput(baseInput.current, next); }}
                onFrame={frameLayout !== "off" && !isVideoFile(f) && f.type !== "image/gif" ? () => void frameFile(i) : undefined}
                framing={framing === `file:${i}`} />
            ))}
          </div>
        )}
        {genError && (
          <p className="text-2xs mt-1" style={{ color: "var(--amber-on)" }}>{genError}</p>
        )}
        {genNote && (
          <p className="text-2xs mt-1" style={{ color: "var(--amber-on)" }} data-ai-image-note>{genNote}</p>
        )}
        {genImages.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap mt-2">
            {genImages.map((g, i) => (
              <span key={g.key} className="relative inline-block">
                <input type="hidden" name="generatedKeys" value={g.key} />
                {g.video ? (
                  <video src={g.url} muted preload="metadata" className="h-20 w-20 rounded-lg object-cover border border-[var(--line)] bg-black" data-attached-video="" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={g.url} alt={`AI image ${i + 1}`} className="h-20 w-20 rounded-lg object-cover border border-[var(--line)]" />
                )}
                <span className="absolute bottom-0.5 left-0.5 font-mono text-micro px-1 rounded" style={{ background: "var(--panel)", color: "var(--mute)" }}>
                  {g.provider}
                </span>
                {frameLayout !== "off" && !g.video && (!g.frame || g.frame === "off") && (
                  <button
                    type="button"
                    onClick={() => void frameStored(g.key)}
                    disabled={framing === g.key}
                    data-add-frame
                    className="absolute bottom-0.5 right-0.5 rounded px-1 font-mono text-micro border border-[var(--line-2)]"
                    style={{ background: "var(--panel)" }}
                    title="Put this workspace's branded frame on this picture (the headline box above, or one written from the post)"
                  >
                    {framing === g.key ? "Framing…" : "Add frame"}
                  </button>
                )}
                {g.baseKey && g.frame && frameHasHeadline(g.frame) && (
                  <button
                    type="button"
                    onClick={() => setHeadlineEdit({ key: g.key, value: g.headline ?? "", busy: false, error: null })}
                    className="absolute bottom-0.5 right-0.5 rounded px-1 font-mono text-micro border border-[var(--line-2)]"
                    style={{ background: "var(--panel)" }}
                    title={g.headline ? `Headline: ${g.headline}` : "Change the headline"}
                  >
                    Headline
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Remove AI image ${i + 1}`}
                  onClick={() => { setGenImages((prev) => prev.filter((x) => x.key !== g.key)); if (headlineEdit?.key === g.key) setHeadlineEdit(null); }}
                  className="absolute -top-1.5 -right-1.5 rounded-full p-0.5 border border-[var(--line-2)]"
                  style={{ background: "var(--panel)" }}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        {headlineEdit && (
          <div className="flex items-center gap-2 flex-wrap mt-2 text-xs" data-headline-edit>
            <input value={headlineEdit.value} autoFocus maxLength={HEADLINE_MAX} aria-label="New headline for the image"
              onChange={(e) => setHeadlineEdit({ ...headlineEdit, value: e.target.value, error: null })}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (!headlineEdit.busy) void saveHeadline(); } if (e.key === "Escape") setHeadlineEdit(null); }}
              className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs min-w-64 flex-1 max-w-md" />
            <button type="button" className="btn sm primary" disabled={headlineEdit.busy || !headlineEdit.value.trim()} onClick={() => void saveHeadline()}>
              {headlineEdit.busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Use this headline
            </button>
            <button type="button" className="btn sm" onClick={() => setHeadlineEdit(null)}>Cancel</button>
            <span className="text-2xs text-[var(--mute)]">The same picture, framed again — no new image is made.</span>
            {headlineEdit.error && <span className="text-2xs basis-full" style={{ color: "var(--amber-on)" }}>{headlineEdit.error}</span>}
          </div>
        )}
        <PictureWords pictures={described} onWords={say} />
        <input type="hidden" name="pictureWords" value={wordsField} />
      </div>

      {/* Options — UNDER the message since 2026-12-05 (the owner's new layout): what files the post and what happens
          around it, in one row. All optional; each kept its name, its tip and its place in the form's fields. */}
      <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3" data-composer-options>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Options</span>
          {campaigns.length > 0 && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <Megaphone className="w-3.5 h-3.5" style={{ color: "var(--blue-on)" }} />
                <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Campaign</span>
                <select name="campaignId" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}
                  className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
                  <option value="">— none —</option>
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              {/* Sibling of the label, same trap as the Topic tip. */}
              <HelpTip text={SOCIAL_TIPS.campaign} side="bottom" wide />
            </>
          )}
          {/* Category — Socialmonials' label for filing and filtering posts;
              it still steers the queue (a slot of the same category first). */}
          <label className="inline-flex items-center gap-1.5 text-xs">
            <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Category</span>
            <select name="category" value={category} onChange={(e) => setCategory(e.target.value)}
              className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
              <option value="">— none —</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="__new__">＋ Add category…</option>
            </select>
          </label>
          {category === "__new__" && (
            <input name="categoryNew" maxLength={40} autoFocus placeholder="New category name" value={categoryNew} onChange={(e) => setCategoryNew(e.target.value)}
              className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs w-44" />
          )}
          <HelpTip text={SOCIAL_TIPS.slotCategory} side="bottom" wide />
          {/* Watermark — the workspace logo on images, at send. */}
          <label className="inline-flex items-center gap-1.5 text-xs" title={watermarkAvailable ? "Composited onto images when the post goes out; the stored original stays clean" : "Add a logo (Settings → Workspace) to watermark images"}>
            <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Watermark</span>
            <select name="watermark" value={watermark} onChange={(e) => setWatermark(e.target.value)} disabled={!watermarkAvailable}
              className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
              <option value="">None</option>
              {WATERMARK_POSITIONS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
            </select>
          </label>
          {!watermarkAvailable && <span className="text-micro text-[var(--mute)]">no logo on file</span>}
          {/* Topic — optional, ties the post to a workspace theme */}
          {topics.length > 0 && (
            <>
              <label className="inline-flex items-center gap-1.5 text-xs">
                <Tags className="w-3.5 h-3.5" style={{ color: "var(--violet-on)" }} />
                <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Topic</span>
                <select name="topicId" value={topicId} onChange={(e) => setTopicId(e.target.value)}
                  className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
                  <option value="">— none —</option>
                  {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              {/* Outside the <label> on purpose — a button inside one retargets the
                  click to the select it labels. */}
              <HelpTip text={SOCIAL_TIPS.topic} side="bottom" wide />
            </>
          )}
        </div>
        {/* That topic's related phrases, click to insert */}
        {topic && topic.keywords.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" data-topic-phrases>
            <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">From the Topic</span>
            {topic.keywords.map((k) => (
              <button key={k} type="button" title="Insert into the post"
                onClick={() => setText((prev) => (prev ? `${prev.replace(/\s+$/, "")} ${k}` : k))}
                className="inline-flex items-center gap-1 text-2xs font-mono px-1.5 py-0.5 rounded-full border border-[var(--line-2)] hover:border-[var(--accent)]">
                <Plus className="w-2.5 h-2.5" /> {k}
              </button>
            ))}
          </div>
        )}
        {/* Evergreen — flag it now; recycling starts once it has been posted. */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
            <input type="checkbox" name="evergreen" checked={evergreen} onChange={(e) => setEvergreen(e.target.checked)} />
            <Recycle className="w-3.5 h-3.5" style={{ color: "var(--green-on)" }} />
            Evergreen — recycle this post
          </label>
          <HelpTip text={SOCIAL_TIPS.evergreen} side="bottom" wide />
          {evergreen && (
            <label className="inline-flex items-center gap-1.5 text-2xs text-[var(--mute)]">
              every
              <input type="number" name="recycleEveryDays" min={1} max={365}
                value={recycleEveryDays} onChange={(e) => setRecycleEveryDays(e.target.value)}
                className="w-16 border border-[var(--line-2)] rounded-lg px-1.5 py-0.5 text-xs font-mono" />
              days, into a free queue slot
            </label>
          )}
        </div>
      </div>

      {/* First comment — only where Zernio documents one (Facebook, Instagram,
          LinkedIn, YouTube; never a Story). Each network can override it in
          its own row below. */}
      {firstCommentProviders.length > 0 && (
        <div>
          <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] mb-1">
            First comment <span className="normal-case tracking-normal">— posted on {firstCommentProviders.map((p) => networkFor(p)?.label ?? p).join(", ")}{selectedProviders.length > firstCommentProviders.length ? "; the others have no first comment" : ""}</span>
          </div>
          <textarea name="firstComment" value={firstComment} onChange={(e) => setFirstComment(e.target.value)} rows={2} maxLength={2000}
            placeholder="Optional — e.g. the link, or a question to start the conversation"
            className="w-full border border-[var(--line-2)] rounded-lg p-2 text-sm resize-y" />
          <label className="inline-flex items-center gap-1.5 text-xs mt-1 cursor-pointer">
            <input type="checkbox" name="linkToFirstComment" checked={linkToComment} onChange={(e) => setLinkToComment(e.target.checked)} />
            Move links from the caption to the first comment
          </label>
          <span className="text-micro text-[var(--mute)] ml-2">LinkedIn and Instagram both hold back posts with a link in the caption. X and TikTok keep the link where it is.</span>
        </div>
      )}

      {/* TikTok — its own rules: no default audience, interaction switches,
          disclosures, and a declaration shown before sending (TikTok's
          content-posting guidelines; the fields are Zernio's tiktokSettings). */}
      {tiktokSelected && (
        <div className="rounded-lg border p-2.5" style={{ borderColor: "var(--ink)" }}>
          <input type="hidden" name="tiktok_present_TIKTOK" value="1" />
          <div className="text-xs font-semibold mb-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ background: "var(--ink)" }} /> TikTok
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5">
              Who can view this video
              <select name="tiktok_privacy_TIKTOK" value={tiktok.privacy ?? ""} onChange={(e) => setTiktok((t) => ({ ...t, privacy: (e.target.value || null) as TikTokOptions["privacy"] }))}
                className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
                <option value="">Select…</option>
                {TIKTOK_PRIVACY.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <span className="text-[var(--mute)]">Allow users to</span>
            {(["comment", "duet", "stitch"] as const).map((k) => {
              const key = k === "comment" ? "allowComment" : k === "duet" ? "allowDuet" : "allowStitch";
              return (
                <label key={k} className="inline-flex items-center gap-1 cursor-pointer">
                  <input type="checkbox" name={`tiktok_${k}_TIKTOK`} checked={tiktok[key]} onChange={(e) => setTiktok((t) => ({ ...t, [key]: e.target.checked }))} />
                  {k[0].toUpperCase() + k.slice(1)}
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs mt-2">
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" name="tiktok_ai_TIKTOK" checked={tiktok.aiGenerated} onChange={(e) => setTiktok((t) => ({ ...t, aiGenerated: e.target.checked }))} />
              AI-generated content
            </label>
            <label className="inline-flex items-center gap-1.5">
              Disclose
              <select name="tiktok_commercial_TIKTOK" value={tiktok.commercial} onChange={(e) => setTiktok((t) => ({ ...t, commercial: e.target.value as TikTokOptions["commercial"] }))}
                className="border border-[var(--line-2)] rounded-lg px-2 py-1 text-xs">
                {TIKTOK_COMMERCIAL.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <label className="inline-flex items-center gap-1 cursor-pointer">
              <input type="checkbox" name="tiktok_draft_TIKTOK" checked={tiktok.draft} onChange={(e) => setTiktok((t) => ({ ...t, draft: e.target.checked }))} />
              Hold as draft in TikTok (finish it in the app)
            </label>
          </div>
          {brandedSelfOnly && <p className="text-2xs mt-1.5 mb-0" style={{ color: "var(--rose-on)" }}>Branded content can&apos;t be “Only me” — widen the audience or change the disclosure.</p>}
          <p className="text-micro text-[var(--mute)] mt-2 mb-0">
            By posting, you agree to TikTok&apos;s{" "}
            <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer" className="underline">Music Usage Confirmation</a>
            {tiktok.commercial === "brand_content" && <> and <a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer" className="underline">Branded Content Policy</a></>}.
            {" "}It can take a few minutes for a video to appear on the profile.
          </p>
        </div>
      )}

      {/* Existing images — an edit keeps them unless you say otherwise. */}
      {editing && initial!.existingMedia > 0 && (
        <label className="inline-flex items-center gap-2 text-xs text-[var(--mute)]">
          <input type="checkbox" name="clearMedia" checked={clearMedia} onChange={(e) => setClearMedia(e.target.checked)} />
          Remove the {initial!.existingMedia} file{initial!.existingMedia === 1 ? "" : "s"} already on this post
          <span className="text-micro">(attaching new ones replaces them anyway)</span>
        </label>
      )}

      {tooBig && (
        <p className="text-xs m-0" style={{ color: "var(--rose-on)" }} data-upload-too-big="">
          These files come to {Math.round(uploadBytes / 1024 / 1024)} MB, and one post can carry {UPLOAD_LIMIT / 1024 / 1024} MB. Remove one, or attach a shorter video.
        </p>
      )}

      {/* Send — ONE button since 2026-12-05 (the owner's new layout): the button says what it does, the other ways
          to send or save are in its menu, and the line under it says when the post goes out. The radios it
          replaces posted `when`; the hidden input posts the same value, so the save reads what it always read. */}
      <input type="hidden" name="when" value={when} />
      <div className="flex flex-col gap-2 border-t border-[var(--line)] pt-3" data-composer-send>
        <div className="flex flex-wrap items-center gap-2">
          <div ref={sendMenu} className="relative inline-flex" data-send-split>
            <SubmitButton
              className="btn primary !rounded-r-none"
              // A DRAFT needs no account — the server accepts account-less drafts
              // and the page promises "you can still write and save drafts". The
              // button used to be disabled whenever nothing was ticked, so a
              // workspace with no accounts could never save one (found 2026-10-17).
              disabled={(selected.size === 0 && when !== "draft") || overBlocks || tiktokBlocks || Boolean(extrasBlock) || (brandedSelfOnly && when !== "draft")}
              pendingText={editing ? "Saving…" : when === "queue" ? "Queueing…" : when === "schedule" || when === "optimal" ? "Scheduling…" : when === "draft" ? "Saving…" : "Posting…"}
              data-send-main={when}
            >
              {editing ? (
                <><Pencil className="w-4 h-4" /> {when === "queue" ? "Save and add to queue" : when === "optimal" ? "Save and schedule at the best time" : when === "schedule" ? "Save and schedule" : "Save changes"}</>
              ) : when === "queue" ? (
                <><ListPlus className="w-4 h-4" /> Add to queue</>
              ) : when === "optimal" ? (
                <><CalendarClock className="w-4 h-4" /> Schedule at the best time</>
              ) : when === "schedule" ? (
                <><CalendarClock className="w-4 h-4" /> Schedule</>
              ) : when === "draft" ? (
                <><Pencil className="w-4 h-4" /> Save as draft</>
              ) : (
                <><Send className="w-4 h-4" /> Post now</>
              )}
            </SubmitButton>
            {/* type="button" is load-bearing — it sits in the form. Never disabled: when the main button is refused
                (over a limit, nothing ticked), the menu is how a person gets to "Save as draft". */}
            <button type="button" className="btn primary !rounded-l-none !px-2 !border-l-white/40" aria-haspopup="menu" aria-expanded={menuOpen}
              aria-label="Other ways to send or save" title="Other ways to send or save" onClick={() => setMenuOpen((o) => !o)} data-send-menu-toggle>
              <ChevronDown className="w-4 h-4" />
            </button>
            {menuOpen && (
              <div role="menu" aria-label="Send or save" data-send-menu
                className="absolute left-0 bottom-full mb-1 z-40 w-72 max-w-[80vw] rounded-lg border border-[var(--line-2)] shadow-lg py-1 flex flex-col"
                style={{ background: "var(--bg)" }}>
                {sendChoices.map((c) => (
                  <button key={c.value} type="button" role="menuitemradio" aria-checked={when === c.value} data-send-choice={c.value}
                    onClick={() => { setWhen(c.value); setMenuOpen(false); }}
                    className="text-left px-3 py-2 hover:bg-[var(--zebra)] flex items-start gap-2">
                    <span className="w-4 pt-0.5 flex-shrink-0" style={{ color: "var(--accent-on)" }}>{when === c.value && <Check className="w-4 h-4" />}</span>
                    <span className="flex flex-col min-w-0">
                      <span className="text-sm font-semibold">{c.label}</span>
                      <span className="text-2xs text-[var(--mute)]">{c.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Sibling of the buttons, never inside one — the tip for the way of sending that is chosen. */}
          {sendTip && <HelpTip text={sendTip} wide />}
          <button type="button" className="btn" onClick={() => setPreviewOpen(true)} data-preview-open-main>
            <Eye className="w-4 h-4" /> Preview as posted
          </button>
          {when === "schedule" && (
            <label className="flex items-center gap-1.5">
              <input
                type="datetime-local"
                name="scheduledAt"
                aria-label="Date and time to send"
                value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)}
                className="border border-[var(--line-2)] rounded-lg p-1.5 text-sm font-mono"
              />
              {queue?.timeZone && <span className="font-mono text-2xs text-[var(--mute)]">{queue.timeZone}</span>}
            </label>
          )}
        </div>
        <p className="text-xs text-[var(--mute)] m-0" role="status" data-send-when title={when === "optimal" && optimalPick ? optimalPick.why : undefined}>{whenLine}</p>
        {close && (
          <p className="text-xs m-0" role="status" style={{ color: "var(--amber-on)" }} data-close-to>
            {`${closeLine(wall(goesAt), close)} Pick a time an hour or more away, or keep it if that's what you want.`}
          </p>
        )}
        {/* Add to queue is offered only when there IS a free slot to take, so it never promises a time the schedule can't supply. */}
        {queue && !queue.nextFree && queue.hasSlots && (
          <span className="text-2xs" style={{ color: "var(--amber-on)" }}>
            Queue full — every slot ahead is taken.
          </span>
        )}
        {/* Optimal — the MEASURED best time (social/optimal.ts), or a plain
            statement of why there isn't one yet. Never a guessed hour. */}
        {!noAccounts && optimal && "reason" in optimal && (
          <span>
            <WithTip text={optimal.reason} side="top" wide>
              <span className="text-2xs text-[var(--mute)] underline decoration-dotted">Best time: not measured yet</span>
            </WithTip>
          </span>
        )}
        {approvalNotice && (
          <span className="text-2xs" style={{ color: "var(--amber-on)" }}>
            Held for approval before it goes out
          </span>
        )}
        {overBlocks && (
          <span className="text-2xs" style={{ color: "var(--rose-on)" }}>
            Over a network&apos;s limit — shorten it, customize that network, or save as draft.
          </span>
        )}
        {extrasBlock && <span className="text-xs" style={{ color: "var(--rose-on)" }} data-extras-block="">{extrasBlock}</span>}
        {tiktokBlocks && (
          <span className="text-2xs" style={{ color: "var(--rose-on)" }}>
            Choose who can view the TikTok video — or save as draft.
          </span>
        )}
      </div>
      </div>
      {/* RIGHT — one card per ticked network, always in sight beside the message (under it on a narrow screen):
          the text as that network will be sent it, the room left, what it still needs, and its own extras. */}
      <div className="flex flex-col gap-2 min-w-0" data-composer-cards>
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">As it will post</span>
          <span className="flex-1" />
          <button type="button" className="btn sm !px-2 !py-0.5 inline-flex items-center gap-1"
            onClick={() => setPreviewOpen(true)} title="See the post the way each network will show it" data-preview-open>
            <Eye className="w-3.5 h-3.5" /> Preview
          </button>
        </div>
        {selectedProviders.length === 0 && (
          <p className="text-xs text-[var(--mute)] m-0 rounded-lg border border-dashed border-[var(--line-2)] p-3" data-composer-cards-empty>
            {accounts.length
              ? "Tick a profile under Post to and its post shows here: the text as it will be sent, how much room is left, and what that network still needs."
              : "Each network's post shows here once an account is connected. You can still write and save drafts."}
          </p>
        )}
      {/* Per-network cards: customization + live counts + the text as sent */}
      {selectedProviders.length > 0 && (
        <div className="flex flex-col gap-2">
          {/* One click writes a version per network that needs one. Proposes —
              each variant lands in its row with Use it / Discard. */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              className="btn sm"
              disabled={tailorBusy || text.trim().length < 20}
              onClick={tailorForNetworks}
              title="Rewrite the base post for each network's length and conventions"
            >
              {tailorBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              {tailorBusy ? "Tailoring…" : "Tailor per network with AI"}
            </button>
            {Object.keys(proposed).length > 0 && (
              <>
                <button
                  type="button"
                  className="btn sm primary"
                  onClick={() => selectedProviders.forEach((p) => acceptProposal(p))}
                >
                  <Check className="w-3.5 h-3.5" /> Use all {Object.keys(proposed).length}
                </button>
                <button type="button" className="btn sm" onClick={() => { setProposed({}); setTailorNote(null); }}>
                  Discard all
                </button>
              </>
            )}
            {text.trim().length < 20 && (
              <span className="text-2xs text-[var(--mute)]">Write the base post first.</span>
            )}
          </div>
          {tailorError && <p className="text-2xs" style={{ color: "var(--amber-on)" }}>{tailorError}</p>}
          {tailorNote && <p className="text-2xs text-[var(--mute)]">{tailorNote}</p>}
          {selectedProviders.map((p) => {
            const net = networkFor(p);
            const limit = net?.charLimit ?? 3000;
            const isCustom = customizing.has(p);
            const sent = sendFor(p);
            const sentLen = postLength(p, sent.text);
            const thread = threadFor(p, sent.text, fields.threads[p]);
            const over = tooLong(p, sent.text, fields.threads[p]);
            const how = lengthNote(p);
            const mediaCount = effectiveMediaCount(p);
            const media = previewImagesFor(p);
            // What will go out, the files already on the post included.
            const going = previewMediaFor(p);
            const hasVideo = going.some((m) => m.video);
            const vFiles = variantFiles[p] ?? [];
            return (
              <div key={p} className="rounded-lg border border-[var(--line)] p-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="w-2 h-2 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
                  <span className="text-xs font-semibold">{net?.label ?? p}</span>
                  <WithTip text={SOCIAL_TIPS.charCount} side="bottom" wide>
                    <span className="font-mono text-2xs" style={{ color: over ? "var(--rose-on)" : "var(--mute)" }} title={how ?? "As sent, links tagged"} data-char-count={p}>
                      {thread ? `a thread of ${thread.length}${over ? " — one post is over the limit" : ""}` : <>{sentLen}/{limit}{how ? " weighted" : ""}{over ? " — over limit" : ""}</>}
                    </span>
                  </WithTip>
                  {mediaCount > 0 && (
                    <span className="font-mono text-micro text-[var(--mute)]">
                      {mediaWords(media)}{isCustom && vFiles.length > 0 ? " (own)" : ""}
                    </span>
                  )}
                  {/* YouTube takes a video only — said here rather than let the
                      leg fail at send (SOC-13); the save refuses it too. */}
                  {net?.requiresVideo ? (
                    !hasVideo && <span className="text-2xs text-[var(--amber-on)]" title={`${net.label} takes a video — attach an MP4, MOV or WebM.`} data-needs-video={p}>needs a video</span>
                  ) : net?.requiresMedia && going.length === 0 && (
                    <WithTip text={SOCIAL_TIPS.needsImage} side="bottom" wide>
                      <span className="text-2xs text-[var(--amber-on)]">needs an image</span>
                    </WithTip>
                  )}
                  {/* X sends a video on its own (E-SOC-08); its length is checked on save. */}
                  {net?.provider === "twitter" && hasVideo && going.length > 1 && (
                    <span className="text-2xs text-[var(--rose-on)]" data-x-video-alone="">takes one video on its own</span>
                  )}
                  {/* Story / Reel, but only where the network takes a choice.
                      Most don't: YouTube detects Shorts from duration and
                      aspect ratio, TikTok follows the media. Offering a picker
                      there would be inventing a control. */}
                  {subFormatsFor(p).length > 0 && (
                    <label className="inline-flex items-center gap-1 text-2xs text-[var(--mute)]">
                      Publish as
                      <select
                        name={`subformat_${p}`}
                        value={subFormats[p] ?? ""}
                        onChange={(e) => setSubFormats((v) => ({ ...v, [p]: e.target.value }))}
                        className="border border-[var(--line-2)] rounded px-1 py-0.5 text-2xs"
                      >
                        {/* A Reel needs a video — the save refuses one without. */}
                        {subFormatsFor(p).map((o) => (
                          <option key={o.value} value={o.value} title={o.hint}>
                            {o.label}{o.requiresVideo ? " (needs a video)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {AUTOMATIC_SUB_FORMAT[p.toLowerCase()] && (
                    <WithTip text={AUTOMATIC_SUB_FORMAT[p.toLowerCase()]} side="bottom" wide>
                      <span className="text-2xs text-[var(--mute)]">format: automatic</span>
                    </WithTip>
                  )}
                  <span className="flex-1" />
                  <WithTip text={SOCIAL_TIPS.customize} side="left" wide>
                    <button type="button" onClick={() => toggleCustom(p)} className="text-2xs font-semibold inline-flex items-center gap-1" style={{ color: "var(--accent-on)" }}>
                      {isCustom ? <><RotateCcw className="w-3 h-3" /> Use base</> : <><Pencil className="w-3 h-3" /> Customize</>}
                    </button>
                  </WithTip>
                </div>
                {/* The post as this network will be sent it (sendFor: links tagged, links moved to the first comment),
                    always in sight beside the message. A customized network shows its own text in its box below. */}
                {!isCustom && (
                  <div className="mt-1.5" data-card-text={p}>
                    {thread ? null : sent.text.trim() ? (
                      <p className="text-xs whitespace-pre-wrap break-words m-0 line-clamp-5 text-[var(--slate)]">{sent.text}</p>
                    ) : (
                      <p className="text-xs m-0 text-[var(--mute)]">Nothing written yet.</p>
                    )}
                    {sent.comment && (
                      <p className="text-2xs whitespace-pre-wrap break-words m-0 mt-1 line-clamp-2 text-[var(--mute)]"><b>First comment:</b> {sent.comment}</p>
                    )}
                  </div>
                )}
                <ComposerNetworkFields
                  provider={p}
                  accounts={accounts.filter((a) => a.provider.toUpperCase() === p && selected.has(a.id))}
                  fields={fields}
                  onChange={setFields}
                  text={sent.text}
                  thread={thread}
                  reel={subFormats[p] === "reel"}
                  story={subFormats[p] === "story"}
                  media={going}
                  canKeepBoard={canKeepBoard}
                />
                {/* A proposed AI variant for this network — accept or discard;
                    the author's own text is never overwritten silently. */}
                {proposed[p.toLowerCase()] && (
                  <div className="mt-2 rounded-lg p-2" style={{ background: "var(--accent-soft)" }}>
                    <div className="flex items-center gap-2 mb-1">
                      <Wand2 className="w-3 h-3" style={{ color: "var(--accent-on)" }} />
                      <span className="text-micro font-mono uppercase tracking-wider" style={{ color: "var(--accent-on)" }}>
                        Suggested for {net?.label ?? p} · {postLength(p, proposed[p.toLowerCase()])}/{limit}
                      </span>
                      <span className="flex-1" />
                      <button type="button" className="btn sm primary !whitespace-nowrap shrink-0" onClick={() => acceptProposal(p)}>
                        <Check className="w-3 h-3" /> Use it
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setProposed((prev) => { const c = { ...prev }; delete c[p.toLowerCase()]; return c; })}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                    <p className="text-xs whitespace-pre-wrap">{proposed[p.toLowerCase()]}</p>
                    {proposedAdds[p.toLowerCase()]?.length > 0 && (
                      <p className="text-2xs mt-1.5 mb-0 p-1.5 rounded-lg break-words" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-version-adds={p}>
                        Your post doesn&apos;t say this: {proposedAdds[p.toLowerCase()].map((s) => `“${s}”`).join(" ")}{" "}Check it&apos;s true before you use this version.
                      </p>
                    )}
                  </div>
                )}
                {isCustom && (
                  <>
                    <input type="hidden" name={`custom_${p}`} value="1" />
                    <textarea
                      name={`variant_${p}`}
                      value={variants[p] ?? ""}
                      onChange={(e) => setVariants((v) => ({ ...v, [p]: e.target.value }))}
                      rows={3}
                      placeholder={`Text just for ${net?.label ?? p}…`}
                      className="w-full border border-[var(--line-2)] rounded-lg p-2 text-sm mt-2 resize-y"
                    />
                    <div className="flex items-center gap-2 flex-wrap mt-2">
                      <label className="btn sm cursor-pointer">
                        <ImagePlus className="w-4 h-4" /> Image or video for {net?.label ?? p}
                        <input
                          ref={(el) => { variantInputs.current[p] = el; }}
                          type="file" name={`media_${p}`} accept={MEDIA_ACCEPT} multiple className="sr-only"
                          onChange={(e) => setVariantFiles((v) => ({ ...v, [p]: Array.from(e.target.files ?? []).slice(0, 4) }))}
                        />
                      </label>
                      {vFiles.length === 0 && <span className="text-2xs text-[var(--mute)]">using the base image{files.length === 1 ? "" : "s"}</span>}
                      {FIRST_COMMENT_NETWORKS.has(p.toLowerCase()) && (
                        <textarea
                          name={`firstcomment_${p}`}
                          value={ownComments[p] ?? ""}
                          onChange={(e) => setOwnComments((v) => ({ ...v, [p]: e.target.value }))}
                          rows={2}
                          maxLength={2000}
                          placeholder={`First comment just for ${net?.label ?? p} (blank = the shared one)`}
                          className="w-full border border-[var(--line-2)] rounded-lg p-2 text-xs resize-y"
                        />
                      )}
                      {vFiles.length > 0 && (
                        <div className="flex items-start gap-2 flex-wrap">
                          {vFiles.map((f, i) => (
                            <FileThumb key={i} file={f} url={variantFileUrls[p]?.[i]}
                              onRemove={() => { const next = vFiles.filter((_, j) => j !== i); setVariantFiles((v) => ({ ...v, [p]: next })); syncInput(variantInputs.current[p], next); }} />
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

        {selectedProviders.length > 0 && (
          <p className="text-micro text-[var(--mute)] m-0">
            Each card is what that network will be sent{utmCfg?.enabled ? ", links tagged as they'll go out" : ""}. Preview draws it the way the network shows it.
          </p>
        )}
      </div>
      </div>
      {/* Preview as posted (2026-11-21) — each network's post drawn the way that network shows it, from exactly
          what will be sent (sendFor: links tagged, links moved to the first comment). The look is data in
          lib/social/preview-skins.ts. Opened from the cards' heading and from beside the send button. */}
      {previewOpen && (
        <PostPreviewDialog posts={previewPosts()} avatarUrl={avatarUrl} brandName={brandName || accounts[0]?.name || "Your brand"} onClose={() => setPreviewOpen(false)} />
      )}
    </form>
  );
}
