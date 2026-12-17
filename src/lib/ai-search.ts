import { db } from "@/lib/db";
import { setWorkspaceSetting } from "@/lib/settings";
import { keySessionsOf, metricNum } from "@/lib/key-events";
import type { Ga4VisitRow, KeyEventRead } from "@/lib/social-visits";
import type { GscRow } from "@/lib/analytics/gsc";

/**
 * AI search and every page of the site (2026-12-17, Publisher roadmap steps 1c and 1d).
 *
 * Two snapshots of the last 28 days, each REPLACED whole by a normal sync (never summed across syncs), like the
 * searches (E-MEA-08) and the social visits (E-MEA-07):
 *
 * - **AiVisit** — sessions an AI assistant sent (ChatGPT, Perplexity, Gemini, Copilot, Claude…), recognised by GA4's
 *   session source on the same landing page × source report the social visits read. One request, two pickers.
 * - **SearchPage** — Search Console's clicks, impressions and position for EVERY page of the site (not only
 *   Publisher's articles — the content audit reads it), with the same pages' clicks and impressions in Google's AI
 *   features (`scope: "generativeAi"`; Google gives no position there, and has the data from 18 May 2026). The AI read
 *   is its own try: when Google refuses it, the pages are still kept, their AI columns stay null, and the reason is
 *   kept under `analytics:ai_search` for the pages that show it.
 */

export const AI_WINDOW_DAYS = 28;
export const MAX_SEARCH_PAGES = 25_000;
export const AI_SEARCH_KEY = "analytics:ai_search";
export const AI_VISITS_KEY = "analytics:ai_visits";
/** Google's AI figures start on this day; a window before it has nothing to ask for. */
export const GENERATIVE_AI_FROM = "2026-05-18";

/** The assistants by the sources GA4 reports for them (a referrer host, or the utm_source an assistant adds). */
const ASSISTANT_SOURCES: Array<[RegExp, string]> = [
  [/^(chatgpt\.com|chat\.openai\.com|chatgpt|openai|openai\.com)$/, "chatgpt"],
  [/^(perplexity\.ai|perplexity)$/, "perplexity"],
  [/^(gemini\.google\.com|bard\.google\.com|gemini)$/, "gemini"],
  [/^(copilot\.microsoft\.com|copilot\.cloud\.microsoft|edgeservices\.bing\.com|copilot)$/, "copilot"],
  [/^(claude\.ai|claude)$/, "claude"],
  [/^(chat\.deepseek\.com|deepseek\.com|deepseek)$/, "deepseek"],
  [/^(grok\.com|grok)$/, "grok"],
  [/^(meta\.ai)$/, "meta-ai"],
  [/^(chat\.mistral\.ai|mistral\.ai)$/, "mistral"],
];

export const ASSISTANT_LABEL: Record<string, string> = {
  chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", copilot: "Copilot", claude: "Claude",
  deepseek: "DeepSeek", grok: "Grok", "meta-ai": "Meta AI", mistral: "Mistral",
};

/** A GA4 session source as one assistant's name, or null when it isn't an AI assistant. */
export function assistantOfSource(source: string): string | null {
  const s = source.trim().toLowerCase().replace(/^www\./, "");
  for (const [re, name] of ASSISTANT_SOURCES) if (re.test(s)) return name;
  return null;
}

export type AiVisitRow = { page: string; assistant: string; sessions: number; engaged: number; keyEvents: number | null; keySessions: number | null };

/**
 * The AI assistants' rows of the visit report, page spellings merged (`pageKey`). Dimensions: landingPage,
 * sessionSource, sessionMedium, sessionCampaignName; metrics: sessions, engagedSessions[, keyEvents,
 * sessionKeyEventRate]. Pure, for the sync and its check.
 */
