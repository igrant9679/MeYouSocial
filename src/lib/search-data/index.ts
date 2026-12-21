import { env } from "@/lib/env";
import { readDifficultyAnswer, readQuestionsAnswer, readSerpApiQuestions, type AskedQuestion } from "@/lib/what-to-write";

// Search-data seam: monthly search volume, CPC and competition for a list of
// phrases. This is the "real numbers" side of the keyword strategy — the
// intent/cluster labels next to it are LLM-classified and the page says so.
//
// ⚠ NO MOCK, ON PURPOSE. Web search degrades to a labelled mock because a
// mock link is obviously a mock; a mock search volume is just a number, and
// the house rule is never to invent one. No key → `getSearchDataProvider`
// returns null and every consumer renders a dash with the reason.
//
// Vendors (DB Setting api_key:<vendor> per workspace → platform → env):
//   dataforseo          — `login:password` (Basic auth), Google Ads volume,
//                         up to 1000 phrases per call. docs.dataforseo.com
//   keywordseverywhere  — Bearer key, GKP data, 100 phrases per call, one
//                         credit per phrase returned. keywordseverywhere.com
// DataForSEO is checked first when both are present (bigger batches).
//
// One more, for "People also ask" ONLY (2026-12-21, the owner's "Add SerpApi"):
//   serpapi             — a key from serpapi.com; it reads Google's results page, so it has no volume or difficulty.
// It is never a SearchDataProvider: `getQuestionsSource` asks it first and DataForSEO without it.

export type KeywordMetrics = {
  phrase: string;
  /** Average monthly searches. */
  volume: number | null;
  /** Cost per click, in the currency the vendor was asked for (USD). */
  cpc: number | null;
  /** 0..1 — the vendor's paid-competition index, normalised. */
  competition: number | null;
  /** Oldest → newest, at most 12 months. */
  trend: Array<{ year: number; month: number; volume: number }> | null;
};

export interface SearchDataProvider {
  vendor: SearchDataVendor;
  /** Phrases are lowercased and deduped by the caller; the map is keyed by phrase. */
  metrics(phrases: string[], country: string): Promise<Map<string, KeywordMetrics>>;
  /** Get found, part E: how hard each phrase is to reach page one for, 0–100. DataForSEO only. */
  difficulty?(phrases: string[], country: string): Promise<Map<string, number | null>>;
  /** Get found, part E: Google's "People also ask" questions for one phrase. Asked through `getQuestionsSource`. */
  questions?(phrase: string, country: string): Promise<AskedQuestion[]>;
}

export type SearchDataVendor = "dataforseo" | "keywordseverywhere";
export const SEARCH_DATA_VENDORS: readonly SearchDataVendor[] = ["dataforseo", "keywordseverywhere"];

/** Countries both vendors understand. Code = Keywords Everywhere's `country`
 *  (and our setting value); name = DataForSEO's `location_name`. */
export const SEARCH_DATA_COUNTRIES: ReadonlyArray<{ code: string; name: string }> = [
  { code: "us", name: "United States" },
  { code: "gb", name: "United Kingdom" },
  { code: "ca", name: "Canada" },
  { code: "au", name: "Australia" },
  { code: "ie", name: "Ireland" },
  { code: "nz", name: "New Zealand" },
  { code: "in", name: "India" },
  { code: "za", name: "South Africa" },
  { code: "de", name: "Germany" },
  { code: "fr", name: "France" },
  { code: "es", name: "Spain" },
  { code: "it", name: "Italy" },
  { code: "nl", name: "Netherlands" },
  { code: "br", name: "Brazil" },
  { code: "mx", name: "Mexico" },
];
export const DEFAULT_SEARCH_DATA_COUNTRY = "us";

export function isSearchDataCountry(code: string): boolean {
  return SEARCH_DATA_COUNTRIES.some((c) => c.code === code);
}

// ── Key resolution ───────────────────────────────────────────────────────────

async function resolveKeys(workspaceId?: string | null): Promise<Record<SearchDataVendor | "serpapi", string>> {
  const { getSetting } = await import("@/lib/settings");
  const [dataforseo, ke, serpapi] = await Promise.all([
    getSetting("api_key:dataforseo", workspaceId),
    getSetting("api_key:keywordseverywhere", workspaceId),
    getSetting("api_key:serpapi", workspaceId),
  ]);
  return {
    dataforseo: dataforseo || env.DATAFORSEO_AUTH,
    keywordseverywhere: ke || env.KEYWORDS_EVERYWHERE_API_KEY,
    serpapi: serpapi || env.SERPAPI_API_KEY,
  };
}

/** The workspace's search-data provider, or null when no key resolves. */
export async function getSearchDataProvider(workspaceId?: string | null): Promise<SearchDataProvider | null> {
  const keys = await resolveKeys(workspaceId);
  if (keys.dataforseo) return dataForSeoProvider(keys.dataforseo);
  if (keys.keywordseverywhere) return keywordsEverywhereProvider(keys.keywordseverywhere);
  return null;
}

