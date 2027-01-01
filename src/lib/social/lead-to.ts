import { corePages, pageLabel, weighWords, type PageRow } from "@/lib/find-answers";
import { insertLinkAt } from "@/lib/social/hashtag-text";
import { networkFor } from "@/lib/social/networks";
import { firstLinkIn, readTargetOptions } from "@/lib/social/platform-options";
import { postLength } from "@/lib/social/text-length";

/**
 * Where the engine's own posts lead (2027-01-01): an admin names the page of the company's website for each Topic, and one
 * for the rest. A post the engine writes without a link of its own then carries that page. Pure; no AI picks anything.
 * lib/social/lead-to-data.ts reads and checks; the two writers are drafting.ts and autogen.ts.
 */
export const LEAD_TO_KEY = "social:lead_to";
/** The card that sets it. */
export const LEAD_TO_CARD = "/setup/automation/posts#posts-lead-to";

export type LeadPage = { url: string; /** The page's own name, for the line above the link. */ title: string | null; /** When it was found to be gone (404 or 410). */ gone?: string };
export type LeadTo = { on: boolean; /** X too: a post with a link costs more there. */ x: boolean; page: LeadPage | null; topics: Record<string, LeadPage> };
export const NO_LEAD: LeadTo = { on: false, x: false, page: null, topics: {} };

/** What X charges for a post through its service, in US dollars (Zernio passes it on; read 2027-01-01). */
export const X_POST_PRICE = { plain: "$0.015", link: "$0.20" };

/** An address as typed, made whole; null when it isn't a public web page's. */
export function pageAddress(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.length > 500 || /\s/.test(s)) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d/.test(s) ? s : `https://${s}`);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || !/\.[a-z]{2,}$|\.xn--[a-z0-9-]+$/i.test(u.hostname)) return null;
    // ⚠ What a link is cut at in a text (platform-options URL_RE): a page with these in its address is sent encoded, whole.
    return u.toString().replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  } catch {
    return null;
  }
}

const readPage = (v: unknown): LeadPage | null => {
  const p = v as Partial<LeadPage> | null;
  const url = p && typeof p === "object" && typeof p.url === "string" ? pageAddress(p.url) : null;
  return url ? { url, title: typeof p!.title === "string" && p!.title.trim() ? p!.title.trim() : null, ...(typeof p!.gone === "string" ? { gone: p!.gone } : {}) } : null;
};

export function readLeadTo(raw: string | null | undefined): LeadTo {
  try {
    const v = JSON.parse(raw || "null") as Partial<LeadTo> | null;
    if (!v || typeof v !== "object") return NO_LEAD;
    const topics = Object.entries(v.topics && typeof v.topics === "object" ? v.topics : {}).flatMap(([id, p]) => { const page = readPage(p); return page ? [[id, page] as const] : []; });
    return { on: v.on === true, x: v.x === true, page: readPage(v.page), topics: Object.fromEntries(topics) };
  } catch {
    return NO_LEAD;
  }
}

/** The pages to try for a post, in order: its Topic's own, then the one for the rest. None while it is off. */
export function pagesInTurn(to: LeadTo, topicId: string | null | undefined): LeadPage[] {
  if (!to.on) return [];
  const own = topicId ? to.topics[topicId] : undefined;
  return [own, to.page].flatMap((p, i, all) => (p && !(i && all[0]?.url === p.url) ? [p] : []));
}

const FILLER = /^(home( ?page)?|start(seite)?|welcome|willkommen|accueil|inicio|index|untitled)$/i;

/** A page's name out of its <title>: "Grants software | Example Inc." is called "Grants software". Null when there's nothing worth saying. */
export function pageName(title: string | null | undefined): string | null {
  const parts = (title ?? "").replace(/\s+/g, " ").trim().split(/\s+[|–—·»-]\s+|\s*\|\s*/).map((s) => s.trim()).filter((s) => s && !FILLER.test(s));
  const name = parts[0] ?? "";
  return name.length >= 3 && name.length <= 110 ? name : null;
}

/** What stands in the first comment. The page's own name and no words of ours: the company may not write in English. */
export const leadComment = (page: LeadPage): string => (page.title ? `${page.title}\n${page.url}` : page.url);

/** Where the link goes on a network, or null where it can't help anyone. Instagram's comments and captions have no links to tap. */
export function leadPlace(provider: string, x: boolean): "comment" | "text" | "pin" | null {
  const p = provider.trim().toLowerCase();
  if (p === "linkedin" || p === "facebook") return "comment";
  if (p === "pinterest") return "pin";
  if (p === "twitter") return x ? "text" : null;
  return ["threads", "bluesky", "telegram", "discord", "whatsapp"].includes(p) ? "text" : null;
}

