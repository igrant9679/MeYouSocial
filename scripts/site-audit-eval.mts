// Site audit (2026-12-01) — run before any deploy that touches lib/site-audit/.
//
//   npx tsx scripts/site-audit-eval.mts                       (parsers, findings, crawl, page speed)
//   DATABASE_URL="…?schema=<name>verify" npx tsx scripts/site-audit-eval.mts   (+ the stored run)
//   (npm run eval:site-audit)
//
// On the local `npx prisma dev` Postgres add `&pgbouncer=true&connection_limit=1` to the URL.
//
// The crawl runs against a website held in memory (a fake fetch): every kind of problem the audit
// names is planted on it, plus addresses that must never be fetched (robots.txt-blocked, private
// network). Nothing leaves this machine. The database part makes its own rows and deletes them;
// it runs only on a schema whose name ends in "verify". Exit 1 on any failure.

import { randomBytes } from "node:crypto";

let failed = 0;
let passed = 0;
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; return; }
  failed++;
  console.error(`✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
}

const { parsePage, parseRobots, robotsAllows, parseSitemap, validHreflang } = await import("../src/lib/site-audit/parse");
const { pageFindings, healthScore, ISSUES } = await import("../src/lib/site-audit/checks");
const { crawlSite, fetchFollow, crawlable } = await import("../src/lib/site-audit/crawl");
const { parsePageSpeed, keyRefusal, runPageSpeed } = await import("../src/lib/site-audit/pagespeed");
const { speedFindings } = await import("../src/lib/site-audit/run");

// ── Parsers ──────────────────────────────────────────────────────────────────
{
  const html = `<!doctype html><html lang="en-GB"><head>
    <title>Hello &amp; welcome</title>
    <meta name="description" content="A page about things.">
    <meta name="robots" content="NOINDEX, follow">
    <meta name="viewport" content="width=device-width">
    <!-- <link rel="canonical" href="/commented-out"> -->
    <link rel="canonical" href="/page/">
    <link rel="alternate" hreflang="de" href="https://site.test/de/page/">
    <link rel="stylesheet" href="http://cdn.test/a.css">
    <meta property="og:title" content="OG"><meta property="og:image" content="https://site.test/i.jpg">
    <script>var x = "<title>fake</title>";</script>
    <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Article"},{"@type":["Organization","Thing"]}]}</script>
    <script type="application/ld+json">{ broken </script>
  </head><body>
    <h1>One</h1><h1>Two <em>words</em></h1>
    <a href="/about#team">About</a> <a href="mailto:x@y.test">Mail</a> <a href="https://ext.test/x" rel="nofollow noopener">Ext</a>
    <a href="#top">Top</a><a href="javascript:void(0)">JS</a>
    <img src="/a.jpg"><img src="/b.jpg" alt=""><img src="http://cdn.test/c.jpg" alt="c">
    <p>Some words here for counting</p>
  </body></html>`;
  const p = parsePage(html, "https://site.test/page/");
  check("parse: title decoded, the one in a script ignored", p.title === "Hello & welcome" && p.titleCount === 1, p.title);
  check("parse: meta description", p.metaDescription === "A page about things." && p.descriptionCount === 1);
  check("parse: robots lower-cased", p.robots === "noindex, follow");
  check("parse: canonical resolved, the commented one ignored", p.canonical === "https://site.test/page/" && p.canonicalCount === 1, p.canonical);
  check("parse: lang and viewport", p.lang === "en-GB" && p.viewport);
  check("parse: two H1s, tags stripped", p.h1.length === 2 && p.h1[1] === "Two words", p.h1);
  check("parse: hreflang", p.hreflang.length === 1 && p.hreflang[0].lang === "de");
  check("parse: links resolved, fragment dropped, mailto/#/javascript skipped", JSON.stringify(p.links) === JSON.stringify([{ href: "https://site.test/about", nofollow: false }, { href: "https://ext.test/x", nofollow: true }]), p.links);
  check("parse: an img with no alt is missing alt; alt=\"\" is decorative", p.imagesMissingAlt.length === 1 && p.imagesMissingAlt[0] === "https://site.test/a.jpg" && p.images === 3, p.imagesMissingAlt);
  check("parse: http stylesheet is active mixed content; http img passive", p.mixedActive.includes("http://cdn.test/a.css") && p.mixedPassive.includes("http://cdn.test/c.jpg"), [p.mixedActive, p.mixedPassive]);
  check("parse: JSON-LD valid/invalid and @graph types", p.jsonLd.valid === 1 && p.jsonLd.invalid === 1 && ["Article", "Organization", "Thing"].every((t) => p.jsonLd.types.includes(t)), p.jsonLd);
  check("parse: words counted from the body only", p.words === 13, p.words);
  check("parse: og tags", p.ogTitle === "OG" && p.ogImage === "https://site.test/i.jpg");
  const base = parsePage(`<head><base href="https://cdn.site.test/x/"></head><body><a href="y">y</a></body>`, "https://site.test/");
  check("parse: <base> changes how links resolve", base.links[0]?.href === "https://cdn.site.test/x/y", base.links);
}
{
  const r = parseRobots("User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /private/\nAllow: /private/open\nDisallow: /*.pdf$\nDisallow:\nSitemap: https://site.test/sm.xml\n");
  check("robots: only the * group's rules", r.disallow.length === 2 && r.allow.length === 1 && r.sitemaps[0] === "https://site.test/sm.xml", r);
  check("robots: disallowed path", !robotsAllows(r, "/private/x"));
  check("robots: longer Allow wins", robotsAllows(r, "/private/open/page"));
  check("robots: wildcard with $", !robotsAllows(r, "/files/a.pdf") && robotsAllows(r, "/files/a.pdf?x=1"));
  check("robots: everything else allowed", robotsAllows(r, "/"));
  check("robots: Disallow: / blocks all", !robotsAllows(parseRobots("User-agent: *\nDisallow: /"), "/"));
  check("robots: a group of several agents counts", !robotsAllows(parseRobots("User-agent: a\nUser-agent: *\nDisallow: /x"), "/x"));
}
{
  const idx = parseSitemap(`<?xml version="1.0"?><sitemapindex><sitemap><loc>https://s.test/a.xml</loc></sitemap><sitemap><loc><![CDATA[https://s.test/b.xml]]></loc></sitemap></sitemapindex>`);
  const set = parseSitemap(`<urlset><url><loc> https://s.test/1?a=1&amp;b=2 </loc><lastmod>2026-01-01</lastmod></url><url><loc>https://s.test/2</loc></url></urlset>`);
  check("sitemap: index lists sitemaps (CDATA too)", idx.sitemaps.join() === "https://s.test/a.xml,https://s.test/b.xml" && !idx.urls.length, idx);
  check("sitemap: urlset lists pages, entities decoded", set.urls.join() === "https://s.test/1?a=1&b=2,https://s.test/2", set);
}
check("hreflang codes", ["en", "en-gb", "zh-Hant-TW", "es-419", "x-default"].every(validHreflang) && !["en-uk", "english", "en_GB", ""].some(validHreflang));

// ── Findings and the score ───────────────────────────────────────────────────
{
  const facts = (o: Partial<Parameters<typeof pageFindings>[0]> = {}) => ({ url: "https://s.test/p", status: 200, hops: 0, loop: false, ms: 300, bytes: 2000, isHtml: true, xRobots: "", depth: 1, ...o });
  const good = parsePage(`<html lang="en"><head><title>A perfectly good title</title><meta name="description" content="${"d".repeat(130)}"><meta name="viewport" content="x"><link rel="canonical" href="https://s.test/p"><meta property="og:title" content="t"><meta property="og:image" content="i"></head><body><h1>h</h1>${"word ".repeat(250)}</body></html>`, "https://s.test/p");
  check("findings: a sound page has none", pageFindings(facts(), good, "s.test").length === 0, pageFindings(facts(), good, "s.test"));
  const codes = (f: ReturnType<typeof pageFindings>) => f.map((x) => x.code).sort().join();
  check("findings: a 404 is only a 404", codes(pageFindings(facts({ status: 404 }), null, "s.test")) === "http_4xx");
  check("findings: 5xx, no answer, loop", codes(pageFindings(facts({ status: 503 }), null, "s.test")) === "http_5xx" && codes(pageFindings(facts({ status: 0 }), null, "s.test")) === "no_answer" && codes(pageFindings(facts({ loop: true, status: 301 }), null, "s.test")) === "redirect_loop");
  check("findings: redirect chain and slow", codes(pageFindings(facts({ hops: 2, ms: 2500, isHtml: false }), null, "s.test")) === "redirect_chain,slow_response");
  const bare = parsePage(`<html><head><title>${"T".repeat(70)}</title></head><body>short</body></html>`, "https://s.test/p");
  const fb = codes(pageFindings(facts({ depth: 5 }), bare, "s.test"));
  check("findings: a bare page", fb === "deep_page,missing_canonical,missing_h1,missing_lang,missing_meta_description,missing_og,missing_viewport,thin_content,title_too_long", fb);
  const noidx = parsePage(`<html lang="en"><head><title>A title that is fine</title><meta name="robots" content="noindex"><meta name="viewport" content="x"><meta property="og:title" content="t"><meta property="og:image" content="i"></head><body>x</body></html>`, "https://s.test/p");
  check("findings: noindex is a notice and silences description/H1/thin/canonical", codes(pageFindings(facts(), noidx, "s.test")) === "noindex");
  check("findings: X-Robots-Tag noindex counts", pageFindings(facts({ xRobots: "noindex" }), good, "s.test").some((f) => f.code === "noindex"));
  const other = parsePage(`<html lang="en"><head><title>A perfectly good title</title><link rel="canonical" href="https://elsewhere.test/p"></head><body></body></html>`, "https://s.test/p");
  check("findings: canonical to another site", pageFindings(facts(), other, "s.test").some((f) => f.code === "canonical_other_host"));
  check("findings: canonical on www counts as the same site", !pageFindings(facts(), parsePage(`<head><link rel="canonical" href="https://www.s.test/p"></head>`, "https://s.test/p"), "s.test").some((f) => f.code === "canonical_other_host"));
  check("score: no pages = no score", healthScore(0, 0) === null);
  check("score: share without errors", healthScore(10, 2) === 80 && healthScore(3, 0) === 100 && healthScore(3, 3) === 0);
  check("every finding has a title, a why and a fix", Object.values(ISSUES).every((d) => d.title && d.why && d.fix && ["error", "warning", "notice"].includes(d.severity)));
}

// ── The crawl, on a site held in memory ──────────────────────────────────────
type Route = { status?: number; headers?: Record<string, string>; body?: string };
const H = (title: string, body: string, head = "") =>
  `<!doctype html><html lang="en"><head><title>${title}</title><meta name="viewport" content="width=device-width"><meta name="description" content="${title} — ${"described properly at a length search engines like to show in results".slice(0, 100)}"><meta property="og:title" content="${title}"><meta property="og:image" content="https://www.shop.test/og.jpg">${head}</head><body><h1>${title}</h1>${body}<p>${"filler words for length ".repeat(60)}</p></body></html>`;
const html = (title: string, body: string, head = "") => ({ headers: { "content-type": "text/html; charset=utf-8" }, body: H(title, body, head) });
const go = (to: string, status = 301): Route => ({ status, headers: { location: to } });
const S = "https://www.shop.test";
const site: Record<string, Route> = {
  [`${S}/robots.txt`]: { headers: { "content-type": "text/plain" }, body: `User-agent: *\nDisallow: /private/\nSitemap: ${S}/sitemap.xml\n` },
  "http://www.shop.test/": go(`${S}/`),
  "https://shop.test/": go(`${S}/`),
  [`${S}/sitemap.xml`]: { headers: { "content-type": "application/xml" }, body: `<sitemapindex><sitemap><loc>${S}/sitemap-pages.xml</loc></sitemap><sitemap><loc>https://evil.test/sm.xml</loc></sitemap></sitemapindex>` },
  [`${S}/sitemap-pages.xml`]: { headers: { "content-type": "application/xml" }, body: `<urlset>${["/", "/about/", "/orphan/", "/gone/", "/old", "/noindex/", "/private/in-sitemap"].map((p) => `<url><loc>${S}${p}</loc></url>`).join("")}</urlset>` },
  [`${S}/`]: html("Shop home page", `<a href="/about/">About</a><a href="/blog/">Blog</a><a href="/private/secret">Secret</a><a href="/missing">Missing</a><a href="/old">Old</a><a href="mailto:a@b.test">m</a><a href="https://ext.test/dead">dead</a><a href="https://ext.test/ok">ok</a><a href="https://www.linkedin.com/company/x">li</a><a href="http://10.0.0.1/admin">router</a><a href="/redir-private">rp</a><a href="/files/brochure.pdf">pdf</a><a href="/wp-admin/">admin</a>`, `<link rel="canonical" href="${S}/">`),
  [`${S}/about/`]: html("Same Title For Two", `<a href="/">Home</a><a href="/deep1/">Deeper</a><img src="/x.jpg">`, `<link rel="canonical" href="${S}/about/"><link rel="alternate" hreflang="en" href="${S}/about/"><link rel="alternate" hreflang="de" href="${S}/de/about/"><script type="application/ld+json">{oops</script>`),
  [`${S}/blog/`]: html("Same Title For Two", `<a href="/deep1/" rel="nofollow">d</a><a href="/loop">loop</a><a href="/canon-src/">c</a>`, `<link rel="canonical" href="${S}/blog/"><script src="http://cdn.test/a.js"></script>`),
  [`${S}/de/about/`]: html("Über uns Seite", `<a href="/">Home</a>`, `<link rel="canonical" href="${S}/de/about/"><link rel="alternate" hreflang="de" href="${S}/de/about/">`),
  [`${S}/deep1/`]: html("Deep one page", `<a href="/deep2/">2</a>`, `<link rel="canonical" href="${S}/deep1/">`),
  [`${S}/deep2/`]: html("Deep two page", `<a href="/deep3/">3</a>`, `<link rel="canonical" href="${S}/deep2/">`),
  [`${S}/deep3/`]: html("Deep three page", `<a href="/deep4/">4</a>`, `<link rel="canonical" href="${S}/deep3/">`),
  [`${S}/deep4/`]: html("Deep four page", ``, `<link rel="canonical" href="${S}/deep4/">`),
  [`${S}/canon-src/`]: html("Canonical source page", ``, `<link rel="canonical" href="${S}/canon-gone/">`),
  [`${S}/canon-gone/`]: { status: 404, headers: { "content-type": "text/html" }, body: "nope" },
  [`${S}/missing`]: { status: 404, headers: { "content-type": "text/html" }, body: "nope" },
  [`${S}/old`]: go(`${S}/about/`),
  [`${S}/loop`]: go(`${S}/loop2`, 302),
  [`${S}/loop2`]: go(`${S}/loop`, 302),
  [`${S}/redir-private`]: go("http://127.0.0.1/", 302),
  [`${S}/orphan/`]: html("Orphan page here", ``, `<link rel="canonical" href="${S}/orphan/">`),
  [`${S}/gone/`]: { status: 410, headers: { "content-type": "text/html" }, body: "gone" },
  [`${S}/noindex/`]: html("Noindex page here", ``, `<meta name="robots" content="noindex">`),
  [`${S}/files/brochure.pdf`]: { status: 404 },
  "https://ext.test/dead": { status: 404 },
  "https://ext.test/ok": { status: 200 },
};
const fetched: string[] = [];
const fakeFetch = async (url: string, init: { method: string }) => {
  fetched.push(`${init.method} ${url}`);
  const r = site[url];
  if (!r) return new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
  return new Response(init.method === "HEAD" ? null : (r.body ?? ""), { status: r.status ?? 200, headers: r.headers ?? {} });
};
const vet = async (url: string) => {
  const h = new URL(url).hostname;
  if (/^(10\.|127\.|169\.254\.|192\.168\.)/.test(h) || h === "localhost") throw new Error("that address isn't reachable from here");
};
const deps = { fetch: fakeFetch, vet };

{
  const r = await fetchFollow(deps, `${S}/loop`);
  check("fetch: a redirect loop is caught", r.loop && r.status === 0, r);
  const p = await fetchFollow(deps, `${S}/redir-private`);
  check("fetch: a redirect to a private address is refused at the hop", p.status === 0 && /reachable/.test(p.error ?? "") && !fetched.some((f) => f.includes("127.0.0.1")), p);
  check("crawlable: assets, admin, feeds and searches are not pages", !crawlable(`${S}/a.pdf`, "shop.test") && !crawlable(`${S}/wp-admin/x`, "shop.test") && !crawlable(`${S}/feed/`, "shop.test") && !crawlable(`${S}/?s=x`, "shop.test") && crawlable(`${S}/blog/?page=2`, "shop.test") && !crawlable("https://other.test/", "shop.test"));
}

fetched.length = 0;
const out = await crawlSite(`${S}/`, deps, { maxPages: 50, timeBudgetMs: 60_000 });
const has = (code: string, url?: string, detail?: RegExp) => out.findings.some((f) => f.code === code && (!url || f.url === url) && (!detail || detail.test(f.detail ?? "")));
const page = (u: string) => out.pages.find((p) => p.url === u);
{
  check("crawl: robots-blocked pages are never fetched", !fetched.some((f) => f.includes("/private/")) && out.summary.robots.disallowed === 2, out.summary.robots);
  check("crawl: private addresses never fetched", !fetched.some((f) => /10\.0\.0\.1|127\.0\.0\.1/.test(f)));
  check("crawl: admin and other sites' sitemaps not fetched", !fetched.some((f) => f.includes("/wp-admin") || f.includes("evil.test")));
  check("crawl: social links not fetched", !fetched.some((f) => f.includes("linkedin")));
  check("crawl: depth is clicks from the start", page(`${S}/`)?.depth === 0 && page(`${S}/about/`)?.depth === 1 && page(`${S}/deep1/`)?.depth === 2 && page(`${S}/deep4/`)?.depth === 5, out.pages.map((p) => [p.url, p.depth]));
  check("crawl: a redirect's target is crawled at the same depth", page(`${S}/old`)?.redirectTo === `${S}/about/`);
  check("crawl: sitemap-only pages have no depth", page(`${S}/orphan/`)?.depth === null);
  check("crawl: link crawl finished before the cap", out.summary.crawl.linkComplete && !out.summary.crawl.capped);
  check("crawl: https and www are consolidated", out.summary.https.httpRedirects === true && out.summary.twin?.consolidated === true, [out.summary.https, out.summary.twin]);
  check("crawl: the sitemap index was followed", out.summary.sitemap.urls === 7 && out.summary.sitemap.found.length === 2, out.summary.sitemap);
  check("crawl: inLinks counted (a nofollow link too)", page(`${S}/deep1/`)?.inLinks === 2 && page(`${S}/about/`)?.inLinks === 1, [page(`${S}/deep1/`)?.inLinks, page(`${S}/about/`)?.inLinks]);
  check("crawl: a language version is read, without a click depth", page(`${S}/de/about/`)?.depth === null && !!page(`${S}/de/about/`)?.parsed);

  check("finding: 404 page", has("http_4xx", `${S}/missing`));
  check("finding: broken internal link, on the linking page", has("broken_internal_link", `${S}/`, /\/missing → 404/));
  check("finding: broken link to a file on the site", has("broken_internal_link", `${S}/`, /brochure\.pdf → 404/));
  check("finding: link to a redirect", has("links_to_redirect", `${S}/`, /\/old → /));
  check("finding: a redirect to a private address is a broken link, not a fetch", has("broken_internal_link", `${S}/`, /redir-private → no answer/));
  check("finding: redirect loop", has("redirect_loop", `${S}/loop`) && has("broken_internal_link", `${S}/blog/`, /loop → redirect loop/));
  check("finding: duplicate titles both ways", has("duplicate_title", `${S}/about/`) && has("duplicate_title", `${S}/blog/`));
  check("finding: image without alt", has("img_missing_alt", `${S}/about/`));
  check("finding: invalid JSON-LD", has("invalid_json_ld", `${S}/about/`));
  check("finding: active mixed content", has("mixed_content_active", `${S}/blog/`));
  check("finding: internal nofollow", has("nofollow_internal", `${S}/blog/`));
  check("finding: deep page (more than 3 clicks)", has("deep_page", `${S}/deep3/`) && has("deep_page", `${S}/deep4/`) && !has("deep_page", `${S}/deep2/`));
  check("finding: canonical to a 404", has("canonical_broken", `${S}/canon-src/`, /canon-gone/));
  check("finding: hreflang without return link", has("hreflang_no_return", `${S}/about/`, /de:/));
  check("finding: no x-default", has("hreflang_no_x_default", `${S}/about/`));
  check("finding: sitemap lists a 410 and a redirect", has("sitemap_bad_url", `${S}/gone/`) && has("sitemap_bad_url", `${S}/old`, /redirects/));
  check("finding: sitemap lists a noindex page", has("sitemap_noindex", `${S}/noindex/`));
  check("finding: orphan in the sitemap", has("orphan_in_sitemap", `${S}/orphan/`) && !has("orphan_in_sitemap", `${S}/about/`));
  check("finding: crawled page not in the sitemap", has("not_in_sitemap", `${S}/blog/`) && !has("not_in_sitemap", `${S}/about/`));
  check("finding: broken outbound link; the working one isn't", has("broken_external_link", `${S}/`, /ext\.test\/dead → 404/) && !has("broken_external_link", undefined, /ext\.test\/ok/));
  check("finding: a private outbound address is 'couldn't check', not broken", !has("broken_external_link", undefined, /10\.0\.0\.1/));
  check("finding: no site-wide problems on a sound site", !["no_https", "http_not_redirected", "host_not_consolidated", "robots_blocks_all", "robots_missing", "sitemap_missing"].some((c) => has(c)));
}
{
  const viaApex = await crawlSite("https://shop.test/", deps, { maxPages: 50, timeBudgetMs: 60_000 });
  check("start: a typed address that redirects starts from the real one", viaApex.summary.start === `${S}/` && viaApex.summary.typed === "https://shop.test/" && viaApex.summary.twin?.consolidated === true && !viaApex.findings.some((f) => f.code === "host_not_consolidated"), [viaApex.summary.start, viaApex.summary.twin]);
  check("start: and reads the same pages", viaApex.pages.length === out.pages.length, [viaApex.pages.length, out.pages.length]);
  const hubSite: Record<string, Route> = { "https://hub.test/": html("Hub site home", Array.from({ length: 30 }, (_, i) => `<a href="/p${i}">p</a>`).join("")) };
  for (let i = 0; i < 30; i++) hubSite[`https://hub.test/p${i}`] = html(`Hub page number ${i}`, `<a href="/">home</a><a href="/hub">hub</a>`);
  hubSite["https://hub.test/hub"] = html("The hub page", "");
  const fh = async (url: string, init: { method: string }) => { const r = hubSite[url]; return r ? new Response(init.method === "HEAD" ? null : r.body ?? "", { status: r.status ?? 200, headers: r.headers ?? {} }) : new Response("", { status: 404 }); };
  const hub = await crawlSite("https://hub.test/", { fetch: fh, vet }, { maxPages: 50, timeBudgetMs: 60_000 });
  check("links in: every linking page counts, past 25", hub.pages.find((p) => p.url === "https://hub.test/hub")?.inLinks === 30 && hub.pages.find((p) => p.url === "https://hub.test/")?.inLinks === 30, hub.pages.find((p) => p.url === "https://hub.test/hub")?.inLinks);
}
{
  const capped = await crawlSite(`${S}/`, deps, { maxPages: 3, timeBudgetMs: 60_000 });
  check("cap: stops at the cap and says so", capped.pages.length === 3 && capped.summary.crawl.capped, capped.summary.crawl);
  check("cap: orphans aren't judged on a partial crawl", !capped.findings.some((f) => f.code === "orphan_in_sitemap"));
  check("cap: a link past the cap is still checked for a 404", capped.findings.some((f) => f.code === "broken_internal_link" && /missing/.test(f.detail ?? "")));
}
{
  // A plain-http site with no robots.txt, no sitemap and both hosts answering.
  const plain: Record<string, Route> = {
    "http://plain.test/": html("Plain site home", `<a href="/a">a</a>`),
    "http://plain.test/a": html("Plain page a", ``),
    "http://www.plain.test/": html("Plain site home", ``),
  };
  const f2 = async (url: string, init: { method: string }) => { const r = plain[url]; return r ? new Response(init.method === "HEAD" ? null : r.body ?? "", { status: r.status ?? 200, headers: r.headers ?? {} }) : new Response("", { status: 404 }); };
  const o = await crawlSite("http://plain.test/", { fetch: f2, vet }, { maxPages: 10, timeBudgetMs: 60_000 });
  const c = new Set(o.findings.map((f) => f.code));
  check("site: no https, twin not consolidated, no robots, no sitemap", ["no_https", "host_not_consolidated", "robots_missing", "sitemap_missing"].every((x) => c.has(x as never)), [...c]);
  const blocked = await crawlSite("http://plain.test/", { fetch: async (url, init) => url.endsWith("/robots.txt") ? new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }) : f2(url, init), vet }, { maxPages: 10, timeBudgetMs: 60_000 });
  check("site: robots.txt blocking everything reads nothing and says so", blocked.pages.length === 0 && blocked.findings.some((f) => f.code === "robots_blocks_all"));
}

