/**
 * Does the website send its visits to the connected GA4 property? (2027-01-01) A property can name the right website and
 * still be an old one nothing is sent to. The website's own pages say which tag they send to. Pure.
 */

/** What a page or a Google tag script names: measurement ids, and the containers that may load more of them. */
export function tagsIn(text: string): { ids: string[]; containers: string[] } {
  const all = (re: RegExp) => [...new Set(text.match(re) ?? [])];
  // ⚠ Google's ids are upper case and ten long; a shorter run is a word, not a tag.
  return { ids: all(/\bG-[A-Z0-9]{10}\b/g), containers: all(/\b(?:GTM|GT)-[A-Z0-9]{5,12}\b/g) };
}

/** Google's public script of a tag or container; it names every measurement id it sends to. */
export const tagScript = (id: string) => `https://www.googletagmanager.com/${id.startsWith("GTM-") ? "gtm.js" : "gtag/js"}?id=${encodeURIComponent(id)}`;

/**
 * `same`: the property is among those the website sends to. `other`: it isn't. `none`: the page was read and names no tag.
 * `unknown`: one side couldn't be read, and nothing may be said.
 */
export type TagMatch = "same" | "other" | "none" | "unknown";
export function matchTags(site: string[] | null | undefined, property: Array<string | null | undefined> | null): TagMatch {
  if (!site) return "unknown";
  if (!site.length) return "none";
  const own = (property ?? []).filter((t): t is string => !!t);
  return !own.length ? "unknown" : own.some((t) => site.includes(t)) ? "same" : "other";
}

/** A property the connected account can see and the website sends to. `sessions28`: null = not read. */
export type PropertyOffer = { id: string; name: string; tag: string; sessions28: number | null };

export const offerLine = (o: PropertyOffer, site: string) =>
  `${site} sends its visits to “${o.name}” (property ${o.id}), which the connected account can read${o.sessions28 === null ? "" : `: ${o.sessions28.toLocaleString("en-US")} visit${o.sessions28 === 1 ? "" : "s"} in 28 days`}.`;

/** What an administrator of the property does, step by step. */
export const viewerSteps = (o: { identity: string; site: string; tag: string }) => [
  `1. Open https://analytics.google.com and choose the property ${o.site} uses. Its measurement ID is ${o.tag} (Admin, then Data streams).`,
  "2. Open Admin, then Property access management.",
  `3. Press the plus sign, then Add users, and enter ${o.identity}`,
  "4. Choose Viewer as the role and press Add.",
].join("\n");

/** The message to whoever looks after the website's Analytics. Null when nobody knows which address to add. */
export function askForViewer(o: { identity: string; site: string; tag: string; company: string }): string | null {
  if (!/^\S+@\S+\.\S+$/.test(o.identity)) return null;
  return [
    "Hello,",
    `Could you let Publisher, the tool ${o.company} uses for its articles, read the Google Analytics figures of ${o.site}? It can only read them. It can't change anything on the website or in Analytics.`,
    viewerSteps(o),
    "Only an administrator of the property can do this. If that isn't you, please pass this on to whoever set it up.",
    "Thank you!",
  ].join("\n\n");
}
