"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { probeVideo, videoKind } from "@/lib/media-probe";
import { brandedShortForPost, composeHref, contentTypeFor, mediaNameFor, postBack, postNote, renderVideoForPost } from "@/lib/video-to-post";

/**
 * Use in a post (lib/video-to-post.ts says why): a finished render or branded short joins Media — once per file, with
 * its length and frame size read from the bytes like any video Media keeps (E-SOC-08), so the network rules can check
 * it — and Compose opens with it attached. Editors only, like Compose. Nothing is sent: the post is still written,
 * checked and sent from Compose.
 */
export async function videoToPostAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");
  const from = formData.get("from");

  let title: string;
  let aspect: string | null = null;
  let description: string;
  let blogPostId: string | null = null;
  let pick;
  if (kind === "branded") {
    const s = await db.brandedShort.findFirst({ where: { id, workspaceId: workspace.id }, select: { title: true, status: true, storedUrl: true, blogPostId: true } });
    if (!s) redirect(postBack(from, {}, "That branded short isn't in this workspace any more."));
    title = s.title;
    aspect = "9:16";
    blogPostId = s.blogPostId;
    description = "A branded short made on Publisher.";
    pick = brandedShortForPost(s);
  } else {
    const r = await db.videoRender.findFirst({
      where: { id, workspaceId: workspace.id },
      select: { title: true, status: true, provider: true, scenes: true, assembledUrl: true, storedUrl: true, assemblyStatus: true, aspect: true, blogPostId: true },
    });
    if (!r) redirect(postBack(from, {}, "That video isn't in this workspace any more."));
    title = r.title;
    aspect = r.aspect;
    blogPostId = r.blogPostId;
    description = "Made on Video → Renders.";
    pick = renderVideoForPost(r);
  }
  const ids = { renderId: kind === "branded" ? null : id, blogPostId };
  if (!pick.ok) redirect(postBack(from, ids, pick.reason));

  // The same file joins Media once: pressing it again (or on another page) opens Compose with the same item.
  const where = { workspaceId_key: { workspaceId: workspace.id, key: pick.key } };
  const select = { id: true, name: true, durationSec: true, width: true, height: true } as const;
  let item = await db.mediaItem.findUnique({ where, select });
  if (!item) {
    const bytes = await storage.get(pick.key);
    if (!bytes) redirect(postBack(from, ids, "The video's file couldn't be read from storage, so it wasn't added to Media."));
    const was = videoKind(bytes);
    if (!was) redirect(postBack(from, ids, "The stored file doesn't read as an MP4 or WebM video, so it wasn't added to Media."));
    const facts = await probeVideo(bytes);
    const data = {
      workspaceId: workspace.id,
      key: pick.key,
      name: mediaNameFor(title),
      description,
      contentType: contentTypeFor(was),
      durationSec: facts?.durationSec ?? null,
      width: facts?.width ?? null,
      height: facts?.height ?? null,
      createdById: user.id,
    };
    // Two presses at once: the second create hits the unique key, and the row the first made is the one.
    item = await db.mediaItem.create({ data, select }).catch(() => db.mediaItem.findUnique({ where, select }));
    if (!item) redirect(postBack(from, ids, "The video couldn't be added to Media — try again."));
    revalidatePath("/social/media");
  }
  redirect(composeHref(item.id, postNote({ title: item.name, durationSec: item.durationSec, width: item.width, height: item.height, aspect })));
}
