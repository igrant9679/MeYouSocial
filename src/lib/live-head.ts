/**
 * What the live article page actually tells Facebook, LinkedIn and X (E-ART-05).
 *
 * Publishing uploads the OG image to the WordPress media library and maps it to
 * the SEO plugin's og:image field (ART-06), and the read-back says the field
 * was STORED — but stored is not shown: a theme without wp_head, a page cache
 * serving the old copy, or a second SEO plugin can all leave the page's <head>
 * with a different image or none. So after a publish the page itself is read
 * and its social tags are checked against what we sent.
 *
 * ⚠ Only a page on the connected site's own host is fetched — the same trust
 * the WordPress connection already has (the REST calls go to that host), and
 * every redirect hop must stay on it too. Nothing else is ever requested.
 */

export type SocialHead = {
  ogImage: string | null;
  ogUrl: string | null;
  ogTitle: string | null;
  twitterCard: string | null;
  twitterImage: string | null;
  canonical: string | null;
  /** For a link card (the composer's preview): what the page says about itself. */
  ogDescription?: string | null;
  ogSiteName?: string | null;
  /** The page's <title>, when it has no og:title. */
  title?: string | null;
  /** The page's own `<meta name="description">` — what Google may show under the title (get found, part A). */
  metaDescription?: string | null;
};

export type HeadCheck = { tag: string; state: "ok" | "warn" | "missing"; note: string };

export type LiveHead = {
  at: string;
  url: string;
  error?: string;
  head?: SocialHead;
  checks?: HeadCheck[];
};

const NAMED: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", middot: "·", bull: "•", copy: "©", reg: "®", trade: "™",
};
/** Entities in a tag's value: numeric (&#124; &#x7c;) and the named ones titles use. An unknown name is left as written. */
const decode = (s: string) =>
  s
    .replace(/&#(\d{1,7});/g, (m, d: string) => { const n = Number(d); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; })
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => { const n = parseInt(h, 16); return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; })
    .replace(/&([a-z]{2,8});/gi, (m, name: string) => NAMED[name.toLowerCase()] ?? m)
    .trim();

/** The social tags in a page's <head> (or the whole page, when it has no closing head). */
export function parseSocialHead(html: string): SocialHead {
  const end = html.search(/<\/head>/i);
  const head = end >= 0 ? html.slice(0, end) : html.slice(0, 200_000);
  const metas = new Map<string, string>();
  for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1] ?? "").toLowerCase();
    const content = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
    // The first one wins — that is the one the networks read.
    if (key && content !== undefined && !metas.has(key)) metas.set(key, decode(content));
  }
  let canonical: string | null = null;
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    if (/\brel\s*=\s*["']canonical["']/i.test(m[0])) {
      canonical = decode(m[0].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1] ?? "") || null;
      break;
    }
  }
  const get = (k: string) => metas.get(k) || null;
  return {
    ogImage: get("og:image") ?? get("og:image:url") ?? get("og:image:secure_url"),
    ogUrl: get("og:url"),
    ogTitle: get("og:title"),
    twitterCard: get("twitter:card"),
    twitterImage: get("twitter:image") ?? get("twitter:image:src"),
    canonical,
    ogDescription: get("og:description") ?? get("twitter:description") ?? get("description"),
    ogSiteName: get("og:site_name"),
    title: decode(head.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1] ?? "") || null,
    metaDescription: get("description"),
  };
}

/** What Publisher sent the site's SEO plugin as the title and description Google is meant to show. */
export type SeoExpected = { title: string; description: string | null };

/** Compared as a reader would: entities decoded, one kind of quote and dash, single spaces, any case. */
export const seoText = (s: string) =>
  s
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[‐‑‒–—―]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** "…" or "..." at the end, and what came before it. */
const withoutEllipsis = (s: string) => s.replace(/\s*(?:…|\.\.\.)$/, "").trim();

/** The separators themes and SEO plugins put between a title and the site's name ("-" only with spaces round it). */
const SEPARATOR = /^\s+[|\-·•»]\s+\S|^\s*[|·•»]\s*\S/;

/**
 * Does the page's `<title>` say what was sent? Yes when it is the title, or the title with the site's name after
 * (or before) a separator — "How to X | LSI Media". `cut` when the page shows only the start of it (Squirrly cut
 * LSI's titles mid-sentence for weeks before 18 Dec 2026).
 */
