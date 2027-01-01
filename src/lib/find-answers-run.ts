import { NOTES_LABEL } from "@/lib/article-notes-text";
import { notesOf } from "@/lib/article-notes";
import { usable, whoSaid } from "@/lib/customer-stories";
import { storiesInUse } from "@/lib/customer-stories-run";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/governance";
import { parseQuestions, readSuggested } from "@/lib/ask-expert";
import { ANSWER_SYSTEM, answersFrom, BEST_PAGES, expertSources, fillEmpty, listsPosts, lookedLine, MAX_DOCS, pageLabel, pagesFor, sitemapKind, wordsShared, type Ask, type FoundAnswer, type Looked, type PageRow, type Source } from "@/lib/find-answers";
import { keepLook } from "@/lib/web-answers";
import { excerptFor, plain } from "@/lib/find-source";
import { FRAME_WEBSITE_KEY, websiteLabel } from "@/lib/social/frame";
import { normalizeUrl } from "@/lib/link-inventory";
import type { CrawlDeps } from "@/lib/site-audit/crawl";

/** Read the company's own site, documents and experts for an article's open questions (lib/find-answers.ts). */

// Jina alone may take 35 s; after it come Exa and our own fetch.
export const PAGE_MS = 50_000;
// What was read of a slow sitemap by then is used.
const SITEMAP_MS = 20_000;
export const within = <T,>(p: Promise<T>, ms: number): Promise<T> => {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("it took too long")), ms); })]).finally(() => clearTimeout(t));
};

/** A page of links or a profile, which a picture's footer may well show, isn't the company's website while another address is known. */
const PROFILE = /(^|\.)(linktr\.ee|linkin\.bio|lnk\.bio|bio\.link|beacons\.ai|campsite\.bio|instagram\.com|facebook\.com|linkedin\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com)$/i;

/** Every address that is the company's own: the one typed on Brand ("Your website"; `typed` when it isn't saved yet), the one it publishes to, and its Search Console property. */
export async function ownSites(workspaceId: string, typed?: string): Promise<string[]> {
  const { getSetting } = await import("@/lib/settings");
  const [wp, saved, gsc] = await Promise.all([
    db.wordPressConnection.findUnique({ where: { workspaceId }, select: { baseUrl: true } }),
    typed ?? getSetting(FRAME_WEBSITE_KEY, workspaceId).catch(() => ""),
    getSetting("gsc:site_url", workspaceId).catch(() => ""),
  ]);
  const label = websiteLabel(saved), g = gsc.trim();
  const all = [label ? `https://${label}/` : "", wp?.baseUrl ?? "", g.startsWith("sc-domain:") ? `https://${g.slice("sc-domain:".length)}/` : g]
    .flatMap((raw) => { try { return [new URL(raw)]; } catch { return []; } });
  return [...all.filter((u) => !PROFILE.test(u.hostname)), ...all.filter((u) => PROFILE.test(u.hostname))].map(String);
}

/** The one to read: what an admin typed comes first. Never the last site audited, which can be anyone's. */
export const ownSite = async (workspaceId: string, typed?: string): Promise<string | null> => (await ownSites(workspaceId, typed))[0] ?? null;

/** Where that address really ends up: acme.com may send everybody to acme.org, and every page in its sitemap then stands there. */
export async function settledSite(home: string, deps?: CrawlDeps): Promise<string> {
  const { fetchFollow, liveDeps, siteOf } = await import("@/lib/site-audit/crawl");
  const r = await fetchFollow(deps ?? liveDeps(), home, { body: "none", timeoutMs: 5_000 }).catch(() => null);
  return r && r.status > 0 && !r.loop && siteOf(r.finalUrl) && siteOf(r.finalUrl) !== siteOf(home) ? `${new URL(r.finalUrl).origin}/` : home;
}

/** What the company itself published from here: never read as what its site says. An address that is only a query (https://site/?p=12) would stand for the home page. */
export const ownArticles = (published: { publishedUrl: string | null }[]): Set<string> =>
  new Set(published.flatMap((p) => (!p.publishedUrl || /^https?:\/\/[^/]+\/?(\?|$)/i.test(p.publishedUrl) ? [] : normalizeUrl(p.publishedUrl) ?? [])));

