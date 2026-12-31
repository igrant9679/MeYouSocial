import { readJson } from "@/lib/db/json";
import { cutAtWord } from "@/lib/writing-language";

/**
 * What a post's picture shows or says, in words (2026-12-31). A person who can't see it hears them, and the brand check
 * reads them: the words drawn on a slide are the post, and were read by nobody. Kept with the stored file
 * (`StoredObject.altText`), so they follow the picture into every post that uses it. Pure; reading and keeping are
 * `picture-words-data.ts`. `npm run eval:picture-words`.
 *
 * ⚠ Never invented: words are what a person typed, what an AI that saw the picture proposed and a person kept, or what
 *   Publisher itself drew on it. No words means none are sent, and the screens say so.
 */

/** Pinterest's limit, the shortest: one text goes to every network. */
export const WORDS_MAX = 500;

export const tidyWords = (s: string | null | undefined): string => cutAtWord((s ?? "").replace(/\s+/g, " ").trim(), WORDS_MAX);

/** A slide's words as they are heard: its heading, then its text. */
export const slideWords = (s: { heading: string; text: string }): string =>
  tidyWords([/[.!?:…]$/.test(s.heading.trim()) ? s.heading : `${s.heading.trim()}.`, s.text].filter((x) => x.trim() && x !== ".").join(" "));

type WithMedia = { mediaKeys?: string | null; targets?: Array<{ mediaKeys?: string | null }> };
/** Every stored file a post and its legs name, once, in order. */
export const keysOf = (p: WithMedia): string[] =>
  [...new Set([p.mediaKeys, ...(p.targets ?? []).map((t) => t.mediaKeys)].flatMap((raw) => (raw ? readJson<string[]>(raw, []) : [])).filter((k) => typeof k === "string" && k))];

/** The words of these pictures, in their order. */
export const wordsFor = (keys: string[], words: Map<string, string>): string[] => keys.flatMap((k) => words.get(k) ?? []);
