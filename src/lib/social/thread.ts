/**
 * A long post sent as a thread (roadmap step 4, 2026-12-25): X, Threads and Bluesky take a chain of posts, each a reply
 * to the one before (Zernio's `threadItems`, documented for those three; read 2026-12-25). One leg's option, kept in
 * `SocialPostTarget.options`; the stored text stays whole and is cut HERE, the same way for the composer's count, its
 * preview, the rules that schedule a post and the send — so what is shown is what goes out.
 *
 * Pure and safe in the browser. `npm run eval:full-post`.
 */
import { networkFor } from "@/lib/social/networks";
import { postLength } from "@/lib/social/text-length";

const THREADED = new Set(["twitter", "x", "threads", "bluesky"]);

/** Does this network take a thread? */
export const takesThread = (provider: string): boolean => THREADED.has(provider.trim().toLowerCase());

/** The most posts one thread may have here. The networks set no number; past this it is an article, not a thread. */
export const THREAD_MAX = 25;

/**
 * `fit`: as few posts as the text needs, cut between paragraphs, then sentences, then words.
 * `paragraph`: every paragraph starts a new post (a thread somebody wrote as one).
 */
export type ThreadOptions = { split: "fit" | "paragraph"; number: boolean };

export function readThreadOptions(raw: unknown): ThreadOptions | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Partial<ThreadOptions>;
  return o.split === "fit" || o.split === "paragraph" ? { split: o.split, number: o.number !== false } : null;
}

/** "\n\n25/25": what the number at the foot of a post takes. */
const NUMBER_ROOM = 7;
const LINK = /^https?:\/\/\S+$/i;

/** Where a text may be cut, the best place first. A list's "1." is not the end of a sentence. */
const CUTS = [/\n[ \t]*\n\s*/g, /\n|(?<=[.!?…]["'”’)\]]?)(?<!(?:^|\s)\d{1,2}\.)[ \t]+/g, /\s+/g];

/** The text's pieces at one kind of cut, each with the white space that stood before it. */
function pieces(text: string, cut: RegExp): Array<{ gap: string; text: string }> {
  const out: Array<{ gap: string; text: string }> = [];
  let at = 0;
  let gap = "";
  for (const m of text.matchAll(cut)) {
    if (m.index > at) out.push({ gap, text: text.slice(at, m.index) });
    gap = m[0];
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ gap, text: text.slice(at) });
  return out;
}

const graphemes = (s: string): string[] =>
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? Array.from(new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s), (x) => x.segment)
    : Array.from(s);

/** `text` in posts of at most `room`, cut at `level` and finer. A link is never cut, even one too long to fit. */
function pack(text: string, room: number, len: (s: string) => number, level = 0): string[] {
  if (len(text) <= room) return [text];
  if (level >= CUTS.length) {
    if (LINK.test(text)) return [text];
    const out: string[] = [];
    let cur = "";
    for (const g of graphemes(text)) {
      if (cur && len(cur + g) > room) { out.push(cur); cur = ""; }
      cur += g;
    }
    return cur ? [...out, cur] : out;
  }
  const out: string[] = [];
  let cur = "";
  for (const p of pieces(text, CUTS[level])) {
    const joined = cur ? cur + p.gap + p.text : p.text;
    if (len(joined) <= room) { cur = joined; continue; }
    if (cur) out.push(cur);
    const fine = pack(p.text, room, len, level + 1);
    out.push(...fine.slice(0, -1));
    cur = fine[fine.length - 1] ?? "";
  }
  return cur ? [...out, cur] : out;
}

/** Every post already opens with its own number ("1/", "2)", "3."). */
const numberedAlready = (parts: string[]): boolean => parts.every((p) => /^\s*[([]?\d{1,2}\s*[/).\]]/.test(p));

/** The posts `text` goes out as on this network. One entry = it isn't a thread. */
export function splitThread(provider: string, text: string, opts: ThreadOptions): string[] {
  const limit = networkFor(provider)?.charLimit ?? 280;
  const len = (s: string) => postLength(provider, s);
  const whole = text.replace(/\r\n/g, "\n").trim();
  if (!whole) return [whole];
  const groups = opts.split === "paragraph" ? pieces(whole, CUTS[0]).map((p) => p.text.trim()).filter(Boolean) : [whole];
  if (groups.length === 1 && len(whole) <= limit) return [whole];
  const own = opts.split === "paragraph" && numberedAlready(groups);
  const number = opts.number && !own;
  const parts = groups.flatMap((g) => pack(g, number ? limit - NUMBER_ROOM : limit, len)).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return [whole];
  return number ? parts.map((p, i) => `${p}\n\n${i + 1}/${parts.length}`) : parts;
}

/** The thread this leg sends, or null when it sends one ordinary post (not asked, not taken there, or it fits). */
export function threadFor(provider: string, text: string, opts: ThreadOptions | null | undefined): string[] | null {
  if (!opts || !takesThread(provider)) return null;
  const parts = splitThread(provider, text, opts);
  return parts.length > 1 ? parts : null;
}

/** Why this thread can't go out, or null. */
export function threadProblem(provider: string, parts: string[]): string | null {
  const net = networkFor(provider);
  const label = net?.label ?? provider;
  if (parts.length > THREAD_MAX) return `That makes a thread of ${parts.length} posts on ${label}, and Publisher sends at most ${THREAD_MAX}. Shorten it, or share a link instead.`;
  const limit = net?.charLimit ?? 280;
  const i = parts.findIndex((p) => postLength(provider, p) > limit);
  return i < 0 ? null : `Post ${i + 1} of the thread is too long for ${label}: ${postLength(provider, parts[i])} characters, the limit is ${limit}. It holds a link that can't be cut; shorten the link.`;
}

/** Is `text` too long for this network as this leg would send it? The composer's counter and buttons ask here. */
export function tooLong(provider: string, text: string, opts: ThreadOptions | null | undefined): boolean {
  const parts = threadFor(provider, text, opts);
  if (parts) return threadProblem(provider, parts) !== null;
  return postLength(provider, text) > (networkFor(provider)?.charLimit ?? 3000);
}

/**
 * A model's "X thread" as text a paragraph thread cuts back into the same posts: one post per paragraph, no blank line
 * inside one. Posts are told apart by their numbers ("1/", "Tweet 2:") when they have them, else by blank lines.
 */
export function threadText(raw: string): string {
  const text = raw.replace(/\r\n/g, "\n").trim();
  const START = /^\s*(?:\*\*)?(?:(?:tweet|post)\s*#?\d{1,2}\s*(?:\/\s*\d{1,2})?\s*[:.)\-–—]*|[([]?\d{1,2}\s*\/\s*(?:\d{1,2}|n\b)?\s*[)\]]?[:.)]?)(?:\*\*)?\s*/i;
  const lines = text.split("\n");
  const starts = lines.filter((l) => START.test(l)).length;
  const posts = starts >= 2
    ? lines.reduce<string[]>((out, l) => {
        if (START.test(l) || !out.length) out.push(l.replace(START, ""));
        else out[out.length - 1] += `\n${l}`;
        return out;
      }, [])
    : text.split(/\n[ \t]*\n+/);
  return posts.map((p) => p.replace(/\n[ \t]*\n+/g, "\n").replace(/^[-–—*_\s]+$/gm, "").trim()).filter(Boolean).join("\n\n");
}
