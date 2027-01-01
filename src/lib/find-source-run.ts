import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import {
  candidatesFrom, excerptFor, foundLine, JUDGE_SYSTEM, MAX_PAGES, pagesToRead, queriesFrom, QUERY_SYSTEM, type Found, type PageRead,
} from "@/lib/find-source";

/** Search the web for one claim, read the pages, and keep what each says about it on the claim (lib/find-source.ts). */

const PAGE_MS = 25_000;
const within = <T,>(p: Promise<T>, ms: number): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("it took too long")), ms); })]).finally(() => clearTimeout(t));
};

/** A page's own date as a day, when it is one. */
const dayOf = (raw: string | null | undefined): string | null => {
  const d = raw ? new Date(raw) : null;
  return d && Number.isFinite(d.getTime()) && d.getTime() < Date.now() + 86_400_000 && d.getUTCFullYear() > 1990 ? d.toISOString().slice(0, 10) : null;
};

/** One search. A paid provider that refuses falls back to the free one; when nothing answers, the reason is thrown. */
export async function searchFor(workspaceId: string, query: string): Promise<Array<{ url: string; title: string }>> {
  const [{ getSearchProvider }, { webSearch }] = await Promise.all([import("@/lib/search"), import("@/lib/reach/web")]);
  const { provider, vendor } = await getSearchProvider(workspaceId);
  if (vendor === "tavily" || vendor === "serper") {
    try {
      const hits = await provider.search(query, 6);
      if (hits.length) return hits;
    } catch (e) {
      console.warn(`[find-source] ${vendor}: ${e instanceof Error ? e.message : e}`);
    }
  }
  // Asked directly, not through the provider: that one turns a refusal into "no results".
  const { items } = await webSearch(workspaceId, query, { limit: 6 });
  return items.filter((i) => i.url).map((i) => ({ url: i.url!, title: i.title ?? i.url! }));
}

/** The pages' words, as far as they could be read, and the sites that couldn't be. */
export async function readPages(workspaceId: string, picked: Array<{ url: string; title: string }>): Promise<{ pages: PageRead[]; unread: string[] }> {
  const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
  const reads = await Promise.allSettled(picked.map((p) => within(webRead(workspaceId, p.url, { maxChars: 60_000 }), PAGE_MS)));
  const pages: PageRead[] = [];
  const unread: string[] = [];
  reads.forEach((r, i) => {
    const host = new URL(picked[i].url).hostname.replace(/^www\./, "");
    const text = r.status === "fulfilled" ? tidyPost(r.value.item.text) : "";
    if (text.length >= 200) pages.push({ url: picked[i].url, title: (r.status === "fulfilled" && r.value.item.title) || picked[i].title, text, published: dayOf(r.status === "fulfilled" ? r.value.item.publishedAt : null) });
    else if (!unread.includes(host)) unread.push(host);
  });
  return { pages, unread };
}

/** The company's own addresses, which can't back what it says: all of them, also where no website is connected. */
export const ownHosts = async (workspaceId: string): Promise<string[]> =>
  (await (await import("@/lib/find-answers-run")).ownSites(workspaceId).catch((): string[] => [])).map((u) => new URL(u).hostname.toLowerCase().replace(/^www\./, ""));

async function look(workspaceId: string, claim: string): Promise<Found> {
  const at = new Date().toISOString();
  const none = (problem: string): Found => ({ at, read: 0, unread: [], candidates: [], problem });
  const [{ getSearchProvider }, { llm, resolveUsableModel }, { quoteForPrompt, QUOTED_MATERIAL_RULE, reasonOf, ReachError }] = await Promise.all([
    import("@/lib/search"), import("@/lib/llm"), import("@/lib/reach"),
  ]);
  // Placeholder results carry made-up addresses: never searched with, as in auto-review.
  if (!(await getSearchProvider(workspaceId)).real) return none("Web search is off here, so no source was looked for. An admin turns it on under Settings → Keys.");

  const model = await resolveUsableModel("", workspaceId, "article.sources");
  const ask = async (system: string, content: string) => {
    const res = await llm.complete({ purpose: "article.sources", model, system, messages: [{ role: "user", content }], workspaceId, temperature: 0, timeoutMs: 90_000 });
    return res.provider === "mock" ? null : res.content ?? "";
  };
  const searches = queriesFrom(await ask(QUERY_SYSTEM, quoteForPrompt("the claim", claim, 600)).catch(() => null), claim);

  const results = await Promise.allSettled(searches.map((q) => searchFor(workspaceId, q)));
  const lists = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  if (!lists.some((l) => l.length)) {
    const refused = results.find((r): r is PromiseRejectedResult => r.status === "rejected" && !(r.reason instanceof ReachError && r.reason.code === "NOT_FOUND"));
    return none(refused ? `The web search didn't answer (${reasonOf(refused.reason)}), so no source was looked for. Try again in a few minutes.` : "The web search found no page about this claim.");
  }
  const picked = pagesToRead(lists, await ownHosts(workspaceId));
  if (!picked.length) return none("The web search found only forum, social and your own pages, and none of those can back a claim.");

  const { pages, unread } = await readPages(workspaceId, picked);
  if (!pages.length) return { at, read: 0, unread, candidates: [], problem: null };

  const answer = await ask(
    `${JUDGE_SYSTEM}${QUOTED_MATERIAL_RULE}`,
    [`Claim:\n${quoteForPrompt("the claim", claim, 600)}`, ...pages.map((p, i) => `Page ${i + 1}:\n${quoteForPrompt(p.title, excerptFor(p.text, claim), 5000)}`)].join("\n\n"),
  ).catch(() => null);
  const candidates = answer === null ? null : candidatesFrom(answer, claim, pages);
  if (!candidates) return { ...none(`Read ${pages.length} of up to ${MAX_PAGES} pages, but no AI model answered to compare them with the claim. Try again in a few minutes.`), read: pages.length, unread };
  return { at, read: pages.length, unread, candidates, problem: null };
}

/** For the button and Elsie: look, keep the result on the claim, and give it back. Null when the claim isn't here. */
export async function findSourceForClaim(workspaceId: string, citationId: string, actorId: string | null): Promise<(Found & { postId: string; line: string }) | null> {
  const cit = await db.blogCitation.findFirst({ where: { id: citationId, post: { workspaceId } }, select: { id: true, postId: true, claim: true } });
  if (!cit) return null;
  const { isGloballyPaused } = await import("@/lib/governance");
  let found: Found;
  if (await isGloballyPaused(workspaceId)) {
    found = { at: new Date().toISOString(), read: 0, unread: [], candidates: [], problem: "Everything is paused in this workspace, so no source was looked for." };
  } else {
    found = await look(workspaceId, cit.claim).catch((e): Found => {
      console.warn(`[find-source] ${cit.id}: ${e instanceof Error ? e.message : e}`);
      return { at: new Date().toISOString(), read: 0, unread: [], candidates: [], problem: "Something went wrong while looking, so no source was found. Try again." };
    });
  }
  await db.blogCitation.updateMany({ where: { id: cit.id }, data: { found: JSON.stringify(found) } });
  await writeAudit({
    workspaceId, actorId, action: "blog.source_searched", entityType: "blog_post", entityId: cit.postId,
    meta: { citationId: cit.id, read: found.read, offered: found.candidates.map((c) => ({ url: c.url, verdict: c.verdict })), ...(found.problem ? { problem: found.problem.slice(0, 200) } : {}) },
  });
  return { ...found, postId: cit.postId, line: foundLine(found) };
}
