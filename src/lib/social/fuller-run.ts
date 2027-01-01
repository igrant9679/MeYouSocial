import { db } from "@/lib/db";
import { inventedIn, settleInvented } from "@/lib/draft-claims";
import { llm } from "@/lib/llm";
import { settleDay, wrongDay, type PostDates } from "@/lib/prompt-date";
import { getSetting } from "@/lib/settings";
import { settleRepeats } from "@/lib/social/feed-memory";
import { fitPost } from "@/lib/social/fit-post";
import { FULLER_KEY, FULLER_LIMIT, FULLER_NETWORKS, fullerAsk, fullerSystem, isFuller, plainPost, readFuller, withFuller } from "@/lib/social/fuller";
import { insertLinkAt } from "@/lib/social/hashtag-text";

/** The longer posts this workspace's engine wrote last: each is on up to three legs, and counts once. */
async function lastFuller(workspaceId: string): Promise<string[]> {
  const rows = await db.socialPostTarget.findMany({
    where: { post: { workspaceId, source: "engine" }, provider: { in: [...FULLER_NETWORKS] }, text: { not: null } },
    orderBy: { post: { createdAt: "desc" } }, take: 24, select: { text: true },
  });
  return [...new Set(rows.flatMap((r) => (r.text && r.text.length >= 350 ? [r.text] : [])))].slice(0, 6);
}

type Leg = { provider: string; text?: string | null };

/**
 * For the engine's two writers, once the short post is settled: what puts the fuller text on the legs, given the post's text.
 * The fuller one goes through the same checks as the short one (the day, made-up figures, repeats, the length). ⚠ It never stops
 * a post: no answer, or one that fails a check, and every network gets the short text. `drop` is for the company's rules: a post
 * that breaks one is read again without it (`withinRules`). Given another text than `short` it puts nothing on: the fuller one
 * belongs to the words it was made from.
 */
export async function fullerFor(input: {
  workspaceId: string; model: string; language?: string | null;
  context: string; short: string; article?: string | null; link?: string | null;
  providers: string[]; dates: PostDates; /** Everything the writer may lean on. */ given: string;
  tags: { count: number; house: string[] };
  /** Instead of the networks that are saved: an example before anything is. */
  on?: string[];
}): Promise<{ legs: <T extends Leg>(text: string, legs: readonly T[]) => T[]; drop: () => boolean; written: () => boolean }> {
  const none = { legs: <T extends Leg>(_text: string, legs: readonly T[]) => [...legs], drop: () => false, written: () => false };
  try {
    const here = new Set(input.providers.map((p) => p.trim().toLowerCase()));
    const on = (input.on ?? readFuller(await getSetting(FULLER_KEY, input.workspaceId).catch(() => ""))).filter((p) => here.has(p));
    if (!on.length) return none;
    const before = await lastFuller(input.workspaceId);
    // The link goes back on in code: a model asked to keep one sometimes shortens it.
    const short = input.link ? input.short.replace(input.link, "").replace(/\n{3,}/g, "\n\n").trim() : input.short;
    const system = fullerSystem({ on, dates: input.dates }), ask = fullerAsk({ ...input, short, on }, before);
    const write = async (said?: { post: string; request: string }): Promise<string | null> => {
      const r = await llm.complete({
        purpose: "social.draft", model: input.model, language: input.language ?? undefined, system, workspaceId: input.workspaceId, temperature: said ? 0.4 : 0.8,
        messages: [{ role: "user", content: ask }, ...(said ? [{ role: "assistant" as const, content: said.post }, { role: "user" as const, content: said.request }] : [])],
      });
      return r.provider === "mock" || !r.content?.trim() ? null : plainPost(r.content);
    };
    const again = (post: string, request: string) => write({ post, request });
    const skip = (why: string) => { console.warn(`[social-fuller] ${input.workspaceId}: ${why}; the short text goes everywhere`); return none; };

    const first = await write();
    if (!first) return skip("no answer from the AI");
    const fresh = await settleRepeats(first, before, short, again);
    if (fresh === null) return skip("nearly the same as one of the last longer posts");
    const dated = await settleDay(fresh, input.dates, again);
    if (dated === null) return skip("it kept naming the wrong day");
    const given = `${input.given}\n${input.article ?? ""}`;
    const raw = await settleInvented(dated, given, again);
    if (raw === null) return skip("it kept stating something nobody gave it");
    const limit = FULLER_LIMIT;
    const fitted = await fitPost({
      raw, count: input.tags.count, house: input.tags.house, limit,
      rewrite: (long, length) => again(long, `That post is ${length} characters; it must be at most ${limit - 100} in all, hashtags included. Rewrite it shorter: the same point, every sentence complete, the same closing line of hashtags. Return ONLY the post text.`),
    });
    const long = fitted && plainPost(fitted.text.replace(/https?:\/\/\S+/g, ""));
    if (!long || wrongDay(long, input.dates) || inventedIn(long, given).length) return skip("it didn't pass its checks after being shortened");
    if (!isFuller(long, short)) return skip("it says hardly more than the short one");
    const text = input.link ? insertLinkAt(long, input.link, null) : long;
    let kept = true;
    return {
      legs: (post, legs) => (kept && post === input.short ? withFuller(legs, on, text) : [...legs]),
      drop: () => { const had = kept; kept = false; return had; },
      written: () => kept,
    };
  } catch (e) {
    console.warn(`[social-fuller] ${input.workspaceId}:`, e instanceof Error ? e.message : e);
    return none;
  }
}