export function pickAiVisitRows(rows: Ga4VisitRow[], pageKey: (raw: string) => string, ke?: KeyEventRead): AiVisitRow[] {
  const merged = new Map<string, AiVisitRow>();
  for (const r of rows) {
    const [rawPage, rawSource = ""] = r.dimensions;
    if (!rawPage) continue;
    const assistant = assistantOfSource(rawSource);
    if (!assistant) continue;
    const page = pageKey(rawPage);
    const k = `${page}\u0000${assistant}`;
    const cur = merged.get(k) ?? { page, assistant, sessions: 0, engaged: 0, keyEvents: null, keySessions: null };
    const sessions = metricNum(r.metrics[0]);
    cur.sessions += sessions;
    cur.engaged += metricNum(r.metrics[1]);
    if (ke && !ke.none && r.metrics.length >= 4) {
      cur.keyEvents = (cur.keyEvents ?? 0) + metricNum(r.metrics[2]);
      cur.keySessions = (cur.keySessions ?? 0) + keySessionsOf(sessions, metricNum(r.metrics[3]), ke.scale);
    }
    merged.set(k, cur);
  }
  return [...merged.values()].filter((r) => r.sessions > 0);
}

/** Replace the workspace's AI visits with this window's (the rows are the social visits' own GA4 report). */
export async function syncAiVisits(
  workspaceId: string,
  index: Map<string, string>,
  pageKey: (raw: string) => string,
  rows: Ga4VisitRow[],
  window: { windowStart: Date; windowEnd: Date },
  ke?: KeyEventRead,
): Promise<number> {
  const picked = pickAiVisitRows(rows, pageKey, ke);
  await db.$transaction([
    db.aiVisit.deleteMany({ where: { workspaceId } }),
    // The window's two dates by name: the sync hands over visitDates() whole, whose date strings aren't columns.
    db.aiVisit.createMany({ data: picked.map((r) => ({ workspaceId, ...r, postId: index.get(r.page) ?? null, windowStart: window.windowStart, windowEnd: window.windowEnd })) }),
  ]);
  // Kept apart from the rows, so a site no assistant sent anyone to reads "none", not "not read yet".
  const read: WindowRead = { at: new Date().toISOString(), start: window.windowStart.toISOString(), end: window.windowEnd.toISOString() };
  await setWorkspaceSetting(workspaceId, AI_VISITS_KEY, JSON.stringify(read));
  return picked.length;
}

export type SearchPageRow = {
  page: string; url: string; clicks: number; impressions: number; position: number | null;
  aiClicks: number | null; aiImpressions: number | null;
};

/**
 * Search Console's page rows as one row per page: http/https, www, a trailing slash or a query string are separate
 * Search Console pages that mean one page here (`pageKey`) — clicks and impressions add, position is
 * impression-weighted. `ai` = the same window in Google's AI features, or null when it wasn't read (the AI columns
 * then stay null — not read is not zero). Pure, for the sync and its check.
 */
