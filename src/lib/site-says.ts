import { pagesFor } from "@/lib/find-answers";
import { db } from "@/lib/db";
import { knownPages, ownArticles, ownSite, settledSite, within } from "@/lib/find-answers-run";

/** What the company says about itself on its own website: the home page and the few that say what it does. Brand's description is drafted from it. */
export type SiteSays = { site: string; pages: { url: string; text: string }[] };

const PAGES = 5;
/** Somebody is waiting: a page that takes longer is left out. */
const WAIT_MS = 12_000;
const CHARS = 4_000;

/** `typed` is what stands in the box now, which may not be saved yet: emptied, the saved address no longer counts. Null: no address. It only reads. */
export async function siteSays(workspaceId: string, typed?: string): Promise<SiteSays | null> {
  const known = await ownSite(workspaceId, typed);
  if (!known) return null;
  const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
  const [home, published] = await Promise.all([settledSite(known), db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { publishedUrl: true } })]);
  const rows = await knownPages(workspaceId, home, 6_000).catch(() => [{ url: home, title: null }]);
  const picked = pagesFor([], rows, ownArticles(published), PAGES);
  const reads = await Promise.allSettled(picked.map((p) => within(webRead(workspaceId, p.url, { maxChars: 30_000 }), WAIT_MS)));
  const pages = reads.flatMap((r, i) => {
    const text = r.status === "fulfilled" ? tidyPost(r.value.item.text).slice(0, CHARS) : "";
    return text.length < 100 ? [] : [{ url: picked[i].url, text }];
  });
  return { site: new URL(home).hostname.replace(/^www\./, ""), pages };
}
