import { db } from "@/lib/db";
import { returnToReviewAfterEdit } from "@/lib/blog-gates";
import { writeAudit } from "@/lib/governance";
import { sameWords } from "@/lib/sentences";
import { CUT_NEAR, breaksOff, wholeSentences } from "@/lib/search-text";

/**
 * Articles whose search description stops in the middle of a sentence: the ones cut at 155 characters before 31 December 2026, and any somebody
 * pasted short. Reads what is stored, changes nothing by itself. `npm run eval:search-text-db`.
 */
export type Broken = { id: string; title: string; status: string; /** As stored. */ now: string; /** Its whole sentences, or null when none says enough alone. */ whole: string | null; /** Changing it opens a new revision of the page on WordPress. */ onWordPress: boolean };

const STEPS = ["final_approval", "draft_review", "published"];
const SELECT = { id: true, title: true, status: true, metaDescription: true, wpPostId: true } as const;
type Row = { id: string; title: string; status: string; metaDescription: string | null; wpPostId: number | null };
const read = (p: Row): Broken[] => (breaksOff(p.metaDescription, CUT_NEAR) ? [{ id: p.id, title: p.title, status: p.status, now: p.metaDescription!, whole: wholeSentences(p.metaDescription!), onWordPress: p.status === "published" && p.wpPostId != null }] : []);

/** Those nearest to going out first. One article, whatever its step, when `postId` is given. */
export async function brokenDescriptions(workspaceId: string, postId?: string): Promise<Broken[]> {
  const rows = await db.blogPost.findMany({
    where: { workspaceId, metaDescription: { not: null }, ...(postId ? { id: postId } : { status: { in: STEPS } }) },
    select: SELECT, orderBy: { updatedAt: "desc" }, take: 1000,
  });
  return rows.flatMap(read).sort((a, b) => STEPS.indexOf(a.status) - STEPS.indexOf(b.status));
}

/** Keep the whole sentences, on each article whose description is still the one the person saw. Returns how many changed. */
export async function keepWhole(workspaceId: string, seen: { id: string; was: string }[], actorId: string): Promise<number> {
  let n = 0;
  for (const s of seen.slice(0, 200)) {
    const [now] = await brokenDescriptions(workspaceId, s.id);
    if (!now?.whole || !sameWords(now.now, s.was)) continue;
    const done = await db.blogPost.updateMany({ where: { id: s.id, workspaceId, metaDescription: now.now }, data: { metaDescription: now.whole } });
    if (!done.count) continue;
    n++;
    await told(workspaceId, s.id, actorId, now.now, "whole sentences");
  }
  return n;
}

/** What it said before is in the audit log, and an approved article is read again, as after any change of its words. */
async function told(workspaceId: string, postId: string, actorId: string, was: string, how: string) {
  await writeAudit({ workspaceId, actorId, action: "blog.description_mended", entityType: "blog_post", entityId: postId, meta: { was, how } });
  await returnToReviewAfterEdit(workspaceId, postId, "search description", actorId);
}

/** A new one from the AI, in place of the one the person saw: what it reads, or what to tell them. */
export async function writeDescription(workspaceId: string, postId: string, was: string, actorId: string): Promise<{ title: string; now: string } | { problem: string }> {
  const [now] = await brokenDescriptions(workspaceId, postId);
  if (!now || !sameWords(now.now, was)) return { problem: CHANGED };
  const { generateSeoMetaCore } = await import("@/lib/blog-seo");
  const r = await generateSeoMetaCore(workspaceId, postId, { descriptionInPlaceOf: now.now });
  if (!r.ok) {
    if (r.reason === "changed") return { problem: CHANGED };
    if (r.reason === "paused") return { problem: "Everything is paused, so nothing was written." };
    const why = await (await import("@/lib/llm/provider-health")).refusalNote(workspaceId);
    return { problem: `${why ?? "The AI didn't answer."} The description is as it was.` };
  }
  await told(workspaceId, postId, actorId, now.now, "written again");
  const row = await db.blogPost.findUnique({ where: { id: postId }, select: { metaDescription: true } });
  return { title: now.title, now: row?.metaDescription ?? "" };
}
export const CHANGED = "That description has changed since this page was opened, so nothing was done.";
