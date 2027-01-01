import { isNamed, namesFrom, type Own } from "@/lib/ai-answers";
import { bare } from "@/lib/social/feed-memory";

/**
 * How often the engine's posts are about the company itself (2027-01-01). Given the company's own description as its facts, the
 * writer ended nearly every post on the product, and a feed that only says what we sell gives nobody a reason to follow it. An
 * admin sets a share; the engine then counts the latest posts, whoever wrote them, and writes the ones between for the reader.
 *
 * Pure; the reads are in lib/social/about-us-data.ts. `npm run eval:about-us`.
 *
 * ⚠ "About us" is what can be read: the company, a product or its website is named in the words (hashtags and links left out).
 */
export const ABOUT_KEY = "social:about_us";
export const ABOUT_CARD = "/setup/automation/posts#about-you";

/** One post in `every` may be about us. 0 = nobody counts. */
export const ABOUT_CHOICES = [
  { every: 0, label: "As it comes", what: "as it comes" },
  { every: 2, label: "About every other post", what: "about every other post" },
  { every: 3, label: "About one post in three", what: "about one post in three" },
] as const;
export type About = { every: number; /** Names an admin added: products, mostly. */ also: string[] };

export function readAbout(raw: string | null | undefined): About {
  try {
    const o = JSON.parse(raw || "{}") as { every?: unknown; also?: unknown };
    return {
      every: ABOUT_CHOICES.some((c) => c.every === o.every) ? (o.every as number) : 0,
      also: namesFrom((Array.isArray(o.also) ? o.also : []).filter((s) => typeof s === "string").join("\n")),
    };
  } catch {
    return { every: 0, also: [] };
  }
}
export const aboutLine = (a: About): string => ABOUT_CHOICES.find((c) => c.every === a.every)!.what;

/** Whether these words are about the company. */
export const aboutUs = (text: string, own: Own): boolean => isNamed(bare(text), own);

/** Whether the next post is for the reader: one of the latest `every - 1` was about us. Newest first. */
export const readersTurn = (recent: boolean[], every: number): boolean => every > 1 && recent.slice(0, every - 1).some(Boolean);

/**
 * The line as the engine takes from it: on the reader's turn the first idea that isn't about us goes ahead. When every idea
 * waiting is about us the first goes anyway: a post that says something beats an empty week.
 */
export function inTurn<T>(ideas: readonly T[], isUs: (i: T) => boolean, recent: boolean[], every: number): T[] {
  if (every < 2) return [...ideas];
  const left = ideas.map((i) => ({ i, us: isUs(i) })), out: T[] = [];
  let said = recent.slice(0, every - 1);
  while (left.length) {
    const at = readersTurn(said, every) ? Math.max(0, left.findIndex((x) => !x.us)) : 0;
    const [next] = left.splice(at, 1);
    out.push(next.i);
    said = [next.us, ...said].slice(0, every - 1);
  }
  return out;
}

const list = (names: string[]) => names.slice(0, 8).join(", ");

/** For a post on the reader's turn. */
export const readerRule = (own: Own): string =>
  "⚠ This post is for the reader, not about us: our latest posts were about ourselves. Give them something they can use or think about even if they never buy anything: " +
  "a step to take, a question to ask, a mistake to avoid, a new way to look at their work. What the context says about the company is only to know who they are. " +
  `Don't name the company or its products (${list(own.names)}), don't describe what those do, and don't lead to them at the end.`;

const readerAsk = (own: Own) =>
  `That post is about us again. Write it once more for the reader alone: the same point, without ${list(own.names)} and without saying what our product does. Keep any link and the hashtags, keep it no longer, and add no new fact. Return only the post.`;

/** A post on the reader's turn that names us all the same is written once more. Still about us, it stays as it was: that is dull, not wrong. */
export async function settleReader(raw: string, own: Own, again: (post: string, ask: string) => Promise<string | null>): Promise<string> {
  if (!aboutUs(raw, own)) return raw;
  const next = await again(raw, readerAsk(own));
  const lost = (raw.match(/https?:\/\/[^\s)]+/gi) ?? []).some((u) => !next?.includes(u));
  return next?.trim() && !lost && !aboutUs(next, own) ? next : raw;
}

