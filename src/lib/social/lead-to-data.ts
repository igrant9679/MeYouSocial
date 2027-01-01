import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { knownPages, ownArticles, ownSite, settledSite, within } from "@/lib/find-answers-run";
import { corePages } from "@/lib/find-answers";
import { getSetting, setWorkspaceSetting } from "@/lib/settings";
import { fetchFollow, liveDeps, type CrawlDeps } from "@/lib/site-audit/crawl";
import { parsePage } from "@/lib/site-audit/parse";
import { LEAD_TO_KEY, NO_LEAD, pageAddress, pageName, pagesInTurn, readLeadTo, suggestLeads, withLead, type LeadPage, type LeadTo, type Leg } from "@/lib/social/lead-to";
import { applyUtm, getUtmConfig } from "@/lib/social/utm";

/** Where the engine's posts lead, read and checked (lib/social/lead-to.ts says what it is). */

const GONE = [404, 410];

export const leadTo = async (workspaceId: string): Promise<LeadTo> => readLeadTo(await getSetting(LEAD_TO_KEY, workspaceId).catch(() => ""));

const topicsOf = async (workspaceId: string) =>
  (await db.topic.findMany({ where: { workspaceId, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true, keywords: true } }))
    .map((t) => ({ id: t.id, name: t.name, keywords: readJson<string[]>(t.keywords, []) }));

export type LeadOffer = { site: string | null; home: string | null; pages: { url: string; name: string | null }[]; topics: Record<string, string> };

/** The website's own pages to pick from, and a guess for each Topic. It only reads. */
export async function offerLeads(workspaceId: string): Promise<LeadOffer> {
  const known = await ownSite(workspaceId);
  if (!known) return { site: null, home: null, pages: [], topics: {} };
  const home = await settledSite(known);
  const [rows, topics, published] = await Promise.all([
    within(knownPages(workspaceId, home), 40_000).catch(() => [{ url: home, title: null }]),
    topicsOf(workspaceId),
    db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { publishedUrl: true } }),
  ]);
  const own = ownArticles(published);
  const pages = corePages(rows, own).slice(0, 300).map((p) => ({ url: p.url, name: pageName(p.title) }));
  return { site: new URL(home).hostname.replace(/^www\./, ""), home, pages, topics: suggestLeads(topics, rows, own) };
}

/** Open a page: its name, or why it can't be used. A site that turns a program away (401, 403, 429) still opens for people. */
async function openPage(url: string, deps: CrawlDeps): Promise<{ page: LeadPage } | { problem: string }> {
  const r = await fetchFollow(deps, url, { body: "html", timeoutMs: 12_000, maxBytes: 600_000 });
  if (GONE.includes(r.status)) return { problem: `${url} isn't there (the site answers ${r.status}).` };
  if (r.status === 0) return { problem: `${url} couldn't be opened. Check the address, or try again in a minute.` };
  if (r.status >= 500) return { problem: `${url} isn't answering properly right now (${r.status}). Try again in a few minutes.` };
  return { page: { url, title: r.status < 300 && r.body ? pageName(parsePage(r.body, r.finalUrl).title) : null } };
}

export type LeadForm = { on: boolean; x: boolean; page: string; topics: Record<string, string> };

/**
 * What an admin named, read and checked, and nothing stored: every new address is opened first, and one that can't be used refuses the whole.
 * ⚠ A page that was already saved in that box never refuses, even when it is gone: somebody must always be able to turn this off.
 */
