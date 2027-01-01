import type { LinkGroup } from "@/lib/link-group";
import { isHomePage, isPrivatePage, parseLiveLink, sameLivePage } from "@/lib/live-link";

/**
 * Put it on the website (2026-12-31): a finished article where no website is connected, handed to whoever runs the site
 * through a link that needs no account. Pure; lib/web-handoff-data.ts reads and writes. `npm run eval:web-handoff`.
 *
 * ⚠ The link opens only an article that could be published now: at final approval, with no required check holding it.
 * ⚠ Their "it's live" is outside text and publishes nothing. An admin opens the address and presses Mark as published:
 *   that press sets off the article's social post and the notices to other tools.
 * ⚠ Publisher sends nothing: the admin copies the message.
 */

export const HANDOFF_KIND = "article-handoff";
export const HANDOFF_DAYS = [7, 14, 30, 60] as const;

/** A person puts it on the site: no website is connected, or it's a new version of a page that was put there by hand. */
export const byHand = (i: { site: boolean; refreshStartedAt: Date | null; wpPostId: number | null }): boolean =>
  !i.site || (i.refreshStartedAt != null && i.wpPostId == null);

/** What they sent: the address, and which text they had (`textOf`), so a later edit shows. */
export type HandoffNote = { url: string; text: string };
export function readNote(raw: string | null | undefined): HandoffNote | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<HandoffNote> | null;
    const url = typeof v?.url === "string" ? parseLiveLink(v.url) : null;
    return url ? { url, text: typeof v?.text === "string" ? v.text : "" } : null;
  } catch {
    return null;
  }
}

/** Which text was last copied or downloaded through a link that isn't answered yet; null when none was. */
export function readCopied(raw: string | null | undefined): string | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<HandoffNote> | null;
    return typeof v?.text === "string" && v.text ? v.text : null;
  } catch {
    return null;
  }
}

/** The newest link for an article: still open, or answered with an address. */
export type Handoff = { id: string; name: string; until: Date; views: number; live: { url: string; at: Date; changed: boolean } | null; /** Made together with links for other articles. */ group: LinkGroup | null };

export type LiveAddress = { ok: true; url: string } | { ok: false; message: string };
/** An address someone says an article is live at. `others`: this workspace's other articles with an address. */
export function liveAddress(raw: string, others: { title: string; publishedUrl: string | null; /** Reported, and not checked by the team yet. */ told?: boolean }[]): LiveAddress {
  const url = parseLiveLink(raw);
  if (!url) return { ok: false, message: "Paste the article's full address, starting https://, as it shows in the browser when the page is open." };
  if (isPrivatePage(url)) return { ok: false, message: "That address only opens for the person editing the site: it is a preview, an editor or a Publisher page. Publish the page, open it as a visitor would, and paste that address." };
  if (isHomePage(url)) return { ok: false, message: `${url} is the site's home page. Open the article's own page and paste that address.` };
  const taken = others.find((o) => o.publishedUrl && sameLivePage(o.publishedUrl, url));
  if (taken?.told) return { ok: false, message: `That address was already given for “${taken.title.slice(0, 80)}”. Paste this article's own address. If it was the other one that was wrong, tell whoever sent you the link.` };
  if (taken) return { ok: false, message: `That address is already the page of “${taken.title.slice(0, 80)}”. Paste this article's own address.` };
  return { ok: true, url };
}

/** The message to copy, in the admin's own voice. */
export function handoffMessage(i: { name: string; title: string; url: string; until: string; replaces: string | null; /** The day it is set to go out, when that is still ahead. */ day: string | null }): string {
  return [
    `Hi ${i.name},`,
    "",
    i.replaces
      ? `We have a new version of our article “${i.title}”. Could you replace the page at ${i.replaces} with it?`
      : `Our article “${i.title}” is finished. Could you put it on our website?`,
    ...(i.day ? [`Please put it up on ${i.day}, not before.`] : []),
    "Everything you need is on this page: the text and any pictures, and the title and description for Google. You don't need an account:",
    "",
    i.url,
    "",
    `When it's live, paste its address at the bottom of that page so we know. The link works until ${i.until}. Thank you!`,
  ].join("\n");
}

