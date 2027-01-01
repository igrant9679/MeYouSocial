import { countWords, looksEnglish } from "@/lib/writing-language";
import { trackLabel, trackWordTarget } from "@/lib/blog-templates";
import { articleBrandCheck } from "@/lib/article-brand";
import { namesCheck } from "@/lib/article-notes-text";
import { countMarkers } from "@/lib/citations-extract";
import { editorialChecks, type EditorialContext } from "@/lib/blog-slop";

// Blog pre-publish checks — ported from Spark's lib/checks.ts. Deterministic,
// no LLM: SEO metadata rules, WCAG-flavored content checks on the HTML body,
// and Flesch reading ease. The publish gate (actions/blog.ts) requires all
// `required` checks to pass; advisory ones just render in the panel.

export type CheckResult = {
  id: string;
  label: string;
  pass: boolean;
  required: boolean;
  detail?: string;
};

type PostLike = {
  title: string;
  body: string | null;
  slug: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  focusKeyword: string | null;
  wordCountTarget: number | null;
  contentTier?: number | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  brandCheck?: string | null;
};

const stripTags = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** Lower-cased, runs of spaces made one: how a focus phrase and the text it is looked for in are compared. */
export const keywordText = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * The phrases in a focus keyword, each lower-cased, without repeats. People write
 * several phrases separated by commas (Rank Math, which receives this field, reads it
 * the same way). The checks used to look for the WHOLE text, commas included, so a
 * keyword of two phrases could never be found in a title: LSI Media's article stayed
 * in review for that alone (2026-12-09, the owner's "Yes, fix it"). A check passes
 * when ANY one phrase is found; no phrase at all means no keyword set.
 */
export function focusPhrases(focusKeyword: string | null | undefined): string[] {
  const out: string[] = [];
  for (const part of (focusKeyword ?? "").split(",")) {
    const phrase = keywordText(part);
    if (phrase && !out.includes(phrase)) out.push(phrase);
  }
  return out;
}

/** The first phrase found in any of the texts, or null. */
export function phraseFound(phrases: string[], ...texts: Array<string | null | undefined>): string | null {
  const hay = texts.map(keywordText);
  return phrases.find((p) => hay.some((t) => t.includes(p))) ?? null;
}

/** Why a text has no reading-ease score. */
export const noScoreWhy = (text: string) => (looksEnglish(text) ? "too short to score" : "only English is scored");

/** Flesch reading ease (0–100; higher = easier). Ported from Spark. Null for text that isn't English: the formula is English's. */
export function fleschReadingEase(text: string): number | null {
  if (!looksEnglish(text)) return null;
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0);
  if (words.length < 20 || sentences.length === 0) return null;
  const syllables = words.reduce((acc, w) => {
    const groups = w.replace(/e\b/, "").match(/[aeiouy]+/g);
    return acc + Math.max(1, groups ? groups.length : 1);
  }, 0);
  const score = 206.835 - 1.015 * (words.length / sentences.length) - 84.6 * (syllables / words.length);
  return Math.round(Math.max(0, Math.min(100, score)));
}

/**
 * FR-8 asset gate input. Omitted (e.g. in advisory scoring) means "don't judge
 * the assets" — the publish paths always pass it.
 */
export type AssetGate = {
  /** Workspace policy: when false the image checks render advisory, not blocking. */
  required: boolean;
  images: Array<{
    role: string;
    altText: string | null;
    width: number | null;
    height: number | null;
    status: string;
    branded: boolean;
  }>;
  spec: { featured: { width: number; height: number }; og: { width: number; height: number } };
};

function assetChecks(gate: AssetGate): CheckResult[] {
  const out: CheckResult[] = [];
  for (const role of ["featured", "og"] as const) {
    const label = role === "featured" ? "Featured image" : "Branded OG image";
    const img = gate.images.find((i) => i.role === role);
    const spec = gate.spec[role];
    if (!img) {
      out.push({
        id: `img-${role}`,
        label: `${label} attached (${spec.width}×${spec.height})`,
        pass: false,
        required: gate.required,
        detail: "missing",
      });
      continue;
    }
    // An AI-generated image is not an asset until a human says it is.
    const reviewed = img.status === "approved";
    const sized = img.width === spec.width && img.height === spec.height;
    const hasAlt = !!img.altText?.trim();
    const brandedOk = role !== "og" || img.branded;
    const problems = [
      reviewed ? null : "awaiting human review",
      sized ? null : img.width && img.height ? `${img.width}×${img.height}, needs ${spec.width}×${spec.height}` : "size unknown",
      hasAlt ? null : "no alt text",
      brandedOk ? null : "not marked as branded",
    ].filter(Boolean);
    out.push({
      id: `img-${role}`,
      label: `${label} attached (${spec.width}×${spec.height})`,
      pass: problems.length === 0,
      required: gate.required,
      detail: problems.length ? problems.join("; ") : `${img.width}×${img.height}, alt set`,
    });
  }
  return out;
}

