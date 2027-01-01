import { db } from "@/lib/db";
import { cleanNotes, tooLong } from "@/lib/article-notes-text";
import { countWords } from "@/lib/canvas/duration";
import { excerptFor } from "@/lib/find-source";
import { writeAudit } from "@/lib/governance";
import { quoteForPrompt } from "@/lib/reach/core";

/** What a person gave an article to be written from (lib/article-notes-text.ts). `npm run eval:article-notes-db`. */

export async function notesOf(workspaceId: string, postId: string): Promise<string> {
  return (await db.blogPostNotes.findFirst({ where: { postId, post: { workspaceId } }, select: { text: true } }))?.text ?? "";
}

/** With the notes of the article a translation was made from: what those state and whom they name holds for it too. */
export async function notesBehind(workspaceId: string, postId: string): Promise<string> {
  const rows = await db.blogPostNotes.findMany({ where: { post: { workspaceId, OR: [{ id: postId }, { translations: { some: { id: postId } } }] } }, select: { text: true } });
  return rows.map((r) => r.text).join("\n\n");
}

/** Keep them, cleaned; an empty box takes them away. ⚠ An AI app has no way in here: what it wrote would vouch for itself. */
export async function keepNotes(workspaceId: string, postId: string, typed: string, actorId: string): Promise<{ ok: true; notes: string } | { ok: false; why: string }> {
  const notes = cleanNotes(typed);
  const why = tooLong(notes);
  if (why) return { ok: false, why };
  if (!(await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: { id: true } }))) return { ok: false, why: "The article isn't here any more." };
  const had = await notesOf(workspaceId, postId);
  if (had === notes) return { ok: true, notes };
  if (!notes) await db.blogPostNotes.deleteMany({ where: { postId } });
  else await db.blogPostNotes.upsert({ where: { postId }, create: { postId, text: notes, updatedById: actorId }, update: { text: notes, updatedById: actorId } });
  // Their length, never their words: the log is read by more people than the notes are.
  await writeAudit({ workspaceId, actorId, action: notes ? "blog.notes_kept" : "blog.notes_removed", entityType: "blog_post", entityId: postId, meta: { words: countWords(notes) } });
  return { ok: true, notes };
}

/** The notes as a prompt carries them: whole while they fit, else the parts about `about`. */
export const notesBlock = (notes: string, about: string, max: number): string => quoteForPrompt("The notes for this article", excerptFor(notes, about, max), max);
