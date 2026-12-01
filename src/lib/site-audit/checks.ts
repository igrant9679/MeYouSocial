/**
 * Site audit (2026-12-01): every finding the audit can make — its weight, its
 * name, why it matters and what fixes it — and the rules that find them on one
 * page. The site-wide ones (duplicates, sitemap, hreflang return links) are
 * found in crawl.ts once every page is in. Pure: safe to import from the page.
 *
 * Severity decides the health score: an ERROR is something broken for a visitor
 * or a search engine (a 404, a broken link, a page with no title); a WARNING
 * costs rankings or clicks; a NOTICE is worth a look but often deliberate.
 */

import { saysNoindex, validHreflang, type ParsedPage } from "@/lib/site-audit/parse";

export type Severity = "error" | "warning" | "notice";

export type IssueDef = { severity: Severity; title: string; why: string; fix: string };

export const ISSUES = {
  // ── Site-wide ──
  no_https: { severity: "error", title: "The site doesn't load over HTTPS", why: "Browsers mark plain-HTTP pages \"Not secure\" and Google prefers the HTTPS version.", fix: "Install a certificate (most hosts do it free) and redirect every http:// address to https://." },
  http_not_redirected: { severity: "warning", title: "http:// doesn't redirect to https://", why: "Both versions answer, so links and rankings are split between two copies of every page.", fix: "Add a permanent (301) redirect from http:// to https:// at the host or in the site's settings." },
  host_not_consolidated: { severity: "warning", title: "www and non-www both answer", why: "The same pages are served at two addresses, which splits links between them.", fix: "Pick one and 301-redirect the other to it." },
  robots_blocks_all: { severity: "error", title: "robots.txt blocks the whole site", why: "\"Disallow: /\" for every crawler tells search engines not to read any page.", fix: "Remove the \"Disallow: /\" line (WordPress: Settings → Reading → untick \"Discourage search engines\")." },
  robots_missing: { severity: "notice", title: "No robots.txt", why: "Not required, but it's where crawlers look for the sitemap.", fix: "Add a robots.txt with a Sitemap: line (SEO plugins write one for you)." },
  sitemap_missing: { severity: "warning", title: "No XML sitemap found", why: "A sitemap tells search engines every page you want found, including ones few pages link to.", fix: "Turn on the sitemap in your SEO plugin (or WordPress's own at /wp-sitemap.xml) and list it in robots.txt." },
  // ── A page's own answer ──
  http_4xx: { severity: "error", title: "Page not found (4xx)", why: "Visitors and search engines reach a dead end.", fix: "Restore the page, or 301-redirect the address to the closest live page and fix the links to it." },
  http_5xx: { severity: "error", title: "Server error (5xx)", why: "The page failed to load; repeated errors make Google crawl less and drop the page.", fix: "Check the host's error log for this address." },
  no_answer: { severity: "error", title: "No answer", why: "The page timed out or the connection failed.", fix: "Check the page loads; a slow server or a firewall blocking crawlers can cause this." },
  redirect_chain: { severity: "warning", title: "Redirect chain", why: "Each extra hop slows the visit and loses a little of the link's value.", fix: "Point the first address straight at the final one." },
  redirect_loop: { severity: "error", title: "Redirect loop or too many redirects", why: "The page never loads.", fix: "Find the two rules sending the address back and forth and remove one." },
  slow_response: { severity: "warning", title: "Slow to answer", why: "Took over 2 seconds to deliver the page — visitors leave, and Google crawls slow sites less.", fix: "Turn on page caching and check the host; the Page speed card below breaks down what's slow." },
  large_html: { severity: "notice", title: "Very large page", why: "Over 1 MB of HTML before images — slow on phones.", fix: "Look for inlined data, huge menus or page-builder bloat." },
  // ── What the page tells search engines ──
  missing_title: { severity: "error", title: "No title", why: "The title is the blue link in Google; without one Google makes one up.", fix: "Give the page a unique, descriptive title (your SEO plugin's title field)." },
  duplicate_title: { severity: "warning", title: "Same title as another page", why: "Google can't tell the pages apart and may show the wrong one.", fix: "Give each page its own title." },
  title_too_long: { severity: "warning", title: "Title over 60 characters", why: "Google cuts long titles off in results.", fix: "Keep the important words in the first 60 characters." },
  title_too_short: { severity: "notice", title: "Title under 15 characters", why: "A very short title says little about the page.", fix: "Describe what the page offers." },
  multiple_titles: { severity: "warning", title: "More than one title tag", why: "Usually two plugins printing a title; Google picks one.", fix: "Turn off the title in the theme or the second plugin." },
  missing_meta_description: { severity: "warning", title: "No meta description", why: "Google writes its own snippet from the page, often a poor one.", fix: "Write a one- or two-sentence summary (120–160 characters)." },
  duplicate_meta_description: { severity: "warning", title: "Same meta description as another page", why: "Identical snippets make results look alike and lower clicks.", fix: "Write one per page." },
  meta_description_length: { severity: "notice", title: "Meta description too short or too long", why: "Under 70 characters says little; over 160 is cut off.", fix: "Aim for 120–160 characters." },
  missing_h1: { severity: "warning", title: "No H1 heading", why: "The H1 tells readers and search engines what the page is about.", fix: "Give the page one main heading." },
  multiple_h1: { severity: "notice", title: "More than one H1", why: "Not wrong, but one clear main heading reads better.", fix: "Keep one H1; make the others H2." },
  noindex: { severity: "notice", title: "Not to be indexed (noindex)", why: "The page asks search engines not to list it — right for thank-you and login pages, wrong anywhere else.", fix: "If the page should be found, remove noindex (SEO plugin → Advanced / robots settings)." },
  missing_canonical: { severity: "notice", title: "No canonical link", why: "A canonical says which address is the page's real one, so copies with tracking codes don't compete.", fix: "SEO plugins add it automatically; check it's turned on." },
  canonical_other_host: { severity: "warning", title: "Canonical points to another site", why: "The page tells Google another site's copy is the real one, so this one won't rank.", fix: "Point the canonical at this page's own address unless the copy is deliberate." },
  canonical_broken: { severity: "error", title: "Canonical points to a broken or redirecting page", why: "Google is told the real page is one that doesn't load or moves on.", fix: "Point the canonical at the page's final, live address." },
  multiple_canonicals: { severity: "warning", title: "More than one canonical", why: "Conflicting canonicals are ignored, so neither counts.", fix: "Usually two SEO plugins — keep one." },
  missing_viewport: { severity: "warning", title: "Not set up for phones (no viewport tag)", why: "Without it phones show a shrunken desktop page, and Google ranks by the phone version.", fix: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> (any modern theme has it)." },
  missing_lang: { severity: "notice", title: "No language declared", why: "<html lang> tells browsers and screen readers the page's language.", fix: "Set it in the theme or WordPress's site language." },
  missing_og: { severity: "notice", title: "No social share tags", why: "Without og:title and og:image, shared links show a bare or guessed card.", fix: "Your SEO plugin's social settings add them." },
  invalid_json_ld: { severity: "warning", title: "Structured data that doesn't parse", why: "A JSON-LD block with a syntax error is ignored, so no rich results.", fix: "Check it in Google's Rich Results Test and fix the block (often a plugin or a hand-edited snippet)." },
  thin_content: { severity: "notice", title: "Little text (under 200 words)", why: "Short pages rarely rank for anything — fine for a contact page, not for an article.", fix: "Add useful content, or noindex the page if it isn't meant to rank." },
  img_missing_alt: { severity: "warning", title: "Images without alt text", why: "Screen readers can't describe them and image search can't index them.", fix: "Describe each image in its alt text (empty alt=\"\" is right for purely decorative images)." },
  mixed_content_active: { severity: "error", title: "Scripts or styles loaded over http://", why: "Browsers block them on an HTTPS page, so parts of the page break.", fix: "Change those addresses to https://." },
  mixed_content_passive: { severity: "warning", title: "Images or media loaded over http://", why: "Browsers show the page as not fully secure.", fix: "Change those addresses to https:// (a search-replace plugin fixes old ones)." },
  // ── Links ──
  broken_internal_link: { severity: "error", title: "Links to a broken page on the site", why: "Visitors hit a dead end, and the link's value is lost.", fix: "Update or remove the link." },
  links_to_redirect: { severity: "notice", title: "Links to an address that redirects", why: "Each visit takes an extra hop.", fix: "Link to the final address." },
  broken_external_link: { severity: "warning", title: "Links to a broken page on another site", why: "Dead outbound links look neglected to readers and to Google.", fix: "Update the link or remove it." },
  nofollow_internal: { severity: "notice", title: "Internal links marked nofollow", why: "Nofollow on your own links stops them passing value to your pages.", fix: "Remove rel=\"nofollow\" from links to your own site." },
  deep_page: { severity: "notice", title: "More than 3 clicks from the start page", why: "Pages buried deep are crawled less often and get less link value.", fix: "Link to them from a category, menu or related article." },
  // ── Sitemap ──
  sitemap_bad_url: { severity: "warning", title: "Sitemap lists a broken or redirecting address", why: "A sitemap should list only live, final addresses; Google trusts a messy one less.", fix: "Remove or update the address (SEO plugins regenerate the sitemap on their own once the page is fixed)." },
  sitemap_noindex: { severity: "warning", title: "Sitemap lists a noindex page", why: "The sitemap says \"find this\" and the page says \"don't list me\".", fix: "Remove the noindex, or drop the page from the sitemap." },
  orphan_in_sitemap: { severity: "warning", title: "In the sitemap, but no page links to it", why: "Search engines may find it, but readers never will, and it gets no link value.", fix: "Link to it from a related page or a category." },
  not_in_sitemap: { severity: "notice", title: "Indexable page missing from the sitemap", why: "Found by following links, but the sitemap doesn't list it.", fix: "Check the SEO plugin includes this page type in the sitemap." },
  // ── hreflang (sites in more than one language) ──
  hreflang_bad_code: { severity: "warning", title: "Invalid hreflang language code", why: "Google ignores hreflang it can't read (\"en-uk\" is a common slip — it's \"en-gb\").", fix: "Use ISO codes: a language (en), optionally a region (en-gb), or x-default." },
  hreflang_broken: { severity: "error", title: "hreflang points to a broken page", why: "The language version Google is told about doesn't load.", fix: "Fix the address or remove that alternate." },
  hreflang_no_return: { severity: "warning", title: "hreflang without a return link", why: "Google uses a language pair only when both pages point to each other.", fix: "Add the matching hreflang on the other page." },
  hreflang_no_self: { severity: "notice", title: "hreflang set doesn't include the page itself", why: "Each page should list itself among its alternates.", fix: "Add the page's own language and address to its set." },
  hreflang_no_x_default: { severity: "notice", title: "No x-default hreflang", why: "x-default says which version to show visitors whose language isn't listed.", fix: "Add an x-default alternate, usually the main language or a language picker." },
  // ── Page speed (Google PageSpeed Insights) ──
  cwv_poor: { severity: "warning", title: "Core Web Vitals poor for real visitors", why: "Chrome users' own measurements say this page is slow or jumpy — a Google ranking signal.", fix: "See which measure is poor in the Page speed card; images, fonts and third-party scripts are the usual causes." },
  perf_low: { severity: "warning", title: "Low page speed score (under 50)", why: "Google's lab test on a mid-range phone finds the page slow.", fix: "Compress images, defer scripts and turn on caching; the PageSpeed report lists what to fix first." },
} as const satisfies Record<string, IssueDef>;

export type IssueCode = keyof typeof ISSUES;

export const isIssueCode = (c: string): c is IssueCode => Object.prototype.hasOwnProperty.call(ISSUES, c);

export const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, notice: 2 };