// ── Page speed ───────────────────────────────────────────────────────────────
{
  const fixture = {
    lighthouseResult: {
      categories: { performance: { score: 0.42 } },
      audits: {
        "largest-contentful-paint": { numericValue: 4200 },
        "cumulative-layout-shift": { numericValue: 0.31 },
        "total-blocking-time": { numericValue: 650 },
        "first-contentful-paint": { numericValue: 1800 },
        "render-blocking-resources": { title: "Eliminate render-blocking resources", score: 0, details: { type: "opportunity", overallSavingsMs: 1200 } },
        "render-blocking-insight": { title: "Eliminate render-blocking resources", score: 0, metricSavings: { LCP: 1100 } },
        "uses-optimized-images": { title: "Efficiently encode images", score: 0.5, details: { type: "opportunity", overallSavingsMs: 300 } },
        "tiny": { title: "Tiny", score: 0, details: { type: "opportunity", overallSavingsMs: 20 } },
      },
    },
    loadingExperience: { origin_fallback: true, metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 9999, category: "SLOW" } } },
    originLoadingExperience: { metrics: { LARGEST_CONTENTFUL_PAINT_MS: { percentile: 3100, category: "AVERAGE" }, INTERACTION_TO_NEXT_PAINT: { percentile: 520, category: "SLOW" }, CUMULATIVE_LAYOUT_SHIFT_SCORE: { percentile: 5, category: "FAST" } }, overall_category: "SLOW" },
  };
  const r = parsePageSpeed("https://s.test/", fixture);
  check("speed: score and lab times", r.score === 42 && r.lab.lcpMs === 4200 && r.lab.cls === 0.31 && r.lab.tbtMs === 650, r);
  check("speed: an origin fallback is read as the whole site's", r.field?.scope === "origin" && r.field.lcp?.p75 === 3100 && r.field.inp?.category === "SLOW" && r.field.cls?.p75 === 0.05, r.field);
  check("speed: savings, largest first, once each, small ones dropped", r.opportunities.length === 2 && /render-blocking.*1\.2 s/.test(r.opportunities[0]) && /encode images/.test(r.opportunities[1]), r.opportunities);
  const f = speedFindings({ state: "ok", results: [r, { ...r, url: "https://s.test/b" }] }, "https://s.test/");
  check("speed: poor real-visitor figures → one site-wide finding; low scores per page", f.filter((x) => x.code === "cwv_poor").length === 1 && f.find((x) => x.code === "cwv_poor")?.url === "https://s.test/" && f.filter((x) => x.code === "perf_low").length === 2, f);
  check("speed: a page's own poor figures are its own", speedFindings({ state: "ok", results: [{ ...r, field: { ...r.field!, scope: "page" } }] }, "https://s.test/").some((x) => x.code === "cwv_poor" && x.url === "https://s.test/"));
  check("speed: API off in the project is named", /isn't turned on/.test(keyRefusal(403, { error: { message: "PageSpeed Insights API has not been used in project 123 before or it is disabled.", status: "PERMISSION_DENIED" } }) ?? ""));
  check("speed: restricted key is named", /restricted/.test(keyRefusal(403, { error: { message: "Requests to this API pagespeedonline method are blocked.", details: [{ reason: "API_KEY_SERVICE_BLOCKED" }] } }) ?? ""));
  check("speed: a Lighthouse failure on one page isn't a key problem", keyRefusal(400, { error: { message: "Lighthouse returned error: FAILED_DOCUMENT_REQUEST" } }) === null);
  check("speed: no key", (await runPageSpeed(["https://s.test/"], "w", { key: "" })).state === "no_key");
  const seen: string[] = [];
  const ok = await runPageSpeed(["https://s.test/", "https://s.test/b"], "w", { key: "k", fetchImpl: (async (u: string, init: RequestInit) => { seen.push(`${u} ${(init.headers as Record<string, string>)["x-goog-api-key"]}`); return new Response(JSON.stringify(fixture), { status: 200 }); }) as typeof fetch });
  check("speed: every page tested; the key goes in a header, never the URL", ok.state === "ok" && ok.results.length === 2 && seen.every((s) => s.endsWith(" k") && !/[?&]key=/.test(s)), seen);
  let calls = 0;
  const refused = await runPageSpeed(["https://s.test/", "https://s.test/b"], "w", { key: "k", fetchImpl: (async () => { calls++; return new Response(JSON.stringify({ error: { message: "API has not been used in project 1 before or it is disabled" } }), { status: 403 }); }) as typeof fetch });
  check("speed: a key refusal stops at the first page and says what to change", refused.state === "key_refused" && calls === 1 && /Google Cloud/.test(refused.message ?? ""), refused);
}