/** The addresses that site is known to have: recorded or read from WordPress, the last audit's, else its sitemap's. */
export async function knownPages(workspaceId: string, home: string, sitemapMs = SITEMAP_MS): Promise<PageRow[]> {
  const { crawlable, siteOf } = await import("@/lib/site-audit/crawl");
  const site = siteOf(home);
  const [recorded, audits] = await Promise.all([
    db.sitePage.findMany({ where: { workspaceId }, select: { url: true, title: true, topic: true }, take: 2000 }),
    db.siteAudit.findMany({ where: { workspaceId, pages: { some: {} } }, orderBy: { createdAt: "desc" }, take: 5, select: { id: true, siteUrl: true } }),
  ]);
  const audit = audits.find((a) => siteOf(a.siteUrl) === site);
  const audited = audit ? await db.siteAuditPage.findMany({ where: { auditId: audit.id, indexable: true }, select: { url: true, title: true }, take: 500 }) : [];
  const rows: PageRow[] = [{ url: home, title: null }, ...recorded, ...audited].filter((r) => crawlable(r.url, site));
  // ⚠ Recorded pages are mostly posts (WordPress's list, or our own articles), so the sitemap is read too: it has the rest, and it alone says which are posts.
  return [...rows, ...(await sitemapPages(home, undefined, sitemapMs, 1000, true)).map((r) => ({ ...r, title: null }))];
}

/** The addresses in a site's sitemap. What was read of a slow one within `ms` is used; `each` cuts every file of it, and `pagesFirst` reads the files that list pages before the posts'. */
export async function sitemapPages(home: string, deps?: CrawlDeps, ms = SITEMAP_MS, each = 50_000, pagesFirst = false): Promise<{ url: string; kind?: PageRow["kind"] }[]> {
  const { crawlable, fetchFollow, liveDeps, siteOf } = await import("@/lib/site-audit/crawl");
  const site = siteOf(home);
  const rows: { url: string; kind?: PageRow["kind"] }[] = [];
  const until = Date.now() + ms;
  const { parseSitemap } = await import("@/lib/site-audit/parse");
  const origin = new URL(home).origin;
  let listed = 0;
  const turn = (x: string) => ({ page: 0, other: 1, post: 2 })[sitemapKind(x) ?? "other"];
  for (const path of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]) {
    const queue = [`${origin}${path}`];
    for (let read = 0; queue.length && read < 6 && Date.now() < until; read++) {
      const from = queue.shift()!, kind = sitemapKind(from);
      const r = await fetchFollow(deps ?? liveDeps(), from, { body: "text", maxBytes: 5_000_000, timeoutMs: 8_000 });
      const map = r.status === 200 && r.body ? parseSitemap(r.body) : { urls: [], sitemaps: [] };
      queue.push(...map.sitemaps.filter((s) => siteOf(s) === site));
      // ⚠ Six files at most are read: a site with many posts lists those first, and its pages were never reached.
      if (pagesFirst) queue.sort((a, b) => turn(a) - turn(b));
      listed += map.urls.length;
      rows.push(...map.urls.filter((u) => crawlable(u, site)).slice(0, each).map((url) => ({ url, kind })));
    }
    if (listed || Date.now() >= until) break;
  }
  return rows;
}