/** The same for a link that covers several articles (lib/link-group.ts). */
export function handoffManyMessage(i: { name: string; articles: { title: string; replaces: string | null; day: string | null }[]; url: string; until: string }): string {
  return [
    `Hi ${i.name},`,
    "",
    `These ${i.articles.length} articles are finished. Could you put them on our website?`,
    "",
    ...i.articles.map((a) => `· “${a.title}”${a.replaces ? `, a new version of the page at ${a.replaces}` : ""}${a.day ? ` (on ${a.day}, not before)` : ""}`),
    "",
    "They are all behind this link, one article after the other, each with its text and any pictures, and the title and description for Google. You don't need an account:",
    "",
    i.url,
    "",
    `When one is live, paste its address at the bottom of its page so we know. The link works until ${i.until}. Thank you!`,
  ].join("\n");
}

/** The day an article is set for, when that is a later day than today in the workspace's own zone; null otherwise. */
export function dayAhead(scheduledAt: Date | null, format: (d: Date) => string, now = new Date()): string | null {
  return scheduledAt && scheduledAt > now && format(scheduledAt) !== format(now) ? format(scheduledAt) : null;
}

/** How many days a new link stays open: two weeks, and at least a week past the article's day, so it is still there when it is needed. */
export function openFor(scheduledAt: Date | null, now = new Date()): number {
  const need = scheduledAt && scheduledAt > now ? (scheduledAt.getTime() - now.getTime()) / 86_400_000 + 7 : 0;
  return HANDOFF_DAYS.find((d) => d >= Math.max(14, need)) ?? HANDOFF_DAYS[HANDOFF_DAYS.length - 1];
}

/** An article's day where a person puts it on the site: nothing happens by itself then, so every place says it is a person's. */
export type HandDay = { when: "ahead" | "today" | "past"; label: string };
export function handDay(scheduledAt: Date | null, format: (d: Date) => string, now = new Date()): HandDay | null {
  if (!scheduledAt) return null;
  const label = format(scheduledAt);
  return { when: label === format(now) ? "today" : scheduledAt > now ? "ahead" : "past", label };
}
export const handDayLine = (d: HandDay): string =>
  d.when === "ahead" ? `Its day to go on the website is ${d.label}.` : d.when === "today" ? "Today is its day to go on the website." : `Its day was ${d.label}, and nobody has marked it as published yet.`;
export const handDayShort = (d: HandDay): string => (d.when === "ahead" ? `due ${d.label}` : d.when === "today" ? "due today" : `was due ${d.label}`);

/** What setting a time does, for the person who set it and for the notice to the others. */
export const daySet = (hand: boolean): string =>
  hand ? "Publisher can't put this one on the website itself, so a person does it that day. The admins get a notice when the day comes." : "Its checks run again before it goes out.";

/** The notice when the day has come (lib/web-handoff-data.ts `tellDaysThatCame`). Its title ends so that it can close itself (lib/notice-settle.ts). */
export const DUE_ON_SITE = "is due on your website";
export function dayCame(title: string, handoff: Handoff | null, stops: string[]): { title: string; body: string } {
  return {
    title: `“${title.slice(0, 120)}” ${DUE_ON_SITE}`,
    body: stops.length
      ? `Its day has come, but a check holds it: ${stops.join("; ").slice(0, 200)}. Put that right first, then it can go on the website.`
      : handoff
        ? `Its day has come. ${handoff.name} has the link and hasn't said yet that it is live: ask, or look on your website.`
        : "Its day has come. Nobody has it yet: download it and put it on your website, or send it to whoever runs the site.",
  };
}

const times = (n: number) => (n === 1 ? "once" : `${n} times`);
export function handoffLine(h: Pick<Handoff, "name" | "views">, until: string): string {
  return `${h.name} has a link to put it on the website, open until ${until}. ${h.views ? `The link was opened ${times(h.views)} so far.` : "Not opened yet."}`;
}

/** A row's small print. `seen`: Publisher found it on the site itself (lib/seen-live.ts). */
export const handoffStatus = (h: Handoff | null, seen = false): string => (h?.live ? `${h.name} says it's live` : seen ? "found on your website" : !h ? "not on your website yet" : `${h.name} has the link`);