export async function readLeadForm(workspaceId: string, form: LeadForm, deps: CrawlDeps = liveDeps()): Promise<{ ok: true; to: LeadTo } | { ok: false; message: string }> {
  const was = await leadTo(workspaceId);
  const known = new Map([was.page, ...Object.values(was.topics)].flatMap((p) => (p && !p.gone ? [[p.url, p] as const] : [])));
  const active = await topicsOf(workspaceId);
  // A paused Topic has no box on the form: its page waits for it. A deleted or merged one's goes.
  const away = (await db.topic.findMany({ where: { workspaceId, status: { not: "active" }, id: { in: Object.keys(was.topics) } }, select: { id: true } })).map((t) => [t.id, was.topics[t.id]] as const);
  const typed: { topic: string | null; raw: string; where: string }[] = [
    { topic: null, raw: form.page, where: "the page for every other post" },
    ...active.map((t) => ({ topic: t.id, raw: form.topics[t.id] ?? "", where: `the Topic “${t.name}”` })),
  ].filter((t) => t.raw.trim());
  const named = typed.map((t) => ({ ...t, url: pageAddress(t.raw) }));
  const bad = named.find((t) => !t.url);
  if (bad) return { ok: false, message: `“${bad.raw.trim().slice(0, 120)}”, for ${bad.where}, isn't a web address. Nothing was changed.` };
  if (form.on && !named.length) return { ok: false, message: "Name at least one page for the posts to lead to, or leave the link off. Nothing was changed." };
  const fresh = [...new Set(named.map((t) => t.url!))].filter((u) => !known.has(u));
  for (let i = 0; i < fresh.length; i += 6) {
    for (const [u, r] of await Promise.all(fresh.slice(i, i + 6).map(async (u) => [u, await openPage(u, deps)] as const))) {
      if ("page" in r) { known.set(u, r.page); continue; }
      const old = named.filter((t) => t.url === u).map((t) => (t.topic ? was.topics[t.topic] : was.page));
      if (!old.every((p) => p?.url === u)) return { ok: false, message: `${r.problem} Nothing was changed.` };
      known.set(u, old[0]!);
    }
  }
  const rest = named.find((t) => !t.topic);
  const to: LeadTo = {
    on: form.on, x: form.x, page: rest ? known.get(rest.url!)! : null,
    topics: Object.fromEntries([...away, ...named.flatMap((t) => (t.topic ? [[t.topic, known.get(t.url!)!] as const] : []))]),
  };
  return { ok: true, to };
}

export const leadValue = (to: LeadTo): string => (JSON.stringify(to) === JSON.stringify(NO_LEAD) ? "" : JSON.stringify(to));

/** Save what an admin named: all or nothing. */
export async function saveLeadTo(workspaceId: string, form: LeadForm, deps: CrawlDeps = liveDeps()): ReturnType<typeof readLeadForm> {
  const r = await readLeadForm(workspaceId, form, deps);
  if (r.ok) await setWorkspaceSetting(workspaceId, LEAD_TO_KEY, leadValue(r.to));
  return r;
}

/** Keep on the setting that a page is gone, or is back. */
async function mark(workspaceId: string, url: string, gone: boolean): Promise<void> {
  const to = await leadTo(workspaceId);
  const one = (p: LeadPage): LeadPage => (p.url !== url ? p : { url: p.url, title: p.title, ...(gone ? { gone: p.gone ?? new Date().toISOString() } : {}) });
  const next: LeadTo = { ...to, page: to.page && one(to.page), topics: Object.fromEntries(Object.entries(to.topics).map(([id, p]) => [id, one(p)])) };
  if (JSON.stringify(next) !== JSON.stringify(to)) await setWorkspaceSetting(workspaceId, LEAD_TO_KEY, JSON.stringify(next));
}

/**
 * For the engine's writers: what puts the page on a post's legs, given its text. The page is opened once first: one that is gone
 * is passed over and said on Settings, and a site that gives no answer isn't held against the page. It never stops a post.
 */
export async function leadFor(workspaceId: string, topicId: string | null, campaignTag?: string | null, deps: CrawlDeps = liveDeps(), /** Instead of what is saved: an example. */ instead?: LeadTo, /** The page the post was made from, opened a moment ago: it goes first, also where posts lead nowhere. */ from?: LeadPage): Promise<<T extends Leg>(text: string, legs: readonly T[]) => T[]> {
  const to = instead ?? (await leadTo(workspaceId));
  let page: LeadPage | null = from ?? null;
  for (const p of from ? [] : pagesInTurn(to, topicId)) {
    const r = await fetchFollow(deps, p.url, { body: "none", timeoutMs: 8_000 }).catch(() => null);
    const gone = r !== null && GONE.includes(r.status);
    if (!instead && gone !== Boolean(p.gone) && r && r.status > 0) await mark(workspaceId, p.url, gone).catch(() => {});
    if (!gone) { page = p; break; }
  }
  if (!page) return (_text, legs) => [...legs];
  const utm = await getUtmConfig(workspaceId);
  const campaign = (campaignTag ?? "").trim();
  return (text, legs) => withLead(text, legs, page, { x: to.on && to.x, tag: (t, provider) => applyUtm(t, campaign ? { ...utm, campaign } : utm, provider) });
}

/** The pages named, for Compose's "Add link". */
export async function leadPages(workspaceId: string): Promise<{ title: string; url: string }[]> {
  const to = await leadTo(workspaceId);
  const all = [to.page, ...Object.values(to.topics)].flatMap((p) => (p && !p.gone ? [p] : []));
  return [...new Map(all.map((p) => [p.url, { title: p.title ?? "", url: p.url }])).values()];
}
