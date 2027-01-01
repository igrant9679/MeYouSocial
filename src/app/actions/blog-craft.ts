"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { notesBlock, notesOf } from "@/lib/article-notes";
import { NOTES_RULE } from "@/lib/article-notes-text";
import { db } from "@/lib/db";
import { llm } from "@/lib/llm";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { generateOutlineCore } from "@/lib/blog-autopilot";
import { returnToReviewAfterEdit } from "@/lib/blog-gates";
import { motifPromptFor } from "@/lib/motifs";
import { settleTitle } from "@/lib/search-text";
import { noAnswerSays, PAUSED_SAYS, pressSays } from "@/lib/press-says";
import { articleHref } from "@/lib/articles-view";
import { inventedIn } from "@/lib/draft-claims";
import { keepFromSection } from "@/lib/richtext";

/**
 * Craft actions (Wave A′): outline, per-section regenerate, A/B titles,
 * AI meta tags, image alt text. Title variants are transient — stored in the
 * generic Setting KV under blog:titles:<postId> (postId is globally unique).
 */

export async function generateOutlineAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) pressSays(`/blog/${id}`, "err", PAUSED_SAYS);
  const made = await generateOutlineCore(workspace.id, id);
  if (!made) pressSays(`/blog/${id}`, "err", await noAnswerSays(workspace.id, "No outline was written.", true));
  revalidatePath(`/blog/${id}`);
  pressSays(`/blog/${id}`, "ok", "The outline is written. It stands under the text.");
}

export async function saveOutlineAction(formData: FormData) {
  const id = String(formData.get("id"));
  const raw = String(formData.get("outline") ?? "").trim();
  const { workspace } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post) return;
  let clean: string | null = null;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Array<{ heading?: string; points?: string[] }>;
      clean = JSON.stringify(
        parsed
          .filter((s) => typeof s.heading === "string" && s.heading.trim())
          .slice(0, 8)
          .map((s) => ({ heading: s.heading!.trim().slice(0, 150), points: (s.points ?? []).filter((p) => typeof p === "string").slice(0, 5) })),
      );
    } catch {
      clean = "bad"; // keep the old outline rather than destroy it, and say so: redirect() can't be called in a try
    }
  }
  if (clean === "bad") redirect(`/blog/${post.id}?flashErr=${encodeURIComponent("The outline wasn't saved: its brackets, quotes or commas don't add up. Your text is still in the box.")}`);
  await db.blogPost.update({ where: { id: post.id }, data: { outline: clean } });
  revalidatePath(`/blog/${id}`);
}

/** Rewrite one h2 section in place, keeping the rest of the body untouched. */
export async function regenerateSectionAction(formData: FormData) {
  const id = String(formData.get("id"));
  const heading = String(formData.get("heading") ?? "").trim();
  const { workspace, user } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) pressSays(`/blog/${id}`, "err", PAUSED_SAYS);
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post?.body || !heading) return pressSays(`/blog/${id}`, "err", "This article has no text yet, so there is no section to rewrite.");
  if (post.protectedFromRewrite) pressSays(`/blog/${id}`, "err", "This article is protected from rewrites, so nothing was changed. Turn the protection off first.");

  // Split body into h2 sections; find the target by heading text.
  const parts = post.body.split(/(?=<h2[^>]*>)/i);
  const idx = parts.findIndex((p) => {
    const m = p.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    return m && m[1].replace(/<[^>]+>/g, "").trim().toLowerCase() === heading.toLowerCase();
  });
  if (idx < 0) pressSays(`/blog/${id}`, "err", `The text has no section with the heading “${heading.slice(0, 80)}”, so there was nothing to rewrite. The outline and the text have grown apart: change the heading in one of them.`);

  const notes = await notesOf(workspace.id, id);
  const res = await llm.complete({
    purpose: "article.craft",
    language: post.language,
    model: post.model ?? "",
    system:
      "Rewrite one section of a blog post. Respond ONLY with the replacement HTML for that section, starting with the same <h2> heading. Keep every picture (<img>, <figure>) and every link it has. " +
      "Never invent statistics or quotes; flag unverifiable claims with [NEEDS SOURCE]." + (notes ? `\n\n${NOTES_RULE}` : ""),
    messages: [
      {
        role: "user",
        content: `Post title: "${post.title}"${post.focusKeyword ? ` (focus keyword: ${post.focusKeyword})` : ""}\n\nRewrite this section, improving clarity and depth:\n\n${parts[idx]}${notes ? `\n\n${notesBlock(notes, `${heading} ${parts[idx].replace(/<[^>]+>/g, " ")}`, 16_000)}` : ""}`,
      },
    ],
    maxTokens: 1500,
    workspaceId: workspace.id,
  });
  if (res.provider === "mock") pressSays(`/blog/${id}`, "err", await noAnswerSays(workspace.id, "The section wasn't rewritten."));
  const written = res.content.trim().replace(/^```(?:html)?\s*|\s*```$/g, "");
  if (!/^<h2/i.test(written)) pressSays(`/blog/${id}`, "err", "The AI's answer wasn't a section, so the text is unchanged. Try again.");

  await db.blogPostVersion.create({ data: { postId: post.id, label: `before section rewrite: ${heading.slice(0, 40)}`, body: post.body, actorId: user.id } });
  const { html, pictures, linksGone } = keepFromSection(parts[idx], written);
  parts[idx] = html + "\n";
  await db.blogPost.update({ where: { id: post.id }, data: { body: parts.join("") } });
  await returnToReviewAfterEdit(workspace.id, post.id, "section rewrite");
  await writeAudit({ workspaceId: workspace.id, action: "blog.section_regenerated", entityType: "blog_post", entityId: post.id, meta: { heading } });
  revalidatePath(`/blog/${id}`);
  pressSays(`/blog/${id}`, "ok", `“${heading.slice(0, 80)}” is rewritten. The text before it is kept as a version.${pictures ? ` The AI left ${pictures === 1 ? "a picture" : `${pictures} pictures`} out; ${pictures === 1 ? "it was" : "they were"} put back.` : ""}${linksGone ? ` ${linksGone === 1 ? "A link that stood in it is" : `${linksGone} links that stood in it are`} gone: look whether you want ${linksGone === 1 ? "it" : "them"} back.` : ""}`);
}

