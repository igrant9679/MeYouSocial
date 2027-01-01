import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { writeAudit } from "@/lib/governance";
import { knownPages, ownArticles, ownSite, PAGE_MS, settledSite, within } from "@/lib/find-answers-run";
import { draftingBlockers, isHeld, weeklyPace } from "@/lib/idea-blockers";
import { duplicatesAmong, openWorkIndex } from "@/lib/idea-duplicates";
import { ideaLines } from "@/lib/idea-turns-run";
import { turnText } from "@/lib/idea-turns";
import { keyTokens } from "@/lib/blog-idea-scoring";
import { normalizeUrl } from "@/lib/link-inventory";
import { cleanTitle } from "@/lib/list-marker";
import { ideaDateRule } from "@/lib/prompt-date";
import { pageAddress, pageName, suggestLeads, type LeadPage } from "@/lib/social/lead-to";
import { getPostingTimeZone } from "@/lib/social/slots";
import { FROM_SITE, HOOK_MAX, offeredLine, offersFrom, PAGE_CHARS, pagesAsk, pagesToPick, PASSAGE_MAX, PICK_MAX, SITE_POSTS_SYSTEM, startsTicked, whyFrom, type Offer, type SitePage } from "@/lib/site-posts";
import { formatDay } from "@/lib/zoned-dates";

/** Read the website's pages, ask for posts, keep what a person approved (lib/site-posts.ts says how). */

const topicsOf = (workspaceId: string) =>
  db.topic.findMany({ where: { workspaceId, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true, description: true, keywords: true } });

export type PageForPost = { gone: boolean; page: LeadPage; /** What it says now; null when it couldn't be read, and the idea's own sentence is all there is. */ text: string | null };

/** For the post writer: the page an idea came from, as it is now. */
export async function pageForPost(workspaceId: string, url: string): Promise<PageForPost> {
  const [{ fetchFollow, liveDeps }, { parsePage }, { webRead }, { tidyPost }] = await Promise.all([import("@/lib/site-audit/crawl"), import("@/lib/site-audit/parse"), import("@/lib/reach/web"), import("@/lib/reach")]);
  const r = await fetchFollow(liveDeps(), url, { body: "html", timeoutMs: 10_000, maxBytes: 600_000 }).catch(() => null);
  const page: LeadPage = { url, title: r && r.status >= 200 && r.status < 300 && r.body ? pageName(parsePage(r.body, r.finalUrl).title) : null };
  if (r && [404, 410].includes(r.status)) return { gone: true, page, text: null };
  const read = await within(webRead(workspaceId, url, { maxChars: 30_000 }), PAGE_MS).catch(() => null);
  const text = read ? tidyPost(read.item.text).slice(0, PAGE_CHARS) : "";
  return { gone: false, page: { ...page, title: page.title ?? pageName(read?.item.title) }, text: text.length >= 100 ? text : null };
}

export type SitePages = { site: string | null; pages: SitePage[]; ticked: string[] };

/** The website's own pages to pick from. It only reads. */
export async function sitePages(workspaceId: string): Promise<SitePages> {
  const known = await ownSite(workspaceId);
  if (!known) return { site: null, pages: [], ticked: [] };
  const home = await settledSite(known);
  const [rows, topics, published, ideas] = await Promise.all([
    within(knownPages(workspaceId, home), 40_000).catch(() => [{ url: home, title: null }]),
    topicsOf(workspaceId),
    db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { publishedUrl: true } }),
    db.socialIdea.findMany({ where: { workspaceId, source: FROM_SITE, status: { not: "rejected" }, sourceUrl: { not: null } }, select: { sourceUrl: true } }),
  ]);
  const own = ownArticles(published);
  const made = new Map<string, number>();
  for (const i of ideas) { const k = normalizeUrl(i.sourceUrl!); if (k) made.set(k, (made.get(k) ?? 0) + 1); }
  const fits = suggestLeads(topics.map((t) => ({ id: t.id, name: t.name, keywords: readJson<string[]>(t.keywords, []) })), rows, own);
  const topicOf = new Map(Object.entries(fits).flatMap(([id, url]) => { const k = normalizeUrl(url); return k ? [[k, id] as const] : []; }));
  const pages = pagesToPick(rows, own, made, topicOf, pageName);
  const ticked = startsTicked(pages);
  // The ticked ones stand where they are seen.
  return { site: new URL(home).hostname.replace(/^www\./, ""), pages: [...pages.filter((p) => ticked.includes(p.url)), ...pages.filter((p) => !ticked.includes(p.url))], ticked };
}

