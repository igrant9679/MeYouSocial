"use server";

import { requireRole } from "@/lib/acl";
import { db } from "@/lib/db";
import { aiStop } from "@/lib/press-says";
import { cleanAnswer, describePrompt } from "@/lib/social/picture-words";
import { ownsStoredKey } from "@/lib/social/post-image";
import { storage } from "@/lib/storage";
import { askAboutImage } from "@/lib/vision";
import { languageRule } from "@/lib/writing-language";

const MAX_BYTES = 25 * 1024 * 1024;
const TYPE_IT = "Type what it shows, or try again in a minute.";

/**
 * "Describe it" in Compose and the post editor (2026-12-31): an AI that sees the picture proposes what it shows, in the
 * box, where the person reads it before anything is sent. A press, never by itself. Nothing is stored here.
 */
export async function describePictureAction(formData: FormData): Promise<{ ok: true; words: string } | { ok: false; error: string }> {
  const { workspace } = await requireRole("EDITOR");
  const stop = await aiStop(workspace.id, "image");
  if (stop) return { ok: false, error: stop };
  const key = String(formData.get("key") ?? ""), file = formData.get("file");
  let raw: Buffer | null = null;
  if (file instanceof File && file.size) {
    if (file.size > MAX_BYTES) return { ok: false, error: `This picture is too big to look at (25 MB is the most). ${TYPE_IT}` };
    raw = Buffer.from(await file.arrayBuffer());
  } else if (key && (await ownsStoredKey(workspace.id, key))) raw = await storage.get(key).catch(() => null);
  if (!raw) return { ok: false, error: "That picture couldn't be read. Type what it shows." };
  try {
    // Small is enough to see what it shows, and costs less.
    const sharp = (await import("sharp")).default;
    const bytes = await sharp(raw).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).flatten({ background: "white" }).jpeg({ quality: 82 }).toBuffer();
    const ws = await db.workspace.findUnique({ where: { id: workspace.id }, select: { defaultLanguage: true } });
    const words = cleanAnswer(await askAboutImage({ bytes, mimeType: "image/jpeg", source: "a post's picture" }, describePrompt(languageRule(ws?.defaultLanguage)), workspace.id));
    if (words) return { ok: true, words };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.warn(`[picture-words] ${workspace.id}: a picture couldn't be described —`, why.slice(0, 300));
    if (/No vision-capable key/.test(why)) return { ok: false, error: "Looking at a picture needs a Google or OpenAI key (Settings → Keys). Until then, type what it shows." };
  }
  return { ok: false, error: `The picture couldn't be described just now. ${TYPE_IT}` };
}
