import { siteHost } from "@/lib/get-found";
import { viewerSteps } from "@/lib/ga4-tag";

/**
 * Search Console is set up here and Google gives nothing (2027-01-01). Pure: what the last read says, whether the account
 * can read the same website under another name, and the message to whoever can let Publisher in.
 */

/** A property as Google lists it for the connected account. */
export type Property = { siteUrl: string; permissionLevel?: string };

/** ⚠ Google also lists properties the account was never confirmed on; those can't be read. */
export const canRead = (p: Property) => p.permissionLevel !== "siteUnverifiedUser";

/**
 * The property to read in place of `wanted`: the same website under another name, or null. A domain property covers every
 * address under it; one that starts with https:// only
 * its own. ⚠ Never a page of another site, nor only a part of this one: an http:// property counts only the old addresses, which
 * send visitors on to https, so it would read as connected and hold next to nothing.
 */
export function sameWebsite(list: Property[], wanted: string): string | null {
  const host = siteHost(wanted);
  if (!host || list.some((p) => p.siteUrl === wanted && canRead(p))) return null;
  const score = (url: string): number => {
    const h = siteHost(url);
    if (!h || url === wanted) return 0;
    if (url.startsWith("sc-domain:")) return h === host ? 4 : host.endsWith(`.${h}`) ? 3 : 0;
    if (h !== host || !/^https?:\/\/[^/]+\/?$/i.test(url)) return 0;
    return url.startsWith("https:") ? 2 : /^http:/i.test(wanted) ? 1 : 0;
  };
  return list.filter(canRead).map((p) => ({ url: p.siteUrl, n: score(p.siteUrl) })).filter((x) => x.n).sort((a, b) => b.n - a.n)[0]?.url ?? null;
}

/** The https site's old http:// address, where the connected account OWNS it: an owner may be able to add the right one without asking anybody. */
export function oldAddress(list: Property[], wanted: string): string | null {
  const host = siteHost(wanted);
  if (!host || /^http:/i.test(wanted)) return null;
  return list.find((p) => p.permissionLevel === "siteOwner" && /^http:\/\/[^/]+\/?$/i.test(p.siteUrl) && siteHost(p.siteUrl) === host)?.siteUrl ?? null;
}

/** ⚠ "May": Google says an owner's other addresses are confirmed by themselves only for some of them. */
export const addItYourself = (old: string, identity: string) =>
  `Try this first: ${identity} owns ${old} in Search Console, this website's old address. Google keeps the https address apart, and an owner may be able to add it without asking anybody. Open https://search.google.com/search-console, press Add property at the top left, choose URL prefix and enter the website's address as the browser shows it, with https://. If Google confirms it, press Check again. If Google asks for a proof you don't have, send the message below.`;

type Read = { ok: boolean; message: string; failures: number; lastOkAt: string | null; offer?: string };
/** `elsewhere`: GA4 answers, but its property isn't the one the website sends to (`wrongVisitsHere`). */
export type Access = "none" | "waiting" | "ok" | "refused" | "failed" | "elsewhere";

/** What the last read says. `refused` = Google answered that the account may not see it; an API that is switched off is a `failed` read. */
export function accessOf(on: boolean, st: Read | undefined): Access {
  if (!on) return "none";
  if (!st) return "waiting";
  if (st.ok) return "ok";
  return /403|permission|not shared/i.test(st.message) && !/isn't enabled|disabled|has not been used|enable it/i.test(st.message) ? "refused" : "failed";
}

/** The mark beside the connection's name. ⚠ "connected" only while it is read. */
export const ACCESS_MARK: Record<Access, { text: string; tone: "green" | "rose" | "mute" }> = {
  none: { text: "not connected", tone: "mute" },
  waiting: { text: "not read yet", tone: "mute" },
  ok: { text: "connected", tone: "green" },
  refused: { text: "no access yet", tone: "rose" },
  failed: { text: "last read failed", tone: "rose" },
  elsewhere: { text: "not the website's property", tone: "rose" },
};

/** Why a search figure is a dash, in the words of a page that shows it; null = nothing to add to what the page says. */
export function searchNote(a: Access): string | null {
  return a === "refused" ? "Google hasn't let Publisher read this site yet (Settings → Analytics)"
    : a === "failed" ? "The last Search Console read failed (Settings → Analytics)"
      : a === "waiting" ? "Search Console is set up, not read yet" : null;
}

const tries = (st: Read) => (st.failures > 1 ? `${st.failures.toLocaleString("en-US")} tries in a row` : "at the last try");

/** What is wrong and what it costs, in one or two sentences. */
export function refusedSays(st: Read, site: string): string {
  const name = siteHost(site) ?? site;
  return `Google refuses Publisher the search figures of ${name}: ${tries(st)}${st.lastOkAt ? "" : ", never once read"}. Until that changes, Measure and Keywords have no search figures, and no article can be seen to lose clicks.`;
}

const searchSteps = (name: string, identity: string) => [
  `1. Open https://search.google.com/search-console and choose ${name} at the top left.`,
  "2. Open Settings, then Users and permissions.",
  `3. Press Add user and enter ${identity}`,
  "4. Choose Restricted as the permission and press Add.",
].join("\n");

/** One message for both, where Search Console and Analytics are missing at once: it is usually one person who looks after them. */
export function askForBoth(o: { identity: string; site: string; tag: string; company: string }): string | null {
  if (!/^\S+@\S+\.\S+$/.test(o.identity)) return null;
  const name = siteHost(o.site) ?? o.site;
  return [
    "Hello,",
    `Could you let Publisher, the tool ${o.company} uses for its articles, read the Google Search Console and Google Analytics figures of ${name}? It can only read them. It can't change anything on the website, in Search Console or in Analytics.`,
    `In Google Search Console:\n${searchSteps(name, o.identity)}`,
    `In Google Analytics:\n${viewerSteps({ identity: o.identity, site: name, tag: o.tag })}`,
    "The first needs an owner in Search Console, the second an administrator of the Analytics property. If you can only do one of them, please do that one and pass this on for the other.",
    "Thank you!",
  ].join("\n\n");
}

/** The message to whoever looks after the website's Search Console. Null when nobody knows which address to add. */
export function askForAccess(o: { identity: string; site: string; company: string }): string | null {
  if (!/^\S+@\S+\.\S+$/.test(o.identity)) return null;
  const name = siteHost(o.site) ?? o.site;
  return [
    "Hello,",
    `Could you let Publisher, the tool ${o.company} uses for its articles, read the Google Search Console figures of ${name}? It can only read them. It can't change anything on the website or in Search Console.`,
    searchSteps(name, o.identity),
    "Only an owner in Search Console can do this. If that isn't you, please pass this on to whoever set it up.",
    "Thank you!",
  ].join("\n\n");
}

/** The sync reads the last ten days and Google is two days behind, so a longer silence leaves a gap. */
const COVERED_DAYS = 8;

/** Whether days are missing that the regular sync won't fetch: never read before, or not for longer than it looks back. */
export function historyMissing(lastOkAt: string | null | undefined, pulledAt: string | null | undefined, now = Date.now()): boolean {
  const seen = Math.max(...[lastOkAt, pulledAt].map((v) => Date.parse(v ?? "") || 0));
  return now - seen > COVERED_DAYS * 86_400_000;
}