/** The addresses that are pages of this company's own website, as they were given. */
async function ownPages(workspaceId: string, urls: string[]): Promise<string[]> {
  const known = await ownSite(workspaceId);
  if (!known) return [];
  const { crawlable, siteOf } = await import("@/lib/site-audit/crawl");
  const site = siteOf(await settledSite(known));
  return [...new Set(urls)].filter((u) => pageAddress(u) && crawlable(u, site));
}

export type Suggested = { ok: boolean; line: string; offers: Offer[] };

/** For the button: read the ticked pages and propose posts from them. Stores nothing. */
export async function suggestFromPages(workspaceId: string, picked: string[], actorId: string): Promise<Suggested> {
  const no = (line: string): Suggested => ({ ok: false, line, offers: [] });
  const { aiStop, noAnswerSays } = await import("@/lib/press-says");
  const stop = await aiStop(workspaceId);
  if (stop) return no(stop);
  const urls = (await ownPages(workspaceId, picked)).slice(0, PICK_MAX);
  if (!urls.length) return no("Tick at least one page of your website first.");

  const [{ webRead }, { tidyPost }] = await Promise.all([import("@/lib/reach/web"), import("@/lib/reach")]);
  const reads = await Promise.allSettled(urls.map((u) => within(webRead(workspaceId, u, { maxChars: 30_000 }), PAGE_MS)));
  const pages = reads.flatMap((r, i) => {
    const text = r.status === "fulfilled" ? tidyPost(r.value.item.text).slice(0, PAGE_CHARS) : "";
    return r.status === "fulfilled" && text.length >= 100 ? [{ url: urls[i], name: pageName(r.value.item.title) ?? new URL(urls[i]).pathname, text }] : [];
  });
  const unread = urls.filter((u) => !pages.some((p) => p.url === u)).map((u) => new URL(u).pathname);
  if (!pages.length) return no(`${urls.length === 1 ? "That page" : "None of those pages"} could${urls.length === 1 ? "n't" : ""} be read. Try again in a few minutes, or tick other pages.`);

  const [{ llm, resolveUsableModel }, { motifPromptFor, brandContextBlock }, { companyFacts }] = await Promise.all([import("@/lib/llm"), import("@/lib/motifs"), import("@/lib/unsourced")]);
  const [workspace, org, topics, motifs, guardrails, facts, index, rejected, zone] = await Promise.all([
    db.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
    db.orgProfile.findUnique({ where: { workspaceId }, select: { description: true, audience: true } }),
    topicsOf(workspaceId),
    motifPromptFor(workspaceId, {}, "short").catch(() => null),
    brandContextBlock(workspaceId).catch(() => null),
    companyFacts(workspaceId),
    openWorkIndex(workspaceId),
    db.socialIdea.findMany({ where: { workspaceId, status: "rejected" }, orderBy: { updatedAt: "desc" }, take: 15, select: { hook: true } }),
    getPostingTimeZone(workspaceId),
  ]);
  const posts = index.filter((w) => w.kind === "social");
  const res = await llm.complete({
    purpose: "ideas.discover", model: await resolveUsableModel("", workspaceId, "ideas.discover"), workspaceId, temperature: 0.6, maxTokens: 6_000, timeoutMs: 120_000,
    system: `${SITE_POSTS_SYSTEM} ${ideaDateRule(new Date(), zone)}`,
    messages: [{
      role: "user",
      content: [
        [`Company: ${workspace?.name ?? ""}`, org?.description ? `What it does: ${org.description}` : "", org?.audience ? `Audience: ${org.audience}` : ""].filter(Boolean).join("\n"),
        topics.length ? `Topics:\n${topics.map((t, i) => `${i + 1}. ${t.name}${t.description ? `: ${t.description.slice(0, 160)}` : ""}`).join("\n")}` : "",
        motifs ? `Tone:\n${motifs}` : "", guardrails ?? "",
        posts.length ? `Post ideas that exist already, not to be repeated:\n${posts.slice(0, 60).map((p) => `- ${p.title}`).join("\n")}` : "",
        rejected.length ? `Turned down before:\n${rejected.map((r) => `- ${r.hook}`).join("\n")}` : "",
        pagesAsk(pages),
      ].filter(Boolean).join("\n\n"),
    }],
  }).catch((e) => { console.warn(`[site-posts] ${workspaceId}: ${e instanceof Error ? e.message : e}`); return null; });
  if (!res || res.provider === "mock" || !res.content?.trim()) return no(await noAnswerSays(workspaceId, "No posts were suggested."));
  const taken = (hook: string) => duplicatesAmong([{ kind: "social", id: "new", title: hook, status: "", href: "", sourceVideoId: null, tokens: keyTokens(hook) }, ...posts]).has("social:new");
  const offers = offersFrom(res.content, pages, topics, facts, taken);
  if (!offers) return no("The AI's answer couldn't be read, so nothing was suggested. Try again.");
  await writeAudit({ workspaceId, actorId, action: "social.site_read", entityType: "workspace", entityId: workspaceId, meta: { pages: pages.length, unread: unread.length, offered: offers.length } });
  return { ok: offers.length > 0, line: offeredLine(offers.length, pages.length, unread), offers };
}

