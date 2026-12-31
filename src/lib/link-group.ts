/**
 * One link for several articles (2026-12-31): the questions of a few articles for one colleague (lib/ask-expert.ts), or a
 * few finished articles for whoever runs the website (lib/web-handoff.ts). Pure; lib/link-group-data.ts reads and writes.
 * `npm run eval:link-group`.
 *
 * ⚠ Every article keeps a ShareLink of its own, with its own answer, checks and off switch. Links made together share
 *   `groupId`, the id of the first, whose address is the one to send: it opens the others too, after it is answered or
 *   turned off itself.
 */

/** How many articles one link may cover besides the one it is made on. */
export const MORE_MAX = 11;

/** The articles ticked beside this one, each once, in the order they were shown. */
export const tickedMore = (formData: FormData, postId: string): string[] =>
  [...new Set(formData.getAll("more").map(String))].filter((id) => id && id !== postId).slice(0, MORE_MAX);

/** One article of a link, as the person who has the link sees it. `later`: nothing to do on it yet. */
export type Part = { token: string; title: string; state: "todo" | "later" | "done"; here: boolean };

/** The one to open next: the first to do after the one just seen, else the first of all. */
export function nextPart(parts: Part[]): Part | null {
  const at = parts.findIndex((p) => p.here);
  const todo = (p: Part) => p.state === "todo" && !p.here;
  return parts.slice(at + 1).find(todo) ?? parts.find(todo) ?? null;
}

/** What is left in the link besides the article just seen: something to do, something still being finished, or nothing. */
export const leftIn = (parts: Part[]): "todo" | "later" | null =>
  nextPart(parts) ? "todo" : parts.some((p) => p.state === "later" && !p.here) ? "later" : null;

/** "2 of 4 done": how far they are. */
export const howFar = (parts: Part[]): string => `${parts.filter((p) => p.state === "done").length} of ${parts.length} done`;

/** An article still open in a link, for the message and the line under it. */
export type GroupArticle = { postId: string; title: string; replaces: string | null; scheduledAt: Date | null };
/** What an article's own link belongs to: the address to send, and the link's articles still open, this one included. */
export type LinkGroup = { first: string; articles: GroupArticle[] };

/** How a notice names what a link covers. */
export const linkCovers = (n: number): string => (n > 1 ? ` It covers ${n} articles.` : "");
/** The ticked articles that couldn't go along, said after the link was made. */
export const leftOut = (titles: string[], why: string): string =>
  titles.length ? ` Left out, because ${why}: ${titles.map((t) => `“${t.slice(0, 80)}”`).join(", ")}.` : "";

/** What turning a link off did. */
export const offSays = (n: number, left: number): string =>
  !n ? "That link was already closed." : n > 1 ? `Link turned off for ${n === 2 ? "both" : `all ${n}`} articles.` : left ? `This article is out of the link. The link still opens for ${left === 1 ? "the other article" : `the other ${left} articles`} in it.` : "Link turned off. It no longer opens.";
