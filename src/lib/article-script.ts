import { ARTICLE_KIND, ARTICLE_MAX, ARTICLE_MIN_WORDS, articleAsk, articleBlock, fitting, lengthsFor, readScriptAnswer, saidIn } from "@/lib/article-script-text";
import { countWords, durationSeconds } from "@/lib/canvas/duration";
import { systemForScript } from "@/lib/canvas/prompts";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { llm } from "@/lib/llm";
import { brandContextBlock } from "@/lib/motifs";
import { soundText } from "@/lib/newsletter-text";
import { todayRule } from "@/lib/prompt-date";
import { passStamp } from "@/lib/provenance";
import { scriptClaims, titleClaims } from "@/lib/script-claims";
import { channelGiven } from "@/lib/script-claims-run";
import { spokenWords } from "@/lib/script-outline";
import { softLimitProblem } from "@/lib/soft-limits";
import { getPostingTimeZone } from "@/lib/social/slots";
import { placeholderProblem, STUDIO_TIMEOUT_MS, templateBlock } from "@/lib/studio-ai";
import { pickWriterVoice, voiceForWriter } from "@/lib/voice-brief";
import { languageName } from "@/lib/writing-language";

/**
 * A video script from an article, on a person's press (2027-01-01): a new script in draft in one of the workspace's
 * channels, told in that channel's voice and language. The article doesn't change and nothing goes out.
 *
 * ⚠ The writer gets `backedBody` / `backedTitle`: what nobody has a source for never reaches the video.
 * ⚠ The article it was given is kept with the script (`ResearchSource`, kind "article"): it vouches for the script's
 *   figures (lib/script-claims-run.ts) and every later writer of that script reads it too (`sourceArticle`).
 */
export type ArticleScript = { ok: true; id: string; title: string; said: string } | { ok: false; message: string };

