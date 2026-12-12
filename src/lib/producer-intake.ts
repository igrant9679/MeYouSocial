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

export type Intake = {
  externalId: string;
  title: string;
  text: string;
  /** Per network (Zernio's slug): the caption written for it. */
  captions: Record<string, string>;
  videoUrl: string;
};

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
  const videoUrl = str(b.videoUrl, 2000);
  const bad = videoUrlProblem(videoUrl, origins);
  if (bad) return { ok: false, error: bad };
  const captions: Record<string, string> = {};
  if (b.captions && typeof b.captions === "object") {
    for (const [platform, v] of Object.entries(b.captions as Record<string, unknown>)) {
      const words = str(v, 5000);
      for (const provider of PLATFORM_PROVIDERS[platform] ?? []) if (words && !captions[provider]) captions[provider] = words;
    }
  }
  return { ok: true, intake: { externalId, title: str(b.title, 200) || "Video from Producer", text, captions, videoUrl } };
}

/** One target per connected account, with the caption written for its network when there is one. */
export function targetsFor(accounts: Array<{ accountId: string; platform: string; displayName: string | null; username: string | null }>, captions: Record<string, string>) {
  return accounts.map((a) => {
    const provider = a.platform.toLowerCase();
    return { provider: a.platform, accountId: a.accountId, accountName: a.displayName ?? a.username ?? a.platform, text: captions[provider] ?? null };
  });
}

/** Whether a declared length is already too big (an absent or unreadable one is measured as the bytes come). */
export function declaredTooBig(contentLength: string | null, max = MAX_PRODUCER_VIDEO_BYTES): boolean {
  const n = Number(contentLength);
  return Number.isFinite(n) && n > max;
}

export const tooBigMessage = (max = MAX_PRODUCER_VIDEO_BYTES) => `That video is over ${Math.round(max / 1024 / 1024)} MB, the most Publisher takes from Producer. Export it smaller (a lower resolution or bitrate) and send it again.`;
