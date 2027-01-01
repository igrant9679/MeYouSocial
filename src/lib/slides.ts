import { bodyHash } from "@/lib/blog-gates";
import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { writeAudit } from "@/lib/governance";
import { drawable } from "@/lib/images/social-frame";
import { drawSlide, slidesPdf, type SlideBrand } from "@/lib/images/slides";
import { llm } from "@/lib/llm";
import { brandContextBlock, motifPromptFor } from "@/lib/motifs";
import { soundText } from "@/lib/newsletter-text";
import { todayRule } from "@/lib/prompt-date";
import { resolveApprovalForCreate } from "@/lib/social/approval-for-create";
import { holdBy } from "@/lib/social/hold";
import { networkFor } from "@/lib/social/networks";
import { documentTitle } from "@/lib/social/post-extras";
import { frameDetails } from "@/lib/social/post-image";
import { slideWords } from "@/lib/social/picture-words";
import { keepWords } from "@/lib/social/picture-words-data";
import { getPostingTimeZone } from "@/lib/social/slots";
import { captionFor, drawnWords, readAnswer, readStored, slideLegs, SLIDES_SYSTEM, slidesProblem, tidySlides, type Slides, type SlidesText } from "@/lib/slides-text";
import { storage } from "@/lib/storage";
import { placeholderProblem } from "@/lib/studio-ai";
import { createHash, randomUUID } from "node:crypto";

/**
 * Slides from an article: written on a person's press, kept on the article (`BlogPost.slides`), edited by them, and made
 * into ONE draft post on a second press. Nothing here sends anything (lib/slides-text.ts).
 *
 * ⚠ Every write keeps the article's `updatedAt`, as the newsletter's do: slides aren't the article.
 * ⚠ The draft is held (`holdBy`): full autonomy never queues it. Its `externalId` is the slides' own key, so the same
 *   slides pressed twice open the post that is there.
 */
export type SlidesResult = { ok: true; slides: Slides } | { ok: false; message: string };
export type SlidesPost = { ok: true; id: string; already: boolean; said: string } | { ok: false; message: string };

const CHANGED = "Someone else changed these slides since you opened them. Copy what you want to keep, then reload the page.";
const GONE = "The article isn't here any more.";
const SCRIPT = "Slides can't be drawn in this alphabet yet: Publisher's server has only Latin, Greek and Cyrillic letters.";

const load = (workspaceId: string, postId: string) => db.blogPost.findFirst({ where: { id: postId, workspaceId } });

async function keep(post: { id: string; slides: string | null }, slides: Slides): Promise<SlidesResult> {
  // Raw, so @updatedAt doesn't move (lib/newsletter.ts says why).
  const n = await db.$executeRaw`UPDATE "BlogPost" SET "slides" = ${JSON.stringify(slides)} WHERE "id" = ${post.id} AND "slides" IS NOT DISTINCT FROM ${post.slides}`;
  return n === 1 ? { ok: true, slides } : { ok: false, message: CHANGED };
}
const without = ({ slides, caption, source }: Slides) => ({ slides, caption, source });

export async function writeSlides(workspaceId: string, postId: string, actorId: string | null): Promise<SlidesResult> {
  const post = await load(workspaceId, postId);
  if (!post) return { ok: false, message: GONE };
  if (!soundText(post.body ?? "")) return { ok: false, message: "This article has no text yet. Write or draft it first." };
  if (!drawable(post.title)) return { ok: false, message: SCRIPT };
  // Not told what the article states and nobody has a source for.
  const { backedBody, backedTitle } = await import("@/lib/unsourced");
  const text = soundText(await backedBody(workspaceId, post));
  if (!text) return { ok: false, message: "Everything this article states still needs a source, so there is nothing to make slides from. See Citations on the article." };
  const [title, org, motifs, brand, timeZone] = await Promise.all([
    backedTitle(workspaceId, post),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    motifPromptFor(workspaceId, post),
    brandContextBlock(workspaceId),
    getPostingTimeZone(workspaceId),
  ]);
  const prompt = [
    title ? `Article title: "${title}"` : null,
    org?.description ? `The company: ${org.description.slice(0, 400)}` : null,
    motifs, brand,
    `The article:\n${text.slice(0, 16_000)}`,
  ].filter(Boolean).join("\n\n");
  let answer: SlidesText | null = null;
  for (let attempt = 0; attempt < 2 && !answer; attempt++) {
    const res = await llm.complete({
      purpose: "article.slides", language: post.language, model: "", workspaceId, maxTokens: 8_000, timeoutMs: 60_000,
      system: `${SLIDES_SYSTEM}\n${todayRule(new Date(), timeZone)}`,
      messages: [{ role: "user", content: attempt ? `${prompt}\n\nYour last answer couldn't be used. Give every key of the JSON, keep every slide short, and write no web address or placeholder.` : prompt }],
    });
    const none = await placeholderProblem(res, "No slides were written.", workspaceId);
    if (none) return { ok: false, message: none };
    answer = readAnswer(res.content);
  }
  if (!answer) return { ok: false, message: "The slides didn't come back whole, so nothing was kept. Try again." };
  if (!drawable(drawnWords(answer))) return { ok: false, message: SCRIPT };
  const now = await load(workspaceId, postId);
  if (!now) return { ok: false, message: GONE };
  const old = readStored(now.slides);
  const kept = await keep(now, { ...answer, source: bodyHash(post.body), at: randomUUID(), before: old ? without(old) : null });
  if (kept.ok) await writeAudit({ workspaceId, actorId, action: "blog.slides_written", entityType: "blog_post", entityId: post.id, meta: { slides: answer.slides.length, again: !!old } });
  return kept;
}