export const SEVERITY_LABEL: Record<Severity, string> = { error: "Errors", warning: "Warnings", notice: "Notices" };

export type Finding = { code: IssueCode; url: string; detail?: string };

/** What crawl.ts knows about one page beyond its HTML. */
export type PageFacts = {
  url: string;
  status: number;
  hops: number;
  loop: boolean;
  ms: number;
  bytes: number;
  isHtml: boolean;
  xRobots: string;
  depth: number | null;
};

const cut = (s: string, n = 140) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** The findings one page makes about itself. `site` is the audited host, www-less. */
export function pageFindings(f: PageFacts, p: ParsedPage | null, site: string): Finding[] {
  const out: Finding[] = [];
  const add = (code: IssueCode, detail?: string) => out.push({ code, url: f.url, ...(detail ? { detail } : {}) });
  if (f.loop) { add("redirect_loop"); return out; }
  if (f.status === 0) { add("no_answer"); return out; }
  if (f.status >= 500) { add("http_5xx", `answered ${f.status}`); return out; }
  if (f.status >= 400) { add("http_4xx", `answered ${f.status}`); return out; }
  if (f.hops > 1) add("redirect_chain", `${f.hops} redirects`);
  if (f.ms > 2000) add("slow_response", `${(f.ms / 1000).toFixed(1)} s`);
  if (!f.isHtml || !p) return out;
  if (f.bytes > 1_000_000) add("large_html", `${(f.bytes / 1_048_576).toFixed(1)} MB`);

  const noindex = saysNoindex(`${p.robots} ${f.xRobots}`);
  if (noindex) add("noindex", p.robots || `X-Robots-Tag: ${f.xRobots}`);

  if (!p.title) add("missing_title");
  else {
    if (p.title.length > 60) add("title_too_long", `${p.title.length} characters: "${cut(p.title, 90)}"`);
    if (p.title.length < 15) add("title_too_short", `"${p.title}"`);
  }
  if (p.titleCount > 1) add("multiple_titles", `${p.titleCount} title tags`);
  if (!noindex) {
    if (!p.metaDescription) add("missing_meta_description");
    else if (p.metaDescription.length < 70 || p.metaDescription.length > 160) add("meta_description_length", `${p.metaDescription.length} characters`);
    if (p.h1.length === 0) add("missing_h1");
    if (p.words < 200) add("thin_content", `${p.words} words`);
    if (!p.canonical) add("missing_canonical");
  }
  if (p.h1.length > 1) add("multiple_h1", `${p.h1.length} H1 headings`);
  if (p.canonicalCount > 1) add("multiple_canonicals", `${p.canonicalCount} canonical links`);
  if (p.canonical) {
    try {
      const h = new URL(p.canonical).hostname.toLowerCase().replace(/^www\./, "");
      if (h !== site) add("canonical_other_host", p.canonical);
    } catch { /* resolveHref only keeps parsable addresses */ }
  }
  if (!p.viewport) add("missing_viewport");
  if (!p.lang) add("missing_lang");
  if (!p.ogTitle || !p.ogImage) add("missing_og", [!p.ogTitle && "og:title", !p.ogImage && "og:image"].filter(Boolean).join(" and ") + " missing");
  if (p.jsonLd.invalid > 0) add("invalid_json_ld", `${p.jsonLd.invalid} block${p.jsonLd.invalid === 1 ? "" : "s"}`);
  if (p.imagesMissingAlt.length) add("img_missing_alt", `${p.imagesMissingAlt.length} of ${p.images}: ${cut(p.imagesMissingAlt.slice(0, 3).join(", "))}`);
  if (p.mixedActive.length) add("mixed_content_active", cut(p.mixedActive.slice(0, 3).join(", ")));
  if (p.mixedPassive.length) add("mixed_content_passive", `${p.mixedPassive.length}: ${cut(p.mixedPassive.slice(0, 3).join(", "))}`);
  if (f.depth !== null && f.depth > 3) add("deep_page", `${f.depth} clicks`);
  if (p.hreflang.length) {
    const bad = p.hreflang.filter((h) => !validHreflang(h.lang));
    if (bad.length) add("hreflang_bad_code", bad.map((h) => h.lang).join(", "));
    if (!p.hreflang.some((h) => h.lang === "x-default")) add("hreflang_no_x_default");
    const self = f.url.replace(/\/$/, "");
    if (!p.hreflang.some((h) => h.href.replace(/\/$/, "") === self)) add("hreflang_no_self");
  }
  return out;
}

/**
 * The health score: the share of the pages checked that have no error. Measured
 * — a site with no pages read has no score (null), never 0 or 100.
 */
export function healthScore(pagesChecked: number, pagesWithErrors: number): number | null {
  if (pagesChecked <= 0) return null;
  return Math.round((100 * (pagesChecked - pagesWithErrors)) / pagesChecked);
}
