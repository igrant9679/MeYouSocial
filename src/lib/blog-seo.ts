import { slugOf } from "@/lib/writing-language";
import { inventedIn } from "@/lib/draft-claims";
import { sentencesOf } from "@/lib/sentences";
import { DESC_MAX, metaRequest, settleDescription, settleTitle, type Meta } from "@/lib/search-text";
import { db } from "@/lib/db";
import { llm } from "@/lib/llm";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { brandContextBlock, motifPromptFor } from "@/lib/motifs";

/**
 * SEO metadata generation — ONE implementation for the manual button and the
 * autopilot's drafting step.
 *
 * The publish gate (blog-checks.ts) REQUIRES meta title, meta description and
 * a well-formed slug, and wants the focus keyword in the title or meta title.
 * Until 2026-08-12 only a manual button could produce these, so every
 * autopilot draft parked at review with its SEO checks failing — the same
 * stall the images had. This core is what the autopilot now runs after each
 * draft, gated by `blog:auto_seo` (absent = ON, "false" = off — the
 * auto_image convention; the toggle lives on Blog → Automation).
 */

export type SeoMetaResult =
  | { ok: true; wrote: string[] }
  | { ok: false; reason: "paused" | "not-found" | "mock" | "unparseable" | "nothing-to-write" | "changed" };

export async function generateSeoMetaCore(
  workspaceId: string,
  postId: string,
  opts?: {
    /**
     * Unattended callers set this: only EMPTY fields are written, so a human's
     * hand-tuned meta title (or a slug that's already been published under)
     * survives a re-run. The manual button omits it — a person clicking
     * "Generate" is asking for regeneration.
     */
    onlyFillEmpty?: boolean;
    /** Write the description alone, and only while it still reads like this: the person saw this one (lib/broken-descriptions.ts). */
    descriptionInPlaceOf?: string;
  },
): Promise<SeoMetaResult> {
  if (await isGloballyPaused(workspaceId)) return { ok: false, reason: "paused" };
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId } });
  if (!post) return { ok: false, reason: "not-found" };
  const workspace = await db.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return { ok: false, reason: "not-found" };

  const { backedBody, backedTitle, companyFacts } = await import("@/lib/unsourced");
  const [motifs, guardrails, backed, title, company] = await Promise.all([
    motifPromptFor(workspaceId, post, "short"),
    brandContextBlock(workspaceId),
    // ⚠ Never `post.body`: what nobody has a source for would go on into Google's result.
    backedBody(workspaceId, post),
    backedTitle(workspaceId, post),
    companyFacts(workspaceId),
  ]);

  const prompt = [
    `Title: "${post.title}"`,
    motifs,
    guardrails,
    post.focusKeyword ? `Focus keyword (must appear in metaTitle and slug): ${post.focusKeyword}` : null,
    backed.trim() ? `Content: ${backed.replace(/<[^>]+>/g, " ").slice(0, 800)}` : null,
  ].filter(Boolean).join("\n");
  const ask = (more: { role: "user" | "assistant"; content: string }[]) => llm.complete({
    purpose: "article.seo",
    language: post.language,
    model: post.model ?? "",
    system:
      'Generate SEO metadata. Respond ONLY with JSON: {"metaTitle": string (≤60 chars), "metaDescription": string (one or two short, complete sentences, at most 140 characters together, compelling, ends with a benefit), "slug": string (lowercase-hyphenated, ≤6 words)}. ' +
      "State no figure, study or result that isn't in the content.",
    messages: [{ role: "user", content: prompt }, ...more],
    maxTokens: 300,
    workspaceId,
  });
  const read = (raw: string): Meta => {
    try {
      const m = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as Record<string, unknown>;
      const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
      return { metaTitle: str(m.metaTitle), metaDescription: str(m.metaDescription), slug: str(m.slug) };
    } catch {
      return {};
    }
  };
  const res = await ask([]);
  // The router's silent mock fallback writes fluent nonsense into fields the
  // publish gate then happily passes — worse than leaving them empty, because
  // empty fails loudly at review and mock text sails through to a real site.
  if (res.provider === "mock") return { ok: false, reason: "mock" };

  const given = [title, company, guardrails ?? "", backed].join("\n");
  const invented = (m: Meta) => inventedIn(m.metaDescription ?? "", given);
  let meta = read(res.content);
  // Too long, broken off or made up: asked for once more. It used to be cut at 155 characters, in the middle of a word.
  const wrong = metaRequest(meta, invented(meta));
  if (wrong) {
    const second = await ask([{ role: "assistant", content: res.content }, { role: "user", content: wrong }]);
    const next = second.provider === "mock" ? {} : read(second.content);
    meta = { ...meta, ...(next.metaTitle ? { metaTitle: next.metaTitle } : {}), ...(next.metaDescription ? { metaDescription: next.metaDescription } : {}) };
    const still = invented(meta);
    const sound = still.length ? sentencesOf(meta.metaDescription!).filter((x) => !inventedIn(x, given).length).join(" ") : "";
    // Nothing left without it: kept, and listed under Statements with no source for a person.
    if (sound.length >= 50) meta.metaDescription = sound;
  }
  if (opts?.descriptionInPlaceOf !== undefined) {
    if (!meta.metaDescription) return { ok: false, reason: "unparseable" };
    const kept = await db.blogPost.updateMany({ where: { id: post.id, metaDescription: opts.descriptionInPlaceOf }, data: { metaDescription: settleDescription(meta.metaDescription) } });
    return kept.count ? { ok: true, wrote: ["metaDescription"] } : { ok: false, reason: "changed" };
  }
  // ⚠ A live article's address is where readers and Google find it: it is never written over here.
  const slug = meta.slug && !(post.slug && (post.publishedUrl || post.status === "published")) ? slugOf(meta.slug).slice(0, 80).replace(/-+$/, "") : null;

  const fill = opts?.onlyFillEmpty === true;
  const data: { metaTitle?: string; metaDescription?: string; slug?: string } = {};
  if (meta.metaTitle && (!fill || !post.metaTitle)) {
    data.metaTitle = settleTitle(meta.metaTitle);
  }
  if (meta.metaDescription && (!fill || !post.metaDescription)) {
    data.metaDescription = settleDescription(meta.metaDescription, DESC_MAX);
  }
  if (slug && (!fill || !post.slug)) {
    data.slug = slug;
  }
  if (Object.keys(data).length === 0) {
    return { ok: false, reason: meta.metaTitle || meta.metaDescription || slug ? "nothing-to-write" : "unparseable" };
  }

  await db.blogPost.update({ where: { id: post.id }, data });
  await writeAudit({
    workspaceId,
    action: "blog.meta_generated",
    entityType: "blog_post",
    entityId: post.id,
    meta: { wrote: Object.keys(data), onlyFillEmpty: fill },
  });
  return { ok: true, wrote: Object.keys(data) };
}
