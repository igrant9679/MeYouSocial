import { aboutLine, readAbout, type About } from "@/lib/social/about-us";
import { fullerLine, readFuller } from "@/lib/social/fuller";
import type { LeadTo } from "@/lib/social/lead-to";

/**
 * The three choices about the engine's own posts on one page (2027-01-01): how often they are about the company, the page they lead
 * to, and where a longer text goes. They decide what the public sees, and nobody could see it before switching them on: the page
 * writes one example with what is chosen on it. Pure; `npm run eval:post-choices`. The example: lib/social/example-post.ts.
 */
export const CHOICES_PAGE = "/setup/automation/posts";

export type PostChoices = { about: About; lead: LeadTo; fuller: string[] };

/** What the page holds, as it is sent for a save or an example. The pages are addresses here: they are opened before they count. */
export type ChoicesForm = { every: number; also: string[]; lead: { on: boolean; x: boolean; page: string; topics: Record<string, string> }; fuller: string[] };

const text = (v: unknown, max = 500): string => (typeof v === "string" ? v.slice(0, max) : "");

/** What a browser sent, made safe; anything it left out is off. */
export function readChoices(v: unknown): ChoicesForm {
  const o = (v && typeof v === "object" ? v : {}) as { every?: unknown; also?: unknown; lead?: unknown; fuller?: unknown };
  const about = readAbout(JSON.stringify({ every: o.every, also: o.also }));
  const lead = (o.lead && typeof o.lead === "object" ? o.lead : {}) as Partial<Record<keyof ChoicesForm["lead"], unknown>>;
  const topics = Object.entries(lead.topics && typeof lead.topics === "object" ? lead.topics : {}).slice(0, 200).map(([id, url]) => [id, text(url)] as const);
  return {
    every: about.every, also: about.also,
    lead: { on: lead.on === true, x: lead.x === true, page: text(lead.page), topics: Object.fromEntries(topics) },
    fuller: readFuller((Array.isArray(o.fuller) ? o.fuller : []).filter((s) => typeof s === "string").join(",")),
  };
}

/** What a save says: only what changed, in the order of the page. `lead` is its own line (`leadLine`). */
export function savedLine(was: PostChoices, now: PostChoices, lead: string): string {
  const said = [
    aboutLine(was.about) !== aboutLine(now.about) ? (now.about.every ? `${aboutLine(now.about)} is about you` : "nobody counts how many posts are about you") : was.about.also.join() !== now.about.also.join() ? "the names that count as you are kept" : "",
    JSON.stringify(was.lead) !== JSON.stringify(now.lead) ? (now.lead.on ? `they lead to your website (${lead.charAt(0).toLowerCase()}${lead.slice(1)})` : "they carry no link of their own") : "",
    was.fuller.join() !== now.fuller.join() ? (now.fuller.length ? `${fullerLine(now.fuller)} ${now.fuller.length === 1 ? "gets" : "get"} a longer text` : "every network gets the same text") : "",
  ].filter(Boolean);
  return said.length ? `Saved. From now on ${new Intl.ListFormat("en").format(said)}. Posts already written stay as they are.` : "Nothing was different, so nothing was changed.";
}

/** Under an example: what the post turned out to be. `names` = the ones of ours it names. */
export const turnLine = (every: number, names: string[]): string =>
  names.length
    ? `This one is about you: it names ${new Intl.ListFormat("en").format(names.slice(0, 3))}.${every ? " The one after it would be for your readers, if an idea that isn't about you is waiting." : ""}`
    : "This one is for your readers: it uses none of the names that count as you.";
