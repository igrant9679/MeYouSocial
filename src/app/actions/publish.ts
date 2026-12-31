"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/acl";
import { stopWithoutAi } from "@/lib/press-says";
import { db } from "@/lib/db";
import { llm } from "@/lib/llm";
import { readJson, writeJson } from "@/lib/db/json";
import { STUDIO_TIMEOUT_MS, placeholderProblem } from "@/lib/studio-ai";
import { promoArticle } from "@/lib/script-promo";
import { markdownToHtml } from "@/lib/markdown-paste";
import { stripExecutableHtml } from "@/lib/html-safety";
import { cleanTitle } from "@/lib/list-marker";
import { writeAudit } from "@/lib/governance";
import { redirect } from "next/navigation";

type PromoKind =
  | "titles"           // title variants
  | "hooks"            // opening hook variants
  | "description"      // SEO video description
  | "tags"             // YouTube tags
  | "social_twitter"
  | "social_linkedin"
  | "social_instagram"
  | "newsletter"
  | "blog"
  | "shotlist";        // shot list / B-roll

const PROMPTS: Record<PromoKind, string> = {
  titles: "Generate 6 title variations for this YouTube video. Each: <= 70 chars, distinct angle (curiosity, contrarian, specific, listicle, question, big-claim). One per line.",
  hooks: "Generate 5 opening-hook variations (first 10 seconds spoken). Each 2-3 sentences. Punchy, no preamble. Distinct angles.",
  description: "Write a YouTube video description: 1 line hook, 2-3 paragraph summary, then 3-5 timestamps if the script structure suggests them, then a 1-line CTA. Plain text, no markdown.",
  tags: "Generate 20-30 YouTube tags (lowercase, no #, comma-separated, mix of head + long-tail). One comma-separated line.",
  social_twitter: "Write a 5-tweet thread teasing the video. Each tweet <= 280 chars. First tweet is the strongest hook. Last tweet links to the video.",
  social_linkedin: "Write a LinkedIn post (~150-200 words) introducing this video to a professional audience. First line is the hook. End with a question to drive engagement.",
  social_instagram: "Write an Instagram caption (~150 words) for a thumbnail-led post about this video. Punchy hook line, 3-line value tease, soft CTA. Include 8-12 hashtags at the end.",
  newsletter: "Write a 400-word newsletter section adapting this video. Lead with the most counter-intuitive insight, build with 2-3 supporting points, end with a CTA to watch.",
  blog: "Adapt the script into a blog post (~700 words). Add an intro, structured H2 sections matching the script, and a short conclusion. Light markdown headings.",
  shotlist: "Produce a shot list & B-roll guide for filming this script. Group by script section. For each: shot type (talking head / B-roll / animation), description, suggested duration. Table-like.",
};

/** The script's blog version becomes an article in drafting, once: pressed again, it opens the one it made. */
export async function articleFromPromoAction(formData: FormData) {
  const { workspace, user } = await requireRole("EDITOR");
  const script = await db.script.findFirst({ where: { id: String(formData.get("scriptId")), channel: { workspaceId: workspace.id } } });
  if (!script) return;
  const here = `/scripts/${script.id}/publish`;
  const outline = readJson<{ publish?: Record<string, string> }>(script.outline ?? null, {});
  const made = outline.publish?.blog_article;
  if (made && (await db.blogPost.count({ where: { id: made, workspaceId: workspace.id } }))) redirect(`/blog/${made}`);
  const text = outline.publish?.blog?.trim();
  if (!text) redirect(`${here}?flashErr=${encodeURIComponent("There is no blog version yet. Generate it first.")}`);
  const { title, markdown } = promoArticle(text, script.title);
  const post = await db.blogPost.create({
    data: { workspaceId: workspace.id, title: cleanTitle(title, 300) || script.title, body: stripExecutableHtml(markdownToHtml(markdown)), status: "drafting", createdById: user.id },
  });
  await db.script.update({ where: { id: script.id }, data: { outline: writeJson({ ...outline, publish: { ...outline.publish, blog_article: post.id } }) } });
  await writeAudit({ workspaceId: workspace.id, actorId: user.id, action: "blog.from_script", entityType: "blog_post", entityId: post.id, meta: { scriptId: script.id } });
  revalidatePath("/blog");
  redirect(`/blog/${post.id}`);
}

export async function generatePromoAction(formData: FormData) {
  const scriptId = String(formData.get("scriptId"));
  const kind = String(formData.get("kind")) as PromoKind;
  if (!PROMPTS[kind]) return;

  const { workspace } = await requireRole("EDITOR");
  const script = await db.script.findFirst({
    where: { id: scriptId, channel: { workspaceId: workspace.id } },
    include: { channel: true },
  });
  if (!script) return;
  await stopWithoutAi(workspace.id, `/scripts/${script.id}/publish`);

  // Without what the script states and nobody has backed: a promotion post would carry it further.
  const backed = await (await import("@/lib/script-claims-run")).backedScript(workspace.id, script.id);
  const result = await llm.complete({
    purpose: "script.publish",
    model: script.model ?? script.channel.defaultModel ?? "",
    system: `You produce YouTube publishing assets for the channel "${script.channel.name}" (niche: ${script.channel.nicheDescription}).
Follow the user instruction below and return ONLY the requested asset, no preamble.
State no figure, study, quotation or customer's result that isn't in the script.`,
    messages: [{ role: "user", content: `Instruction: ${PROMPTS[kind]}\n\nVideo title: ${backed.title}\n\nScript:\n${backed.body.slice(0, 6000)}` }],
    workspaceId: workspace.id,
    timeoutMs: STUDIO_TIMEOUT_MS.rewrite,
  });
  const problem = await placeholderProblem(result, "Nothing was saved.", workspace.id);
  if (problem) (await import("next/navigation")).redirect(`/scripts/${script.id}/publish?flashErr=${encodeURIComponent(problem)}`);

  // Stash the latest assets on the script outline JSON under a publish slot.
  const outline = readJson<{ publish?: Record<string, string> }>(script.outline ?? null, {});
  // A new blog version is a new text: the article made from the old one stays, and this one makes its own.
  const { blog_article, ...kept } = outline.publish ?? {};
  outline.publish = { ...kept, ...(blog_article && kind !== "blog" ? { blog_article } : {}), [kind]: result.content };
  await db.script.update({ where: { id: script.id }, data: { outline: writeJson(outline) } });
  revalidatePath(`/scripts/${script.id}/publish`);
}
