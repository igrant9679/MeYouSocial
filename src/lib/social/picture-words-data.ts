import { db } from "@/lib/db";
import { ownsStoredKey } from "@/lib/social/post-image";
import { keysOf, readFormWords, tidyWords, wordsFor } from "@/lib/social/picture-words";

/** The kept words of these files, by storage key. A file nobody described isn't in it. */
export async function wordsOf(workspaceId: string, keys: string[]): Promise<Map<string, string>> {
  const asked = [...new Set(keys)];
  if (!asked.length) return new Map();
  const rows = await db.storedObject.findMany({ where: { workspaceId, key: { in: asked }, altText: { not: null } }, select: { key: true, altText: true } });
  return new Map(rows.flatMap((r) => (r.altText?.trim() ? [[r.key, r.altText] as [string, string]] : [])));
}

/** Keep what each picture shows; blank takes it away. True when anything reads differently from before. ⚠ Only for this workspace's own files: a key can come from a browser. */
export async function keepWords(workspaceId: string, entries: Array<{ key: string; words: string }>): Promise<boolean> {
  const before = await wordsOf(workspaceId, entries.map((e) => e.key));
  let changed = false;
  for (const { key, words } of entries) {
    const altText = tidyWords(words) || null;
    if (altText === (before.get(key) ?? null) || !(await ownsStoredKey(workspaceId, key))) continue;
    changed = true;
    await db.storedObject.upsert({ where: { key }, update: { altText }, create: { key, workspaceId, altText } });
  }
  return changed;
}

/** What a post form said of its pictures: `uploaded` gives the keys each file field was stored under, in order. */
export const formWords = (raw: unknown, uploaded: Record<string, string[]>): Array<{ key: string; words: string }> => {
  const said = readFormWords(raw);
  return [
    ...Object.entries(said.stored).map(([key, words]) => ({ key, words })),
    ...Object.entries(uploaded).flatMap(([field, keys]) => keys.flatMap((key, i) => (said.files[field]?.[i] ? [{ key, words: said.files[field][i] }] : []))),
  ];
};

type Post = Parameters<typeof keysOf>[0];
/** These posts of one workspace with the words of their pictures, for the brand check and whoever shows its answer. */
export async function withPictures<T extends Post>(workspaceId: string, posts: T[]): Promise<Array<T & { pictures: string[] }>> {
  const words = await wordsOf(workspaceId, posts.flatMap(keysOf));
  return posts.map((p) => ({ ...p, pictures: wordsFor(keysOf(p), words) }));
}
