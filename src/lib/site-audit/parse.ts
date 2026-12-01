/**
 * Site audit (2026-12-01): reading what a page, a robots.txt and a sitemap say —
 * the way a search engine reads them, without running anything. Pure functions,
 * no network: lib/site-audit/crawl.ts fetches, this reads.
 *
 * HTML is read with tag scans, not a DOM: the app carries no HTML parser, and an
 * audit needs only tags and attributes, never layout. Script, style, template
 * and comment bodies are blanked first, so a "<title>" inside a script or a
 * commented-out canonical never counts.
 */

import { parseSocialHead } from "@/lib/live-head";

const NAMED: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", middot: "·", bull: "•", copy: "©", reg: "®", trade: "™",
};
/** Entities in text or an attribute: numeric and the common named ones. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d{1,7});/g, (m, d: string) => { const n = Number(d); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; })
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => { const n = parseInt(h, 16); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; })
    .replace(/&([a-z]{2,8});/gi, (m, name: string) => NAMED[name.toLowerCase()] ?? m);
}

/** One attribute of a tag's source text, decoded; undefined when absent, "" when empty. */
export function attr(tag: string, name: string): string | undefined {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i");
  const m = tag.match(re);
  if (!m) {
    // A bare attribute (`<img alt>`) is present and empty.
    return new RegExp(`\\s${name}(?=[\\s/>])`, "i").test(tag) ? "" : undefined;
  }
  return decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim();
}

/** The page with script/style/template/noscript bodies and comments blanked (kept the same length, so offsets agree). */
function blankInert(html: string): string {
  const blank = (m: string) => m.replace(/[^\n]/g, " ");
  return html
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/<(script|style|template|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (m) => {
      // Keep the opening tag (a JSON-LD <script> is read separately, from the raw page).
      const open = m.match(/^<[^>]*>/)?.[0] ?? "";
      return open + blank(m.slice(open.length));
    });
}

export type PageLink = { href: string; nofollow: boolean };

export type HreflangLink = { lang: string; href: string };

export type ParsedPage = {
  title: string | null;
  titleCount: number;
  metaDescription: string | null;
  descriptionCount: number;
  /** From <meta name="robots"> and <meta name="googlebot">, lower-case. */
  robots: string;
  canonical: string | null;
  canonicalCount: number;
  lang: string | null;
  viewport: boolean;
  h1: string[];
  ogTitle: string | null;
  ogImage: string | null;
  twitterCard: string | null;
  hreflang: HreflangLink[];
  /** Every <a href> resolved against the page (and its <base>), fragments dropped, http(s) only. */
  links: PageLink[];
  /** <img> with no alt attribute at all (alt="" is a decorative image, and correct). */
  imagesMissingAlt: string[];
  images: number;
  /** http:// resources on an https page: active ones (scripts, styles, frames) are blocked by browsers. */
  mixedActive: string[];
  mixedPassive: string[];
  jsonLd: { valid: number; invalid: number; types: string[] };
  words: number;
  /** <meta http-equiv="refresh"> target, when the page redirects that way. */
  metaRefresh: string | null;
};

