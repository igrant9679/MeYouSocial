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

/** The networks Zernio hands a picture's words to; Instagram only in the feed, not on a Story or a Reel. */
const TAKES_WORDS = new Set(["instagram", "facebook", "threads", "twitter", "linkedin", "bluesky", "pinterest"]);
export const takesWords = (provider: string, subFormat?: string | null): boolean => {
  const p = provider.toLowerCase();
  return TAKES_WORDS.has(p) && !(p === "instagram" && (subFormat === "story" || subFormat === "reel"));
};

/** What a post's preview says is read out, per picture: nothing where none was described, or the network takes none. */
export function heardLines(provider: string, subFormat: string | null | undefined, media: Array<{ video: boolean; alt?: string | null }>): Array<{ label: string; value: string }> {
  if (!takesWords(provider, subFormat)) return [];
  const pictures = media.filter((m) => !m.video);
  if (!pictures.some((m) => m.alt)) return [];
  return pictures.map((m, i) => ({ label: pictures.length > 1 ? `Picture ${i + 1}, read out` : "Picture, read out", value: m.alt || "not described" }));
}

/** Descriptions the app writes into Media itself, which say where a file came from and not what it shows. */
const MADE_HERE = /^(?:From the feed item “|Made on Video → |Sent from Producer Studio)/;
/** A Media description offered as the picture's words: shown in the box, so a person sees it before it is sent. */
export const fromDescription = (d: string | null | undefined): string => (d && !MADE_HERE.test(d) ? tidyWords(d) : "");

/** A device file's name in the composer's words: the same file picked again finds what was typed for it. */
export const fileId = (f: { name: string; size: number; lastModified: number }): string => `file:${f.name}:${f.size}:${f.lastModified}`;

/** A picture framed again under another headline: the new headline stands where the old one did. */
export function reheaded(words: string, was: string | null | undefined, now: string | null | undefined): string {
  const old = was?.trim() ? slideWords({ heading: was, text: "" }) : "";
  const rest = old && words.startsWith(old) ? words.slice(old.length).trim() : words;
  return now?.trim() ? slideWords({ heading: now, text: rest }) : tidyWords(rest);
}

/** What the composer posts: words typed for stored pictures by key, and for the files uploaded with it by field and place. */
export type FormWords = { stored: Record<string, string>; files: Record<string, string[]> };
export function readFormWords(raw: unknown): FormWords {
  const v = readJson<Partial<FormWords> | null>(typeof raw === "string" ? raw : null, null);
  const text = (x: unknown) => (typeof x === "string" ? tidyWords(x) : "");
  const obj = (x: unknown): Array<[string, unknown]> => (x && typeof x === "object" && !Array.isArray(x) ? Object.entries(x).slice(0, 60) : []);
  return {
    stored: Object.fromEntries(obj(v?.stored).map(([k, w]) => [k, text(w)])),
    files: Object.fromEntries(obj(v?.files).map(([k, w]) => [k, Array.isArray(w) ? w.slice(0, 20).map(text) : []])),
  };
}

export const describePrompt = (languageRule: string | null): string =>
  [
    "Describe this picture for someone who can't see it: it will be read out to them with a social media post.",
    "One or two short sentences, 250 characters at most. Say what is shown, and give the words written on it as they stand.",
    "Only what you can see. Never guess who a person is, or name a place, a company or an event that isn't written on it.",
    "Don't start with “Image of” or “Picture of”. Answer with the description alone.",
    ...(languageRule ? [languageRule] : []),
  ].join(" ");

/** The model's answer as it may stand in the box. */
export const cleanAnswer = (s: string): string =>
  tidyWords(s.replace(/^[\s"“'*#]+|["”'*\s]+$/g, "").replace(/^(?:an? |the )?(?:image|picture|photo|photograph) of (\p{L})/iu, (_, c: string) => c.toUpperCase()));