export function titleVerdict(page: string | null | undefined, sent: string): "same" | "cut" | "missing" | "different" {
  if (!page?.trim()) return "missing";
  const p = seoText(page);
  const s = seoText(sent);
  if (!s) return "same";
  if (p === s) return "same";
  if (p.startsWith(s) && SEPARATOR.test(p.slice(s.length))) return "same";
  if (p.endsWith(s)) {
    const before = p.slice(0, p.length - s.length).trimEnd();
    if (before && /(?:\s-|[|·•»])$/.test(before)) return "same";
  }
  // The start of the title, cut — with or without an ellipsis, and the site name may still follow.
  const head = withoutEllipsis(p.split(/\s+[|·•»~]\s+/)[0] ?? p);
  if (head.length >= 12 && head.length < s.length && s.startsWith(head)) return "cut";
  return "different";
}

/** The same for the meta description: exact, or the start of it with an ellipsis. */
export function descriptionVerdict(page: string | null | undefined, sent: string): "same" | "cut" | "missing" | "different" {
  if (!page?.trim()) return "missing";
  const p = seoText(page);
  const s = seoText(sent);
  if (!s || p === s) return "same";
  const head = withoutEllipsis(p);
  if (head.length >= 20 && head.length < s.length && s.startsWith(head)) return "cut";
  return "different";
}

const quoteShort = (s: string, n = 90) => `“${s.length > n ? `${s.slice(0, n - 1)}…` : s}”`;

/**
 * Judge the page's title and description against what Publisher sent (get found, part A, 2026-12-19). Tags
 * `title` and `meta description` — the Inbox and the Website page read those two by name (`SEO_TAGS`).
 */
export function judgeSeoHead(head: SocialHead, expected: SeoExpected): HeadCheck[] {
  const out: HeadCheck[] = [];
  const t = titleVerdict(head.title, expected.title);
  out.push(
    t === "same"
      ? { tag: "title", state: "ok", note: "The SEO title Publisher wrote." }
      : t === "missing"
        ? { tag: "title", state: "missing", note: `The page has no <title>, so Google makes one up. Publisher wrote ${quoteShort(expected.title)}.` }
        : t === "cut"
          ? { tag: "title", state: "warn", note: `The page shows Google only the start of it: ${quoteShort(head.title ?? "")}. Publisher wrote ${quoteShort(expected.title)}.` }
          : { tag: "title", state: "warn", note: `The page shows Google ${quoteShort(head.title ?? "")}, not the SEO title Publisher wrote (${quoteShort(expected.title)}).` },
  );
  if (expected.description?.trim()) {
    const d = descriptionVerdict(head.metaDescription, expected.description);
    out.push(
      d === "same"
        ? { tag: "meta description", state: "ok", note: "The description Publisher wrote." }
        : d === "missing"
          ? { tag: "meta description", state: "missing", note: "The page has no meta description, so Google writes its own snippet from the text." }
          : d === "cut"
            ? { tag: "meta description", state: "warn", note: `The page has only the start of the description Publisher wrote: ${quoteShort(head.metaDescription ?? "", 120)}.` }
            : { tag: "meta description", state: "warn", note: `The page's description is ${quoteShort(head.metaDescription ?? "", 120)}, not the one Publisher wrote.` },
    );
  }
  return out;
}

/** The two checks that are about what Google shows, by tag. */
export const SEO_TAGS = ["title", "meta description"] as const;

/** A stored live check's title/description checks that aren't right — empty when they are, or weren't checked. */
export function seoChecksOff(live: { checks?: HeadCheck[] | null } | null | undefined): HeadCheck[] {
  return (live?.checks ?? []).filter((c) => (SEO_TAGS as readonly string[]).includes(c.tag) && c.state !== "ok");
}

/** The file an image URL names, without WordPress's "-1200x630" size suffix. */
export function imageStem(url: string | null | undefined): string {
  if (!url) return "";
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/)[0];
  }
  const file = decodeURIComponent(path.split("/").pop() ?? "").toLowerCase();
  return file.replace(/\.[a-z0-9]+$/, "").replace(/-\d+x\d+$/, "").replace(/-scaled$/, "");
}

