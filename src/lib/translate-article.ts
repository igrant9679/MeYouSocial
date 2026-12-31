import { createHash } from "node:crypto";
import { claimsFromMarkers, markerRegex, NEEDS_SOURCE } from "@/lib/citations-extract";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { stripExecutableHtml } from "@/lib/html-safety";
import { llm } from "@/lib/llm";
import { placeholderProblem } from "@/lib/studio-ai";
import { bodyAsk, cantTranslate, cutForTranslation, missingFigures, pieceProblem, readShort, shortAsk, translatorRules, unfenced, type ShortTexts } from "@/lib/translate-text";
import { countWords, isLanguage, languageName, looksEnglish, slugOf } from "@/lib/writing-language";

/**
 * Make an article in another language (2026-12-30): a new article with the text, titles, keywords, sources and pictures of
 * one that exists. It runs as a job (`TRANSLATE_JOB`, lib/jobs/blog-draft.ts), a piece at a time.
 *
 * ⚠ The new article stays in `drafting`. No step of the engine takes a drafting article that has a text, so nothing goes on
 *   until a person presses Send to review: somebody who knows the language has to have read it.
 * ⚠ All or nothing: the row is written once every piece has kept the article's structure (lib/translate-text.ts).
 * The original is never changed.
 */

export const TRANSLATE_JOB = "blog.translate";
/** The job's refId: one live job per article and language. */
export const translateRef = (rootId: string, to: string) => `${rootId}:${to}`;

/** The versions of an article: they all point at the one it began with. */
export const rootOf = (p: { id: string; translationOfId: string | null }) => p.translationOfId ?? p.id;

/** What `translationNote` holds: the text it was made from (to say when that has changed), and figures that aren't in the translation. */
export type TranslationNote = { source: string; figures: string[]; /** The article it was made from, which may itself be a version. */ from?: string };
export const bodyKey = (body: string | null) => createHash("md5").update(body ?? "").digest("hex");
export function readTranslationNote(raw: string | null): TranslationNote | null {
  try {
    const n = JSON.parse(raw ?? "") as Partial<TranslationNote>;
    return typeof n.source === "string" ? { source: n.source, figures: Array.isArray(n.figures) ? n.figures.filter((f): f is string => typeof f === "string") : [], ...(typeof n.from === "string" ? { from: n.from } : {}) } : null;
  } catch {
    return null;
  }
}

/** The language an article is in: what is recorded on it, else what its text says. "" when that is neither English nor the workspace's. */
export function languageOf(p: { language: string | null; body: string | null }, workspaceLanguage: string): string {
  if (p.language) return p.language;
  return looksEnglish((p.body ?? "").replace(/<[^>]+>/g, " ")) ? "en" : workspaceLanguage === "en" ? "" : workspaceLanguage;
}

/** The article and its other versions, with the languages they are in. */
export async function versionsOf(workspaceId: string, postId: string) {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, include: { workspace: { select: { defaultLanguage: true } } } });
  if (!post) return null;
  const root = rootOf(post);
  const others = await db.blogPost.findMany({
    where: { workspaceId, id: { not: post.id }, OR: [{ id: root }, { translationOfId: root }] },
    select: { id: true, title: true, status: true, language: true, translationOfId: true, body: true },
    orderBy: { createdAt: "asc" },
  });
  return {
    post,
    root,
    own: languageOf(post, post.workspace.defaultLanguage),
    others: others.map(({ body, ...o }) => ({ ...o, language: languageOf({ ...o, body }, post.workspace.defaultLanguage), key: bodyKey(body) })),
  };
}

type Ctx = { once: <T>(step: string, fn: () => Promise<T>) => Promise<T>; progress: (n: number) => Promise<void> };

