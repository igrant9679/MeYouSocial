import { networkFor } from "@/lib/social/networks";
import { formatLabel, readTargetOptions, splitLinks } from "@/lib/social/platform-options";
import { bare, wholeSentences } from "@/lib/social/feed-memory";
import { bioTag, extractLinks } from "@/lib/link-in-bio";

/**
 * The company's own people can pass its posts on (2027-01-01): one standing link, `/t/<token>`, lists the newest posts
 * that went out, each with the address of the live post on every network, so a colleague without an account opens it
 * there and likes it, comments on it or reposts it from their own profile. Social posts → Team sharing shows the same
 * list with a message to paste into the team's chat. Pure; `npm run eval:team-page`.
 *
 * ⚠ Only what the networks already show: a part that went out (`posted`) and that has a public address. Never a story
 * (gone in a day), a Trial reel (shown to people who don't follow the account; passing it on spoils the trial), a
 * TikTok not shown to everyone, or a channel only its members can open (Discord, WhatsApp …). The words, the picture
 * and the link come from those same parts (`openParts`), never from one that failed or went out as a story.
 * ⚠ Publisher likes, comments and shares nothing itself, and tells nobody: a person copies the link or the message.
 */

/** The ShareLink's kind and target: one open link a workspace. */
export const TEAM_KIND = "team-page";
export const TEAM_TARGET = "team";
/** It stays open until an admin turns it off. */
export const TEAM_OPEN_DAYS = 36_500;

export const TEAM_WINDOW_DAYS = 30;
export const TEAM_MAX = 10;
/** Post ids an admin left off the team's page, as a JSON list (WorkspaceSetting). */
export const TEAM_LEFT_OFF = "social:team_left_off";
/** Kept of that list: far more posts than the page can ever reach back to. */
export const LEFT_OFF_KEPT = 200;

export type TeamLegRow = { provider: string; accountName: string | null; text: string | null; firstComment: string | null; status: string; subFormat: string | null; options: string | null; platformPostUrl: string | null };
export type TeamRow = { id: string; text: string; firstComment: string | null; sentAt: Date; campaign: string | null; targets: TeamLegRow[] };

export type TeamPlace = { provider: string; label: string; url: string };
export type TeamPost = {
  id: string;
  /** What it says, without its links. */
  words: string;
  sentAt: Date;
  places: TeamPlace[];
  /** The page it links to, tagged as the team's, or null when it links to none. */
  link: string | null;
};

