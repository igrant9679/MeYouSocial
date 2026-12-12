import { NextRequest, NextResponse } from "next/server";
import { apiCaller } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { probeVideo, videoKind } from "@/lib/media-probe";
import { getPublicUrl } from "@/lib/public-url";
import { storage } from "@/lib/storage";
import { contentTypeFor, mediaNameFor } from "@/lib/video-to-post";
import { MAX_PRODUCER_VIDEO_BYTES, declaredTooBig, parseIntake, producerOrigins, targetsFor, tooBigMessage } from "@/lib/producer-intake";

// POST /api/v1/social-posts — a finished video sent from Producer Studio (lib/producer-intake.ts says why and how).
// A write token. Publisher fetches the video itself, only from Producer's address; the post ALWAYS waits for a
// person's approval here; a repeat send of the same externalId answers with the post it already made.

export const maxDuration = 300;

const FETCH_MS = 4 * 60_000;

async function postLink(id: string) {
  return `${await getPublicUrl()}/social/approvals?open=${encodeURIComponent(id)}`;
}

/** The video's bytes from Producer, or why not. Redirects are refused (the address was checked, not where it leads). */
async function fetchVideo(url: string): Promise<{ bytes: Buffer } | { error: string; status: number }> {
  let res: Response;
  try {
    res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(FETCH_MS), headers: { "user-agent": "MeYouSocial-Publisher" } });
  } catch (e) {
    const why = e instanceof Error && e.name === "TimeoutError" ? "took longer than 4 minutes" : "couldn't be reached";
    return { error: `Producer's video ${why}. Send it again.`, status: 502 };
  }
  if (!res.ok) return { error: `Producer answered ${res.status} for the video (the link may have expired). Send it again.`, status: 502 };
  if (declaredTooBig(res.headers.get("content-length"))) return { error: tooBigMessage(), status: 413 };
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = res.body?.getReader();
  if (!reader) return { error: "Producer's answer had no video in it.", status: 502 };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_PRODUCER_VIDEO_BYTES) {
      await reader.cancel().catch(() => {});
      return { error: tooBigMessage(), status: 413 };
    }
    parts.push(value);
  }
  return { bytes: Buffer.concat(parts) };
}

/** Producer's "Check": the token can write here; which workspace it is, and how many accounts a post would go to. */
export async function GET(req: NextRequest) {
  const c = await apiCaller(req, "write");
  if ("denied" in c) return c.denied;
  const workspaceId = c.caller.workspaceId;
  const [ws, accounts] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
    db.zernioAccount.count({ where: { workspaceId, status: "connected" } }),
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

  const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected" }, select: { accountId: true, platform: true, displayName: true, username: true } });
  let post: { id: string };
  try {
    post = await db.socialPost.create({
      data: {
        workspaceId,
        text: intake.text,
        mediaKeys: JSON.stringify([stored.key]),
        status: "draft",
        source: "producer",
        // always held for a person here, whatever social:require_approval says
        approval: "pending",
        createdById: userId,
        externalId: intake.externalId,
        targets: { create: targetsFor(accounts, intake.captions) },
      },
      select: { id: true },
    });
  } catch {
    // two sends of the same export at once: the other made the post
    const other = await db.socialPost.findUnique({ where: { workspaceId_externalId: { workspaceId, externalId: intake.externalId } }, select: { id: true } });
    if (!other) throw new Error("The post couldn't be made.");
    return NextResponse.json({ id: other.id, url: await postLink(other.id), existing: true });
  }
  await writeAudit({ workspaceId, actorId: userId, action: "social.drafted", entityType: "social_post", entityId: post.id, meta: { via: "producer", externalId: intake.externalId, mediaId: media.id, networks: accounts.map((a) => a.platform) } });
  return NextResponse.json({ id: post.id, url: await postLink(post.id), existing: false, networks: accounts.length }, { status: 201 });
}