export async function generateTitlesAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) pressSays(`/blog/${id}`, "err", PAUSED_SAYS);
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post) return;
  const motifs = await motifPromptFor(workspace.id, post, "short");
  // Without what nobody has a source for: a title would carry it further than anything (lib/unsourced.ts).
  const { backedBody, backedTitle, companyFacts } = await import("@/lib/unsourced");
  const [body, title, company] = await Promise.all([backedBody(workspace.id, post), backedTitle(workspace.id, post), companyFacts(workspace.id)]);
  const res = await llm.complete({
    purpose: "article.craft",
    language: post.language,
    model: post.model ?? "",
    system:
      'Generate 5 SEO title variants optimized for click-through. Respond ONLY with a JSON array of strings, each ≤60 characters. No clickbait lies — titles must match the content. State no figure, study or result that is not in it.',
    messages: [
      {
        role: "user",
        content: `Current title: "${post.title}"${motifs ? `\n${motifs}` : ""}${post.focusKeyword ? `\nFocus keyword (include naturally): ${post.focusKeyword}` : ""}${body.trim() ? `\nContent summary: ${body.replace(/<[^>]+>/g, " ").slice(0, 600)}` : ""}`,
      },
    ],
    maxTokens: 500,
    workspaceId: workspace.id,
  });
  if (res.provider === "mock") pressSays(`/blog/${id}`, "err", await noAnswerSays(workspace.id, "No titles were written."));
  let titles: string[] = [];
  try {
    const m = res.content.match(/\[[\s\S]*\]/);
    titles = (m ? (JSON.parse(m[0]) as unknown[]) : []).filter((t): t is string => typeof t === "string" && !!t.trim()).slice(0, 5);
  } catch {
    titles = [];
  }
  if (!titles.length) pressSays(`/blog/${id}`, "err", "The AI's answer held no titles, so nothing was changed. Try again.");
  const given = [title, company, body].join("\n");
  const sound = titles.filter((t) => !inventedIn(t, given).length);
  if (!sound.length) pressSays(`/blog/${id}`, "err", "Every title the AI wrote stated a figure or a result the article has no source for, so none is shown. Try again, or write your own.");
  await db.setting.upsert({
    where: { key: `blog:titles:${post.id}` },
    update: { value: JSON.stringify(sound) },
    create: { key: `blog:titles:${post.id}`, value: JSON.stringify(sound) },
  });
  revalidatePath(`/blog/${id}`);
  pressSays(`/blog/${id}`, "ok", `${sound.length} title idea${sound.length === 1 ? "" : "s"} under the text. Use puts one on the article.`);
}

export async function applyTitleAction(formData: FormData) {
  const id = String(formData.get("id"));
  const title = String(formData.get("title") ?? "").trim().slice(0, 200);
  const { workspace } = await requireRole("EDITOR");
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post || !title) return;
  await db.blogPost.update({
    where: { id: post.id },
    data: { title, metaTitle: post.metaTitle ?? settleTitle(title) },
  });
  if (title !== post.title) await returnToReviewAfterEdit(workspace.id, post.id, "title");
  revalidatePath(`/blog/${id}`);
  pressSays(`/blog/${id}`, "ok", `The title is now “${title}”.`);
}