/** Resolve an href against the page; null for mailto:, tel:, javascript:, data: and anything unparsable. */
export function resolveHref(href: string, base: URL): string | null {
  const h = href.trim();
  if (!h || /^(mailto|tel|javascript|data|sms|ftp|file):/i.test(h) || h.startsWith("#")) return null;
  try {
    const u = new URL(h, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

/** Read one HTML page. `pageUrl` is the address it was served from (after redirects). */
export function parsePage(html: string, pageUrl: string): ParsedPage {
  const src = html.length > 3_000_000 ? html.slice(0, 3_000_000) : html;
  const doc = blankInert(src);
  const headEnd = doc.search(/<\/head\s*>/i);
  const head = headEnd >= 0 ? doc.slice(0, headEnd) : doc;
  let base: URL;
  try {
    base = new URL(pageUrl);
  } catch {
    base = new URL("https://invalid.invalid/");
  }
  const baseTag = head.match(/<base\b[^>]*>/i)?.[0];
  const baseHref = baseTag ? attr(baseTag, "href") : undefined;
  if (baseHref) {
    try { base = new URL(baseHref, base); } catch { /* keep the page's own */ }
  }

  const titles = [...head.matchAll(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/gi)].map((m) => decodeEntities(m[1]).replace(/\s+/g, " ").trim());
  const social = parseSocialHead(head + "</head>");

  let metaDescription: string | null = null;
  let descriptionCount = 0;
  const robots: string[] = [];
  let viewport = false;
  let metaRefresh: string | null = null;
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const name = (attr(tag, "name") ?? "").toLowerCase();
    const content = attr(tag, "content");
    if (name === "description") {
      descriptionCount++;
      if (metaDescription === null) metaDescription = (content ?? "").replace(/\s+/g, " ").trim();
    } else if (name === "robots" || name === "googlebot") {
      if (content) robots.push(content.toLowerCase());
    } else if (name === "viewport") {
      viewport = true;
    }
    if ((attr(tag, "http-equiv") ?? "").toLowerCase() === "refresh" && content) {
      const target = content.match(/url\s*=\s*['"]?([^'";]+)/i)?.[1];
      if (target) metaRefresh = resolveHref(target, base);
    }
  }

  const canonicals: string[] = [];
  const hreflang: HreflangLink[] = [];
  const mixedActive: string[] = [];
  const mixedPassive: string[] = [];
  const https = base.protocol === "https:";
  for (const m of doc.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
    const href = attr(tag, "href");
    if (!href) continue;
    if (rel.includes("canonical") && m.index! < (headEnd >= 0 ? headEnd : Infinity)) {
      const r = resolveHref(href, base);
      if (r) canonicals.push(r);
    }
    if (rel.includes("alternate")) {
      const lang = attr(tag, "hreflang");
      const r = resolveHref(href, base);
      if (lang && r) hreflang.push({ lang: lang.toLowerCase(), href: r });
    }
    if (https && rel.includes("stylesheet") && /^http:\/\//i.test(href)) mixedActive.push(href);
  }

  const htmlTag = doc.match(/<html\b[^>]*>/i)?.[0];
  const lang = htmlTag ? attr(htmlTag, "lang") || null : null;

  const body = headEnd >= 0 ? doc.slice(headEnd) : doc;
  const h1 = [...body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/gi)].map((m) => decodeEntities(m[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());

  const links: PageLink[] = [];
  for (const m of body.matchAll(/<a\b[^>]*>/gi)) {
    const tag = m[0];
    const href = attr(tag, "href");
    if (href === undefined) continue;
    const r = resolveHref(href, base);
    if (!r) continue;
    const rel = (attr(tag, "rel") ?? "").toLowerCase();
    links.push({ href: r, nofollow: /\bnofollow\b/.test(rel) });
  }

  const imagesMissingAlt: string[] = [];
  let images = 0;
  for (const m of body.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    images++;
    const srcAttr = attr(tag, "src") ?? attr(tag, "data-src") ?? "";
    if (attr(tag, "alt") === undefined) imagesMissingAlt.push(resolveHref(srcAttr, base) ?? (srcAttr || "(no src)"));
    if (https && /^http:\/\//i.test(srcAttr)) mixedPassive.push(srcAttr);
  }
  if (https) {
    for (const m of doc.matchAll(/<(script|iframe)\b[^>]*>/gi)) {
      const s = attr(m[0], "src");
      if (s && /^http:\/\//i.test(s)) mixedActive.push(s);
    }
    for (const m of body.matchAll(/<(video|audio|source)\b[^>]*>/gi)) {
      const s = attr(m[0], "src");
      if (s && /^http:\/\//i.test(s)) mixedPassive.push(s);
    }
  }

  // JSON-LD is read from the RAW page: blankInert emptied every script body.
  const jsonLd = { valid: 0, invalid: 0, types: [] as string[] };
  for (const m of src.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try {
      const data = JSON.parse(m[1].trim());
      jsonLd.valid++;
      const collect = (v: unknown) => {
        if (Array.isArray(v)) { v.forEach(collect); return; }
        if (v && typeof v === "object") {
          const o = v as Record<string, unknown>;
          const t = o["@type"];
          if (typeof t === "string") jsonLd.types.push(t);
          else if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && jsonLd.types.push(x));
          if (Array.isArray(o["@graph"])) collect(o["@graph"]);
        }
      };
      collect(data);
    } catch {
      jsonLd.invalid++;
    }
  }
  jsonLd.types = [...new Set(jsonLd.types)];

  const text = decodeEntities(body.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const words = text ? text.split(" ").filter((w) => /[\p{L}\p{N}]/u.test(w)).length : 0;

  return {
    title: titles[0] || null,
    titleCount: titles.length,
    metaDescription: metaDescription || null,
    descriptionCount,
    robots: robots.join(", "),
    canonical: canonicals[0] ?? null,
    canonicalCount: canonicals.length,
    lang,
    viewport,
    h1,
    ogTitle: social.ogTitle,
    ogImage: social.ogImage,
    twitterCard: social.twitterCard,
    hreflang,
    links,
    imagesMissingAlt,
    images,
    mixedActive: [...new Set(mixedActive)],
    mixedPassive: [...new Set(mixedPassive)],
    jsonLd,
    words,
    metaRefresh,
  };
}

/** True when a robots directive (meta or X-Robots-Tag) says not to index. */
export function saysNoindex(directives: string): boolean {
  return /\b(noindex|none)\b/i.test(directives);
}

// ── robots.txt ───────────────────────────────────────────────────────────────

export type RobotsRules = { allow: string[]; disallow: string[]; sitemaps: string[] };

/**
 * The rules for every crawler (`User-agent: *`) and the Sitemap lines. A group
 * naming our own agent would win, but nobody writes one; Google's precedence
 * applies below: the longest matching rule wins, Allow on a tie.
 */
export function parseRobots(text: string): RobotsRules {
  const out: RobotsRules = { allow: [], disallow: [], sitemaps: [] };
  let agents: string[] = [];
  let inRules = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === "sitemap") { if (value) out.sitemaps.push(value); continue; }
    if (field === "user-agent") {
      if (inRules) { agents = []; inRules = false; }
      agents.push(value.toLowerCase());
      continue;
    }
    if (field === "allow" || field === "disallow") {
      inRules = true;
      if (!agents.includes("*")) continue;
      if (field === "disallow" && !value) continue; // "Disallow:" = everything allowed
      (field === "allow" ? out.allow : out.disallow).push(value);
    }
  }
  return out;
}

function ruleMatches(rule: string, path: string): number {
  // * = any run of characters, $ at the end = the end of the path.
  const anchored = rule.endsWith("$");
  const body = anchored ? rule.slice(0, -1) : rule;
  const re = new RegExp("^" + body.split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + (anchored ? "$" : ""));
  return re.test(path) ? body.length : -1;
}

/** Whether robots.txt lets any crawler fetch this path (path + query). */
export function robotsAllows(rules: RobotsRules, pathAndQuery: string): boolean {
  let best = -1;
  let allowed = true;
  for (const r of rules.disallow) { const n = ruleMatches(r, pathAndQuery); if (n > best) { best = n; allowed = false; } }
  for (const r of rules.allow) { const n = ruleMatches(r, pathAndQuery); if (n >= best && n >= 0) { best = n; allowed = true; } }
  return allowed;
}

// ── Sitemaps ─────────────────────────────────────────────────────────────────

/** A sitemap's page URLs, or — for a sitemap index — the sitemaps it lists. */
export function parseSitemap(xml: string): { urls: string[]; sitemaps: string[] } {
  const locs = (block: string) => [...block.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]).trim());
  const sitemaps: string[] = [];
  for (const m of xml.matchAll(/<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi)) sitemaps.push(...locs(m[1]));
  const urls: string[] = [];
  for (const m of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) urls.push(...locs(m[1]));
  return { urls, sitemaps };
}

// ── Language codes (hreflang) ────────────────────────────────────────────────

/** hreflang values Google accepts: x-default, or an ISO 639-1 language with an optional ISO 3166-1 region or script. */
export function validHreflang(code: string): boolean {
  if (code === "x-default") return true;
  return /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i.test(code) && !/^[a-z]{2,3}-(uk)$/i.test(code);
}
