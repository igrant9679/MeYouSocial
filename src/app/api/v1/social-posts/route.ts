import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { writeAudit } from "@/lib/governance";
import { probeVideo, videoKind } from "@/lib/media-probe";
import { getPublicUrl } from "@/lib/public-url";
import { storage } from "@/lib/storage";
import { contentTypeFor, mediaNameFor } from "@/lib/video-to-post";
import { MAX_PRODUCER_PICTURE_BYTES, MAX_PRODUCER_VIDEO_BYTES, PICTURE_DIMENSIONS, type Intake, type PictureSize, declaredTooBig, parseIntake, pictureKind, pictureLegs, producerOrigins, targetsFor, tooBigMessage } from "@/lib/producer-intake";

// POST /api/v1/social-posts — a finished video, or pictures to post (a quote card or a carousel, each network in its
// own size), sent from Producer Studio (lib/producer-intake.ts says why and how).
// A write token. Publisher fetches the video itself, only from Producer's address; the post ALWAYS waits for a
// person's approval here; a repeat send of the same externalId answers with the post it already made.

export const maxDuration = 300;

const FETCH_MS = 4 * 60_000;

async function postLink(id: string) {
  return `${await getPublicUrl()}/social/approvals?open=${encodeURIComponent(id)}`;
}

/** A file's bytes from Producer, or why not. Redirects are refused (the address was checked, not where it leads). */
async function fetchFrom(url: string, what: "video" | "picture", max: number, tooBig: string): Promise<{ bytes: Buffer } | { error: string; status: number }> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(FETCH_MS), headers: { "user-agent": "MeYouSocial-Publisher" } });
  } catch (e) {
    const why = e instanceof Error && e.name === "TimeoutError" ? "took longer than 4 minutes" : "couldn't be reached";
    return { error: `Producer's ${what} ${why}. Send it again.`, status: 502 };
  }
  if (!res.ok) return { error: `Producer answered ${res.status} for the ${what} (the link may have expired). Send it again.`, status: 502 };
  if (declaredTooBig(res.headers.get("content-length"), max)) return { error: tooBig, status: 413 };
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  if (!reader) return { error: `Producer's answer had no ${what} in it.`, status: 502 };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return { error: tooBig, status: 413 };
    }
    parts.push(value);
  }
  return { bytes: Buffer.concat(parts) };
}

const fetchVideo = (url: string) => fetchFrom(url, "video", MAX_PRODUCER_VIDEO_BYTES, tooBigMessage());

type Stored = { mediaKeys: string[]; mediaIds: string[]; legKeys?: Record<string, string[]>; leftOut?: Array<{ network: string; why: string }>; accounts: Array<{ accountId: string; platform: string; displayName: string | null; username: string | null }> };

/** Every picture fetched (four at a time), checked, kept in Media, and each connected account given its size. */
async function storePictures(intake: Extract<Intake, { pictures: object }>, workspaceId: string, userId: string): Promise<Stored | { error: string; status: number }> {
  const jobs = (Object.entries(intake.pictures) as Array<[PictureSize, string[]]>).flatMap(([size, urls]) => urls.map((url, slide) => ({ size, url, slide, slides: urls.length })));
  const tooBig = `A picture is over ${MAX_PRODUCER_PICTURE_BYTES / 1024 / 1024} MB, the most Publisher takes from Producer.`;
  const got: Array<{ bytes: Buffer; kind: "jpg" | "png" } | { error: string; status: number }> = new Array(jobs.length);
  for (let i = 0; i < jobs.length; i += 4) {
    await Promise.all(
      jobs.slice(i, i + 4).map(async (j, k) => {
        const r = await fetchFrom(j.url, "picture", MAX_PRODUCER_PICTURE_BYTES, tooBig);
        if ("error" in r) return void (got[i + k] = r);
        const kind = pictureKind(r.bytes);
        got[i + k] = kind ? { bytes: r.bytes, kind } : { error: "What Producer sent doesn't read as a JPEG or PNG picture.", status: 415 };
      }),
    );
  }
  const bad = got.find((g) => "error" in g);
  if (bad && "error" in bad) return bad;

  const what = intake.kind === "carousel" ? "Carousel" : "Quote card";
  const bySize: Partial<Record<PictureSize, string[]>> = {};
  const mediaIds: string[] = [];
  const stamp = Date.now();
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    const g = got[i] as { bytes: Buffer; kind: "jpg" | "png" };
    const type = g.kind === "png" ? "image/png" : "image/jpeg";
    const stored = await storage.put(`producer-${stamp}-${j.size}-${j.slide + 1}.${g.kind}`, g.bytes, type, workspaceId);
    const dims = PICTURE_DIMENSIONS[j.size];
    const media = await db.mediaItem.create({
      data: {
        workspaceId,
        key: stored.key,
        name: `${what}: ${intake.title}`.slice(0, 120) + ` — ${dims.name}${j.slides > 1 ? ` ${j.slide + 1} of ${j.slides}` : ""}`,
        description: "Sent from Producer Studio.",
        contentType: type,
        width: dims.width,
        height: dims.height,
        createdById: userId,
      },
      select: { id: true },
    });
    mediaIds.push(media.id);
    (bySize[j.size] ??= []).push(stored.key);
  }

  const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE }, select: { accountId: true, platform: true, displayName: true, username: true } });
  const { legs, leftOut, base } = pictureLegs(accounts, intake.pictures);
  const legKeys = Object.fromEntries(legs.map((l) => [l.accountId, bySize[l.size] ?? []]));
  return {
    mediaKeys: bySize[base] ?? [],
    mediaIds,
    legKeys,
    leftOut: leftOut.map((l) => ({ network: l.network, why: l.why })),
    accounts: accounts.filter((a) => a.accountId in legKeys),
  };
}