export async function saveSlides(workspaceId: string, postId: string, at: string, typed: SlidesText): Promise<SlidesResult> {
  const post = await load(workspaceId, postId);
  const old = readStored(post?.slides);
  if (!post || !old) return { ok: false, message: GONE };
  if (old.at !== at) return { ok: false, message: CHANGED };
  const t = tidySlides(typed);
  const why = slidesProblem(t) ?? (drawable(drawnWords(t)) ? null : SCRIPT);
  if (why) return { ok: false, message: why };
  return keep(post, { ...old, ...t, at: randomUUID() });
}

/** The ones before come back, and these become the ones before. */
export async function restoreSlides(workspaceId: string, postId: string, at: string): Promise<SlidesResult> {
  const post = await load(workspaceId, postId);
  const old = readStored(post?.slides);
  if (!post || !old?.before) return { ok: false, message: GONE };
  if (old.at !== at) return { ok: false, message: CHANGED };
  return keep(post, { ...old.before, at: randomUUID(), before: without(old) });
}

export async function brandOf(workspaceId: string): Promise<SlideBrand> {
  const d = await frameDetails(workspaceId);
  return { brandName: d.brandName, logo: d.logo, handle: d.handle, website: d.website, colors: d.colors };
}

/** One slide as it will go out, for the card. Null when there is no such slide. */
export async function slidePicture(workspaceId: string, postId: string, i: number): Promise<Buffer | null> {
  const s = readStored((await load(workspaceId, postId))?.slides);
  return s?.slides[i] ? drawSlide(s.slides[i], i, s.slides.length, await brandOf(workspaceId)) : null;
}

/** All of them, drawn and as a PDF. */
async function drawAll(workspaceId: string, s: SlidesText): Promise<{ pictures: Buffer[]; pdf: Buffer; title: string }> {
  const brand = await brandOf(workspaceId);
  const pictures = await Promise.all(s.slides.map((x, i) => drawSlide(x, i, s.slides.length, brand)));
  const title = documentTitle(s.slides[0].heading, "Slides");
  return { pictures, pdf: await slidesPdf(pictures, title), title };
}

export async function slidesFile(workspaceId: string, postId: string): Promise<{ pdf: Buffer; title: string } | null> {
  const s = readStored((await load(workspaceId, postId))?.slides);
  return s && drawAll(workspaceId, s);
}

const liveLink = (p: { status: string; publishedUrl: string | null; retiredAt: Date | null }) =>
  p.publishedUrl && !p.retiredAt && /^https?:\/\//i.test(p.publishedUrl) ? p.publishedUrl : null;
const prefix = (postId: string) => `slides:${postId}:`;
const keyOf = (postId: string, t: SlidesText, link: string | null) =>
  prefix(postId) + createHash("sha256").update(JSON.stringify([t.slides, t.caption, link])).digest("hex").slice(0, 24);