/** Do the work. Throws a sentence for a person when it can't; the job keeps it. Returns the new article's id. */
export async function translateArticle(i: { workspaceId: string; postId: string; to: string; actorId: string | null }, ctx: Ctx): Promise<string> {
  const v = await versionsOf(i.workspaceId, i.postId);
  if (!v || !isLanguage(i.to)) throw new Error("The article isn't here any more.");
  const { post, root } = v;
  const there = v.others.find((o) => o.language === i.to);
  if (there) return there.id;
  const why = cantTranslate({ body: post.body, to: i.to, own: v.own, made: [] });
  if (why) throw new Error(why);
  // Every spelling of the marker holds an article; the translator is told to keep one, so the text it gets has only that one.
  const body = post.body!.replace(markerRegex(), NEEDS_SOURCE);
  const name = languageName(i.to);
  const [citations, images] = await Promise.all([
    db.blogCitation.findMany({ where: { postId: post.id }, orderBy: { createdAt: "asc" } }),
    db.blogImage.findMany({ where: { postId: post.id } }),
  ]);
  const ask = (content: string, maxTokens: number) =>
    llm.complete({ purpose: "article.translate", model: post.model ?? "", system: translatorRules(i.to), messages: [{ role: "user", content }], maxTokens, timeoutMs: 180_000, workspaceId: i.workspaceId });

  // A retry keeps what an earlier attempt translated, but only of the same text.
  const text0 = bodyKey(body).slice(0, 8);
  const pieces = cutForTranslation(body);
  const done: string[] = [];
  for (const [n, piece] of pieces.entries()) {
    done.push(await ctx.once(`${text0}:piece:${n}`, async () => {
      let problem = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await ask(attempt ? `${bodyAsk(piece)}\n\nYour last answer couldn't be used: ${problem}. Keep every tag, address and marker.` : bodyAsk(piece), 8_000);
        const none = await placeholderProblem(res, `No version in ${name} was made.`, i.workspaceId);
        if (none) throw new Error(none);
        const out = unfenced(res.content);
        const bad = pieceProblem(piece, out);
        if (!bad) return out;
        problem = bad;
      }
      throw new Error(`No version in ${name} was made: in part ${n + 1} of ${pieces.length}, ${problem}. The article is as it was. Try again.`);
    }));
    await ctx.progress((n + 1) / (pieces.length + 1));
  }

  let secondary: string[] = [];
  try { secondary = (JSON.parse(post.secondaryKeywords) as unknown[]).filter((x): x is string => typeof x === "string"); } catch { secondary = []; }
  const asked: ShortTexts = {
    title: post.title, metaTitle: post.metaTitle, metaDescription: post.metaDescription, focusKeyword: post.focusKeyword, secondaryKeywords: secondary,
    ogTitle: post.ogTitle, ogDescription: post.ogDescription, claims: citations.map((c) => c.claim), alts: images.map((x) => x.altText ?? "").filter(Boolean),
  };
  const short = await ctx.once(`${text0}:short:${bodyKey(JSON.stringify(asked)).slice(0, 8)}`, async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await ask(shortAsk(asked), 4_000);
      const none = await placeholderProblem(res, `No version in ${name} was made.`, i.workspaceId);
      if (none) throw new Error(none);
      const read = readShort(unfenced(res.content), asked);
      if (read) return read;
    }
    throw new Error(`No version in ${name} was made: the title and search texts didn't come back complete. The article is as it was. Try again.`);
  });

  const text = stripExecutableHtml(done.join(""));
  // Claims still open are read from the new text's own markers, so checking one finds its sentence. One that has no marker
  // in the original comes across as it is: it must go on holding the article.
  const plain = (h: string) => h.replace(/<[^>]+>/g, " ");
  const marked = new Set(claimsFromMarkers(plain(body), 100));
  const claims = [
    ...citations.map((c, n) => ({ c, claim: short.claims[n] })).filter(({ c }) => c.verified || !marked.has(c.claim)).map(({ c, claim }) => ({ claim, sourceUrl: c.sourceUrl, verified: c.verified })),
    ...claimsFromMarkers(plain(text), 100).map((claim) => ({ claim, sourceUrl: null, verified: false })),
  ];
  let alt = 0;
  const pictures = images.map((x) => ({
    role: x.role, url: x.url, altText: x.altText ? short.alts[alt++] : x.altText, width: x.width, height: x.height, source: x.source, status: x.status, branded: x.branded, brief: x.brief,
  }));
  const slug = slugOf(short.slug ?? short.title).slice(0, 80);
  const note: TranslationNote = { source: bodyKey(post.body), from: post.id, figures: missingFigures(body, text).slice(0, 20) };

  const made = await db.blogPost.create({
    data: {
      workspaceId: i.workspaceId, title: short.title, body: text, status: "drafting", language: i.to, translationOfId: root, translationNote: JSON.stringify(note),
      // An address the original already has would clash with it on the site.
      slug: slug && slug !== post.slug ? slug : slug ? `${slug}-${i.to}` : null,
      metaTitle: short.metaTitle, metaDescription: short.metaDescription, focusKeyword: short.focusKeyword, secondaryKeywords: JSON.stringify(short.secondaryKeywords),
      ogTitle: short.ogTitle, ogDescription: short.ogDescription, audience: post.audience, wordCountTarget: countWords(plain(text)) || null, motifs: post.motifs, contentTier: post.contentTier,
      readingLevel: post.readingLevel, templateKey: post.templateKey, model: post.model, categories: post.categories, tags: post.tags, topicId: post.topicId, smeProfileId: post.smeProfileId,
      createdById: i.actorId,
      citations: { create: claims },
      images: { create: pictures },
      versions: { create: { label: `made from “${post.title.slice(0, 120)}”`, body: text, actorId: i.actorId } },
    },
    select: { id: true },
  });
  await writeAudit({ workspaceId: i.workspaceId, actorId: i.actorId, action: "blog.translated", entityType: "blog_post", entityId: made.id, meta: { from: post.id, to: i.to, pieces: pieces.length, figuresToCheck: note.figures.length } });
  // It took minutes, and the person was told they could leave the page. A review given to them, so it counts as one.
  if (i.actorId) {
    const { notify } = await import("@/lib/notify");
    await notify({
      workspaceId: i.workspaceId, kind: "assigned", userIds: [i.actorId], entityType: "blog_post", entityId: made.id, path: `/blog/${made.id}`,
      title: `The ${name} version is ready to read: ${short.title}`,
      body: `It waits in drafting until someone who knows ${name} has read it and pressed Send to review.`,
    });
  }
  return made.id;
}
