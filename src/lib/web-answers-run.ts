import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { parseQuestions, readSuggested } from "@/lib/ask-expert";
import { fillEmpty, type FoundAnswer, type Looked } from "@/lib/find-answers";
import { excerptFor, pagesToRead } from "@/lib/find-source";
import { ownHosts, readPages, searchFor } from "@/lib/find-source-run";
import { asksForSource, keepLook, MAX_ASKS, MAX_PAGES_EACH, readWebLook, searchesFrom, webAnswer, WEB_JUDGE_SYSTEM, WEB_QUERY_SYSTEM } from "@/lib/web-answers";

/** Look on the web for the open questions that ask for something published (lib/web-answers.ts). On a person's press only. */

type WebAsk = { findingId: string; n: number; q: string; about: string };

async function look(workspaceId: string, title: string, asks: WebAsk[]): Promise<{ looked: Looked; found: (FoundAnswer | null)[]; /** Which ones weren't looked up after all: the search or the AI gave no answer. */ failed: boolean[]; /** Which ones only the company can answer, as the AI sees it; empty when it never said. */ inside: boolean[] }> {
  const at = new Date().toISOString();
  let inside: boolean[] = [], failed: boolean[] = [];
  const none = (problem: string, extra: Partial<Looked> = {}) => ({ looked: { at, pages: 0, docs: 0, unread: 0, asked: asks.length, found: 0, ...extra, problem }, found: asks.map(() => null), failed, inside });
  const [{ isGloballyPaused }, { ownKeyStop }, { getSearchProvider }, { llm, resolveUsableModel }, { quoteForPrompt, QUOTED_MATERIAL_RULE, reasonOf, ReachError }] = await Promise.all([
    import("@/lib/governance"), import("@/lib/own-key"), import("@/lib/search"), import("@/lib/llm"), import("@/lib/reach"),
  ]);
  if (await isGloballyPaused(workspaceId)) return none("Everything is paused in this workspace, so nothing was looked up.");
  const noKey = await ownKeyStop(workspaceId);
  if (noKey) return none(noKey);
  // Placeholder results carry made-up addresses.
  if (!(await getSearchProvider(workspaceId)).real) return none("Web search is off here, so nothing was looked up. An admin turns it on under Settings → Keys.");

  const model = await resolveUsableModel("", workspaceId, "article.sources");
  const ask = async (system: string, content: string): Promise<string | null> => {
    const res = await llm.complete({ purpose: "article.sources", model, system, messages: [{ role: "user", content }], workspaceId, temperature: 0, timeoutMs: 90_000 })
      .catch((e) => { console.warn(`[web-answers] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
    return !res || res.provider === "mock" ? null : res.content ?? "";
  };
  const plan = await ask(WEB_QUERY_SYSTEM, `The article: ${quoteForPrompt("its title", title, 300)}\n\nQuestions:\n${asks.map((a, i) => `${i + 1}. ${a.q}\n   (about: ${a.about})`).join("\n")}`);
  const searches = plan === null ? null : searchesFrom(plan, asks.length);
  if (!searches) return none("No AI model answered, so nothing was searched for. Try again in a few minutes.");
  inside = searches.map((x) => !x);
  if (!searches.some(Boolean)) return none(asks.length === 1 ? "That question doesn't ask for something published, so there was nothing to search for. Somebody on your team has to answer it." : "None of these questions asks for something published, so there was nothing to search for. Somebody on your team has to answer them.");

  const hosts = await ownHosts(workspaceId);
  let refused: unknown = null, unjudged = 0;
  failed = asks.map(() => false);
  const each = await Promise.all(asks.map(async (a, i): Promise<{ pages: number; unread: number; found: FoundAnswer | null }> => {
    const query = searches[i];
    if (!query) return { pages: 0, unread: 0, found: null };
    const hits = await searchFor(workspaceId, query).catch((e) => { if (!(e instanceof ReachError && e.code === "NOT_FOUND")) { refused = e; failed[i] = true; } return []; });
    const { pages, unread } = await readPages(workspaceId, pagesToRead([hits], hosts).slice(0, MAX_PAGES_EACH));
    if (!pages.length) return { pages: 0, unread: unread.length, found: null };
    const said = await ask(`${WEB_JUDGE_SYSTEM}${QUOTED_MATERIAL_RULE}`, [
      `The question, in an article about ${quoteForPrompt("its title", title, 300)}\n${quoteForPrompt("the question", a.q, 600)}`,
      ...pages.map((p, n) => `Page ${n + 1}:\n${quoteForPrompt(p.title, excerptFor(p.text, `${a.q} ${query}`), 5000)}`),
    ].join("\n\n"));
    const found = said === null ? "unread" : webAnswer(said, a.q, pages);
    if (found === "unread") { unjudged++; failed[i] = true; }
    return { pages: pages.length, unread: unread.length, found: found === "unread" ? null : found };
  }));
  const found = each.map((e) => e.found);
  const pages = each.reduce((n, e) => n + e.pages, 0), unread = each.reduce((n, e) => n + e.unread, 0), asked = searches.filter(Boolean).length;
  const missed = failed.filter(Boolean).length;
  const extra = { pages, unread, asked, found: found.filter(Boolean).length };
  if (!extra.found && unjudged) return none("The pages were read, but no AI model answered to compare them with the questions. Try again in a few minutes.", extra);
  if (!pages && refused) return none(`The web search didn't answer (${reasonOf(refused)}), so nothing was read. Try again in a few minutes.`, extra);
  return { looked: { at, docs: 0, ...extra, asked: asked - missed, ...(missed ? { missed } : {}), problem: null }, found, failed, inside };
}

/** For the button. Up to MAX_ASKS questions a press, those never looked up first. Null when the article isn't here. */
export async function lookOnWeb(workspaceId: string, postId: string, actorId: string | null): Promise<Looked | null> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: { id: true, title: true } });
  if (!post) return null;
  const findings = await db.blogFinding.findMany({ where: { workspaceId, postId, kind: "knowledge", status: "open" }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, questions: true, suggested: true, looked: true } });
  const asks = findings.flatMap((f) => {
    const qs = parseQuestions(f.questions).slice(0, 3);
    const has = readSuggested(f.suggested, qs.length);
    const last = readWebLook(f.looked);
    return qs.flatMap((q, n) => (has[n] || last?.inside?.includes(n) || !asksForSource(q.q) ? [] : [{ findingId: f.id, n, q: q.q.slice(0, 400), about: f.title.slice(0, 160), again: last?.tried?.includes(n) ?? false }]));
  }).sort((a, b) => Number(a.again) - Number(b.again)).slice(0, MAX_ASKS);
  if (!asks.length) return { at: new Date().toISOString(), pages: 0, docs: 0, unread: 0, asked: 0, found: 0, problem: "No open question here asks for something published." };

  const { looked, found, failed, inside } = await look(workspaceId, post.title, asks);
  let kept = 0;
  const from: string[] = [];
  for (const f of findings) {
    const mine = asks.flatMap((a, i) => (a.findingId === f.id ? [{ n: a.n, found: found[i], inside: inside[i] ?? false, failed: failed[i] ?? false }] : []));
    if (!mine.length) continue;
    // Read again: somebody may have answered while the pages were read, and their answer keeps its place.
    const now = await db.blogFinding.findFirst({ where: { id: f.id, status: "open" }, select: { questions: true, suggested: true, looked: true } });
    if (!now) continue;
    const last = readWebLook(now.looked);
    const add = (had: number[] | undefined, more: typeof mine) => [...new Set([...(had ?? []), ...more.map((m) => m.n)])];
    await db.blogFinding.updateMany({ where: { id: f.id }, data: { looked: keepLook(now.looked, "web", { ...looked, tried: looked.problem ? last?.tried ?? [] : add(last?.tried, mine.filter((m) => !m.failed)), inside: add(last?.inside, mine.filter((m) => m.inside)) }) } });
    const boxes = parseQuestions(now.questions).map((_, n) => mine.find((m) => m.n === n)?.found ?? null);
    const next = fillEmpty(now.suggested, boxes, looked.at);
    if (!next) continue;
    const had = readSuggested(now.suggested, boxes.length);
    const { count } = await db.blogFinding.updateMany({ where: { id: f.id, status: "open", suggested: now.suggested }, data: { suggested: next } });
    if (count) boxes.forEach((b, n) => { if (b && !had[n]) { kept++; from.push(b.url!); } });
  }
  await writeAudit({
    workspaceId, actorId, action: "blog.answers_searched", entityType: "blog_post", entityId: postId,
    meta: { asked: looked.asked, found: kept, pages: looked.pages, from, ...(looked.problem ? { problem: looked.problem.slice(0, 200) } : {}) },
  });
  return { ...looked, found: kept };
}