/** What the company already wrote down here: Brand's documents and products, and its experts' earlier answers. */
export async function writtenDown(workspaceId: string, questions: string): Promise<Source[]> {
  const [docs, facts, org, experts, { parseAnswers }, stories] = await Promise.all([
    db.brandDocument.findMany({ where: { workspaceId, includeInContext: true, text: { not: null } }, orderBy: { updatedAt: "desc" }, select: { name: true, text: true }, take: 20 }),
    db.brandFact.findMany({ where: { workspaceId }, orderBy: { position: "asc" }, select: { title: true, detail: true, subject: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true } }),
    db.smeProfile.findMany({ where: { workspaceId, kind: "expert", status: "active" }, select: { name: true, answers: true }, take: 20 }),
    import("@/lib/sme"),
    storiesInUse(workspaceId),
  ]);
  const brand = [org?.description ?? "", ...facts.map((f) => `${f.subject ? `${f.subject}: ` : ""}${f.title}${f.detail ? `. ${f.detail}` : ""}`)].filter((t) => t.trim()).join("\n");
  // The closest documents, and the people whose answers fit; what Brand says of the products always.
  const closest = (list: Source[]) => list.filter((s) => s.text.trim().length > 20).map((s) => ({ s, fit: wordsShared(questions, s.text) })).sort((a, b) => b.fit - a.fit).slice(0, MAX_DOCS).map((x) => x.s);
  return [
    ...(brand ? [{ label: "your Brand page", url: null, text: brand }] : []),
    ...closest(docs.map((d) => ({ label: `your document “${d.name}”`, url: null, text: d.text! }))),
    ...closest(expertSources(experts.map((e) => ({ name: e.name, answers: Object.values(parseAnswers(e.answers)) })))),
    // Under the name they allowed, or none.
    ...closest(stories.map((s) => ({ label: `what ${whoSaid(s)} told you`, url: null, text: usable(s).map((x) => x.a).join("\n") }))),
  ];
}

