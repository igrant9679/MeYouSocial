import { titledOptions } from "@/lib/social/platform-options";

/**
 * A finished video sent from Producer Studio (2026-12-11, Producer's roadmap step 12: "Publish through Publisher",
 * built with the owner's standing yes to that roadmap). `POST /api/v1/social-posts` with a write token: Publisher
 * fetches the video ITSELF, only from Producer's own address, keeps it in Media, and makes a social post that ALWAYS
 * waits for a person's approval here, whatever `social:require_approval` says. A second send of the same export
 * (`externalId`) answers with the post it already made. Pure: the route (`app/api/v1/social-posts/route.ts`) asks these.
 */

/** Where a video may be fetched from: Producer's own address, and nowhere else. PRODUCER_ORIGINS (comma-separated) adds one. */
export const DEFAULT_PRODUCER_ORIGINS = ["https://producerstudio.app"];

/**
 * The biggest video kept from Producer: the same 60 MB a video uploaded to Media or Compose may be (`VIDEO_BYTES` in
 * lib/media-probe, which this pure file can't import), so a post from Producer is one any other path could have made.
 */
export const MAX_PRODUCER_VIDEO_BYTES = 60 * 1024 * 1024;

/** Producer's platforms (Ready to post's captions) → the networks a post goes to here (Zernio's slugs). */
const PLATFORM_PROVIDERS: Record<string, string[]> = {
  youtube: ["youtube"],
  tiktok: ["tiktok"],
  instagram: ["instagram", "facebook", "threads"],
  linkedin: ["linkedin"],
};

/**
 * Pictures to post (Producer's roadmap step 24, 2026-12-16): a quote card or a carousel, drawn by Producer in each
 * network's size. Each size is a list of pictures (one for a quote card, the slides in order for a carousel).
 */
export const PICTURE_SIZES = ["portrait", "square", "landscape", "story"] as const;
export type PictureSize = (typeof PICTURE_SIZES)[number];
export const PICTURE_DIMENSIONS: Record<PictureSize, { width: number; height: number; name: string }> = {
  portrait: { width: 1080, height: 1350, name: "Portrait 4:5" },
  square: { width: 1080, height: 1080, name: "Square" },
  landscape: { width: 1600, height: 900, name: "Wide 16:9" },
  story: { width: 1080, height: 1920, name: "Story 9:16" },
};
/** The biggest picture kept from Producer (Producer's own are under 4 MB) and the most pictures in one send. */
export const MAX_PRODUCER_PICTURE_BYTES = 8 * 1024 * 1024;
export const MAX_PRODUCER_PICTURES = 32;

/**
 * Which size each network gets, best first, and how many pictures one of its posts takes. A network not listed here
 * (YouTube takes only videos; TikTok's and Snapchat's photo posts aren't sent through Zernio here) is left out, and
 * so is one whose limit is below the carousel's length: the response says which and why.
 */
export const PICTURE_NETWORKS: Record<string, { sizes: PictureSize[]; max: number }> = {
  instagram: { sizes: ["portrait", "square"], max: 10 },
  facebook: { sizes: ["portrait", "square", "landscape"], max: 10 },
  threads: { sizes: ["portrait", "square"], max: 10 },
  linkedin: { sizes: ["square", "portrait", "landscape"], max: 9 },
  twitter: { sizes: ["landscape", "square"], max: 4 },
  bluesky: { sizes: ["landscape", "square"], max: 4 },
  pinterest: { sizes: ["story", "portrait"], max: 1 },
  googlebusiness: { sizes: ["landscape", "square"], max: 1 },
  reddit: { sizes: ["landscape", "square"], max: 1 },
  telegram: { sizes: ["square", "portrait", "landscape"], max: 10 },
  discord: { sizes: ["square", "landscape", "portrait"], max: 10 },
  whatsapp: { sizes: ["square", "portrait"], max: 1 },
};

export type Intake = {
  externalId: string;
  title: string;
  /** The title Producer gave, when it gave one: what a video or a pin is called. `title` may be a stand-in. */
  ownTitle: string | null;
  text: string;
  /** Per network (Zernio's slug): the caption written for it. */
  captions: Record<string, string>;
} & ({ videoUrl: string; pictures?: undefined } | { videoUrl?: undefined; kind: "quote" | "carousel"; pictures: Partial<Record<PictureSize, string[]>> });

const str = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");

export function producerOrigins(env: string | undefined): string[] {
  const extra = (env ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(s));
  return [...new Set([...DEFAULT_PRODUCER_ORIGINS, ...extra])];
}

/** Null when the address is Producer's (https, one of `origins`, no user or password); else why not. */
export function videoUrlProblem(raw: string, origins: string[]): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "videoUrl isn't an address.";
  }
  if (u.protocol !== "https:") return "videoUrl has to be an https address.";
  if (u.username || u.password) return "videoUrl can't carry a user name or password.";
  if (!origins.includes(u.origin)) return `Videos are fetched only from Producer Studio (${origins.join(", ")}), not from ${u.origin}.`;
  return null;
}