/** Producer's "Check": the token can write here; which workspace it is, and how many accounts a post would go to. */
export async function GET(req: NextRequest) {
  const c = await apiCaller(req, "write");
  if ("denied" in c) return c.denied;
  const workspaceId = c.caller.workspaceId;
  const [ws, accounts] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
    db.zernioAccount.count({ where: { workspaceId, status: "connected", ...PICKABLE } }),
  ]);
  return NextResponse.json({ workspace: ws?.name ?? null, accounts, approvals: `${await getPublicUrl()}/social/approvals` });
}

export async function POST(req: NextRequest) {
  const c = await apiCaller(req, "write");
  if ("denied" in c) return c.denied;
  const workspaceId = c.caller.workspaceId;
  const userId = c.caller.userId;
  if (!userId) return NextResponse.json({ error: "This token has no owner any more — make a new one." }, { status: 403 });

  const parsed = parseIntake(await req.json().catch(() => null), producerOrigins(process.env.PRODUCER_ORIGINS));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const intake = parsed.intake;

  // The same export sent again: the post it already made.
  const already = await db.socialPost.findUnique({ where: { workspaceId_externalId: { workspaceId, externalId: intake.externalId } }, select: { id: true } });
  if (already) return NextResponse.json({ id: already.id, url: await postLink(already.id), existing: true });

  let s: Stored;
  if (intake.pictures) {
    const r = await storePictures(intake, workspaceId, userId);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status });
    s = r;
  } else {
    const got = await fetchVideo(intake.videoUrl);
    if ("error" in got) return NextResponse.json({ error: got.error }, { status: got.status });
    const kind = videoKind(got.bytes);
    if (!kind) return NextResponse.json({ error: "What Producer sent doesn't read as an MP4 or WebM video." }, { status: 415 });

    const stored = await storage.put(`producer-${Date.now()}.${kind}`, got.bytes, contentTypeFor(kind), workspaceId);
    const facts = await probeVideo(got.bytes);
    const media = await db.mediaItem.create({
      data: {
        workspaceId,
        key: stored.key,
        name: mediaNameFor(intake.title),
        description: "Sent from Producer Studio.",
        contentType: contentTypeFor(kind),
        durationSec: facts?.durationSec ?? null,
        width: facts?.width ?? null,
        height: facts?.height ?? null,
        createdById: userId,
      },
      select: { id: true },
    });
    const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE }, select: { accountId: true, platform: true, displayName: true, username: true } });
    s = { mediaKeys: [stored.key], mediaIds: [media.id], accounts };
  }
  const accounts = s.accounts;
  let post: { id: string };
  try {
    post = await db.socialPost.create({
      data: {
        workspaceId,
        text: intake.text,
        mediaKeys: JSON.stringify(s.mediaKeys),
        status: "draft",
        source: "producer",
        // always held for a person here, whatever social:require_approval says
        approval: "pending",
        createdById: userId,
        externalId: intake.externalId,
        targets: { create: targetsFor(accounts, intake.captions, s.legKeys, intake.ownTitle) },
      },
      select: { id: true },
    });
  } catch {
    // two sends of the same export at once: the other made the post
    const other = await db.socialPost.findUnique({ where: { workspaceId_externalId: { workspaceId, externalId: intake.externalId } }, select: { id: true } });
    if (!other) throw new Error("The post couldn't be made.");
    return NextResponse.json({ id: other.id, url: await postLink(other.id), existing: true });
  }
  await writeAudit({ workspaceId, actorId: userId, action: "social.drafted", entityType: "social_post", entityId: post.id, meta: { via: "producer", externalId: intake.externalId, mediaIds: s.mediaIds, networks: accounts.map((a) => a.platform), ...(intake.pictures ? { pictures: intake.kind, leftOut: s.leftOut } : {}) } });
  return NextResponse.json({ id: post.id, url: await postLink(post.id), existing: false, networks: accounts.length, ...(s.leftOut ? { leftOut: s.leftOut } : {}) }, { status: 201 });
}