/** AI meta title / description / slug from the content. */
export async function generateMetaAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  // One implementation with the autopilot's SEO pass (lib/blog-seo). The
  // manual click regenerates everything; the unattended caller fills only
  // empty fields. Both refuse the router's silent mock fallback — mock meta
  // would sail through the publish gate onto a real site.
  const { generateSeoMetaCore } = await import("@/lib/blog-seo");
  const r = await generateSeoMetaCore(workspace.id, id);
  if (!r.ok) {
    pressSays(`/blog/${id}`, "err",
      r.reason === "paused" ? PAUSED_SAYS
        : r.reason === "mock" ? await noAnswerSays(workspace.id, "The search texts weren't written.")
          : "The AI's answer had no usable search texts, so nothing was changed. Try again.");
  }
  revalidatePath(`/blog/${id}`);
  const NAMES: Record<string, string> = { metaTitle: "search title", metaDescription: "search description", slug: "address" };
  const wrote = (r.ok ? r.wrote : []).map((w) => NAMES[w] ?? w);
  pressSays(articleHref(id, "search"), "ok", `Written: the ${wrote.length > 1 ? `${wrote.slice(0, -1).join(", ")} and ${wrote.at(-1)}` : wrote[0]}. Read them under Search.`);
}

/** Generate alt text for every <img> in the body that lacks it. */
export async function generateAltTextAction(formData: FormData) {
  const id = String(formData.get("id"));
  const { workspace } = await requireRole("EDITOR");
  if (await isGloballyPaused(workspace.id)) pressSays(`/blog/${id}`, "err", PAUSED_SAYS);
  const post = await db.blogPost.findFirst({ where: { id, workspaceId: workspace.id } });
  if (!post?.body) return pressSays(`/blog/${id}`, "err", "This article has no text yet, so it has no pictures to describe.");
  const imgs = [...post.body.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]).filter((t) => !/\balt\s*=\s*"[^"]+"/i.test(t));
  if (!imgs.length) pressSays(`/blog/${id}`, "ok", /<img\b/i.test(post.body) ? "Every picture in the text already has a description." : "There is no picture in the text. The featured picture's description is under Pictures.");
  const srcs = imgs.map((t) => t.match(/src\s*=\s*"([^"]*)"/i)?.[1] ?? "").slice(0, 10);
  const res = await llm.complete({
    purpose: "article.craft",
    language: post.language,
    model: post.model ?? "",
    system:
      'Write descriptive image alt text (≤120 chars each) inferred from the article context and the image filename/URL. Respond ONLY with a JSON array of strings, one per image, same order.',
    messages: [
      { role: "user", content: `Article: "${post.title}"\nSummary: ${post.body.replace(/<[^>]+>/g, " ").slice(0, 500)}\nImages:\n${srcs.join("\n")}` },
    ],
    maxTokens: 500,
    workspaceId: workspace.id,
  });
  if (res.provider === "mock") pressSays(`/blog/${id}`, "err", await noAnswerSays(workspace.id, "No picture was described."));
  let alts: string[] = [];
  try {
    const m = res.content.match(/\[[\s\S]*\]/);
    alts = (m ? (JSON.parse(m[0]) as unknown[]) : []).filter((a): a is string => typeof a === "string");
  } catch {
    alts = [];
  }
  if (!alts.length) pressSays(`/blog/${id}`, "err", "The AI's answer held no descriptions, so nothing was changed. Try again.");
  let i = 0;
  const newBody = post.body.replace(/<img\b[^>]*>/gi, (tag) => {
    if (/\balt\s*=\s*"[^"]+"/i.test(tag)) return tag;
    const alt = alts[i++];
    if (!alt) return tag;
    return tag.replace(/\/?>$/, ` alt="${alt.replace(/"/g, "'").slice(0, 120)}">`);
  });
  await db.blogPost.update({ where: { id: post.id }, data: { body: newBody } });
  await returnToReviewAfterEdit(workspace.id, post.id, "alt text");
  revalidatePath(`/blog/${id}`);
  const done = Math.min(alts.filter(Boolean).length, imgs.length), left = imgs.length - done;
  pressSays(`/blog/${id}`, "ok", `${done} picture${done === 1 ? "" : "s"} described from the article and the file's name, so read ${done === 1 ? "it" : "them"} over.${left ? ` ${left} still without: press again.` : ""}`);
}