/** Who answers "Questions people ask". */
export type QuestionsSource = { vendor: "dataforseo" | "serpapi"; questions(phrase: string, country: string): Promise<AskedQuestion[]> };

/**
 * SerpApi whenever its key resolves (the owner's "SerpApi first", 2026-12-21: its searches are already paid for), else
 * DataForSEO, else null. ⚠ A refusal (no searches left, a bad key) is said, never quietly sent to the other one: which
 * account pays for a lookup is decided by the keys, not by a failure.
 */
export async function getQuestionsSource(workspaceId?: string | null): Promise<QuestionsSource | null> {
  const keys = await resolveKeys(workspaceId);
  if (keys.serpapi) return serpApiQuestions(keys.serpapi);
  if (keys.dataforseo) return { vendor: "dataforseo", questions: dataForSeoProvider(keys.dataforseo).questions! };
  return null;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? parseFloat(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
};
const clamp01 = (n: number | null): number | null => (n == null ? null : Math.max(0, Math.min(1, n)));

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

async function readJson(res: Response, vendor: string): Promise<unknown> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${vendor} ${res.status}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${vendor} returned non-JSON: ${text.slice(0, 120)}`);
  }
}

// ── DataForSEO ───────────────────────────────────────────────────────────────
// POST /v3/keywords_data/google_ads/search_volume/live — one task, up to 1000
// keywords (≤80 chars each). Result rows: keyword, search_volume, cpc,
// competition ("LOW"|"MEDIUM"|"HIGH"), competition_index (0..100),
// monthly_searches [{year, month, search_volume}].

function dataForSeoProvider(auth: string): SearchDataProvider {
  const basic = Buffer.from(auth, "utf8").toString("base64");
  return {
    vendor: "dataforseo",
    async metrics(phrases, country) {
      const out = new Map<string, KeywordMetrics>();
      const location = SEARCH_DATA_COUNTRIES.find((c) => c.code === country)?.name ?? "United States";
      for (const batch of chunk(phrases.filter((p) => p.length <= 80), 1000)) {
        const res = await fetch("https://api.dataforseo.com/v3/keywords_data/google_ads/search_volume/live", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Basic ${basic}` },
          body: JSON.stringify([{ keywords: batch, location_name: location, language_code: "en" }]),
          signal: AbortSignal.timeout(60_000),
        });
        const json = (await readJson(res, "DataForSEO")) as {
          status_code?: number; status_message?: string;
          tasks?: Array<{ status_code?: number; status_message?: string; result?: Array<Record<string, unknown>> | null }>;
        };
        const task = json.tasks?.[0];
        if (!task) throw new Error(`DataForSEO: ${json.status_message ?? "no task in the response"}`);
        // 20000 = ok. Anything else is the vendor refusing (bad login, no
        // funds, a malformed task) — say so rather than storing nothing silently.
        if (task.status_code !== 20000) throw new Error(`DataForSEO: ${task.status_message ?? `status ${task.status_code}`}`);
        for (const row of task.result ?? []) {
          const phrase = String(row.keyword ?? "").toLowerCase();
          if (!phrase) continue;
          const months = Array.isArray(row.monthly_searches) ? (row.monthly_searches as Array<Record<string, unknown>>) : [];
          const trend = months
            .map((m) => ({ year: num(m.year) ?? 0, month: num(m.month) ?? 0, volume: num(m.search_volume) ?? 0 }))
            .filter((m) => m.year && m.month)
            .sort((a, b) => a.year - b.year || a.month - b.month)
            .slice(-12);
          out.set(phrase, {
            phrase,
            volume: num(row.search_volume),
            cpc: num(row.cpc),
            competition: clamp01(num(row.competition_index) == null ? null : (num(row.competition_index) as number) / 100),
            trend: trend.length ? trend : null,
          });
        }
      }
      return out;
    },
    // Labs bulk_keyword_difficulty (docs.dataforseo.com/v3/dataforseo_labs/google/bulk_keyword_difficulty/live):
    // up to 1000 phrases a call, countries only. $0.012 a call + $0.00012 a keyword (read 2026-12-20).
    async difficulty(phrases, country) {
      const out = new Map<string, number | null>();
      const location = SEARCH_DATA_COUNTRIES.find((c) => c.code === country)?.name ?? "United States";
      for (const batch of chunk(phrases.filter((p) => p.length <= 80), 1000)) {
        const res = await fetch("https://api.dataforseo.com/v3/dataforseo_labs/google/bulk_keyword_difficulty/live", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Basic ${basic}` },
          body: JSON.stringify([{ keywords: batch, location_name: location, language_code: "en" }]),
          signal: AbortSignal.timeout(60_000),
        });
        for (const [k, v] of readDifficultyAnswer(await readJson(res, "DataForSEO"))) out.set(k, v);
      }
      return out;
    },
    // SERP google/organic/live/advanced (the "regular" one leaves People also ask out), one results page, and one
    // click into the box for the questions it opens. $0.002 + at most $0.00015 a click (read 2026-12-20).
    async questions(phrase, country) {
      const location = SEARCH_DATA_COUNTRIES.find((c) => c.code === country)?.name ?? "United States";
      const res = await fetch("https://api.dataforseo.com/v3/serp/google/organic/live/advanced", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Basic ${basic}` },
        body: JSON.stringify([{ keyword: phrase.slice(0, 700), location_name: location, language_code: "en", device: "desktop", depth: 10, people_also_ask_click_depth: 1 }]),
        signal: AbortSignal.timeout(90_000),
      });
      return readQuestionsAnswer(await readJson(res, "DataForSEO"));
    },
  };
}

