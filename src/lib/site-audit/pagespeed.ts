/**
 * Page speed for the site audit (2026-12-01): Google PageSpeed Insights — a
 * Lighthouse run on a mid-range phone (the lab score) plus, when Chrome has
 * enough visits, what real visitors measured over 28 days (Core Web Vitals:
 * LCP, INP, CLS).
 *
 * ⚠ It needs a key. The keyless allowance is shared by every caller on the
 * internet and was exhausted when this was built (429 "Queries per day" on the
 * first call). The key is the platform's Google Cloud key — the YouTube Data
 * key on Settings → Keys (platform-managed: it reads public data and is not
 * bound to a channel; a site's speed is public data too). PageSpeed Insights
 * must be turned on in that key's Google Cloud project; a key that can't call
 * it is NAMED with what to change, never shown as a slow site. Sent as a
 * header, so it never sits in a URL or a log.
 */

export type FieldMetric = { p75: number; category: "FAST" | "AVERAGE" | "SLOW" | null };

export type PageSpeedResult = {
  url: string;
  /** Lighthouse performance 0–100; null when Lighthouse couldn't score it. */
  score: number | null;
  lab: { lcpMs: number | null; cls: number | null; tbtMs: number | null; fcpMs: number | null };
  /** Real visitors (Chrome UX Report), this page or — `scope: "origin"` — the whole site. Null when Chrome has too few visits. */
  field: { scope: "page" | "origin"; lcp: FieldMetric | null; inp: FieldMetric | null; cls: FieldMetric | null; overall: string | null } | null;
  /** Lighthouse's biggest savings, largest first. */
  opportunities: string[];
  error?: string;
};

export type PageSpeedRun = {
  state: "ok" | "no_key" | "key_refused" | "error" | "skipped";
  message?: string;
  results: PageSpeedResult[];
};

type Psi = {
  error?: { code?: number; message?: string; status?: string; details?: Array<{ reason?: string }>; errors?: Array<{ reason?: string }> };
  lighthouseResult?: {
    runtimeError?: { code?: string; message?: string };
    categories?: { performance?: { score?: number | null } };
    audits?: Record<string, PsiAudit>;
  };
  loadingExperience?: Experience;
  originLoadingExperience?: Experience;
};
// Lighthouse 12 marks savings on `details.overallSavingsMs` ("opportunity" audits); 13's insight audits on `metricSavings`.
type PsiAudit = { numericValue?: number; title?: string; score?: number | null; metricSavings?: { LCP?: number; FCP?: number }; details?: { type?: string; overallSavingsMs?: number } };
const savingsMs = (a: PsiAudit) => Math.max(a.details?.overallSavingsMs ?? 0, a.metricSavings?.LCP ?? 0, a.metricSavings?.FCP ?? 0);

type Experience = { metrics?: Record<string, { percentile?: number; category?: string }>; overall_category?: string; origin_fallback?: boolean };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function metric(e: Experience | undefined, key: string, scale = 1): FieldMetric | null {
  const m = e?.metrics?.[key];
  const p = num(m?.percentile);
  if (p === null) return null;
  const c = m?.category;
  return { p75: p / scale, category: c === "FAST" || c === "AVERAGE" || c === "SLOW" ? c : null };
}

function field(e: Experience | undefined, scope: "page" | "origin"): PageSpeedResult["field"] {
  if (!e?.metrics || !Object.keys(e.metrics).length) return null;
  return {
    scope,
    lcp: metric(e, "LARGEST_CONTENTFUL_PAINT_MS"),
    inp: metric(e, "INTERACTION_TO_NEXT_PAINT"),
    // The API reports CLS ×100 (5 = 0.05).
    cls: metric(e, "CUMULATIVE_LAYOUT_SHIFT_SCORE", 100),
    overall: e.overall_category ?? null,
  };
}

/** Read one PageSpeed Insights answer. Exported for the eval. */
export function parsePageSpeed(url: string, j: Psi): PageSpeedResult {
  const lh = j.lighthouseResult;
  const audits = lh?.audits ?? {};
  const rawScore = num(lh?.categories?.performance?.score);
  const page = j.loadingExperience && !j.loadingExperience.origin_fallback ? field(j.loadingExperience, "page") : null;
  // One fix can appear twice (a 12-style audit and its 13-style insight): the same title counts once.
  const seen = new Set<string>();
  const opportunities = Object.values(audits)
    .filter((a) => a.title && a.score !== 1 && savingsMs(a) >= 100)
    .sort((a, b) => savingsMs(b) - savingsMs(a))
    .filter((a) => !seen.has(a.title!) && !!seen.add(a.title!))
    .slice(0, 3)
    .map((a) => `${a.title} (about ${(savingsMs(a) / 1000).toFixed(1)} s)`);
  return {
    url,
    score: rawScore === null ? null : Math.round(rawScore * 100),
    lab: {
      lcpMs: num(audits["largest-contentful-paint"]?.numericValue),
      cls: num(audits["cumulative-layout-shift"]?.numericValue),
      tbtMs: num(audits["total-blocking-time"]?.numericValue),
      fcpMs: num(audits["first-contentful-paint"]?.numericValue),
    },
    field: page ?? field(j.originLoadingExperience, "origin"),
    opportunities,
    ...(lh?.runtimeError?.code && lh.runtimeError.code !== "NO_ERROR" ? { error: `Lighthouse couldn't load the page (${lh.runtimeError.code}).` } : {}),
  };
}

