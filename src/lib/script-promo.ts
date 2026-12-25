import { threadText, type ThreadOptions } from "@/lib/social/thread";
import { NO_FIELDS, type ComposerFields } from "@/lib/social/composer-keep";

/**
 * A script's promotion posts go somewhere (roadmap step 4, 2026-12-25): the LinkedIn post, the Instagram caption and the
 * X thread open in Compose with their network ticked, and the blog version becomes an article. They could only be copied.
 * Pure. `npm run eval:full-post`.
 */

/** The promotion texts Compose can start from, and the network each was written for. */
export const PROMO_POSTS: Record<string, { network: string; what: string; thread?: ThreadOptions }> = {
  social_twitter: { network: "twitter", what: "X thread", thread: { split: "paragraph", number: true } },
  social_linkedin: { network: "linkedin", what: "LinkedIn post" },
  social_instagram: { network: "instagram", what: "Instagram caption" },
};

export const promoHref = (scriptId: string, kind: string): string => `/social/compose?script=${encodeURIComponent(scriptId)}&promo=${encodeURIComponent(kind)}`;

/** What Compose starts with: the text, the accounts of its network, and — for the X thread — the thread already on. */
export function promoSeed(kind: string, raw: string | null | undefined, accounts: Array<{ id: string; provider: string }>): { text: string; accountIds: string[]; fields: ComposerFields } | null {
  const post = PROMO_POSTS[kind];
  const text = post?.thread ? threadText(raw ?? "") : (raw ?? "").trim();
  if (!post || !text) return null;
  return {
    text,
    accountIds: accounts.filter((a) => a.provider.toLowerCase() === post.network).map((a) => a.id),
    // Threads and Bluesky take the same thread, should a person tick them too.
    fields: post.thread ? { ...NO_FIELDS, boards: {}, threads: { TWITTER: post.thread, THREADS: post.thread, BLUESKY: post.thread } } : NO_FIELDS,
  };
}

/** The blog version as an article: its own first heading is the title (else the script's), the rest is the text. */
export function promoArticle(raw: string, scriptTitle: string): { title: string; markdown: string } {
  const lines = raw.replace(/\r\n/g, "\n").trim().split("\n");
  const m = /^#\s+(.+?)\s*#*$/.exec(lines[0]?.trim() ?? "") ?? /^\*\*(.+?)\*\*$/.exec(lines[0]?.trim() ?? "");
  const own = m?.[1].replace(/\*\*/g, "").trim();
  return own ? { title: own, markdown: lines.slice(1).join("\n").trim() } : { title: scriptTitle, markdown: lines.join("\n") };
}
