import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { parseQuestions, readSuggested } from "@/lib/ask-expert";
import { ANSWER_SYSTEM, answersFrom, fillEmpty, lookedLine, MAX_DOCS, pageLabel, pagesFor, wordsShared, type Ask, type FoundAnswer, type Looked, type PageRow, type Source } from "@/lib/find-answers";
import { excerptFor } from "@/lib/find-source";
import { normalizeUrl } from "@/lib/link-inventory";

/** Read the company's own site, documents and experts for an article's open questions (lib/find-answers.ts). */

const PAGE_MS = 25_000;
// A slow sitemap leaves the home page and what was written down here.
const SITEMAP_MS = 40_000;
const within = <T,>(p: Promise<T>, ms: number): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("it took too long")), ms); })]).finally(() => clearTimeout(t));
};

/** The company's own website: the one it publishes to, else its Search Console property. Never the last site audited, which can be anyone's. */
async function ownSite(workspaceId: string): Promise<string | null> {
  const wp = await db.wordPressConnection.findUnique({ where: { workspaceId }, select: { baseUrl: true } });
  const { getSetting } = await import("@/lib/settings");
  const gsc = wp?.baseUrl ? "" : (await getSetting("gsc:site_url", workspaceId).catch(() => "")).trim();
  const raw = wp?.baseUrl || (gsc.startsWith("sc-domain:") ? `https://${gsc.slice("sc-domain:".length)}/` : gsc);
  try { return new URL(raw).toString(); } catch { return null; }
}

/** The addresses that site is known to have: recorded or read from WordPress, the last audit's, else its sitemap's. */
async function knownPages(workspaceId: string, home: string): Promise<PageRow[]> {
  const { crawlable, fetchFollow, liveDeps, siteOf } = await import("@/lib/site-audit/crawl");
  const site = siteOf(home);
  const [recorded, audits] = await Promise.all([
    db.sitePage.findMany({ where: { workspaceId }, select: { url: true, title: true, topic: true }, take: 2000 }),
    db.siteAudit.findMany({ where: { workspaceId, pages: { some: {} } }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, siteUrl: true } }),
  ]);
  const audit = audits.find((a) => siteOf(a.siteUrl) === site);
  const audited = audit ? await db.siteAuditPage.findMany({ where: { auditId: audit.id, indexable: true }, select: { url: true, title: true }, take: 500 }) : [];
  const rows: PageRow[] = [{ url: home, title: null }, ...recorded, ...audited].filter((r) => crawlable(r.url, site));
  if (rows.length > 3) return rows;
  const { parseSitemap } = await import("@/lib/site-audit/parse");
  const origin = new URL(home).origin;
  for (const path of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]) {
    const queue = [`${origin}${path}`];
    for (let read = 0; queue.length && read < 6; read++) {
      const r = await fetchFollow(liveDeps(), queue.shift()!, { body: "text", maxBytes: 5_000_000, timeoutMs: 10_000 });
      const map = r.status === 200 && r.body ? parseSitemap(r.body) : { urls: [], sitemaps: [] };
      queue.push(...map.sitemaps.filter((s) => siteOf(s) === site));
      rows.push(...map.urls.filter((u) => crawlable(u, site)).slice(0, 1000).map((url) => ({ url, title: null })));
    }
    if (rows.length > 3) break;
  }
  return rows;
}