/** A refusal that means the KEY can't call PageSpeed (every page would fail the same way), with what to change. */
export function keyRefusal(status: number, j: Psi): string | null {
  const msg = j.error?.message ?? "";
  const reasons = [...(j.error?.details ?? []), ...(j.error?.errors ?? [])].map((d) => d.reason ?? "").join(" ");
  if (/SERVICE_DISABLED|accessNotConfigured|has not been used in project|is disabled/i.test(`${msg} ${reasons}`)) {
    return "The PageSpeed Insights API isn't turned on in the Google Cloud project that holds the platform's Google key. Turn it on in Google Cloud Console → APIs & Services → Library → \"PageSpeed Insights API\" (free), then run the audit again.";
  }
  if (/API_KEY_SERVICE_BLOCKED|API_KEY_HTTP_REFERRER_BLOCKED|API_KEY_IP_ADDRESS_BLOCKED|are blocked/i.test(`${msg} ${reasons}`)) {
    return "The platform's Google key is restricted to other APIs. In Google Cloud Console → Credentials, add \"PageSpeed Insights API\" to the key's allowed APIs.";
  }
  if (/API key not valid|API_KEY_INVALID/i.test(`${msg} ${reasons}`)) return "Google says the platform's Google key isn't valid. Check it on Settings → Keys (YouTube Data API).";
  if (status === 429) return "Google's PageSpeed allowance for the key is used up for today. It resets daily.";
  return null;
}

/**
 * Test up to `urls.length` pages, one at a time (each takes 10–40 s). Stops at
 * the first answer that says the key itself can't call PageSpeed.
 */
export async function runPageSpeed(urls: string[], workspaceId: string, opts: { fetchImpl?: typeof fetch; key?: string } = {}): Promise<PageSpeedRun> {
  if (!urls.length) return { state: "skipped", message: "No page answered, so there was nothing to test.", results: [] };
  let key = opts.key;
  if (key === undefined) {
    const { getApiKey } = await import("@/lib/llm/keys");
    key = await getApiKey("youtube", workspaceId).catch(() => "");
  }
  if (!key) return { state: "no_key", message: "Page speed needs the platform's Google key (Settings → Keys → YouTube Data API) with PageSpeed Insights turned on in its Google Cloud project.", results: [] };
  const doFetch = opts.fetchImpl ?? fetch;
  const results: PageSpeedResult[] = [];
  for (const url of urls) {
    const q = new URLSearchParams({ url, strategy: "mobile", category: "performance" });
    try {
      const res = await doFetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(90_000) });
      const j = (await res.json().catch(() => ({}))) as Psi;
      if (!res.ok) {
        const refused = keyRefusal(res.status, j);
        if (refused) return { state: "key_refused", message: refused, results };
        results.push({ url, score: null, lab: { lcpMs: null, cls: null, tbtMs: null, fcpMs: null }, field: null, opportunities: [], error: (j.error?.message ?? `PageSpeed answered ${res.status}`).slice(0, 300) });
        continue;
      }
      results.push(parsePageSpeed(url, j));
    } catch (e) {
      results.push({ url, score: null, lab: { lcpMs: null, cls: null, tbtMs: null, fcpMs: null }, field: null, opportunities: [], error: e instanceof Error && e.name === "TimeoutError" ? "PageSpeed took longer than 90 seconds." : `Couldn't reach PageSpeed: ${e instanceof Error ? e.message : String(e)}` });
    }
  }
  const scored = results.some((r) => !r.error);
  return scored ? { state: "ok", results } : { state: "error", message: results[0]?.error ?? "PageSpeed answered nothing usable.", results };
}

/** The field measure's verdict in words, Google's thresholds. */
export const FIELD_LABEL: Record<NonNullable<FieldMetric["category"]>, string> = { FAST: "good", AVERAGE: "needs work", SLOW: "poor" };
