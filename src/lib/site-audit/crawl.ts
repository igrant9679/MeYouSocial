/**
 * Site audit (2026-12-01, the owner's "Build site audit"): read a website the
 * way a search engine does and say what's wrong with it.
 *
 * What it does, in order: robots.txt; whether http:// and the www / non-www
 * twin lead to the one real address; the XML sitemap; then the pages, breadth
 * first from the start page by their own links (so "clicks from the start
 * page" is measured), then the sitemap's addresses no link reached; then the
 * outbound links; then the findings across pages (duplicates, broken links,
 * canonicals, hreflang pairs, sitemap hygiene). Page speed is run.ts's.
 *
 * ⚠ Limits, all deliberate: one host (www and non-www count as one site);
 * robots.txt's rules for every crawler are obeyed, so a page it blocks is
 * counted, never fetched; at most MAX_PAGES pages and a time budget; three
 * requests at a time; logins, feeds, admin and asset files are skipped. Every
 * address is vetted (lib/net/safe-fetch assertPublicUrl) at every redirect
 * hop — a site's links must never reach the server's own network.
 *
 * The network is injected (CrawlDeps) so the eval runs it against a site held
 * in memory; production passes `liveDeps()`.
 */

import { gunzipSync } from "node:zlib";
import { parsePage, parseRobots, parseSitemap, robotsAllows, saysNoindex, type ParsedPage, type RobotsRules } from "@/lib/site-audit/parse";
import { ISSUES, pageFindings, type Finding, type IssueCode, type PageFacts } from "@/lib/site-audit/checks";

export const MAX_PAGES = 200;
export const AUDIT_UA = "Mozilla/5.0 (compatible; MeYouSocialSiteAudit/1.0; +https://meyousocial.com)";

export type RawFetch = (url: string, init: { method: string; headers: Record<string, string>; signal: AbortSignal; redirect: "manual" }) => Promise<Response>;
export type CrawlDeps = {
  fetch: RawFetch;
  /** Throws when an address must not be fetched (private network, bad scheme). */
  vet: (url: string) => Promise<void>;
  now?: () => number;
};

export function liveDeps(): CrawlDeps {
  return {
    fetch: (url, init) => fetch(url, init),
    vet: async (url) => {
      const { assertPublicUrl } = await import("@/lib/net/safe-fetch");
      await assertPublicUrl(url);
    },
  };
}

export type Fetched = {
  url: string;
  finalUrl: string;
  /** The final answer's status; 0 = no answer. */
  status: number;
  hops: number;
  loop: boolean;
  ms: number;
  contentType: string;
  xRobots: string;
  bytes: number;
  body: string | null;
  error?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    if (total >= maxBytes) { await reader.cancel().catch(() => {}); break; }
  }
  const out = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) { const take = Math.min(c.byteLength, out.length - off); out.set(c.subarray(0, take), off); off += take; if (off >= out.length) break; }
  return out;
}