/** The body checked: the intake, or the first thing wrong with it, said so the sender can fix it. */
export function parseIntake(body: unknown, origins: string[]): { ok: true; intake: Intake } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON body." };
  const b = body as Record<string, unknown>;
  const externalId = str(b.externalId, 200);
  if (!/^[A-Za-z0-9:._-]{6,200}$/.test(externalId)) return { ok: false, error: "externalId is required: letters, numbers and : . _ - only." };
  const text = str(b.text, 5000);
  if (!text) return { ok: false, error: "text is required: the words to post." };
  let media: { videoUrl: string } | { kind: "quote" | "carousel"; pictures: Partial<Record<PictureSize, string[]>> };
  if (b.pictures !== undefined) {
    if (b.videoUrl !== undefined) return { ok: false, error: "Send a video or pictures, not both." };
    const got = parsePictures(b.pictures, origins);
    if (typeof got === "string") return { ok: false, error: got };
    const kind = b.kind === "carousel" ? "carousel" : b.kind === "quote" || b.kind === undefined ? "quote" : null;
    if (!kind) return { ok: false, error: "kind is quote or carousel." };
    media = { kind, pictures: got };
  } else {
    const videoUrl = str(b.videoUrl, 2000);
    const bad = videoUrlProblem(videoUrl, origins);
    if (bad) return { ok: false, error: bad };
    media = { videoUrl };
  }
  const captions: Record<string, string> = {};
  if (b.captions && typeof b.captions === "object") {
    for (const [platform, v] of Object.entries(b.captions as Record<string, unknown>)) {
      const words = str(v, 5000);
      for (const provider of PLATFORM_PROVIDERS[platform] ?? []) if (words && !captions[provider]) captions[provider] = words;
    }
  }
  const title = str(b.title, 200) || ("pictures" in media ? "Pictures from Producer" : "Video from Producer");
  return { ok: true, intake: { externalId, title, ownTitle: str(b.title, 200) || null, text, captions, ...media } };
}

/** The pictures checked: each size a list of Producer's addresses, every list the same length; or what is wrong. */
function parsePictures(raw: unknown, origins: string[]): Partial<Record<PictureSize, string[]>> | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "pictures is an object of sizes (portrait, square, landscape, story), each a list of addresses.";
  const out: Partial<Record<PictureSize, string[]>> = {};
  let count = 0;
  let slides: number | null = null;
  for (const [size, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!(PICTURE_SIZES as readonly string[]).includes(size)) return `${size} isn't a picture size: portrait, square, landscape or story.`;
    if (!Array.isArray(list) || !list.length) return `pictures.${size} is a list of at least one address.`;
    if (slides !== null && list.length !== slides) return "Every size needs the same number of pictures.";
    slides = list.length;
    const urls: string[] = [];
    for (const u of list) {
      const url = str(u, 2000);
      const bad = videoUrlProblem(url, origins);
      if (bad) return bad.replace(/^videoUrl/, "A picture's address").replace(/^Videos are/, "Pictures are");
      urls.push(url);
    }
    count += urls.length;
    out[size as PictureSize] = urls;
  }
  if (!count) return "pictures has no sizes in it.";
  if (count > MAX_PRODUCER_PICTURES) return `At most ${MAX_PRODUCER_PICTURES} pictures in one send.`;
  return out;
}

/**
 * Each connected account's pictures: the best size its network takes that was sent, or why it is left out. `base` is
 * the size the post itself shows (what Compose and the approval card show).
 */
export function pictureLegs(accounts: Array<{ accountId: string; platform: string }>, sent: Partial<Record<PictureSize, string[]>>) {
  const slides = Object.values(sent)[0]?.length ?? 0;
  const legs: Array<{ accountId: string; size: PictureSize }> = [];
  const leftOut: Array<{ accountId: string; network: string; why: string }> = [];
  for (const a of accounts) {
    const network = a.platform.toLowerCase();
    const rule = PICTURE_NETWORKS[network];
    const size = rule?.sizes.find((s) => sent[s]?.length);
    if (!rule) leftOut.push({ accountId: a.accountId, network, why: network === "youtube" ? "takes only videos" : "isn't sent pictures from Producer" });
    else if (!size) leftOut.push({ accountId: a.accountId, network, why: `takes ${rule.sizes.map((s) => PICTURE_DIMENSIONS[s].name).join(" or ")}, and none was sent` });
    else if (slides > rule.max) leftOut.push({ accountId: a.accountId, network, why: `takes at most ${rule.max} picture${rule.max === 1 ? "" : "s"} in a post, and this has ${slides}` });
    else legs.push({ accountId: a.accountId, size });
  }
  const base = (["portrait", "square", "landscape", "story"] as const).find((s) => sent[s]?.length) ?? "square";
  return { legs, leftOut, base };
}

/** JPEG or PNG, from the first bytes. */
export function pictureKind(b: Buffer): "jpg" | "png" | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.length >= 8 && b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return "png";
  return null;
}

/** One target per connected account, with the caption written for its network when there is one. */
export function targetsFor(accounts: Array<{ accountId: string; platform: string; displayName: string | null; username: string | null }>, captions: Record<string, string>, mediaKeys?: Record<string, string[]>, title?: string | null) {
  return accounts.map((a) => {
    const provider = a.platform.toLowerCase();
    const own = mediaKeys?.[a.accountId];
    return { provider: a.platform, accountId: a.accountId, accountName: a.displayName ?? a.username ?? a.platform, text: captions[provider] ?? null, ...(titledOptions(provider, title) ? { options: titledOptions(provider, title) } : {}), ...(own ? { mediaKeys: JSON.stringify(own) } : {}) };
  });
}

/** Whether a declared length is already too big (an absent or unreadable one is measured as the bytes come). */
export function declaredTooBig(contentLength: string | null, max = MAX_PRODUCER_VIDEO_BYTES): boolean {
  const n = Number(contentLength);
  return Number.isFinite(n) && n > max;
}

export const tooBigMessage = (max = MAX_PRODUCER_VIDEO_BYTES) => `That video is over ${Math.round(max / 1024 / 1024)} MB, the most Publisher takes from Producer. Export it smaller (a lower resolution or bitrate) and send it again.`;