// ── Keywords Everywhere ──────────────────────────────────────────────────────
// POST /v1/get_keyword_data — form-encoded kw[] (≤100), country, currency,
// dataSource=gkp. Rows: keyword, vol, cpc {currency, value}, competition
// (0..1), trend [{month: "Jan", year, value}]. One credit per keyword returned.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function keywordsEverywhereProvider(apiKey: string): SearchDataProvider {
  return {
    vendor: "keywordseverywhere",
    async metrics(phrases, country) {
      const out = new Map<string, KeywordMetrics>();
      for (const batch of chunk(phrases, 100)) {
        const body = new URLSearchParams();
        for (const p of batch) body.append("kw[]", p);
        body.set("country", country);
        body.set("currency", "usd");
        body.set("dataSource", "gkp");
        const res = await fetch("https://api.keywordseverywhere.com/v1/get_keyword_data", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Bearer ${apiKey}` },
          body,
          signal: AbortSignal.timeout(60_000),
        });
        const json = (await readJson(res, "Keywords Everywhere")) as { data?: Array<Record<string, unknown>>; error?: string };
        if (json.error) throw new Error(`Keywords Everywhere: ${json.error}`);
        for (const row of json.data ?? []) {
          const phrase = String(row.keyword ?? "").toLowerCase();
          if (!phrase) continue;
          const cpc = row.cpc && typeof row.cpc === "object" ? num((row.cpc as Record<string, unknown>).value) : num(row.cpc);
          const rawTrend = Array.isArray(row.trend) ? (row.trend as Array<Record<string, unknown>>) : [];
          const trend = rawTrend
            .map((t) => {
              const m = typeof t.month === "string" ? MONTHS.indexOf(t.month.slice(0, 3).toLowerCase()) + 1 : num(t.month) ?? 0;
              return { year: num(t.year) ?? 0, month: m, volume: num(t.value) ?? 0 };
            })
            .filter((m) => m.year && m.month)
            .sort((a, b) => a.year - b.year || a.month - b.month)
            .slice(-12);
          out.set(phrase, { phrase, volume: num(row.vol), cpc, competition: clamp01(num(row.competition)), trend: trend.length ? trend : null });
        }
      }
      return out;
    },
  };
}

// ── SerpApi: "People also ask" only ───────────────────────────────────────────
// GET /search.json?engine=google — `related_questions[]` {question, link}. One search of the account's plan (failed
// and cached ones are free there). Country names are the same as DataForSEO's: all fifteen checked against
// serpapi.com/locations.json on 2026-12-21. ⚠ The key can only travel in the address, so no error may carry the address,
// and the key is cut out of anything the vendor says back.

function serpApiQuestions(apiKey: string): QuestionsSource {
  return {
    vendor: "serpapi",
    async questions(phrase, country) {
      const place = SEARCH_DATA_COUNTRIES.find((c) => c.code === country) ?? SEARCH_DATA_COUNTRIES[0]!;
      const params = new URLSearchParams({
        engine: "google", q: phrase.slice(0, 700), location: place.name, gl: place.code, hl: "en", device: "desktop", api_key: apiKey,
      });
      const res = await fetch(`https://serpapi.com/search.json?${params}`, { signal: AbortSignal.timeout(90_000) });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        /* said below, as the status */
      }
      try {
        return readSerpApiQuestions(json, res.status);
      } catch (e) {
        throw new Error((e instanceof Error ? e.message : String(e)).split(apiKey).join("•••"));
      }
    },
  };
}

/** Human label for a vendor id, for the page and the audit trail. */
export function searchDataVendorLabel(vendor: SearchDataVendor | "serpapi" | string): string {
  return vendor === "dataforseo" ? "DataForSEO" : vendor === "keywordseverywhere" ? "Keywords Everywhere" : vendor === "serpapi" ? "SerpApi" : vendor;
}
