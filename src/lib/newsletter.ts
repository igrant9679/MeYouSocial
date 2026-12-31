import { bodyHash } from "@/lib/blog-gates";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { llm } from "@/lib/llm";
import { brandContextBlock, motifPromptFor } from "@/lib/motifs";
import { BODY_MAX, BUTTON_MAX, editProblem, NEWSLETTER_SYSTEM, PREVIEW_MAX, readAnswer, readNewsletter, soundText, SUBJECT_MAX, type Newsletter, type NewsletterText } from "@/lib/newsletter-text";
import { todayRule } from "@/lib/prompt-date";
import { getPostingTimeZone } from "@/lib/social/slots";
import { placeholderProblem } from "@/lib/studio-ai";
import { randomUUID } from "node:crypto";

/**
 * The email to subscribers on an article: written on a person's press, kept on the article (`BlogPost.newsletter`), edited
 * and copied by them. Nothing here sends anything (lib/newsletter-text.ts).
 *
 * ⚠ Every write keeps the article's `updatedAt`: the email isn't the article, and the page's Save refuses an article that
 *   changed since it was opened.
 */
export type NewsletterResult = { ok: true; email: Newsletter } | { ok: false; message: string };

const CHANGED = "Someone else changed this email since you opened it. Copy what you want to keep, then reload the page.";
const GONE = "The article isn't here any more.";

const load = (workspaceId: string, postId: string) => db.blogPost.findFirst({ where: { id: postId, workspaceId } });

/** Keep it, if the stored one is still the one we read. */
async function keep(post: { id: string; newsletter: string | null }, email: Newsletter): Promise<NewsletterResult> {
  // Raw, so @updatedAt doesn't move and an edit of the article made meanwhile isn't given an older time.
  const n = await db.$executeRaw`UPDATE "BlogPost" SET "newsletter" = ${JSON.stringify(email)} WHERE "id" = ${post.id} AND "newsletter" IS NOT DISTINCT FROM ${post.newsletter}`;
  return n === 1 ? { ok: true, email } : { ok: false, message: CHANGED };
}

const without = ({ subject, preview, body, button, subjects, source }: Newsletter) => ({ subject, preview, body, button, subjects, source });

export async function writeNewsletter(workspaceId: string, postId: string, actorId: string | null): Promise<NewsletterResult> {
  const post = await load(workspaceId, postId);
  if (!post) return { ok: false, message: GONE };
  if (!soundText(post.body ?? "")) return { ok: false, message: "This article has no text yet. Write or draft it first." };
  // The email isn't told what the article states and nobody has a source for.
  const text = soundText(await (await import("@/lib/unsourced")).backedBody(workspaceId, post));
  if (!text) return { ok: false, message: "Everything this article states still needs a source, so there is nothing to write the email from. See Citations on the article." };
  const [org, motifs, brand, timeZone] = await Promise.all([
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    motifPromptFor(workspaceId, post),
    brandContextBlock(workspaceId),
    getPostingTimeZone(workspaceId),
  ]);
  const prompt = [
    `Article title: "${post.title}"`,
    org?.description ? `The company: ${org.description.slice(0, 400)}` : null,
    motifs, brand,
    `The article:\n${text.slice(0, 16_000)}`,
  ].filter(Boolean).join("\n\n");
  let answer: ReturnType<typeof readAnswer> = null;
  for (let attempt = 0; attempt < 2 && !answer; attempt++) {
    const res = await llm.complete({
      purpose: "article.newsletter", language: post.language, model: "", workspaceId, maxTokens: 8_000, timeoutMs: 60_000,
      system: `${NEWSLETTER_SYSTEM}\n${todayRule(new Date(), timeZone)}`,
      messages: [{ role: "user", content: attempt ? `${prompt}\n\nYour last answer couldn't be used. Give every key of the JSON, and no web address or placeholder.` : prompt }],
    });
    const none = await placeholderProblem(res, "No email was written.", workspaceId);
    if (none) return { ok: false, message: none };
    answer = readAnswer(res.content);
  }
  if (!answer) return { ok: false, message: "The email didn't come back whole, so nothing was kept. Try again." };
  // Read again: the call took a while, and somebody may have edited the one that was there.
  const now = await load(workspaceId, postId);
  if (!now) return { ok: false, message: GONE };
  const old = readNewsletter(now.newsletter);
  const kept = await keep(now, { ...answer, source: bodyHash(post.body), at: randomUUID(), before: old ? without(old) : null });
  if (kept.ok) await writeAudit({ workspaceId, actorId, action: "blog.newsletter_written", entityType: "blog_post", entityId: post.id, meta: { again: !!old } });
  return kept;
}

export async function saveNewsletter(workspaceId: string, postId: string, at: string, text: NewsletterText): Promise<NewsletterResult> {
  const post = await load(workspaceId, postId);
  const old = readNewsletter(post?.newsletter);
  if (!post || !old) return { ok: false, message: GONE };
  if (old.at !== at) return { ok: false, message: CHANGED };
  const why = editProblem(text);
  if (why) return { ok: false, message: why };
  const line = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);
  return keep(post, { ...old, subject: line(text.subject, SUBJECT_MAX), preview: line(text.preview, PREVIEW_MAX), button: line(text.button, BUTTON_MAX), body: text.body.replace(/\r\n?/g, "\n").trim().slice(0, BODY_MAX), at: randomUUID() });
}

/** The one before comes back, and this one becomes the one before. */
export async function restoreNewsletter(workspaceId: string, postId: string, at: string): Promise<NewsletterResult> {
  const post = await load(workspaceId, postId);
  const old = readNewsletter(post?.newsletter);
  if (!post || !old?.before) return { ok: false, message: GONE };
  if (old.at !== at) return { ok: false, message: CHANGED };
  return keep(post, { ...old.before, at: randomUUID(), before: without(old) });
}