/** How many of `want` new ideas may be about us. Never none: that post's turn comes too. */
export const quota = (want: number, every: number): number => (every < 2 ? want : Math.max(1, Math.floor(want / every)));
export const ideasRule = (want: number, every: number, own: Own): string =>
  every < 2 ? "" :
  `⚠ At most ${quota(want, every)} of the ${want} may be about the company or name it or its products (${list(own.names)}). The others are for the reader alone: useful or worth a thought even to somebody who never buys anything, with no product in them. `;

/** The ideas kept: everything for the reader, and as many about us as the share allows. */
export function keepShare<T>(ideas: T[], isUs: (i: T) => boolean, want: number, every: number): T[] {
  let us = 0;
  return ideas.filter((i) => !isUs(i) || ++us <= quota(want, every));
}

// ── Names that look like ours ──

const WORD = /[\p{L}][\p{L}\p{M}\p{N}'’&-]*/gu;
/**
 * Names that keep coming back in our posts and aren't known as ours yet: a product nobody listed. `elsewhere` is other text of the
 * company's, which shows that a word is an ordinary one. Only ever offered: a person says whose it is.
 */
export function namesSeen(posts: string[], own: Own, elsewhere = "", least = 3): { name: string; posts: number }[] {
  const ordinary = new Set<string>();
  for (const t of [...posts.map(bare), elsewhere]) for (const [w] of t.matchAll(WORD)) if (/^\p{Ll}/u.test(w)) ordinary.add(w.toLowerCase().replace(/['’]s$/u, ""));
  const found = new Map<string, { in: Set<number>; sure: boolean; /** What stands before it each time, when that is a name too. */ after: (string | null)[] }>();
  posts.forEach((post, n) => {
    for (const sentence of bare(post).split(/(?<=[.!?:…]["'”’)\]]*)\s+/u)) {
      const words = [...sentence.matchAll(WORD)].map((m) => m[0].replace(/['’]s$/u, ""));
      words.forEach((w, i) => {
        // An acronym is a law or a field far more often than a product.
        if (w.length < 4 || !/^\p{Lu}/u.test(w) || w === w.toUpperCase() || ordinary.has(w.toLowerCase())) return;
        const e = found.get(w) ?? { in: new Set<number>(), sure: false, after: [] };
        e.in.add(n);
        e.sure ||= i > 0 || /^\p{Lu}\p{Ll}/u.test(words[1] ?? "");
        e.after.push(i > 0 && /^\p{Lu}/u.test(words[i - 1]) ? words[i - 1] : null);
        found.set(w, e);
      });
    }
  });
  const often = [...found].filter(([w, e]) => e.sure && e.in.size >= least && !isNamed(w, own));
  const names = new Set(often.map(([w]) => w));
  return often
    // "Crumbson Agents": the second word alone is no name.
    .filter(([, e]) => !e.after.every((b) => b && names.has(b)))
    .map(([name, e]) => ({ name, posts: e.in.size }))
    .sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name)).slice(0, 5);
}

// ── What the card says ──

const middle = (v: number[]): number => { const s = [...v].sort((a, b) => a - b), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** From this many measured posts on each side, one against the other says something. */
export const COMPARED = 8;

export type Counted = { text: string; engagement: number | null };
/** "8 of the 10 posts of the last 30 days name you." */
export function sharePhrase(posts: string[], own: Own): string | null {
  if (!posts.length) return null;
  const us = posts.filter((t) => aboutUs(t, own)).length;
  const of = posts.length === 1 ? "The one post of the last 30 days" : `${us === posts.length ? "All" : us || "None"} ${us === posts.length ? "" : "of the "}${posts.length} posts of the last 30 days`;
  return posts.length === 1 ? `${of} ${us ? "names" : "doesn't name"} you.` : `${of} name${us === 1 ? "s" : ""} you.`;
}
/** What people did with either kind, when there are enough of both. */
export function comparePhrase(posts: Counted[], own: Own): string | null {
  const of = (us: boolean) => posts.filter((p) => p.engagement !== null && aboutUs(p.text, own) === us).map((p) => p.engagement!);
  const us = of(true), other = of(false);
  if (us.length < COMPARED || other.length < COMPARED) return null;
  const n = (x: number) => `${Number(x.toFixed(1))}`;
  return `Likes, comments and shares on a usual post: ${n(middle(us))} when it names you (${us.length} posts), ${n(middle(other))} when it doesn't (${other.length}).`;
}
