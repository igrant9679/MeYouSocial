import { pagesFor } from "@/lib/find-answers";
import { knownPages, ownSite, within } from "@/lib/find-answers-run";
import { websiteLabel } from "@/lib/social/frame";

/** What the company says about itself on its own website: the home page and the few that say what it does. Brand's description is drafted from it. */
export type SiteSays = { site: string; pages: { url: string; text: string }[] };

const PAGES = 5;
/** Somebody is waiting: a page that takes longer is left out. */
const WAIT_MS = 12_000;
const CHARS = 4_000;

/** `typed` is the address in the box, which may not be saved yet; without one, the site Publisher already knows. Null: no address. It only reads. */
export async function siteSays(workspaceId: string, typed?: string | null): Promise<SiteSays | null> {
  const label = websiteLabel(typed);
  const home = label ? `https://${label}/` : await ownSite(workspaceId);
  if (!home) return null;
  const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
  const rows = await knownPages(workspaceId, home, 6_000).catch(() => [{ url: home, title: null }]);
  const picked = pagesFor([], rows, new Set(), PAGES);
  const reads = await Promise.allSettled(picked.map((p) => within(webRead(workspaceId, p.url, { maxChars: 30_000 }), WAIT_MS)));
  const pages = reads.flatMap((r, i) => {
    const text = r.status === "fulfilled" ? tidyPost(r.value.item.text).slice(0, CHARS) : "";
    return text.length < 100 ? [] : [{ url: picked[i].url, text }];
  });
  return { site: new URL(home).hostname.replace(/^www\./, ""), pages };
}