async function look(workspaceId: string, asks: Ask[], notes: string): Promise<{ looked: Looked; found: (FoundAnswer | null)[] }> {
  const at = new Date().toISOString();
  const none = (problem: string, extra: Partial<Looked> = {}) => ({ looked: { at, pages: 0, docs: 0, unread: 0, asked: asks.length, found: 0, ...extra, problem }, found: asks.map(() => null) });
  const [{ isGloballyPaused }, { ownKeyStop }] = await Promise.all([import("@/lib/governance"), import("@/lib/own-key")]);
  if (await isGloballyPaused(workspaceId)) return none("Everything is paused in this workspace, so nothing was looked up.");
  const noKey = await ownKeyStop(workspaceId);
  if (noKey) return none(noKey);

  const questions = asks.map((a) => a.q);
  const all = questions.join("\n");
  const [home, docs] = await Promise.all([ownSite(workspaceId), writtenDown(workspaceId, all)]);
  // What a person gave this very article comes first.
  if (notes) docs.unshift({ label: NOTES_LABEL, url: null, text: notes, room: 20_000 });
  const sources: Source[] = [...docs];
  let pages = 0;
  /** What our own published articles say: a listing that carries a piece of one proves nothing. */
  let ours = "";
  let unread = 0;
  if (home) {
    const published = await db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { publishedUrl: true, body: true } });
    ours = plain(published.map((p) => (p.body ?? "").replace(/<[^>]+>/g, " ")).join("\n"));
    const picked = pagesFor(questions, await knownPages(workspaceId, await settledSite(home)), ownArticles(published));
    const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
    const read: Source[] = [];
    const reads = await Promise.allSettled(picked.map((p) => within(webRead(workspaceId, p.url, { maxChars: 60_000 }), PAGE_MS)));
    reads.forEach((r, i) => {
      const text = r.status === "fulfilled" ? tidyPost(r.value.item.text) : "";
      if (text.length < 100) { unread++; return; }
      pages++;
      read.push({ label: pageLabel(picked[i].url), url: picked[i].url, text });
    });
    // What a page says decides whether the model sees it, not what its address suggested.
    sources.push(...read.map((s) => ({ s, fit: wordsShared(all, s.text) })).sort((a, b) => b.fit - a.fit).slice(0, BEST_PAGES).map((x) => x.s));
  }
  if (!sources.length) {
    return none(home
      ? "None of your website's pages could be read, and there is nothing of yours under Brand. Try again later, or add a document there."
      : "Publisher doesn't know your website and has no document of yours. Type its address on Brand (Company, Your website), or add a document there.", { unread });
  }

  const [{ llm, resolveUsableModel }, { quoteForPrompt, QUOTED_MATERIAL_RULE }] = await Promise.all([import("@/lib/llm"), import("@/lib/reach")]);
  const room = Math.max(3000, Math.min(6000, Math.floor(72_000 / sources.length)));
  const res = await llm.complete({
    purpose: "article.answers", model: await resolveUsableModel("", workspaceId, "article.answers"), workspaceId, temperature: 0, timeoutMs: 90_000,
    system: `${ANSWER_SYSTEM}${QUOTED_MATERIAL_RULE}`,
    maxTokens: 6000,
    messages: [{ role: "user", content: [
      `Questions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`,
      ...sources.map((s, i) => `Source ${i + 1}:\n${quoteForPrompt(s.label, excerptFor(s.text, all, s.room ?? room), (s.room ?? room) + 500)}`),
    ].join("\n\n") }],
  }).catch((e) => { console.warn(`[find-answers] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
  const found = (res && res.provider !== "mock" ? answersFrom(res.content ?? "", asks.length, sources) : null)
    ?.map((f) => (f?.url && listsPosts(f.url) && ours.includes(plain(f.a)) ? null : f)) ?? null;
  if (!found) return none("Your pages and documents were read, but no AI model answered to compare them with the questions. Try again in a few minutes.", { pages, docs: docs.length, unread });
  return { looked: { at, pages, docs: docs.length, unread, asked: asks.length, found: found.filter(Boolean).length, problem: null }, found };
}

export type LookResult = { line: string; ok: boolean; found: { q: string; a: string; by: string }[] };

/** For the button and Elsie: look for every open question nobody has answered, and put what is found in its box. Null when the article isn't here. */
export async function lookForAnswers(workspaceId: string, postId: string, actorId: string | null): Promise<LookResult | null> {
  const post = await db.blogPost.findFirst({ where: { id: postId, workspaceId }, select: { id: true } });
  if (!post) return null;
  const findings = await db.blogFinding.findMany({ where: { workspaceId, postId, kind: "knowledge", status: "open" }, orderBy: { createdAt: "asc" }, select: { id: true, questions: true, suggested: true, looked: true } });
  const asks: Ask[] = findings.flatMap((f) => {
    const qs = parseQuestions(f.questions).slice(0, 3);
    const has = readSuggested(f.suggested, qs.length);
    return qs.flatMap((q, n) => (has[n] ? [] : [{ findingId: f.id, n, q: q.q.slice(0, 400) }]));
  }).slice(0, 24);
  if (!findings.length) return { ok: false, found: [], line: "This article has no open question." };
  if (!asks.length) return { ok: false, found: [], line: "Every open question already has an answer waiting to be read." };

  const { looked, found } = await look(workspaceId, asks, await notesOf(workspaceId, postId));
  const kept = new Set<number>();
  for (const id of new Set(asks.map((a) => a.findingId))) {
    // Read again: a colleague may have answered in the meantime, and their answer keeps its place.
    const f = await db.blogFinding.findFirst({ where: { id, workspaceId, status: "open" }, select: { questions: true, suggested: true } });
    if (!f) continue;
    const at = parseQuestions(f.questions).map((_, n) => { const i = asks.findIndex((a) => a.findingId === id && a.n === n); return i < 0 ? null : found[i]; });
    const next = fillEmpty(f.suggested, at, looked.at);
    if (!next) continue;
    const had = readSuggested(f.suggested, at.length);
    const { count } = await db.blogFinding.updateMany({ where: { id, status: "open", suggested: f.suggested }, data: { suggested: next } });
    if (count) asks.forEach((a, i) => { if (a.findingId === id && found[i] && !had[a.n]) kept.add(i); });
  }
  const result: Looked = { ...looked, found: kept.size };
  for (const f of findings) await db.blogFinding.updateMany({ where: { id: f.id }, data: { looked: keepLook(f.looked, "own", result) } });
  await writeAudit({
    workspaceId, actorId, action: "blog.answers_looked_up", entityType: "blog_post", entityId: postId,
    meta: { asked: asks.length, found: kept.size, pages: looked.pages, documents: looked.docs, from: [...new Set([...kept].map((i) => found[i]!.by))], ...(looked.problem ? { problem: looked.problem.slice(0, 200) } : {}) },
  });
  return { ok: !looked.problem, line: lookedLine(result), found: asks.flatMap((a, i) => (kept.has(i) ? [{ q: a.q, a: found[i]!.a, by: found[i]!.by }] : [])) };
}