const liveUrl = (raw: string | null): string | null => {
  try {
    const u = new URL(raw ?? "");
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};

/** The networks whose posts anybody can open. Left out: a Discord, Telegram or WhatsApp channel may be for its members, and a Snap is gone in a day. */
const OPEN_NETWORKS = new Set(["linkedin", "twitter", "facebook", "instagram", "threads", "bluesky", "tiktok", "youtube", "pinterest", "reddit", "googlebusiness"]);
const slugOf = (provider: string): string => networkFor(provider)?.provider ?? provider.trim().toLowerCase();

/** Meant for everybody, as it was sent. */
function forEveryone(t: TeamLegRow): boolean {
  const { tiktok } = readTargetOptions(t.options);
  return OPEN_NETWORKS.has(slugOf(t.provider)) && t.subFormat !== "story" && formatLabel(t.provider, t.subFormat, t.options) !== "Trial reel" && (!tiktok || (!tiktok.draft && tiktok.privacy === "PUBLIC_TO_EVERYONE"));
}

/** The parts of a post anybody can open at its network. */
export const openParts = <T extends TeamLegRow>(targets: T[]): T[] => targets.filter((t) => t.status === "posted" && liveUrl(t.platformPostUrl) != null && forEveryone(t));

/** Where a post can be opened, in the order its accounts were chosen. Two accounts on one network say which is which. */
export function placesOf(targets: TeamLegRow[]): TeamPlace[] {
  const live = openParts(targets).map((t) => ({ provider: slugOf(t.provider), name: networkFor(t.provider)?.label ?? t.provider, account: t.accountName?.trim() || null, url: liveUrl(t.platformPostUrl)! }));
  return live.map((l) => ({
    provider: l.provider,
    label: l.account && live.filter((o) => o.provider === l.provider).length > 1 ? `${l.name} (${l.account})` : l.name,
    url: l.url,
  }));
}

/** A link a colleague passes on: the company's own tags off, the team's on, so its visits are told apart from the posts'. */
export const teamTag = (url: string, campaign: string | null): string => bioTag(url, campaign, { source: "team", campaign: "team_sharing" });

/** The post's own text, unless every part that can be opened was given another. */
function textOf(r: TeamRow): string {
  const open = openParts(r.targets);
  return open.length && open.every((t) => t.text?.trim()) ? open[0].text! : r.text;
}
const sameWords = (text: string): string => bare(text).toLowerCase();

/**
 * The posts the page lists, newest first. The same words sent twice (an evergreen repeat) are listed once, and a post
 * left off takes its repeats with it (⚠ give its row here however old it is: a repeat comes a month later). `each`
 * lists every one, of any age, for the posts left off: each needs its own Put it back.
 */
export function teamPosts(rows: TeamRow[], leftOff: ReadonlySet<string>, now: Date, each = false): TeamPost[] {
  const since = now.getTime() - TEAM_WINDOW_DAYS * 86_400_000;
  const seen = new Set(rows.filter((r) => leftOff.has(r.id)).map((r) => sameWords(textOf(r))));
  const out: TeamPost[] = [];
  for (const r of [...rows].sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())) {
    if ((!each && r.sentAt.getTime() < since) || leftOff.has(r.id)) continue;
    const places = placesOf(r.targets);
    if (!places.length) continue;
    const text = textOf(r);
    const same = sameWords(text);
    if (same && !each && seen.has(same)) continue;
    seen.add(same);
    const link = extractLinks(text)[0] ?? openParts(r.targets).flatMap((t) => extractLinks(t.firstComment ?? r.firstComment ?? ""))[0] ?? null;
    out.push({ id: r.id, words: splitLinks(text).caption.replace(/\n{3,}/g, "\n\n").trim(), sentAt: r.sentAt, places, link: link ? teamTag(link, r.campaign) : null });
    if (!each && out.length >= TEAM_MAX) break;
  }
  return out;
}

/** The networks that take a page's address in a link of their own: it opens their own window, where the person writes and posts. */
export function shareWindows(url: string): { label: string; href: string }[] {
  const u = encodeURIComponent(url);
  return [
    { label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { label: "X", href: `https://twitter.com/intent/tweet?url=${u}` },
  ];
}

/** A post's first sentences as plain words: the hashtags at a line's end go, one inside a sentence stays as its word. */
export function saysOf(words: string, max = 200): string {
  const plain = words.replace(/(?:(?:^|[ \t]+)#[\p{L}\p{N}_]+)+[ \t]*$/gmu, "").replace(/#(?=[\p{L}\p{N}_])/gu, "");
  const says = wholeSentences(plain, max);
  // One sentence longer than that: cut at a word, and shown as cut.
  return says.length < max ? says : `${says.replace(/\s+\S*$/, "")}…`;
}

/** What to paste into the team's chat about one post. */
export function teamMessage(post: Pick<TeamPost, "words" | "places">, page: string | null): string {
  const says = saysOf(post.words);
  return [
    says ? `We posted this: "${says.replace(/"/g, "'")}"` : "We posted something new.",
    "",
    "If you have a minute, open it where you have an account and like it, comment on it or repost it:",
    ...post.places.map((p) => `${p.label}: ${p.url}`),
    ...(page ? ["", `All our latest posts: ${page}`] : []),
  ].join("\n");
}

/** The saved list with one post put on or taken off it. */
export function withLeftOff(saved: string[], id: string, off: boolean): string[] {
  const rest = saved.filter((x) => x !== id);
  return (off ? [...rest, id] : rest).slice(-LEFT_OFF_KEPT);
}

export const openedLine = (views: number, last: string | null): string =>
  views ? `Opened ${views} ${views === 1 ? "time" : "times"}${last ? `, last ${last}` : ""}.` : "Nobody has opened it yet.";