/** What the company already wrote down here: Brand's documents and products, and its experts' earlier answers. */
async function writtenDown(workspaceId: string, questions: string): Promise<Source[]> {
  const [docs, facts, org, experts, { parseAnswers }] = await Promise.all([
    db.brandDocument.findMany({ where: { workspaceId, includeInContext: true, text: { not: null } }, orderBy: { updatedAt: "desc" }, select: { name: true, text: true }, take: 20 }),
    db.brandFact.findMany({ where: { workspaceId }, orderBy: { position: "asc" }, select: { title: true, detail: true, subject: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    db.smeProfile.findMany({ where: { workspaceId, kind: "expert", status: "active" }, select: { name: true, answers: true }, take: 10 }),
    import("@/lib/sme"),
  ]);
  const brand = [org?.description ?? "", ...facts.map((f) => `${f.subject ? `${f.subject}: ` : ""}${f.title}${f.detail ? `. ${f.detail}` : ""}`)].filter((t) => t.trim()).join("\n");
  return [
    ...docs.map((d) => ({ label: `your document “${d.name}”`, url: null, text: d.text! })),
    ...(brand ? [{ label: "your Brand page", url: null, text: brand }] : []),
    ...experts.map((e) => ({ label: `what ${e.name} answered before`, url: null, text: Object.values(parseAnswers(e.answers)).join("\n\n") })),
  ].filter((s) => s.text.trim().length > 20).map((s) => ({ s, score: wordsShared(questions, s.text) })).sort((a, b) => b.score - a.score).slice(0, MAX_DOCS).map((x) => x.s);
}

async function look(workspaceId: string, asks: Ask[]): Promise<{ looked: Looked; found: (FoundAnswer | null)[] }> {
  const at = new Date().toISOString();
  const none = (problem: string, extra: Partial<Looked> = {}) => ({ looked: { at, pages: 0, docs: 0, unread: 0, asked: asks.length, found: 0, ...extra, problem }, found: asks.map(() => null) });
  const [{ isGloballyPaused }, { ownKeyStop }] = await Promise.all([import("@/lib/governance"), import("@/lib/own-key")]);
  if (await isGloballyPaused(workspaceId)) return none("Everything is paused in this workspace, so nothing was looked up.");
  const noKey = await ownKeyStop(workspaceId);
  if (noKey) return none(noKey);

  const questions = asks.map((a) => a.q);
  const all = questions.join("\n");
  const [home, docs] = await Promise.all([ownSite(workspaceId), writtenDown(workspaceId, all)]);
  const sources: Source[] = [...docs];
  let pages = 0;
  let unread = 0;
  if (home) {
    const published = await db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { publishedUrl: true } });
    const own = new Set(published.flatMap((p) => normalizeUrl(p.publishedUrl!) ?? []));
    const picked = pagesFor(questions, await within(knownPages(workspaceId, home), SITEMAP_MS).catch(() => [{ url: home, title: null }]), own);
    const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
    const reads = await Promise.allSettled(picked.map((p) => within(webRead(workspaceId, p.url, { maxChars: 60_000 }), PAGE_MS)));
    reads.forEach((r, i) => {
      const text = r.status === "fulfilled" ? tidyPost(r.value.item.text) : "";
      if (text.length < 100) { unread++; return; }
      pages++;
      sources.push({ label: pageLabel(picked[i].url), url: picked[i].url, text });
    });
  }
  if (!sources.length) {
    return none(home
      ? "None of your website's pages could be read, and there is no document under Brand. Try again later, or add a document there."
      : "Publisher doesn't know your website and has no document of yours. Connect the website under Settings → Connections, or add a document under Brand.", { unread });
  }

  const [{ llm, resolveUsableModel }, { quoteForPrompt, QUOTED_MATERIAL_RULE }] = await Promise.all([import("@/lib/llm"), import("@/lib/reach")]);
  const res = await llm.complete({
    purpose: "article.answers", model: await resolveUsableModel("", workspaceId, "article.answers"), workspaceId, temperature: 0, timeoutMs: 90_000,
    system: `${ANSWER_SYSTEM}${QUOTED_MATERIAL_RULE}`,
    messages: [{ role: "user", content: [
      `Questions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`,
      ...sources.map((s, i) => `Source ${i + 1}:\n${quoteForPrompt(s.label, excerptFor(s.text, all, 6000), 6500)}`),
    ].join("\n\n") }],
  }).catch((e) => { console.warn(`[find-answers] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
  const found = res && res.provider !== "mock" ? answersFrom(res.content ?? "", asks.length, sources) : null;
  if (!found) return none("Your pages and documents were read, but no AI model answered to compare them with the questions. Try again in a few minutes.", { pages, docs: docs.length, unread });
  return { looked: { at, pages, docs: docs.length, unread, asked: asks.length, found: found.filter(Boolean).length, problem: null }, found };
}

export type LookResult = { line: string; ok: boolean; found: { q: string; a: string; by: string }[] };

/** For the button and Elsie: look for every open question nobody has answered, and put what is found in its box. Null when the article isn't here. */
export async function lookForAnswers(workspaceId: string, postId: string, actorId: string | null): Promise<LookResult | null> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: { id: true } });
  if (!post) return null;
  const findings = await db.blogFinding.findMany({ where: { workspaceId, postId, kind: "knowledge", status: "open" }, orderBy: { createdAt: "asc" }, select: { id: true, questions: true, suggested: true } });
  const asks: Ask[] = findings.flatMap((f) => {
    const qs = parseQuestions(f.questions).slice(0, 3);
    const has = readSuggested(f.suggested, qs.length);
    return qs.flatMap((q, n) => (has[n] ? [] : [{ findingId: f.id, n, q: q.q.slice(0, 400) }]));
  }).slice(0, 24);
  if (!asks.length) return { ok: false, found: [], line: "Every open question already has an answer waiting to be read." };

  const { looked, found } = await look(workspaceId, asks);
  let kept = 0;
  for (const id of new Set(asks.map((a) => a.findingId))) {
    // Read again: a colleague may have answered in the meantime, and their answer keeps its place.
    const f = await db.blogFinding.findFirst({ where: { id, workspaceId, status: "open" }, select: { questions: true, suggested: true } });
    if (!f) continue;
    const at = parseQuestions(f.questions).map((_, n) => { const i = asks.findIndex((a) => a.findingId === id && a.n === n); return i < 0 ? null : found[i]; });
    const next = fillEmpty(f.suggested, at, looked.at);
    if (!next) continue;
    const before = readSuggested(f.suggested, at.length).filter(Boolean).length;
    const { count } = await db.blogFinding.updateMany({ where: { id, status: "open", suggested: f.suggested }, data: { suggested: next } });
    if (count) kept += readSuggested(next, at.length).filter(Boolean).length - before;
  }
  const result: Looked = { ...looked, found: kept };
  await db.blogFinding.updateMany({ where: { id: { in: findings.map((f) => f.id) } }, data: { looked: JSON.stringify(result) } });
  await writeAudit({
    workspaceId, actorId, action: "blog.answers_looked_up", entityType: "blog_post", entityId: postId,
    meta: { asked: asks.length, found: kept, pages: looked.pages, documents: looked.docs, from: [...new Set(found.flatMap((f) => (f ? [f.by] : [])))], ...(looked.problem ? { problem: looked.problem.slice(0, 200) } : {}) },
  });
  return { ok: !looked.problem, line: lookedLine(result), found: asks.flatMap((a, i) => (found[i] ? [{ q: a.q, a: found[i]!.a, by: found[i]!.by }] : [])) };
}