export type Leg = { provider: string; text?: string | null; firstComment?: string | null; options?: string | null };

/**
 * A post's legs with the page on them. `tag` is how a link looks when it goes out (lib/social/utm-apply.ts): a leg its tagged
 * link would make too long goes without it. A post with a link of its own, and a leg with a first comment or a pin's link, is left alone.
 */
export function withLead<T extends Leg>(text: string, legs: readonly T[], page: LeadPage | null, opts: { x: boolean; tag?: (text: string, provider: string) => string }): T[] {
  if (!page || firstLinkIn(text)) return [...legs];
  return legs.map((leg) => {
    const own = leg.text ?? text;
    const place = firstLinkIn(own) ? null : leadPlace(leg.provider, opts.x);
    if (place === "comment") return leg.firstComment?.trim() ? leg : { ...leg, firstComment: leadComment(page) };
    if (place === "pin") {
      const options = readTargetOptions(leg.options);
      const pin = options.pinterest ?? { board: null, title: "", link: "" };
      return pin.link ? leg : { ...leg, options: JSON.stringify({ ...options, pinterest: { ...pin, link: page.url } }) };
    }
    if (place !== "text") return leg;
    const longer = insertLinkAt(own, page.url, null);
    return postLength(leg.provider, (opts.tag ?? ((t) => t))(longer, leg.provider)) > (networkFor(leg.provider)?.charLimit ?? 280) ? leg : { ...leg, text: longer };
  });
}

/** A Topic's name can be a whole sentence, so a quarter of its weight is a fit: the person checks every guess. */
const FITS = 0.25;
/** A page about nothing but the Topic's words (/ai) needs less: on a small website every word is on a good part of the pages, so it weighs little. */
const FITS_WHOLE = 0.15;

export type TopicWords = { id: string; name: string; keywords: string[] };

/**
 * A page for each Topic, guessed from the website's addresses and titles for a person to check: the Topic's own name must share
 * words with it that few of the site's pages have. No fit, no guess: the page for the rest stands in.
 */
export function suggestLeads(topics: TopicWords[], rows: PageRow[], own: Set<string>): Record<string, string> {
  const pages = corePages(rows, own).filter((p) => { try { return new URL(p.url).pathname !== "/"; } catch { return false; } });
  const out: Record<string, string> = {};
  for (const t of topics) {
    const named = weighWords(t.name, pages), also = weighWords(t.keywords.join(" "), pages);
    const best = pages
      .map((p, i) => ({ p, i, score: named[i].share * (0.5 + named[i].cover / 2) + also[i].share * 0.2 - depth(p.url) * 0.01 }))
      .filter((c) => named[c.i].share >= (named[c.i].cover === 1 ? FITS_WHOLE : FITS))
      .sort((a, b) => b.score - a.score || a.i - b.i)[0];
    if (best) out[t.id] = best.p.url;
  }
  return out;
}
const depth = (url: string) => new URL(url).pathname.split("/").filter(Boolean).length;

const listed = (names: string[]) => new Intl.ListFormat("en").format(names);

/** Which of the workspace's own accounts will carry the link, said on the card. `none` = the setting would do nothing here. */
export function reachLine(providers: string[], x: boolean): { text: string; none: boolean } {
  const name = (p: string) => networkFor(p)?.label ?? p;
  const all = [...new Set(providers.map((p) => p.trim().toLowerCase()))];
  const yes = all.filter((p) => leadPlace(p, x)).map(name), no = all.filter((p) => !leadPlace(p, x)).map(name);
  if (!all.length) return { text: "No account the engine posts to is connected yet.", none: true };
  if (!yes.length) return { text: `None of your accounts can carry it: ${listed(no)}.`, none: true };
  return { text: no.length ? `Of your accounts, ${listed(yes)} will carry it. ${listed(no)} won't.` : `All your accounts will carry it: ${listed(yes)}.`, none: false };
}

/** What the card and the Settings row say it is set to. `active` = the ids of the Topics in use: a paused one's page is kept and not counted. */
export function leadLine(to: LeadTo, active: string[]): string {
  if (!to.on) return "No link";
  const topics = active.length, mine = active.flatMap((id) => to.topics[id] ?? []);
  const own = mine.length;
  const gone = [to.page, ...mine].filter((p) => p?.gone).length;
  const line = own ? `${own === topics ? "A page for every Topic" : `A page for ${own} ${own === 1 ? "Topic" : "Topics"}`}${to.page ? `${own === topics ? "" : `, the rest to ${pageLabel(to.page.url)}`}` : ""}` : to.page ? `All to ${pageLabel(to.page.url)}` : "No page named";
  return gone ? `${line}. ${gone === 1 ? "One page is gone" : `${gone} pages are gone`}` : line;
}