export async function writeArticleScript(workspaceId: string, postId: string, o: { channelId: string; minutes: number; actorId: string }): Promise<ArticleScript> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post) return { ok: false, message: "The article isn't here any more." };
  const ch = await db.channel.findFirst({
    where: { id: o.channelId, workspaceId, differentiation: { not: null } },
    include: { voiceProfiles: { select: { id: true, isDefault: true, data: true } }, memory: { orderBy: { createdAt: "asc" } } },
  });
  if (!ch) return { ok: false, message: "No script was written: pick a channel that is set up." };
  const limit = await softLimitProblem("script", workspaceId, o.actorId);
  if (limit) return { ok: false, message: limit };
  if (!soundText(post.body ?? "")) return { ok: false, message: "This article has no text yet. Write or draft it first." };
  const { backedBody, backedTitle } = await import("@/lib/unsourced");
  const text = soundText(await backedBody(workspaceId, post)).slice(0, ARTICLE_MAX);
  if (!text) return { ok: false, message: "Everything this article states still needs a source, so there is nothing to make a video from. See Citations on the article." };
  const has = countWords(text), lengths = lengthsFor(has);
  if (!lengths.length) return { ok: false, message: `No script was written: this article has ${has} words a video can use, and it takes at least ${ARTICLE_MIN_WORDS}. What still needs a source doesn't count.` };
  const minutes = fitting(o.minutes, lengths);
  const [title, template, brand, timeZone, known] = await Promise.all([
    backedTitle(workspaceId, post),
    ch.defaultTemplateId ? db.template.findFirst({ where: { id: ch.defaultTemplateId, OR: [{ channelId: ch.id }, { channelId: null }] }, select: { name: true, structure: true } }) : null,
    brandContextBlock(workspaceId),
    getPostingTimeZone(workspaceId),
    channelGiven(workspaceId, ch),
  ]);
  const given = [known, title, text].join("\n");
  const system = [
    systemForScript({
      channelName: ch.name, niche: ch.nicheDescription ?? "", voice: voiceForWriter(pickWriterVoice(ch.voiceProfiles, null)?.data),
      template: templateBlock(template), lengthGuide: saidIn(minutes * 60), memory: ch.memory.map((m) => m.body),
    }),
    todayRule(new Date(), timeZone),
  ].join("\n");
  const ask = [articleAsk({ minutes, language: languageName(ch.defaultLanguage), live: !!post.publishedUrl && !post.retiredAt }), brand, articleBlock(title || null, text)].filter(Boolean).join("\n\n");

  type Draft = { title: string | null; body: string; by: string; bare: string[] };
  let best: Draft | null = null, why = "";
  let next = ask;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await llm.complete({ purpose: "script.article", model: ch.defaultModel ?? "", workspaceId, maxTokens: 8_000, timeoutMs: STUDIO_TIMEOUT_MS.outline, system, messages: [{ role: "user", content: next }] });
    const none = await placeholderProblem(res, "No script was written.", workspaceId);
    if (none) { if (best) break; return { ok: false, message: none }; }
    const r = readScriptAnswer(res.content, minutes);
    if ("problem" in r) {
      why = r.problem;
      next = `${ask}\n\nYour last answer couldn't be used: ${r.problem}. Write the whole script again.`;
      continue;
    }
    const bare = scriptClaims(r.body, given, []);
    if (!best || bare.length < best.bare.length) best = { ...r, by: passStamp(res), bare };
    if (!bare.length) break;
    next = `${ask}\n\nYour last script stated things that aren't in the article:\n${bare.slice(0, 8).map((c) => `- ${c}`).join("\n")}\nWrite the whole script again without them, and put no other figure, study, quotation or customer in their place.`;
  }
  if (!best) return { ok: false, message: `No script was written: ${why}. Try again.` };

  // A title that promises what the article doesn't say gives way to the article's own.
  const name = best.title && !titleClaims(best.title, given, []) ? best.title : post.title;
  const words = spokenWords(best.body), seconds = durationSeconds(words);
  const script = await db.script.create({
    data: {
      channelId: ch.id, authorId: o.actorId, title: name.slice(0, 200), workflow: "canvas", language: ch.defaultLanguage, templateId: template ? ch.defaultTemplateId : null, model: ch.defaultModel,
      body: best.body, bodyBy: best.by, wordCount: words, durationSeconds: seconds,
      research: { create: { channelId: ch.id, kind: ARTICLE_KIND, ref: post.id, title: title || null, content: text } },
      chat: { create: { channelId: ch.id, userId: o.actorId, type: "canvas", title: name.slice(0, 200), messages: { create: { role: "assistant", content: `Written from the article **${post.title}**. Change anything in the script, or tell me what to do differently.` } } } },
    },
    select: { id: true },
  });
  await writeAudit({ workspaceId, actorId: o.actorId, action: "script.from_article", entityType: "script", entityId: script.id, meta: { postId: post.id, minutes, words, bare: best.bare.length } });
  return {
    ok: true, id: script.id, title: name,
    said: `The script "${name}" is ready: about ${saidIn(seconds)} read aloud. Open it under Video script.${best.bare.length ? ` It states ${best.bare.length === 1 ? "one thing" : `${best.bare.length} things`} the article doesn't; the script's page lists ${best.bare.length === 1 ? "it" : "them"}.` : ""}`,
  };
}

/** The scripts written from an article, newest first. */
export async function scriptsOfArticle(workspaceId: string, postId: string) {
  return db.script.findMany({
    where: { channel: { workspaceId }, research: { some: { kind: ARTICLE_KIND, ref: postId } } },
    orderBy: { createdAt: "desc" }, take: 10,
    select: { id: true, title: true, status: true, durationSeconds: true, createdAt: true, channel: { select: { name: true } } },
  });
}

/** The article a script was written from, as its other writers are told it; "" when there is none. */
export async function sourceArticle(scriptId: string): Promise<string> {
  const a = await db.researchSource.findFirst({ where: { scriptId, kind: ARTICLE_KIND }, select: { title: true, content: true } });
  return a?.content ? `\n\n${articleBlock(a.title, a.content)}` : "";
}

/** The same article to link to, while it still stands. */
export async function articleOfScript(workspaceId: string, scriptId: string): Promise<{ id: string; title: string } | null> {
  const a = await db.researchSource.findFirst({ where: { scriptId, kind: ARTICLE_KIND }, select: { ref: true } });
  return a ? db.blogPost.findFirst({ where: { id: a.ref, workspaceId }, select: { id: true, title: true } }) : null;
}