/** One address, following redirects by hand (each hop vetted), reading the body when asked. Never throws. */
export async function fetchFollow(
  deps: CrawlDeps,
  url: string,
  opts: { method?: "GET" | "HEAD"; body?: "html" | "text" | "none"; maxRedirects?: number; timeoutMs?: number; maxBytes?: number } = {},
): Promise<Fetched> {
  const { method = "GET", body = "html", maxRedirects = 5, timeoutMs = 15_000, maxBytes = 2_500_000 } = opts;
  const now = deps.now ?? Date.now;
  const t0 = now();
  const seen = new Set<string>();
  let current = url;
  for (let hop = 0; ; hop++) {
    const base: Omit<Fetched, "status" | "ms"> = { url, finalUrl: current, hops: hop, loop: false, contentType: "", xRobots: "", bytes: 0, body: null };
    if (seen.has(current)) return { ...base, status: 0, ms: now() - t0, loop: true, error: "redirect loop" };
    seen.add(current);
    try {
      await deps.vet(current);
    } catch (e) {
      return { ...base, status: 0, ms: now() - t0, error: e instanceof Error ? e.message : "not fetched" };
    }
    let res: Response;
    try {
      res = await deps.fetch(current, {
        method,
        headers: { "user-agent": AUDIT_UA, accept: body === "html" ? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" : "*/*" },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "manual",
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      const cause = (e as { cause?: { code?: string } })?.cause?.code;
      return { ...base, status: 0, ms: now() - t0, error: name === "TimeoutError" ? `no answer in ${Math.round(timeoutMs / 1000)} s` : cause ? `connection failed (${cause})` : `connection failed (${e instanceof Error ? e.message : String(e)})` };
    }
    const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (location) {
      await res.body?.cancel().catch(() => {});
      if (hop >= maxRedirects) return { ...base, status: res.status, ms: now() - t0, loop: true, error: "too many redirects" };
      try {
        const next = new URL(location, current);
        next.hash = "";
        current = next.toString();
      } catch {
        return { ...base, status: res.status, ms: now() - t0, error: "redirects to an invalid address" };
      }
      continue;
    }
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    const xRobots = res.headers.get("x-robots-tag") ?? "";
    const wanted = method === "GET" && (body === "text" || (body === "html" && /html|xhtml/.test(contentType)));
    let text: string | null = null;
    let bytes = Number(res.headers.get("content-length")) || 0;
    if (wanted) {
      try {
        let raw = await readCapped(res, maxBytes);
        bytes = raw.byteLength;
        if (body === "text" && (/\.gz$/i.test(current) || /gzip/.test(contentType)) && raw[0] === 0x1f && raw[1] === 0x8b) raw = gunzipSync(raw);
        text = new TextDecoder("utf-8", { fatal: false }).decode(raw);
      } catch (e) {
        return { ...base, status: res.status, ms: now() - t0, contentType, xRobots, error: `couldn't read the page (${e instanceof Error ? e.message : String(e)})` };
      }
    } else {
      await res.body?.cancel().catch(() => {});
    }
    return { url, finalUrl: current, status: res.status, hops: hop, loop: false, ms: now() - t0, contentType, xRobots, bytes, body: text };
  }
}

/** www-less, lower-case host of an address; "" when it isn't one. */
export function siteOf(url: string): string {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}

const ASSET = /\.(jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|pdf|zip|gz|rar|7z|mp[34]|m4a|mov|avi|wmv|webm|ogg|wav|css|js|mjs|json|xml|txt|rss|atom|woff2?|ttf|eot|otf|docx?|xlsx?|pptx?|csv|exe|dmg|apk)$/i;
const SKIP_PATH = /^\/(wp-admin|wp-login\.php|wp-json|xmlrpc\.php|wp-cron\.php|cgi-bin)(\/|$)|\/(feed|comments\/feed|trackback)\/?$/i;
const SKIP_QUERY = /(^|&)(replytocom|share|add-to-cart|action|preview|s)=/i;

/** An address the crawl reads as a page: same site, not an asset, a login, a feed or a search. */
export function crawlable(url: string, site: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (siteOf(url) !== site) return false;
  if (ASSET.test(u.pathname) || SKIP_PATH.test(u.pathname)) return false;
  if (u.search && SKIP_QUERY.test(u.search.slice(1))) return false;
  return true;
}

/** Hosts that refuse automated checks (login walls, 999s) — outbound links to them are skipped, not reported. */
const UNCHECKABLE = /(^|\.)(linkedin\.com|facebook\.com|fb\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|threads\.net|pinterest\.[a-z.]+|t\.co)$/i;

export type CrawledPage = PageFacts & {
  finalUrl: string;
  title: string | null;
  words: number;
  indexable: boolean;
  inLinks: number;
  redirectTo: string | null;
  parsed: ParsedPage | null;
  error?: string;
};

export type CrawlSummary = {
  start: string;
  site: string;
  https: { start: boolean; httpRedirects: boolean | null; httpsAnswers: boolean | null };
  twin: { url: string; consolidated: boolean | null; status: number | null } | null;
  robots: { status: number; blocksAll: boolean; sitemaps: string[]; disallowed: number };
  sitemap: { found: string[]; urls: number; checked: number; error?: string };
  /** The address typed, when it redirected to the start (`start`). */
  typed?: string;
  crawl: { pages: number; linkComplete: boolean; capped: boolean; timeLimited: boolean; notChecked: number; probed: number; ms: number };
  external: { links: number; checked: number; skipped: number; broken: number };
};

export type CrawlOutput = { pages: CrawledPage[]; findings: Finding[]; summary: CrawlSummary };

/** Site-wide findings carry the site's root address and don't count against a page. */
export const SITE_CODES: ReadonlySet<IssueCode> = new Set(["no_https", "http_not_redirected", "host_not_consolidated", "robots_blocks_all", "robots_missing", "sitemap_missing"]);

const strip = (u: string) => u.replace(/\/$/, "");

export async function crawlSite(
  startRaw: string,
  deps: CrawlDeps,
  opts: { maxPages?: number; concurrency?: number; timeBudgetMs?: number; externalLimit?: number; onProgress?: (pages: number, phase: string) => void | Promise<void> } = {},
): Promise<CrawlOutput> {
  const { maxPages = MAX_PAGES, concurrency = 3, timeBudgetMs = 8 * 60_000, externalLimit = 150 } = opts;
  const now = deps.now ?? Date.now;
  const t0 = now();
  const deadline = t0 + timeBudgetMs;
  const typed = new URL(startRaw);
  typed.hash = "";
  const site = siteOf(typed.toString());
  // The address typed may redirect to the site's real one (meyousocial.com → www.meyousocial.com,
  // http → https): the audit starts there, so the twin and https checks judge the real address.
  const resolved = await fetchFollow(deps, typed.toString(), { body: "none", timeoutMs: 15_000 });
  const startUrl = resolved.status && resolved.hops > 0 && siteOf(resolved.finalUrl) === site ? new URL(resolved.finalUrl) : typed;
  const start = startUrl.toString();
  const origin = startUrl.origin;

  // ── robots.txt ──
  const robotsRes = await fetchFollow(deps, `${origin}/robots.txt`, { body: "text", maxBytes: 500_000 });
  const robotsOk = robotsRes.status === 200 && !!robotsRes.body && !/html/.test(robotsRes.contentType);
  const rules: RobotsRules = robotsOk ? parseRobots(robotsRes.body!) : { allow: [], disallow: [], sitemaps: [] };
  const allowed = (url: string) => { try { const u = new URL(url); return robotsAllows(rules, u.pathname + u.search); } catch { return false; } };

  // ── http → https, and the www / non-www twin ──
  const https: CrawlSummary["https"] = { start: startUrl.protocol === "https:", httpRedirects: null, httpsAnswers: null };
  if (https.start) {
    const r = await fetchFollow(deps, `http://${startUrl.host}/`, { body: "none", timeoutMs: 10_000 });
    https.httpsAnswers = true;
    if (r.status) https.httpRedirects = r.finalUrl.startsWith("https://");
  } else {
    const r = await fetchFollow(deps, `https://${startUrl.host}/`, { body: "none", timeoutMs: 10_000 });
    https.httpsAnswers = r.status >= 200 && r.status < 400;
    https.httpRedirects = false;
  }
  const twinHost = startUrl.hostname.startsWith("www.") ? startUrl.hostname.slice(4) : `www.${startUrl.hostname}`;
  let twin: CrawlSummary["twin"] = null;
  {
    const twinUrl = `${startUrl.protocol}//${twinHost}/`;
    const r = await fetchFollow(deps, twinUrl, { body: "none", timeoutMs: 10_000 });
    if (r.status) twin = { url: twinUrl, status: r.status, consolidated: new URL(r.finalUrl).hostname.toLowerCase() === startUrl.hostname.toLowerCase() || r.status >= 400 };
  }

  // ── Sitemaps ──
  const sitemapUrls: string[] = [];
  const sitemapFound: string[] = [];
  let sitemapError: string | undefined;
  {
    const candidates = rules.sitemaps.filter((s) => siteOf(s) === site);
    const queue = candidates.length ? [...candidates] : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, `${origin}/wp-sitemap.xml`];
    const tryFallbacks = !candidates.length;
    const read = new Set<string>();
    while (queue.length && read.size < 30 && sitemapUrls.length < 5000 && now() < deadline) {
      const sm = queue.shift()!;
      if (read.has(sm)) continue;
      read.add(sm);
      const r = await fetchFollow(deps, sm, { body: "text", maxBytes: 10_000_000, timeoutMs: 20_000 });
      if (r.status !== 200 || !r.body) {
        if (!tryFallbacks) sitemapError = `${sm} answered ${r.status || r.error || "nothing"}`;
        continue;
      }
      const { urls, sitemaps } = parseSitemap(r.body);
      if (!urls.length && !sitemaps.length) continue;
      sitemapFound.push(sm);
      for (const s of sitemaps) if (siteOf(s) === site) queue.push(s);
      for (const u of urls) if (siteOf(u) === site && sitemapUrls.length < 5000) sitemapUrls.push(u);
      // The fallbacks are alternatives: the first that parses is the sitemap.
      if (tryFallbacks && sitemapFound.length === 1) for (let i = queue.length - 1; i >= 0; i--) if (!sitemaps.includes(queue[i])) queue.splice(i, 1);
    }
  }
  const sitemapSet = new Set(sitemapUrls.map(strip));

  // ── Pages ──
  const pages = new Map<string, CrawledPage>();
  const linkSources = new Map<string, Set<string>>(); // target → pages linking to it (the first 25)
  const inCount = new Map<string, number>(); // target → how many pages link to it
  const nofollowInternal = new Map<string, number>();
  const external = new Map<string, Set<string>>();
  const queued = new Set<string>([start]);
  const queue: Array<{ url: string; depth: number | null }> = [{ url: start, depth: 0 }];
  // Items waiting in the queue, so one first queued without a depth (a language version) takes
  // its click depth when a link reaches it before it is read.
  const pending = new Map<string, { url: string; depth: number | null }>([[start, queue[0]]]);
  const enqueue = (url: string, depth: number | null) => { const it = { url, depth }; queued.add(url); queue.push(it); pending.set(url, it); };
  let disallowed = 0;
  let timeLimited = false;

  const addSource = (map: Map<string, Set<string>>, target: string, from: string) => {
    let s = map.get(target);
    if (!s) map.set(target, (s = new Set()));
    if (s.size < 25) s.add(from);
  };

  const visit = async (item: { url: string; depth: number | null }) => {
    const r = await fetchFollow(deps, item.url, { body: "html" });
    const finalInternal = r.hops > 0 && crawlable(r.finalUrl, site);
    const isHtml = r.hops === 0 && r.status >= 200 && r.status < 300 && /html|xhtml/.test(r.contentType) && r.body !== null;
    const parsed = isHtml ? parsePage(r.body!, r.finalUrl) : null;
    const noindex = parsed ? saysNoindex(`${parsed.robots} ${r.xRobots}`) : saysNoindex(r.xRobots);
    const page: CrawledPage = {
      url: item.url,
      finalUrl: r.finalUrl,
      status: r.status,
      hops: r.hops,
      loop: r.loop,
      ms: r.ms,
      bytes: r.bytes,
      isHtml,
      xRobots: r.xRobots,
      depth: item.depth,
      title: parsed?.title ?? null,
      words: parsed?.words ?? 0,
      indexable: isHtml && !noindex && (!parsed?.canonical || strip(parsed.canonical) === strip(r.finalUrl)),
      inLinks: 0,
      redirectTo: r.hops > 0 ? r.finalUrl : null,
      parsed,
      ...(r.error ? { error: r.error } : {}),
    };
    pages.set(item.url, page);
    // A redirect's target is crawled as itself, at the same depth: following a redirect isn't another click.
    if (finalInternal && !queued.has(r.finalUrl) && allowed(r.finalUrl)) enqueue(r.finalUrl, item.depth);
    if (!parsed) return;
    const seenHere = new Set<string>();
    for (const l of parsed.links) {
      if (seenHere.has(l.href)) continue;
      seenHere.add(l.href);
      if (siteOf(l.href) === site) {
        if (l.nofollow) nofollowInternal.set(item.url, (nofollowInternal.get(item.url) ?? 0) + 1);
        addSource(linkSources, l.href, item.url);
        if (l.href !== item.url) inCount.set(l.href, (inCount.get(l.href) ?? 0) + 1);
        if (!crawlable(l.href, site)) continue;
        const depth = item.depth === null ? null : item.depth + 1;
        if (queued.has(l.href)) {
          const waiting = pending.get(l.href);
          if (waiting && waiting.depth === null && depth !== null) waiting.depth = depth;
          continue;
        }
        if (!allowed(l.href)) { queued.add(l.href); disallowed++; continue; }
        enqueue(l.href, depth);
      } else if (!UNCHECKABLE.test(siteOf(l.href) || "x")) {
        addSource(external, l.href, item.url);
      }
    }
    // A page's language versions on the site are pages too (their return links are checked), with
    // no click depth unless a link reaches them.
    for (const h of parsed.hreflang) {
      if (queued.has(h.href) || !crawlable(h.href, site) || !allowed(h.href)) continue;
      enqueue(h.href, null);
    }
  };

  let linkComplete = false;
  let sitemapSeeded = false;
  const runQueue = async () => {
    let active = 0;
    let lastReport = 0;
    const worker = async () => {
      for (;;) {
        if (pages.size + active >= maxPages) return;
        if (now() > deadline) { timeLimited = true; return; }
        const item = queue.shift();
        if (item) pending.delete(item.url);
        if (!item) {
          if (active === 0) {
            // The links are exhausted: the sitemap's unreached addresses come next, once.
            if (!sitemapSeeded) {
              sitemapSeeded = true;
              linkComplete = true;
              for (const u of sitemapUrls) {
                if (queued.has(u) || !crawlable(u, site)) continue;
                if (!allowed(u)) { queued.add(u); disallowed++; continue; }
                enqueue(u, null);
              }
              if (queue.length) continue;
            }
            return;
          }
          await sleep(25);
          continue;
        }
        active++;
        try {
          await visit(item);
        } finally {
          active--;
        }
        if (opts.onProgress && pages.size - lastReport >= 5) { lastReport = pages.size; await opts.onProgress(pages.size, "pages"); }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
  };
  if (!allowed(start)) disallowed++;
  else await runQueue();
  const capped = pages.size >= maxPages && (queue.length > 0 || !linkComplete);
  const notChecked = queue.length;

  // ── Statuses of addresses linked to but not crawled (over the cap), canonicals and hreflang targets ──
  const known = new Map<string, Fetched | CrawledPage>();
  for (const p of pages.values()) known.set(p.url, p);
  const toProbe = new Set<string>();
  // Linked files on the site (a PDF, an image) are probed too: a broken one is a broken link all the same.
  const probeable = (u: string) => { try { return siteOf(u) === site && !SKIP_PATH.test(new URL(u).pathname) && allowed(u); } catch { return false; } };
  for (const target of linkSources.keys()) if (!known.has(target) && probeable(target)) toProbe.add(target);
  for (const p of pages.values()) {
    const c = p.parsed?.canonical;
    if (c && siteOf(c) === site && !known.has(c) && allowed(c)) toProbe.add(c);
    for (const h of p.parsed?.hreflang ?? []) if (siteOf(h.href) === site && !known.has(h.href) && allowed(h.href)) toProbe.add(h.href);
  }
  const probeList = [...toProbe].slice(0, 120);
  await opts.onProgress?.(pages.size, "links");
  await pool(probeList, concurrency, async (u) => {
    if (now() > deadline) return;
    let r = await fetchFollow(deps, u, { method: "HEAD", body: "none", timeoutMs: 10_000 });
    if (r.status === 405 || r.status === 501) r = await fetchFollow(deps, u, { body: "none", timeoutMs: 10_000 });
    known.set(u, r);
  });

  // ── Outbound links ──
  const extList = [...external.keys()].slice(0, externalLimit);
  const extStatus = new Map<string, Fetched>();
  await pool(extList, 4, async (u) => {
    if (now() > deadline) return;
    let r = await fetchFollow(deps, u, { method: "HEAD", body: "none", timeoutMs: 10_000 });
    if (r.status === 405 || r.status === 403 || r.status === 501 || r.status === 400) r = await fetchFollow(deps, u, { body: "none", timeoutMs: 10_000 });
    extStatus.set(u, r);
  });

  // ── Findings ──
  const findings: Finding[] = [];
  const root = `${origin}/`;
  const siteFinding = (code: IssueCode, detail?: string) => findings.push({ code, url: root, ...(detail ? { detail } : {}) });
  if (!https.start && !https.httpsAnswers) siteFinding("no_https");
  else if (https.start && https.httpRedirects === false) siteFinding("http_not_redirected", `http://${startUrl.host}/ answers without redirecting`);
  else if (!https.start && https.httpsAnswers) siteFinding("http_not_redirected", `the site answers on https:// too — audit and link to that one`);
  if (twin && twin.consolidated === false) siteFinding("host_not_consolidated", `${twin.url} answers ${twin.status} without redirecting`);
  if (!robotsAllows(rules, "/")) siteFinding("robots_blocks_all");
  if (robotsRes.status === 404 || robotsRes.status === 410) siteFinding("robots_missing");
  if (!sitemapFound.length) siteFinding("sitemap_missing", sitemapError);

  for (const p of pages.values()) findings.push(...pageFindings(p, p.parsed, site));

  // inLinks, broken internal links, links to redirects, nofollow
  for (const [target, sources] of linkSources) {
    const t = known.get(target);
    const crawled = pages.get(target);
    if (crawled) crawled.inLinks = inCount.get(target) ?? 0;
    if (!t) continue;
    const broken = t.loop || t.status === 0 || t.status >= 400;
    for (const from of sources) {
      if (from === target) continue;
      if (broken) findings.push({ code: "broken_internal_link", url: from, detail: `${target} → ${t.loop ? "redirect loop" : t.status || "no answer"}` });
      else if (t.hops > 0) findings.push({ code: "links_to_redirect", url: from, detail: `${target} → ${t.finalUrl}` });
    }
  }
  for (const [from, n] of nofollowInternal) findings.push({ code: "nofollow_internal", url: from, detail: `${n} link${n === 1 ? "" : "s"}` });

  // Duplicates among the indexable pages
  const dup = (code: IssueCode, key: (p: CrawledPage) => string | null | undefined) => {
    const groups = new Map<string, CrawledPage[]>();
    for (const p of pages.values()) {
      if (!p.indexable) continue;
      const k = key(p)?.trim().toLowerCase();
      if (!k) continue;
      const g = groups.get(k);
      if (g) g.push(p); else groups.set(k, [p]);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      for (const p of g) {
        const others = g.filter((o) => o !== p).map((o) => o.url);
        findings.push({ code, url: p.url, detail: `same as ${others.length} other page${others.length === 1 ? "" : "s"}: ${others.slice(0, 3).join(", ")}${others.length > 3 ? "…" : ""}` });
      }
    }
  };
  dup("duplicate_title", (p) => p.parsed?.title);
  dup("duplicate_meta_description", (p) => p.parsed?.metaDescription);

  // Canonicals and hreflang pairs
  for (const p of pages.values()) {
    const parsed = p.parsed;
    if (!parsed) continue;
    const c = parsed.canonical;
    if (c && strip(c) !== strip(p.finalUrl) && siteOf(c) === site) {
      const t = known.get(c);
      if (t && (t.loop || t.status === 0 || t.status >= 400 || t.hops > 0)) findings.push({ code: "canonical_broken", url: p.url, detail: `${c} → ${t.loop ? "redirect loop" : t.hops > 0 ? `redirects to ${t.finalUrl}` : t.status || "no answer"}` });
    }
    for (const h of parsed.hreflang) {
      if (strip(h.href) === strip(p.finalUrl) || siteOf(h.href) !== site) continue;
      const t = known.get(h.href);
      if (!t) continue;
      if (t.loop || t.status === 0 || t.status >= 400) { findings.push({ code: "hreflang_broken", url: p.url, detail: `${h.lang}: ${h.href} → ${t.status || "no answer"}` }); continue; }
      const other = pages.get(h.href);
      if (other?.parsed && !other.parsed.hreflang.some((b) => strip(b.href) === strip(p.finalUrl) || strip(b.href) === strip(p.url))) {
        findings.push({ code: "hreflang_no_return", url: p.url, detail: `${h.lang}: ${h.href} doesn't link back` });
      }
    }
  }

  // Sitemap hygiene
  const linked = new Set([...linkSources.keys()].map(strip));
  let sitemapChecked = 0;
  for (const u of sitemapUrls) {
    const t = known.get(u);
    if (!t) continue;
    sitemapChecked++;
    if (t.loop || t.status !== 200 || t.hops > 0) findings.push({ code: "sitemap_bad_url", url: u, detail: t.hops > 0 ? `redirects to ${t.finalUrl}` : `answered ${t.status || "nothing"}` });
    const page = pages.get(u);
    if (page?.parsed && saysNoindex(`${page.parsed.robots} ${page.xRobots}`)) findings.push({ code: "sitemap_noindex", url: u });
    if (linkComplete && page && page.depth === null && page.status === 200 && !page.hops && !linked.has(strip(u)) && strip(u) !== strip(start)) findings.push({ code: "orphan_in_sitemap", url: u });
  }
  if (sitemapSet.size) {
    for (const p of pages.values()) if (p.indexable && p.depth !== null && !sitemapSet.has(strip(p.finalUrl)) && !sitemapSet.has(strip(p.url))) findings.push({ code: "not_in_sitemap", url: p.url });
  }

  // Outbound links: 404/410, a 5xx other than 503 (bot walls answer 503), or a host that doesn't exist.
  let extBroken = 0;
  for (const [u, r] of extStatus) {
    const dead = r.status === 404 || r.status === 410 || (r.status >= 500 && r.status !== 503) || (r.status === 0 && /ENOTFOUND|EAI_AGAIN/.test(r.error ?? ""));
    if (!dead) continue;
    extBroken++;
    for (const from of external.get(u) ?? []) findings.push({ code: "broken_external_link", url: from, detail: `${u} → ${r.status || "no such site"}` });
  }

  return {
    pages: [...pages.values()],
    findings: findings.filter((f) => f.code in ISSUES),
    summary: {
      start,
      ...(start !== typed.toString() ? { typed: typed.toString() } : {}),
      site,
      https,
      twin,
      robots: { status: robotsRes.status, blocksAll: !robotsAllows(rules, "/"), sitemaps: rules.sitemaps, disallowed },
      sitemap: { found: sitemapFound, urls: sitemapUrls.length, checked: sitemapChecked, ...(sitemapError && !sitemapFound.length ? { error: sitemapError } : {}) },
      crawl: { pages: pages.size, linkComplete, capped, timeLimited, notChecked, probed: probeList.length, ms: now() - t0 },
      external: { links: external.size, checked: extStatus.size, skipped: Math.max(0, external.size - extStatus.size), broken: extBroken },
    },
  };
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}