/** What the newest post made from this article's slides holds: them as they are now, them without the article's address as it is now, or earlier ones. */
export async function postOfSlides(workspaceId: string, post: { id: string; slides: string | null; status: string; publishedUrl: string | null; retiredAt: Date | null }): Promise<{ id: string; now: boolean; link: boolean; draft: boolean } | null> {
  const s = readStored(post.slides);
  if (!s) return null;
  const rows = await db.socialPost.findMany({ where: { workspaceId, externalId: { startsWith: prefix(post.id) } }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, status: true, externalId: true } });
  const key = keyOf(post.id, s, liveLink(post));
  const bare = keyOf(post.id, s, null);
  const hit = rows.find((r) => r.externalId === key) ?? rows.find((r) => r.externalId === bare) ?? rows[0];
  return hit ? { id: hit.id, now: hit.externalId === key, link: hit.externalId === key || hit.externalId !== bare, draft: hit.status === "draft" || hit.status === "scheduled" } : null;
}

/** The slides as one held draft post: a PDF for LinkedIn, pictures for the networks whose post takes that many. */
export async function draftFromSlides(workspaceId: string, postId: string, at: string, by: { id: string; role: string }): Promise<SlidesPost> {
  const post = await load(workspaceId, postId);
  const s = readStored(post?.slides);
  if (!post || !s) return { ok: false, message: GONE };
  if (s.at !== at) return { ok: false, message: CHANGED };
  const link = liveLink(post);
  const externalId = keyOf(post.id, s, link);
  const where = { workspaceId_externalId: { workspaceId, externalId } };
  const there = await db.socialPost.findUnique({ where, select: { id: true } });
  if (there) return { ok: true, id: there.id, already: true, said: "These slides are already in this post." };

  const accounts = await db.zernioAccount.findMany({ where: { workspaceId, status: "connected", ...PICKABLE }, orderBy: { createdAt: "asc" }, select: { accountId: true, platform: true, displayName: true, username: true } });
  const { legs, leftOut } = slideLegs(accounts, s.slides.length);
  if (!legs.length) {
    return { ok: false, message: accounts.length ? "None of the connected accounts takes this many pictures in a post. Download the PDF, or connect LinkedIn, Instagram, Facebook or Threads." : "No social account is connected yet, so there is nowhere to post these. Connect one under Settings → Connections, or download the PDF." };
  }
  const earlier = await db.socialPost.count({ where: { workspaceId, externalId: { startsWith: prefix(post.id) }, status: { in: ["draft", "scheduled"] } } });
  const { pictures, pdf, title } = await drawAll(workspaceId, s);
  const stamp = Date.now();
  const mediaKeys = (await Promise.all(pictures.map((b, i) => storage.put(`slide-${stamp}-${i + 1}.jpg`, b, "image/jpeg", workspaceId)))).map((f) => f.key);
  // The words on each: read out to people who can't see it, and read by the brand check.
  await keepWords(workspaceId, mediaKeys.map((key, i) => ({ key, words: slideWords(s.slides[i]) })));
  const name = `${title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Slides"}.pdf`;
  const document = legs.some((l) => l.as === "pdf") ? { key: (await storage.put(name, pdf, "application/pdf", workspaceId)).key, name, title } : null;

  const text = captionFor(s.caption, link, "");
  const gate = await resolveApprovalForCreate(workspaceId, by.role);
  let made: { id: string };
  try {
    made = await db.socialPost.create({
      data: {
        workspaceId, createdById: by.id, topicId: post.topicId, text, mediaKeys: JSON.stringify(mediaKeys),
        status: "draft", source: "manual", approval: gate.approval, externalId, ...holdBy(by.id),
        targets: {
          create: legs.map(({ account: a, as }) => {
            const own = captionFor(s.caption, link, a.platform);
            return {
              provider: a.platform, accountId: a.accountId, accountName: a.displayName ?? a.username ?? a.platform,
              text: own === text ? null : own,
              ...(as === "pdf" && document ? { options: JSON.stringify({ document }) } : {}),
            };
          }),
        },
      },
      select: { id: true },
    });
  } catch (e) {
    // Two presses at once: the other made it.
    const other = await db.socialPost.findUnique({ where, select: { id: true } });
    if (!other) throw e;
    return { ok: true, id: other.id, already: true, said: "These slides are already in this post." };
  }
  await writeAudit({ workspaceId, actorId: by.id, action: "social.drafted", entityType: "social_post", entityId: made.id, meta: { via: "article slides", blogPostId: post.id, slides: s.slides.length, networks: legs.map((l) => l.account.platform) } });
  const out = leftOut.map((l) => `${networkFor(l.network)?.label ?? l.network} ${l.why}`);
  return { ok: true, id: made.id, already: false, said: `A draft with ${s.slides.length} slides. Nothing is sent until you choose when.${out.length ? ` Left out: ${out.join("; ")}.` : ""}${earlier ? " The post with the earlier slides hasn't gone out either: delete it if you don't want both." : ""}` };
}