// ── The stored run (throwaway database only) ─────────────────────────────────
const schema = (() => { try { return new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") ?? ""; } catch { return ""; } })();
if (!schema.endsWith("verify")) {
  console.log(`(database part skipped: DATABASE_URL's schema is "${schema || "(none)"}" — it runs only on a throwaway whose name ends in "verify")`);
} else {
  process.env.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString("base64");
  const { db } = await import("../src/lib/db");
  const { runSiteAudit, startSiteAudit, KEEP_AUDITS, parseSummary } = await import("../src/lib/site-audit/run");
  const tag = randomBytes(4).toString("hex");
  const ws = await db.workspace.create({ data: { name: `Site audit ${tag}` } });
  try {
    const a = await db.siteAudit.create({ data: { workspaceId: ws.id, siteUrl: `${S}/` } });
    let progressed = 0;
    await runSiteAudit(a.id, { deps, maxPages: 50, pagespeed: async (urls) => ({ state: "ok", results: urls.map((url) => ({ url, score: 30, lab: { lcpMs: 5000, cls: 0.2, tbtMs: 900, fcpMs: 2000 }, field: null, opportunities: [] })) }), onProgress: async () => { progressed++; } });
    const row = await db.siteAudit.findUniqueOrThrow({ where: { id: a.id } });
    const pages = await db.siteAuditPage.findMany({ where: { auditId: a.id } });
    const issues = await db.siteAuditIssue.findMany({ where: { auditId: a.id } });
    const s = parseSummary(row.summary);
    check("run: done, with a summary", row.status === "done" && !!row.finishedAt && s.crawl?.pages === pages.length && s.pagespeed?.state === "ok", { status: row.status, error: row.error });
    const errPages = pages.filter((p) => p.errors > 0).length;
    check("run: health = pages without an error", row.pagesWithErrors === errPages && row.health === Math.round((100 * (pages.length - errPages)) / pages.length), { health: row.health, errPages, pages: pages.length });
    check("run: severity totals match the stored findings", row.errors === issues.filter((i) => i.severity === "error").length && row.warnings === issues.filter((i) => i.severity === "warning").length);
    check("run: counts per type", s.counts?.http_4xx === issues.filter((i) => i.code === "http_4xx").length && (s.counts?.perf_low ?? 0) >= 1, s.counts);
    check("run: page rows carry their findings", (pages.find((p) => p.url === `${S}/`)?.errors ?? 0) >= 1 && pages.find((p) => p.url === `${S}/old`)?.redirectTo === `${S}/about/`);
    check("run: progress reported", progressed > 0);

    // One live audit per workspace
    const first = await startSiteAudit(ws.id, `${S}/`, null);
    const second = await startSiteAudit(ws.id, `${S}/`, null);
    check("start: one at a time — the second press joins the first", first.started && !second.started && second.auditId === first.auditId, [first, second]);
    await db.job.deleteMany({ where: { refId: `site-audit:${ws.id}` } });
    await db.siteAudit.deleteMany({ where: { id: first.auditId } });

    // Keep the newest 12
    for (let i = 0; i < KEEP_AUDITS + 2; i++) await db.siteAudit.create({ data: { workspaceId: ws.id, siteUrl: `${S}/`, status: "done", createdAt: new Date(Date.now() - (i + 1) * 3_600_000) } });
    const b = await db.siteAudit.create({ data: { workspaceId: ws.id, siteUrl: `${S}/` } });
    await runSiteAudit(b.id, { deps, maxPages: 5, pagespeed: async () => ({ state: "no_key", message: "x", results: [] }) });
    const left = await db.siteAudit.findMany({ where: { workspaceId: ws.id } });
    check("prune: the newest 12 are kept, the new one among them", left.length === KEEP_AUDITS && left.some((x) => x.id === b.id) && left.some((x) => x.id === a.id), left.length);

    // A failure is recorded, not left running
    const c = await db.siteAudit.create({ data: { workspaceId: ws.id, siteUrl: `${S}/` } });
    let threw = false;
    try { await runSiteAudit(c.id, { deps: { fetch: fakeFetch, vet }, maxPages: 5, pagespeed: async () => { throw new Error("boom"); } }); } catch { threw = true; }
    const cr = await db.siteAudit.findUniqueOrThrow({ where: { id: c.id } });
    check("run: a page-speed crash doesn't fail the audit", !threw && cr.status === "done" && parseSummary(cr.summary).pagespeed?.state === "error", { threw, status: cr.status });
  } finally {
    await db.job.deleteMany({ where: { refId: `site-audit:${ws.id}` } }).catch(() => {});
    await db.workspace.delete({ where: { id: ws.id } }).catch(() => {});
    await db.$disconnect();
  }
}

console.log(`${failed ? "✗" : "✓"} site audit eval: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