export type Added = { ok: boolean; line: string; added: number };

/** For the button: the ideas a person looked at and approved, in line to be written. */
export async function addSiteIdeas(workspaceId: string, sent: unknown, actorId: string): Promise<Added> {
  const rows = (Array.isArray(sent) ? sent : []).slice(0, PICK_MAX * 3).flatMap((r: Partial<Offer> | null) => {
    const hook = cleanTitle(String(r?.hook ?? ""), HOOK_MAX), passage = String(r?.passage ?? "").replace(/\s+/g, " ").trim();
    return hook && passage && passage.length <= PASSAGE_MAX ? [{ hook, passage, url: String(r?.url ?? ""), topicId: r?.topicId ? String(r.topicId) : null }] : [];
  });
  const [own, topics, there] = await Promise.all([
    ownPages(workspaceId, rows.map((r) => r.url)),
    topicsOf(workspaceId),
    db.socialIdea.findMany({ where: { workspaceId, source: FROM_SITE, hook: { in: rows.map((r) => r.hook) } }, select: { hook: true } }),
  ]);
  // A second press, or a second tab, adds nothing twice.
  const good = rows.filter((r, i) => own.includes(r.url) && !there.some((t) => t.hook === r.hook) && rows.findIndex((x) => x.hook === r.hook) === i);
  if (!good.length) return { ok: false, added: 0, line: there.length ? "Those ideas are on your board already." : "Nothing was added. Tick at least one idea with a text." };
  const ids: string[] = [];
  const now = Date.now();
  for (const [i, r] of good.entries()) {
    const idea = await db.socialIdea.create({
      data: {
        workspaceId, hook: r.hook, angle: whyFrom(r.passage), topicId: topics.some((t) => t.id === r.topicId) ? r.topicId : null, source: FROM_SITE, sourceUrl: r.url,
        status: "approved", approvedAt: new Date(now + i), createdById: actorId,
      },
      select: { id: true },
    });
    ids.push(idea.id);
    await writeAudit({ workspaceId, actorId, action: "social.idea_approved", entityType: "social_idea", entityId: idea.id, meta: { from: "website", url: r.url } });
  }
  return { ok: true, added: ids.length, line: `${ids.length === 1 ? "1 post idea is" : `${ids.length} post ideas are`} approved. ${await whenLine(workspaceId, ids)}` };
}

/** When the first of them is written, or why none is yet. */
async function whenLine(workspaceId: string, ids: string[]): Promise<string> {
  const now = new Date();
  const blockers = await draftingBlockers(workspaceId);
  if (isHeld(blockers.social)) return `${blockers.social!.text} Draft now on an idea writes it straight away.`;
  const [line, zone] = await Promise.all([ideaLines(workspaceId, blockers, now).then((l) => l.social), getPostingTimeZone(workspaceId)]);
  const first = ids.flatMap((id) => line.turns.get(id) ?? []).sort((a, b) => a.place - b.place)[0];
  return first ? `${ids.length === 1 ? "It is" : "The first is"} ${turnText(first, now, (d) => formatDay(d, zone)).replace(" · ", ", ")}.` : "";
}

/** What a yes sets off here, said before the press. */
export async function postsPace(workspaceId: string): Promise<string> {
  const [blockers, pace] = await Promise.all([draftingBlockers(workspaceId), weeklyPace(workspaceId)]);
  if (isHeld(blockers.social)) return "Approved post ideas wait for somebody to press Draft now.";
  const ahead = (await ideaLines(workspaceId, blockers)).social.turns.size;
  return `The engine writes approved post ideas in turn, ${pace.social} a week${ahead ? `; ${ahead} ${ahead === 1 ? "is" : "are"} in line already` : ""}.`;
}
