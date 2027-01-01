import { stripLeadingH1 } from "@/lib/blog-render";
import { db } from "@/lib/db";
import { ownSite, settledSite, sitemapPages } from "@/lib/find-answers-run";
import { sameLivePage } from "@/lib/live-link";
import { ON_YOUR_SITE } from "@/lib/notice-settle";
import { notify } from "@/lib/notify";
import { crawlable, fetchFollow, liveDeps, siteOf, type CrawlDeps } from "@/lib/site-audit/crawl";
import { fromReader, guesses, likelyPages, linksOn, listingPages, matchOf, notSeenLine, pageWords, readSeen, sameLine, staleOn, type Listed, type Seen, type Stale } from "@/lib/seen-live";
import { byHand } from "@/lib/web-handoff";
import { handoffsFor, textOf } from "@/lib/web-handoff-data";

/** Look for finished articles on the company's own website (lib/seen-live.ts). It only reads there. */

export const SEEN_KEY = "site:seen_live";
const FIELDS = { id: true, title: true, slug: true, body: true, status: true, refreshStartedAt: true, wpPostId: true, publishedUrl: true } as const;

// ⚠ Not setWorkspaceSetting: nobody changed a setting, so its history must not say so.
const stored = async (workspaceId: string) => readSeen((await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: SEEN_KEY } }, select: { value: true } }))?.value);
async function keep(workspaceId: string, seen: Record<string, Seen>) {
  const value = JSON.stringify(seen);
  await db.workspaceSetting.upsert({ where: { workspaceId_key: { workspaceId, key: SEEN_KEY } }, update: { value }, create: { workspaceId, key: SEEN_KEY, value } });
}

/** A page drawn by scripts has next to no words of its own: ask the reader that runs them (lib/reach). */
export type LookDeps = CrawlDeps & { drawn?: (url: string) => Promise<string> };
const looking = (workspaceId: string): LookDeps => ({ ...liveDeps(), drawn: async (url) => (await (await import("@/lib/reach/web")).webRead(workspaceId, url, { maxChars: 120_000 })).item.text });
const FEW_WORDS = 400;

/** What was found for these articles, only while it still says something: the text is the one that was compared. */
export async function seenFor(workspaceId: string, posts: { id: string; title: string; body: string | null; status: string }[]): Promise<Map<string, Seen>> {
  const all = await stored(workspaceId);
  return new Map(posts.flatMap((p) => (all[p.id] && p.status === "final_approval" && all[p.id].text === textOf(p) ? [[p.id, all[p.id]] as const] : [])));
}

export type LookedFor = { seen: Map<string, Seen>; /** Why nothing could be said, or what was read. */ lines: Map<string, string> };