export function pickSearchPages(web: GscRow[], ai: GscRow[] | null, pageKey: (raw: string) => string): SearchPageRow[] {
  const out = new Map<string, SearchPageRow & { w: number }>();
  const at = (raw: string) => {
    const page = pageKey(raw);
    const cur = out.get(page) ?? { page, url: raw, clicks: 0, impressions: 0, position: null, aiClicks: ai ? 0 : null, aiImpressions: ai ? 0 : null, w: 0 };
    // The https address names the page best when Search Console has several.
    if (/^https:/i.test(raw) && !/^https:/i.test(cur.url)) cur.url = raw;
    out.set(page, cur);
    return cur;
  };
  for (const r of web) {
    const raw = r.keys?.[0];
    if (!raw) continue;
    const cur = at(raw);
    const imp = r.impressions ?? 0;
    cur.clicks += r.clicks ?? 0;
    cur.impressions += imp;
    if (typeof r.position === "number" && imp > 0) {
      cur.position = ((cur.position ?? 0) * cur.w + r.position * imp) / (cur.w + imp);
      cur.w += imp;
    }
  }
  for (const r of ai ?? []) {
    const raw = r.keys?.[0];
    if (!raw) continue;
    const cur = at(raw);
    cur.aiClicks = (cur.aiClicks ?? 0) + (r.clicks ?? 0);
    cur.aiImpressions = (cur.aiImpressions ?? 0) + (r.impressions ?? 0);
  }
  return [...out.values()]
    .map(({ w: _w, ...r }) => ({ ...r, position: r.position == null ? null : Math.round(r.position * 10) / 10 }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

/** When a snapshot was read, and the window it covers (ISO days). */
export type WindowRead = { at: string; start: string; end: string };
export type AiSearchStatus = WindowRead & { ok: boolean; message: string };

/** The 28-day window both snapshots read from Search Console: it ends two days ago (Search Console lags). */
export function searchPageDates(now = Date.now()) {
  const day = 86_400_000;
  const end = new Date(now - 2 * day);
  const start = new Date(end.getTime() - (AI_WINDOW_DAYS - 1) * day);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  return { startDate: ymd(start), endDate: ymd(end), windowStart: new Date(`${ymd(start)}T00:00:00Z`), windowEnd: new Date(`${ymd(end)}T00:00:00Z`) };
}

/**
 * Read every page's 28 days (and its AI figures, as their own try) and replace the workspace's rows. Called by the
 * analytics sync's Search Console pass on a normal sync; `index` is its urlKey → post.
 */
export async function syncSearchPages(
  workspaceId: string,
  index: Map<string, string>,
  pageKey: (raw: string) => string,
  fetchRows: (startDate: string, endDate: string, scope?: "generativeAi") => Promise<GscRow[]>,
): Promise<{ pages: number; ai: AiSearchStatus }> {
  const d = searchPageDates();
  const web = await fetchRows(d.startDate, d.endDate);
  let ai: GscRow[] | null = null;
  let status: AiSearchStatus;
  const read: WindowRead = { at: new Date().toISOString(), start: d.windowStart.toISOString(), end: d.windowEnd.toISOString() };
  try {
    ai = await fetchRows(d.startDate > GENERATIVE_AI_FROM ? d.startDate : GENERATIVE_AI_FROM, d.endDate, "generativeAi");
    status = { ...read, ok: true, message: `${ai.length} page${ai.length === 1 ? "" : "s"} had figures in Google's AI features` };
  } catch (e) {
    status = { ...read, ok: false, message: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
  const picked = pickSearchPages(web, ai, pageKey).slice(0, MAX_SEARCH_PAGES);
  await db.$transaction([
    db.searchPage.deleteMany({ where: { workspaceId } }),
    db.searchPage.createMany({
      data: picked.map((r) => ({ workspaceId, ...r, url: r.url.slice(0, 2000), postId: index.get(r.page) ?? null, windowStart: d.windowStart, windowEnd: d.windowEnd })),
    }),
  ]);
  await setWorkspaceSetting(workspaceId, AI_SEARCH_KEY, JSON.stringify(status));
  return { pages: picked.length, ai: status };
}

async function readJson<T>(workspaceId: string, key: string): Promise<T | null> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key } } });
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return null;
  }
}

/** The last Search Console page read: its window, and whether Google's AI figures came with it. */
export const readAiSearchStatus = (workspaceId: string) => readJson<AiSearchStatus>(workspaceId, AI_SEARCH_KEY);
/** The last AI-visit read (GA4). */
export const readAiVisitsRead = (workspaceId: string) => readJson<WindowRead>(workspaceId, AI_VISITS_KEY);

/** One article's AI figures: Google's AI features (its page row) and the assistants' visits, with their windows. */
export async function aiForPost(postId: string, workspaceId: string) {
  const [pages, visits, status, visitsRead] = await Promise.all([
    db.searchPage.findMany({ where: { postId }, select: { aiClicks: true, aiImpressions: true } }),
    db.aiVisit.findMany({ where: { postId }, orderBy: { sessions: "desc" }, select: { assistant: true, sessions: true, engaged: true, keyEvents: true, keySessions: true } }),
    readAiSearchStatus(workspaceId),
    readAiVisitsRead(workspaceId),
  ]);
  // An article can be more than one page row (its old and new address); null stays null — not read is not zero.
  const add = (pick: (p: (typeof pages)[number]) => number | null) => (pages.some((p) => pick(p) != null) ? pages.reduce((a, p) => a + (pick(p) ?? 0), 0) : null);
  return {
    /** Google's AI features for this article; null when they weren't read (see `status`). 0 = read, none. */
    google: status?.ok ? { clicks: add((p) => p.aiClicks) ?? 0, impressions: add((p) => p.aiImpressions) ?? 0 } : null,
    /** The window the site's Search Console pages were last read for, and whether the AI read worked. */
    status,
    visits,
    /** The window the AI visits were last read for; null = never read. */
    visitsRead,
  };
}