export function runBlogChecks(
  post: PostLike,
  unverifiedCitations: number,
  assets?: AssetGate,
  editorial?: EditorialContext,
): CheckResult[] {
  const body = post.body ?? "";
  const text = stripTags(body);
  const words = countWords(text);
  const phrases = focusPhrases(post.focusKeyword);
  const inTitle = phraseFound(phrases, post.title, post.metaTitle);
  // A keyword of one phrase reads exactly as before; with several, say which was found.
  const titleDetail = !phrases.length
    ? "no keyword set (check passes)"
    : phrases.length === 1
      ? undefined
      : inTitle
        ? `found "${inTitle}"`
        : `none of its ${phrases.length} phrases`;

  const checks: CheckResult[] = [];

  // --- SEO (required) ---------------------------------------------------------
  checks.push({
    id: "meta-title",
    label: "Meta title present, ≤ 60 chars",
    pass: !!post.metaTitle && post.metaTitle.length <= 60,
    required: true,
    detail: post.metaTitle ? `${post.metaTitle.length}/60` : "missing",
  });
  checks.push({
    id: "meta-desc",
    label: "Meta description present, ≤ 155 chars",
    pass: !!post.metaDescription && post.metaDescription.length <= 155,
    required: true,
    detail: post.metaDescription ? `${post.metaDescription.length}/155` : "missing",
  });
  checks.push({
    id: "slug",
    label: "URL slug set (lowercase, hyphenated)",
    pass: !!post.slug && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(post.slug),
    required: true,
    detail: post.slug ?? "missing",
  });
  checks.push({
    id: "kw-title",
    label: "Focus keyword in title or meta title",
    pass: !phrases.length || inTitle !== null,
    required: true,
    detail: titleDetail,
  });
  checks.push({
    id: "kw-body",
    label: "Focus keyword appears in the body",
    pass: !phrases.length || phraseFound(phrases, text) !== null,
    required: false,
  });

  // --- Content / WCAG (body-dependent) ---------------------------------------
  checks.push({
    id: "body",
    label: "Draft body exists",
    pass: words > 0,
    required: true,
  });
  const imgs = body.match(/<img\b[^>]*>/gi) ?? [];
  const imgsMissingAlt = imgs.filter((t) => !/\balt\s*=\s*"[^"]+"/i.test(t)).length;
  checks.push({
    id: "img-alt",
    label: "All images have alt text (WCAG 1.1.1)",
    pass: imgsMissingAlt === 0,
    required: true,
    detail: imgs.length ? `${imgs.length - imgsMissingAlt}/${imgs.length} have alt` : "no images",
  });
  const headings = [...body.matchAll(/<h([1-6])\b/gi)].map((m) => parseInt(m[1], 10));
  const skips = headings.some((h, i) => i > 0 && h > headings[i - 1] + 1);
  checks.push({
    id: "headings",
    label: "Heading levels don't skip (WCAG 1.3.1)",
    pass: !skips,
    required: false,
    detail: headings.length ? `levels: ${headings.join(",")}` : "no headings",
  });

  // --- Assets (FR-8: featured + branded OG required before publish) -----------
  if (assets) checks.push(...assetChecks(assets));

  // --- FR-9 link/label depth + FR-10 anti-slop pre-checks ---------------------
  if (editorial && body) checks.push(...editorialChecks(body, editorial));
  const brand = articleBrandCheck(post, editorial?.brandRules);
  if (brand) checks.push(brand);
  const names = namesCheck(editorial?.unnamed, [post.title, body, post.metaTitle, post.metaDescription, post.ogTitle, post.ogDescription]);
  if (names) checks.push(names);

  // --- Truthfulness (required — Spark hard constraint) ------------------------
  // Every spelling — [Needs Source], [NEEDS CITATION], [NEEDS SOURCE: …] (ART-20).
  const markers = countMarkers(body);
  checks.push({
    id: "needs-source",
    label: "No unresolved [NEEDS SOURCE] markers",
    pass: markers === 0,
    required: true,
    detail: markers ? `${markers} remaining` : undefined,
  });
  checks.push({
    id: "citations",
    label: "All citations verified",
    pass: unverifiedCitations === 0,
    required: true,
    detail: unverifiedCitations ? `${unverifiedCitations} unverified` : undefined,
  });

  // --- Length + readability (advisory) ----------------------------------------
  const target = post.wordCountTarget ?? trackWordTarget(post.contentTier);
  const track = trackLabel(post.contentTier);
  checks.push({
    id: "length",
    label: `Length near target (~${target} words${track ? `, ${track}` : ""})`,
    pass: words >= target * 0.7,
    required: false,
    detail: `${words} words`,
  });
  const flesch = text ? fleschReadingEase(text) : null;
  checks.push({
    id: "readability",
    label: "Readability ≥ 50 (Flesch)",
    pass: flesch === null || flesch >= 50,
    required: false,
    detail: flesch === null ? noScoreWhy(text) : `score ${flesch}`,
  });

  return checks;
}

export function requiredChecksPass(checks: CheckResult[]): boolean {
  return checks.every((c) => !c.required || c.pass);
}

/**
 * What still stops an article being published, given its checks. Without an
 * override: every failing required check. With one covering this text: only
 * what an override can't set aside — a [NEEDS SOURCE] marker (readers would
 * see it, ART-20) and an article with no text at all.
 *
 * ⚠ The ONE answer to "will it publish?" — publishCore refuses on it and every
 * screen, notice and preview says it. They used to ask two different questions:
 * publishing looked for a marker by itself while the pages asked only whether
 * the checks were overridden, so an overridden article with a marker read "Goes
 * out on Wednesday", was skipped every cycle, and nobody was told (LSI Media's,
 * found 2026-12-13).
 */
export function publishStops<C extends { id: string; pass: boolean; required: boolean }>(
  checks: C[], overridden: boolean, body: string | null | undefined,
): C[] {
  const failing = checks.filter((c) => c.required && !c.pass);
  if (!overridden) return failing;
  return failing.filter((c) => c.id === "needs-source" || (c.id === "body" && !body?.trim()));
}