const sameUrl = (a: string | null, b: string | null) => {
  const n = (u: string | null) => (u ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
  return !!a && !!b && n(a) === n(b);
};

/**
 * Judge the page against what was sent. `ogImageUrl` is the public image the
 * publish put in the media library (null when the article had none — then the
 * plugin's own choice, usually the featured image, is fine).
 */
export function judgeSocialHead(head: SocialHead, expected: { ogImageUrl: string | null; permalink: string }): HeadCheck[] {
  const out: HeadCheck[] = [];
  if (!head.ogImage) {
    out.push({ tag: "og:image", state: "missing", note: "The page has no og:image — shares show a text-only card, or whatever picture the network guesses. The site's SEO plugin (or theme) isn't printing it." });
  } else if (expected.ogImageUrl && imageStem(head.ogImage) !== imageStem(expected.ogImageUrl)) {
    out.push({ tag: "og:image", state: "warn", note: `The page shows a different image (${head.ogImage}) from the OG image this publish uploaded — another plugin may be overriding it, or a page cache is serving an older copy.` });
  } else {
    out.push({ tag: "og:image", state: "ok", note: expected.ogImageUrl ? "The OG image this publish uploaded." : "The site's own choice (no OG image was sent, so it uses the featured image)." });
  }
  if (!head.ogUrl) out.push({ tag: "og:url", state: "missing", note: "No og:url — networks fall back to the address that was shared, so the same article can count as several links." });
  else if (!sameUrl(head.ogUrl, expected.permalink) && !sameUrl(head.ogUrl, head.canonical)) out.push({ tag: "og:url", state: "warn", note: `og:url points elsewhere (${head.ogUrl}).` });
  else out.push({ tag: "og:url", state: "ok", note: "Points at the article." });
  if (!head.twitterCard) out.push({ tag: "twitter:card", state: "missing", note: "No twitter:card — X shows a bare link. Yoast and Rank Math print one when their X/Twitter card setting is on." });
  else if (head.twitterCard !== "summary_large_image") out.push({ tag: "twitter:card", state: "warn", note: `"${head.twitterCard}" — a small square card. "summary_large_image" shows the picture full width.` });
  else out.push({ tag: "twitter:card", state: "ok", note: "Large image card." });
  return out;
}

const sameHost = (a: URL, b: URL) => a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, "");

/**
 * Read the live page and judge its social tags — and, given `seo` (what was sent to the site's SEO plugin), its
 * title and description too. Never throws: a page that can't be read comes back with `error` and no checks.
 */
export async function checkLiveHead(link: string, siteBaseUrl: string, ogImageUrl: string | null, seo?: SeoExpected | null): Promise<LiveHead> {
  const at = new Date().toISOString();
  let url: URL;
  let site: URL;
  try {
    url = new URL(link);
    site = new URL(siteBaseUrl);
  } catch {
    return { at, url: link, error: "The article's address isn't a valid URL." };
  }
  if (!/^https?:$/.test(url.protocol) || !sameHost(url, site)) {
    return { at, url: link, error: `The article isn't on the connected site (${site.hostname}), so it isn't read.` };
  }
  try {
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(url, { redirect: "manual", headers: { "user-agent": "facebookexternalhit/1.1 (MeYouSocial live check)", accept: "text/html" }, signal: AbortSignal.timeout(15_000) });
      const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!loc) break;
      await res.body?.cancel().catch(() => {});
      const next = new URL(loc, url);
      if (!sameHost(next, site)) return { at, url: link, error: `The page redirects off the site (${next.hostname}), so it isn't followed.` };
      url = next;
      res = null;
    }
    if (!res) return { at, url: link, error: "Too many redirects." };
    if (!res.ok) return { at, url: link, error: `The page answered ${res.status}.` };
    const html = (await res.text()).slice(0, 1_000_000);
    const head = parseSocialHead(html);
    const checks = [...(seo ? judgeSeoHead(head, seo) : []), ...judgeSocialHead(head, { ogImageUrl, permalink: link })];
    return { at, url: url.toString(), head, checks };
  } catch (e) {
    return { at, url: link, error: e instanceof Error && e.name === "TimeoutError" ? "The page took longer than 15 seconds." : `Couldn't read the page: ${e instanceof Error ? e.message : String(e)}` };
  }
}