/** Look for these articles now, and keep what is found. The rest of what was kept stays unless its article has moved on. */
export async function lookOnWebsite(workspaceId: string, only: string | null, deps: LookDeps = looking(workspaceId)): Promise<LookedFor> {
  const out: LookedFor = { seen: new Map(), lines: new Map() };
  const connected = (await db.wordPressConnection.count({ where: { workspaceId } })) > 0;
  const finals = await db.blogPost.findMany({ where: { workspaceId, status: "final_approval", body: { not: null }, ...(only ? { id: only } : {}) }, orderBy: { updatedAt: "asc" }, take: 50, select: FIELDS });
  const hands = finals.filter((p) => byHand({ site: connected, refreshStartedAt: p.refreshStartedAt, wpPostId: p.wpPostId }));
  // Somebody already said where it is: their address waits for the admin.
  const told = await handoffsFor(workspaceId, hands.map((p) => p.id));
  const posts = hands.filter((p) => (only ? p.id === only : true) && !told.get(p.id)?.live);
  const before = await stored(workspaceId);
  const waiting = new Set((await db.blogPost.findMany({ where: { workspaceId, status: "final_approval", id: { in: Object.keys(before) } }, select: { id: true } })).map((p) => p.id));
  const kept = Object.fromEntries(Object.entries(before).filter(([id]) => waiting.has(id) && !posts.some((p) => p.id === id)));
  if (!posts.length) {
    if (Object.keys(kept).length !== Object.keys(before).length) await keep(workspaceId, kept);
    return out;
  }

  const address = await ownSite(workspaceId);
  const home = address && await settledSite(address, deps);
  const fresh = posts.filter((p) => !(p.refreshStartedAt && p.publishedUrl));
  let refused: string | null = null, listed: Listed[] = [];
  const others = (await db.blogPost.findMany({ where: { workspaceId, publishedUrl: { not: null } }, select: { id: true, publishedUrl: true } })).map((o) => ({ id: o.id, url: o.publishedUrl! }));
  const read = async (url: string) => {
    const r = await fetchFollow(deps, url, { timeoutMs: 12_000 });
    return r.status === 200 && r.body ? { html: r.body, url: r.finalUrl, gone: false, why: null } : { html: null, url, gone: r.status === 404 || r.status === 410, why: r.error ?? `it answered with an error (${r.status})` };
  };
  if (home && fresh.length) {
    const site = siteOf(home);
    const front = await read(home);
    const links = front.html ? linksOn(front.html, front.url) : [];
    const lists = await Promise.all(listingPages(links.filter((l) => crawlable(l.url, site))).map(read));
    const mapped = await sitemapPages(home, deps, 20_000).catch(() => []);
    listed = [...links, ...lists.flatMap((l) => (l.html ? linksOn(l.html, l.url) : [])), ...mapped].filter((l) => crawlable(l.url, site));
    if (!listed.length) refused = front.why ?? "its front page has no links Publisher can follow";
  }

  for (const p of posts) {
    const replaces = p.refreshStartedAt ? p.publishedUrl : null;
    if (!replaces && !home) {
      out.lines.set(p.id, "Publisher doesn't know your website, so it can't look. Type its address on Brand, under Company (Your website), and save.");
      continue;
    }
    const taken = others.filter((o) => o.id !== p.id).map((o) => o.url);
    // ⚠ Where it was found last time comes first: a post slides off the blog's front page, and is still there.
    const was = replaces ? undefined : before[p.id], known = was && !taken.some((t) => sameLivePage(t, was.url)) ? [was.url] : [];
    const near = replaces ? [replaces] : [...known, ...likelyPages(p, listed, taken).filter((u) => !known.some((k) => sameLivePage(k, u)))];
    // What the page said before: an old version stands there until somebody replaces it.
    const older = replaces ? (await db.blogPostVersion.findMany({ where: { postId: p.id, body: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, select: { body: true } })).map((v) => stripLeadingH1(v.body!)) : null;
    const ours = stripLeadingH1(p.body!);
    let stale: Stale | null = null, silent = false;
    // A page nobody links to yet: only where the site answers at all.
    const guessed = replaces || refused ? [] : guesses(home!, p.slug, taken.filter((u) => siteOf(u) === siteOf(home!))).filter((g) => !near.some((n) => sameLivePage(n, g)));
    let opened = 0, found: Seen | null = null, why: string | null = null;
    for (const url of [...near, ...guessed]) {
      const page = await read(url);
      // A link to a page that isn't up says "not yet", not that the site can't be read.
      if (!page.html) { if (replaces || !page.gone) why ??= page.why; if (known.includes(url) && !page.gone) silent = true; continue; }
      if (near.includes(url)) opened++;
      // Sent on to the front page, another site or another article: that isn't its page.
      if (!replaces && (!crawlable(page.url, siteOf(home!)) || !likelyPages(p, [{ url: page.url, title: p.title }], taken).length)) continue;
      const html = near.includes(url) && deps.drawn && pageWords(page.html).length < FEW_WORDS ? await deps.drawn(page.url).then(fromReader, () => { if (known.includes(url)) silent = true; return page.html!; }) : page.html;
      const m = matchOf(ours, html, older);
      if (older && !m) stale = staleOn(ours, html, older);
      if (m) { found = { ...m, url: replaces ?? page.url, at: new Date().toISOString(), text: textOf(p) }; break; }
    }
    if (found) {
      kept[p.id] = found;
      out.seen.set(p.id, found);
      out.lines.set(p.id, `Found at ${found.url}. ${sameLine(found)}`);
    } else {
      // ⚠ No answer isn't "gone": dropped after one slow minute, it was "not on your website yet", then news to the admins again.
      if (was && silent) kept[p.id] = was;
      out.lines.set(p.id, notSeenLine({ site: siteOf(replaces ?? home!), pages: opened, refused: silent ? why ?? "the page gave no text" : refused ?? (near.length && !opened ? why : null), replaces: !!replaces, stale }));
    }
  }
  await keep(workspaceId, kept);
  return out;
}

/** Tell the admins what a look found, once per page: they are the ones who can mark it as published. Returns how many were news. */
async function tellFound(workspaceId: string, before: Record<string, Seen>, seen: Map<string, Seen>): Promise<number> {
  if (!seen.size) return 0;
  const [posts, admins] = await Promise.all([
    db.blogPost.findMany({ where: { workspaceId, id: { in: [...seen.keys()] } }, select: { id: true, title: true, refreshStartedAt: true } }),
    db.membership.findMany({ where: { workspaceId, status: "active", role: "ADMIN" }, select: { userId: true } }),
  ]);
  let n = 0;
  for (const [id, s] of seen) {
    const p = posts.find((x) => x.id === id);
    if (!p) continue;
    // The same page seen again, also after an edit here, is not news. One seen before this new version began is.
    const was = before[id];
    if (was && sameLivePage(was.url, s.url) && (!p.refreshStartedAt || new Date(was.at) > p.refreshStartedAt)) continue;
    n++;
    if (admins.length) await notify({
      // Quiet: no email by default. The Inbox lists it anyway.
      workspaceId, kind: "published", userIds: admins.map((a) => a.userId), entityType: "blog_post", entityId: id,
      path: `/inbox?at=article:${id}`,
      title: `“${p.title.slice(0, 120)}” ${ON_YOUR_SITE}`,
      body: `Publisher found it at ${s.url}. Open the page and check it, then press ${p.refreshStartedAt ? "Mark as refreshed" : "Mark as published"}: until then it doesn't count as published.`,
    });
  }
  return n;
}

/** A person pressed Look. ⚠ An editor's find was kept as known, and no admin ever heard of it. */
export async function lookNow(workspaceId: string, postId: string, admin: boolean, deps?: LookDeps): Promise<LookedFor> {
  const before = await stored(workspaceId);
  const r = await lookOnWebsite(workspaceId, postId, deps);
  if (!admin) await tellFound(workspaceId, before, r.seen);
  return r;
}

/** Every few hours, for each workspace with a finished article that a person puts on the site. Tells its admins once. */
export async function watchWebsites(deps?: LookDeps): Promise<number> {
  const rows = await db.blogPost.findMany({
    where: { status: "final_approval", body: { not: null }, workspace: { deletedAt: null }, OR: [{ workspace: { wordPressConnection: null } }, { refreshStartedAt: { not: null }, wpPostId: null }] },
    distinct: ["workspaceId"], select: { workspaceId: true },
  });
  let n = 0;
  for (const { workspaceId } of rows) {
    try {
      const before = await stored(workspaceId);
      n += await tellFound(workspaceId, before, (await lookOnWebsite(workspaceId, null, deps)).seen);
    } catch (e) {
      console.warn(`[website] ${workspaceId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return n;
}
