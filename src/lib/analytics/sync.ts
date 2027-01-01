import { accessOf, historyMissing, type Access } from "@/lib/search-access";
import { db } from "@/lib/db";
import { gscQueryAll, getGscConfig, otherNames } from "@/lib/analytics/gsc";
import { ga4KeyEventNames, ga4RunReportAll, getGa4Config } from "@/lib/analytics/ga4";
import { keySessionsOf, marksNone, metricNum, rateScale, readKeyEventSetup, refreshKeyEventSetup, type KeyEventSetup } from "@/lib/key-events";
import { explainGoogleError } from "@/lib/google/service-account";
import { setWorkspaceSetting } from "@/lib/settings";
import { writeAudit } from "@/lib/governance";

/**
 * The join between the analytics connectors and the metrics spine.
 *
 * Without this, connecting Search Console verifies green and Insights still
 * shows nothing: `gscQuery`/`ga4RunReport` had no callers, and BlogSnapshot was
 * only ever written by the manual entry form. This closes that chain.
 *
 * Two decisions that matter for correctness:
 *
 * 1. ONE ROW PER POST PER DAY. `collectPerformance` SUMS snapshots across the
 *    window, so every row must describe a single day. Storing a rolling
 *    "last 28 days" total per capture would multiply-count wildly. Both APIs are
 *    therefore queried with a date dimension.
 * 2. THE SYNC ONLY TOUCHES ITS OWN ROWS (`source` in gsc/ga4/sync). Search
 *    Console revises recent days, so a refresh must be able to overwrite — but
 *    it must never delete an operator's hand-entered snapshot.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** GSC data lags ~2 days and is revised for a while after; re-pull a week. */
const DEFAULT_LOOKBACK_DAYS = 10;

/**
 * The backfill (E-MEA-09): Search Console keeps 16 months, so a newly
 * connected site can show its history instead of ten days. Pulled in windows
 * of BACKFILL_WINDOW_DAYS, newest first, as a background job.
 */
export const BACKFILL_DAYS = 480;
export const BACKFILL_WINDOW_DAYS = 60;
export const BACKFILL_SETTING = "analytics:backfilled_at";

/** The backfill's windows, newest first: [start, end] pairs covering BACKFILL_DAYS up to two days ago. */
export function backfillWindows(now = new Date()): Array<{ start: Date; end: Date }> {
  const out: Array<{ start: Date; end: Date }> = [];
  const last = new Date(now.getTime() - 2 * DAY_MS);
  const first = new Date(now.getTime() - BACKFILL_DAYS * DAY_MS);
  let end = last;
  while (end > first) {
    const start = new Date(Math.max(first.getTime(), end.getTime() - (BACKFILL_WINDOW_DAYS - 1) * DAY_MS));
    out.push({ start, end });
    end = new Date(start.getTime() - DAY_MS);
  }
  return out;
}

/**
 * Pull the history window by window, newest first, through the same sync the
 * sweep runs (E-MEA-09). A window that fails is named and the rest still run;
 * a window with no data isn't a failure. Records when it ran (BACKFILL_SETTING)
 * when any window worked, and audits the totals either way.
 */
export async function runAnalyticsBackfill(
  workspaceId: string,
  hooks: { log?: (m: string) => void; progress?: (fraction: number) => Promise<void> | void } = {},
  now = new Date(),
): Promise<{ rows: number; windows: number; failed: string[] }> {
  const windows = backfillWindows(now);
  let rows = 0;
  let searchRead = false;
  // Whose history this is: unfinished until the end, so a pull cut short is begun again by the next sync.
  const from = await sourcesNow(workspaceId);
  const read: HistoryOf = {};
  await keepHistoryOf(workspaceId, Object.fromEntries(Object.keys(from).map((k) => [k, UNFINISHED])));
  const failed: string[] = [];
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    const span = `${ymd(w.start)} → ${ymd(w.end)}`;
    try {
      const out = await syncWorkspaceAnalytics(workspaceId, undefined, w);
      rows += out.rowsWritten;
      searchRead ||= !!out.gscOk;
      if (out.gscOk) read.gsc = from.gsc;
      if (out.ga4Ok) read.ga4 = from.ga4;
      if (!out.ok && out.rowsWritten === 0 && !/returned no data/.test(out.message)) failed.push(`${span}: ${out.message.slice(0, 120)}`);
      hooks.log?.(`${span}: ${out.rowsWritten} rows`);
    } catch (e) {
      failed.push(`${span}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
    }
    await hooks.progress?.((i + 1) / windows.length);
  }
  const { setWorkspaceSetting } = await import("@/lib/settings");
  const { writeAudit } = await import("@/lib/governance");
  // Recorded only when some window worked: a run where every window failed
  // (a dead key) mustn't stop the automatic one from trying again.
  if (failed.length < windows.length) await setWorkspaceSetting(workspaceId, BACKFILL_SETTING, now.toISOString());
  if (searchRead) await setWorkspaceSetting(workspaceId, GSC_HISTORY_KEY, now.toISOString());
  // ⚠ One that was changed on the way holds days of both: it stays unfinished.
  const after = await sourcesNow(workspaceId);
  for (const k of ["gsc", "ga4"] as const) if (read[k] !== after[k]) delete read[k];
  await keepHistoryOf(workspaceId, read);
  await writeAudit({ workspaceId, action: "analytics.backfilled", entityType: "workspace", entityId: workspaceId, meta: { rows, windows: windows.length, failed } });
  return { rows, windows: windows.length, failed };
}

/**
 * Queue the backfill (one at a time per workspace). `onlyIfNever`: the
 * automatic one on first connect — a workspace that already has its history
 * isn't pulled again.
 */
export async function queueAnalyticsBackfill(workspaceId: string, opts: { onlyIfNever?: boolean } = {}): Promise<"queued" | "running" | "done-before"> {
  const { getSetting } = await import("@/lib/settings");
  if (opts.onlyIfNever && (await getSetting(BACKFILL_SETTING, workspaceId))) return "done-before";
  const refId = `analytics-backfill:${workspaceId}`;
  if (await db.job.count({ where: { name: "analytics.backfill", refId, state: { in: ["queued", "running"] } } })) return "running";
  // Registered here too: enqueue runs the job at once in THIS module graph,
  // and the worker's own registration isn't there when AUTOPILOT is off.
  const [{ jobs }, { registerAnalyticsJobs }] = await Promise.all([import("@/lib/jobs"), import("@/lib/jobs/analytics")]);
  registerAnalyticsJobs();
  await jobs.enqueue("analytics.backfill", { workspaceId }, { refId, workspaceId, maxAttempts: 1 });
  return "queued";
}

/** When Search Console's history was last pulled. Its own mark: BACKFILL_SETTING is also set by a pull in which only GA4 answered. */
export const GSC_HISTORY_KEY = "analytics:gsc_history_at";

/** Pull the history when Search Console begins to answer, or answers again after a silence longer than the sync looks back. */
export async function queueMissingSearchHistory(workspaceId: string, lastOkAt: string | null | undefined): Promise<boolean> {
  const { getSetting } = await import("@/lib/settings");
  if (!historyMissing(lastOkAt, await getSetting(GSC_HISTORY_KEY, workspaceId))) return false;
  return (await queueAnalyticsBackfill(workspaceId)) === "queued";
}

/** Which site and which GA4 property the stored history was read from (2027-01-01). Changing either left the old one's figures in it. */
const HISTORY_OF_KEY = "analytics:history_of";
const UNFINISHED = "unfinished";
type HistoryOf = Partial<Record<Source, string>>;

async function sourcesNow(workspaceId: string): Promise<HistoryOf> {
  const [gsc, ga4] = await Promise.all([getGscConfig(workspaceId), getGa4Config(workspaceId)]);
  return { ...(gsc ? { gsc: gsc.siteUrl } : {}), ...(ga4 ? { ga4: ga4.propertyId } : {}) };
}

async function readHistoryOf(workspaceId: string): Promise<HistoryOf> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: HISTORY_OF_KEY } } });
  try {
    return row?.value ? (JSON.parse(row.value) as HistoryOf) : {};
  } catch {
    return {};
  }
}

async function keepHistoryOf(workspaceId: string, add: HistoryOf): Promise<void> {
  if (Object.keys(add).length) await setWorkspaceSetting(workspaceId, HISTORY_OF_KEY, JSON.stringify({ ...(await readHistoryOf(workspaceId)), ...add }));
}

/** Pull the history anew when it was read from another site or property than the one that answers now. */
async function queueChangedHistory(workspaceId: string, answering: HistoryOf): Promise<void> {
  const { getSetting } = await import("@/lib/settings");
  const of = await readHistoryOf(workspaceId);
  const first: HistoryOf = {};
  let changed = false;
  for (const k of ["gsc", "ga4"] as const) {
    if (!answering[k]) continue;
    if (of[k]) changed ||= of[k] !== answering[k];
    // Pulled before this was kept: it can only be taken to be of the one that is connected.
    else if (await getSetting(k === "gsc" ? GSC_HISTORY_KEY : BACKFILL_SETTING, workspaceId)) first[k] = answering[k];
  }
  await keepHistoryOf(workspaceId, first);
  if (changed) await queueAnalyticsBackfill(workspaceId);
}

/**
 * A person changed what is read: the site, the property or the Google account. What Google answered about the one before says
 * nothing about this one, and is forgotten; the history is known to be the old one's (`was`), so the next sync pulls it anew.
 */
export async function sourceChanged(workspaceId: string, was: HistoryOf, which: Source[] = ["gsc", "ga4"]): Promise<void> {
  const [status, of] = [await readSyncStatus(workspaceId), await readHistoryOf(workspaceId)];
  for (const k of which) delete status[k];
  await setWorkspaceSetting(workspaceId, STATUS_KEY, Object.keys(status).length ? JSON.stringify(status) : "");
  await keepHistoryOf(workspaceId, Object.fromEntries(which.filter((k) => was[k] && !of[k]).map((k) => [k, was[k]])));
}

export type SyncOutcome = {
  ok: boolean;
  message: string;
  postsMatched: number;
  rowsWritten: number;
  /** Pages the APIs returned that matched no post — usually non-blog URLs. */
  unmatchedPages: number;
  sources: string[];
  /** Search Console answered. */
  gscOk?: boolean;
  /** GA4 answered. */
  ga4Ok?: boolean;
};

function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Reduce a URL or path to a comparable key: path only, lowercased, no query,
 * no trailing slash. `https://x.com/blog/Post/?utm=1` and `/blog/post` both
 * become `/blog/post`.
 */
export function urlKey(input: string): string {
  if (!input) return "";
  let path = input.trim();
  try {
    if (/^https?:\/\//i.test(path)) path = new URL(path).pathname;
  } catch {
    // not a parseable URL — treat the raw string as a path
  }
  path = path.split("?")[0].split("#")[0].toLowerCase();
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  return path;
}

/**
 * Index published posts by every key they could be known by. `publishedUrl` is
 * authoritative; `slug` is a fallback, because a post published outside the app
 * (or before WordPress wiring) often has a slug and no stored URL — without it
 * a freshly-connected property would match nothing at all.
 */
async function buildPostIndex(workspaceId: string): Promise<Map<string, string>> {
  const posts = await db.blogPost.findMany({
    where: { workspaceId, status: "published" },
    select: { id: true, publishedUrl: true, slug: true },
  });
  const index = new Map<string, string>();
  for (const p of posts) {
    if (p.publishedUrl) index.set(urlKey(p.publishedUrl), p.id);
    if (p.slug) {
      const s = p.slug.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
      if (s) index.set(`/${s}`, p.id);
    }
  }
  return index;
}

// `landings` / `conversions` / `keySessions` (roadmap step 1a): GA4 sessions that BEGAN on the post that day, the key
// events in them, and how many of them had one. Left unset (stored null) when the site marks no key events.
type DailyRow = { impressions?: number; clicks?: number; position?: number; sessions?: number; landings?: number; conversions?: number; keySessions?: number };

/** GA4 returns YYYYMMDD; Search Console YYYY-MM-DD. */
const ga4Day = (raw: string) => (/^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6)}` : raw);

/** Sync one workspace. Safe to call when nothing is configured — reports so. */
export async function syncWorkspaceAnalytics(
  workspaceId: string,
  lookbackDays = DEFAULT_LOOKBACK_DAYS,
  /** An explicit window in the past (the backfill, E-MEA-09); rows outside it are untouched. */
  range?: { start: Date; end: Date },
): Promise<SyncOutcome> {
  const [gsc, ga4] = await Promise.all([getGscConfig(workspaceId), getGa4Config(workspaceId)]);
  const sources: string[] = [];
  if (gsc) sources.push("gsc");
  if (ga4) sources.push("ga4");
  if (!sources.length) {
    return {
      ok: false,
      message: "Neither Search Console nor GA4 is connected for this workspace.",
      postsMatched: 0,
      rowsWritten: 0,
      unmatchedPages: 0,
      sources,
    };
  }

  const index = await buildPostIndex(workspaceId);
  if (index.size === 0) {
    return {
      ok: false,
      message:
        "No published posts have a URL or slug to match against yet — publish a post (or set its slug) and the sync can attach data to it.",
      postsMatched: 0,
      rowsWritten: 0,
      unmatchedPages: 0,
      sources,
    };
  }

  // GSC lags ~2 days; asking for today just returns nothing.
  const endDate = ymd(range ? range.end : new Date(Date.now() - 2 * DAY_MS));
  const startDate = ymd(range ? range.start : new Date(Date.now() - lookbackDays * DAY_MS));

  // Accumulate per (postId, day) so both providers merge into one row.
  const fresh = new Map<string, DailyRow & { posWeight?: number }>();
  // Pages with traffic that match no post, with that traffic (E-MEA-10): the
  // count alone couldn't say which page an article published by hand was.
  const unmatched = new Map<string, UnmatchedPage>();
  const miss = (raw: string, add: { clicks?: number; sessions?: number }) => {
    const k = urlKey(raw);
    const cur = unmatched.get(k) ?? { path: k, url: null, clicks: 0, sessions: 0 };
    if (/^https?:\/\//i.test(raw) && !cur.url) cur.url = raw;
    cur.clicks += add.clicks ?? 0;
    cur.sessions += add.sessions ?? 0;
    unmatched.set(k, cur);
  };
  const key = (postId: string, day: string) => `${postId}|${day}`;
  // Each source on its own (MEA-05): a GA4 403 used to throw away the Search
  // Console rows already collected, so nothing was written at all.
  const outcome: Partial<Record<Source, SourceOutcome>> = {};
  // The key-event figures (roadmap step 1a) are replaced only when their own read worked.
  let keyOk = false;

  if (gsc) {
    try {
      // page + date → one row per URL per day, every page of them (MEA-07).
      const rows = await gscQueryAll(workspaceId, { startDate, endDate, dimensions: ["page", "date"] });
      let matched = 0;
      for (const r of rows) {
        const [page, date] = r.keys ?? [];
        if (!page || !date) continue;
        const postId = index.get(urlKey(page));
        if (!postId) {
          miss(page, { clicks: r.clicks ?? 0 });
          continue;
        }
        matched++;
        const k = key(postId, date);
        const cur = fresh.get(k) ?? {};
        // ⚠ ADD, don't assign: http/https, www, a trailing slash or a query
        // string are separate Search Console pages that all mean this post.
        const imp = r.impressions ?? 0;
        cur.clicks = (cur.clicks ?? 0) + (r.clicks ?? 0);
        cur.impressions = (cur.impressions ?? 0) + imp;
        if (typeof r.position === "number" && imp > 0) {
          // Impression-weighted, which is how Search Console averages it.
          const w = (cur.posWeight ?? 0) + imp;
          cur.position = ((cur.position ?? 0) * (cur.posWeight ?? 0) + r.position * imp) / w;
          cur.posWeight = w;
        }
        fresh.set(k, cur);
      }
      // What people searched (E-MEA-08): the last 28 days by page × query,
      // replaced whole. Only on a normal sync — a backfill window is history,
      // and the query snapshot is always the latest window. Its own failure
      // never costs the day rows above.
      let queries = "";
      if (!range) {
        try {
          const { syncSearchQueries, MAX_QUERY_ROWS } = await import("@/lib/search-queries");
          const kept = await syncSearchQueries(workspaceId, index, urlKey, (s, e) =>
            gscQueryAll(workspaceId, { startDate: s, endDate: e, dimensions: ["page", "query"], maxRows: MAX_QUERY_ROWS }));
          queries = `; ${kept} search quer${kept === 1 ? "y" : "ies"} kept`;
        } catch (e) {
          queries = `; search queries not read (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`;
        }
        // Every page of the site with its AI figures (roadmap steps 1c, 1d), and the keywords' weeks (1b): each
        // its own try, each never costing the day rows above.
        try {
          const { syncSearchPages, MAX_SEARCH_PAGES } = await import("@/lib/ai-search");
          const out = await syncSearchPages(workspaceId, index, urlKey, (s, e, scope) =>
            gscQueryAll(workspaceId, { startDate: s, endDate: e, dimensions: ["page"], maxRows: MAX_SEARCH_PAGES, scope }));
          queries += `; ${out.pages} site page${out.pages === 1 ? "" : "s"} kept${out.ai.ok ? "" : ` (Google's AI figures not read: ${out.ai.message.slice(0, 120)})`}`;
        } catch (e) {
          queries += `; site pages not read (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`;
        }
        try {
          const { syncKeywordWeeks, MAX_WEEK_ROWS } = await import("@/lib/keyword-positions");
          const out = await syncKeywordWeeks(workspaceId, (s, e) => gscQueryAll(workspaceId, { startDate: s, endDate: e, dimensions: ["query"], maxRows: MAX_WEEK_ROWS }));
          if (out.weeksRead) queries += `; keyword positions kept for ${out.weeksRead} week${out.weeksRead === 1 ? "" : "s"}`;
        } catch (e) {
          queries += `; keyword weeks not read (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`;
        }
      }
      outcome.gsc = { ok: true, message: `${rows.length} page-day row${rows.length === 1 ? "" : "s"}, ${matched} matched a post${queries}`, rows: matched };
    } catch (e) {
      outcome.gsc = { ok: false, message: sourceError(e, gsc.cred.kind === "oauth" ? `The connected Google account (${gsc.identity}) needs access to this property in Search Console.` : `Add ${gsc.identity} as a user on this property in Search Console → Settings → Users and permissions.`), rows: 0 };
      if (!range && accessOf(true, { ...outcome.gsc, failures: 1, lastOkAt: null }) === "refused") {
        const names = await otherNames(workspaceId).catch(() => null);
        if (names?.offer) outcome.gsc.offer = names.offer;
        else if (names?.old) outcome.gsc.old = names.old;
      }
    }
  }

  if (ga4) {
    try {
      const rows = await ga4RunReportAll(workspaceId, { startDate, endDate, dimensions: ["pagePath", "date"], metrics: ["sessions"] });
      let matched = 0;
      for (const r of rows) {
        const [path, rawDate] = r.dimensions;
        if (!path || !rawDate) continue;
        const postId = index.get(urlKey(path));
        if (!postId) {
          miss(path, { sessions: Number(r.metrics[0] ?? 0) });
          continue;
        }
        matched++;
        const k = key(postId, ga4Day(rawDate));
        const cur = fresh.get(k) ?? {};
        cur.sessions = (cur.sessions ?? 0) + Number(r.metrics[0] ?? 0);
        fresh.set(k, cur);
      }
      // What the content earned (roadmap step 1a): per post per day, the sessions that BEGAN on it, the key
      // events in them and how many had one. Its own try — a refusal costs only these three figures, which keep
      // their earlier values. Whether the site marks any key events is asked on normal syncs (the Admin API).
      let setup: KeyEventSetup | null = null;
      let keyNote = "";
      try {
        setup = range ? await readKeyEventSetup(workspaceId) : await refreshKeyEventSetup(workspaceId, () => ga4KeyEventNames(workspaceId));
        const none = marksNone(setup);
        const kRows = await ga4RunReportAll(workspaceId, { startDate, endDate, dimensions: ["landingPage", "date"], metrics: ["sessions", "keyEvents", "sessionKeyEventRate"] });
        const scale = rateScale(kRows.map((r) => metricNum(r.metrics[2])));
        let landed = 0;
        for (const r of kRows) {
          const [path, rawDate] = r.dimensions;
          if (!path || !rawDate) continue;
          const postId = index.get(urlKey(path));
          if (!postId) continue;
          landed++;
          const k = key(postId, ga4Day(rawDate));
          const cur = fresh.get(k) ?? {};
          const sessions = metricNum(r.metrics[0]);
          cur.landings = (cur.landings ?? 0) + sessions;
          if (!none) {
            cur.conversions = (cur.conversions ?? 0) + metricNum(r.metrics[1]);
            cur.keySessions = (cur.keySessions ?? 0) + keySessionsOf(sessions, metricNum(r.metrics[2]), scale);
          }
          fresh.set(k, cur);
        }
        keyOk = true;
        keyNote = none ? "; the site marks no key events in GA4" : `; key events read for ${landed} landing-page day${landed === 1 ? "" : "s"}`;
      } catch (e) {
        keyNote = `; key events not read (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`;
      }
      // The visits social posts brought (E-MEA-07): the last 28 days by
      // landing page × source × medium × campaign, social rows only,
      // replaced whole. Normal syncs only; its failure never costs the rows above.
      // The same report's AI-assistant rows are the AI visits (roadmap step 1c). It asks for key events too; if
      // GA4 refuses that, it is asked again without them, so the visits never depend on the key events.
      let visits = "";
      if (!range) {
        try {
          const { syncSocialVisits, visitDates, MAX_VISIT_ROWS } = await import("@/lib/social-visits");
          const { syncAiVisits } = await import("@/lib/ai-search");
          const { syncEmailVisits } = await import("@/lib/email-visits");
          const dims = ["landingPage", "sessionSource", "sessionMedium", "sessionCampaignName"];
          const d = visitDates();
          let vRows;
          let withKeys = true;
          try {
            vRows = await ga4RunReportAll(workspaceId, { startDate: d.startDate, endDate: d.endDate, dimensions: dims, metrics: ["sessions", "engagedSessions", "keyEvents", "sessionKeyEventRate"], maxRows: MAX_VISIT_ROWS });
          } catch {
            withKeys = false;
            vRows = await ga4RunReportAll(workspaceId, { startDate: d.startDate, endDate: d.endDate, dimensions: dims, metrics: ["sessions", "engagedSessions"], maxRows: MAX_VISIT_ROWS });
          }
          const ke = withKeys ? { scale: rateScale(vRows.map((r) => metricNum(r.metrics[3]))), none: marksNone(setup) } : undefined;
          const kept = await syncSocialVisits(workspaceId, index, urlKey, async () => vRows, ke);
          const ai = await syncAiVisits(workspaceId, index, urlKey, vRows, d, ke);
          const mail = await syncEmailVisits(workspaceId, index, urlKey, vRows, d, ke);
          visits = `; ${kept} social visit row${kept === 1 ? "" : "s"}, ${ai} AI-assistant row${ai === 1 ? "" : "s"} and ${mail} email row${mail === 1 ? "" : "s"} kept`;
        } catch (e) {
          visits = `; social, AI and email visits not read (${(e instanceof Error ? e.message : String(e)).slice(0, 120)})`;
        }
      }
      outcome.ga4 = { ok: true, message: `${rows.length} path-day row${rows.length === 1 ? "" : "s"}, ${matched} matched a post${keyNote}${visits}`, rows: matched };
    } catch (e) {
      outcome.ga4 = { ok: false, message: sourceError(e, ga4.cred.kind === "oauth" ? `The connected Google account (${ga4.identity}) needs at least Viewer access to this GA4 property.` : `Grant ${ga4.identity} the Viewer role on this property (GA4 → Admin → Property access management).`), rows: 0 };
    }
  }

  const gscOk = outcome.gsc?.ok === true;
  const ga4Ok = outcome.ga4?.ok === true;
  let rowsWritten = 0;
  let postsMatched = 0;
  if (gscOk || ga4Ok) {
    // Merge with this sync's own rows for the window: a source that FAILED
    // keeps the numbers it had (still the best known), a source that
    // succeeded replaces them — Search Console revises recent days. Manual
    // rows are protected by the source filter, as before.
    const windowStart = new Date(`${startDate}T00:00:00.000Z`);
    // A past window (the backfill) ends where it ends — the days after it aren't this sync's to replace.
    const windowEnd = range ? new Date(`${endDate}T23:59:59.999Z`) : undefined;
    const existing = await db.blogSnapshot.findMany({
      where: { post: { workspaceId }, source: { in: ["gsc", "ga4", "sync"] }, capturedAt: { gte: windowStart, ...(windowEnd ? { lte: windowEnd } : {}) } },
      select: { id: true, postId: true, capturedAt: true, clicks: true, impressions: true, position: true, sessions: true, landings: true, conversions: true, keySessions: true },
    });
    const merged = new Map<string, DailyRow>();
    for (const row of existing) {
      merged.set(key(row.postId, ymd(row.capturedAt)), {
        ...(gscOk ? {} : { clicks: row.clicks ?? undefined, impressions: row.impressions ?? undefined, position: row.position ?? undefined }),
        ...(ga4Ok ? {} : { sessions: row.sessions ?? undefined }),
        ...(keyOk ? {} : { landings: row.landings ?? undefined, conversions: row.conversions ?? undefined, keySessions: row.keySessions ?? undefined }),
      });
    }
    for (const [k, v] of fresh) {
      const cur = merged.get(k) ?? {};
      if (gscOk) {
        cur.clicks = v.clicks;
        cur.impressions = v.impressions;
        cur.position = v.position === undefined ? undefined : Math.round(v.position * 10) / 10;
      }
      if (ga4Ok) cur.sessions = v.sessions;
      if (keyOk) {
        cur.landings = v.landings;
        cur.conversions = v.conversions;
        cur.keySessions = v.keySessions;
      }
      merged.set(k, cur);
    }
    const data = [...merged]
      // Skip empty days rather than storing a row of nulls.
      .filter(([, v]) => v.clicks !== undefined || v.impressions !== undefined || v.sessions !== undefined || v.landings !== undefined)
      .map(([k, v]) => {
        const [postId, day] = k.split("|");
        const hasSearch = v.clicks !== undefined || v.impressions !== undefined;
        const hasGa4 = v.sessions !== undefined || v.landings !== undefined;
        return {
          postId,
          capturedAt: new Date(`${day}T00:00:00.000Z`),
          clicks: v.clicks ?? null,
          impressions: v.impressions ?? null,
          position: v.position ?? null,
          sessions: v.sessions ?? null,
          landings: v.landings ?? null,
          conversions: v.conversions ?? null,
          keySessions: v.keySessions ?? null,
          source: hasSearch && hasGa4 ? "sync" : hasSearch ? "gsc" : "ga4",
        };
      });
    // One transaction, so a crash mid-write can't leave the window half empty.
    await db.$transaction([
      db.blogSnapshot.deleteMany({ where: { id: { in: existing.map((r) => r.id) } } }),
      db.blogSnapshot.createMany({ data }),
    ]);
    rowsWritten = data.length;
    postsMatched = new Set(data.map((d) => d.postId)).size;
  }

  // A backfill window (range set) is history, not the latest read: its status and unmatched pages would replace
  // the regular sync's until the next one — "0 matched a post" from a window 16 months back (2026-12-17).
  if (!range) {
    const before = (await readSyncStatus(workspaceId)).gsc?.lastOkAt;
    await recordSyncStatus(workspaceId, outcome);
    if (gscOk) await queueMissingSearchHistory(workspaceId, before).catch((e) => console.error(`[analytics] history not queued for ${workspaceId}:`, e));
    await queueChangedHistory(workspaceId, { ...(gscOk && gsc ? { gsc: gsc.siteUrl } : {}), ...(ga4Ok && ga4 ? { ga4: ga4.propertyId } : {}) }).catch((e) => console.error(`[analytics] changed history not queued for ${workspaceId}:`, e));
    if (gscOk || ga4Ok) await recordUnmatched(workspaceId, unmatched).catch(() => undefined);
  }
  const failed = (Object.entries(outcome) as Array<[Source, SourceOutcome]>).filter(([, o]) => !o.ok);
  if (rowsWritten) {
    await writeAudit({
      workspaceId,
      action: "analytics.synced",
      entityType: "blog_snapshot",
      meta: { rowsWritten, postsMatched, sources, startDate, endDate, failed: failed.map(([src]) => src) },
    });
  }

  const failNote = failed.map(([src, o]) => `${SOURCE_LABEL[src]} failed: ${o.message}`).join(" ");
  const anyOk = gscOk || ga4Ok;
  const okNote = rowsWritten
    ? `Synced ${rowsWritten} day-row${rowsWritten === 1 ? "" : "s"} across ${postsMatched} post${postsMatched === 1 ? "" : "s"} (${startDate} → ${endDate}).`
    : `Connected, but ${sources.filter((x) => outcome[x as Source]?.ok).join(" + ")} returned no data for any known post URL in ${startDate} → ${endDate}.${unmatched.size ? ` ${unmatched.size} other page(s) had traffic but match no post.` : ""}`;
  return {
    ok: anyOk && failed.length === 0,
    message: !anyOk ? failNote : failNote ? `${okNote} ${failNote} Its earlier numbers were kept.` : okNote,
    postsMatched,
    rowsWritten,
    unmatchedPages: unmatched.size,
    sources,
    gscOk,
    ga4Ok,
  };
}

// ── Per-source status (MEA-06) ───────────────────────────────────────────────
// Sync failures only reached the console, so a connected workspace whose GA4
// 403'd every six hours looked the same as one with no traffic. The last
// outcome per source is kept on the workspace and read by the Analytics tab,
// Insights and the Inbox.

type Source = "gsc" | "ga4";
/** `offer`: the same website under another name that the account CAN read, when Google refused the one typed.
 *  `old`: none, but the account owns the site's http:// address, so it may be able to add the right one itself. */
export type SourceOutcome = { ok: boolean; message: string; rows: number; offer?: string; old?: string };
export type SourceStatus = SourceOutcome & { at: string; failures: number; lastOkAt: string | null };
export type SyncStatus = Partial<Record<Source, SourceStatus>>;

/** A page with traffic that matched no post; `url` is the full address when Search Console gave one. */
export type UnmatchedPage = { path: string; url: string | null; clicks: number; sessions: number };
export type UnmatchedReport = { at: string; total: number; pages: UnmatchedPage[] };
const UNMATCHED_KEY = "analytics:unmatched";
const UNMATCHED_KEEP = 15;

/** The busiest unmatched pages from the last sync that read anything (E-MEA-10). */
export async function readUnmatched(workspaceId: string): Promise<UnmatchedReport | null> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: UNMATCHED_KEY } } });
  if (!row?.value) return null;
  try {
    return JSON.parse(row.value) as UnmatchedReport;
  } catch {
    return null;
  }
}

async function recordUnmatched(workspaceId: string, pages: Map<string, UnmatchedPage>): Promise<void> {
  const top = [...pages.values()].sort((a, b) => b.clicks + b.sessions - (a.clicks + a.sessions)).slice(0, UNMATCHED_KEEP);
  const report: UnmatchedReport = { at: new Date().toISOString(), total: pages.size, pages: top };
  await setWorkspaceSetting(workspaceId, UNMATCHED_KEY, pages.size ? JSON.stringify(report) : "");
}

/** Drop one page from the stored list once it's linked (the next sync confirms). */
export async function forgetUnmatched(workspaceId: string, path: string): Promise<void> {
  const r = await readUnmatched(workspaceId);
  if (!r) return;
  const pages = r.pages.filter((p) => p.path !== path);
  await setWorkspaceSetting(workspaceId, UNMATCHED_KEY, JSON.stringify({ ...r, total: Math.max(0, r.total - (r.pages.length - pages.length)), pages }));
}

export const SOURCE_LABEL: Record<Source, string> = { gsc: "Search Console", ga4: "GA4" };
const STATUS_KEY = "analytics:sync_status";

/** What Google said, with the fix the Verify buttons name (same wording). */
function sourceError(e: unknown, grantHint: string): string {
  return explainGoogleError(e instanceof Error ? e.message : String(e), { grantHint }).slice(0, 400);
}

export async function readSyncStatus(workspaceId: string): Promise<SyncStatus> {
  const row = await db.workspaceSetting.findUnique({ where: { workspaceId_key: { workspaceId, key: STATUS_KEY } } });
  if (!row) return {};
  try {
    return JSON.parse(row.value) as SyncStatus;
  } catch {
    return {};
  }
}

async function recordSyncStatus(workspaceId: string, outcome: Partial<Record<Source, SourceOutcome>>): Promise<void> {
  const prev = await readSyncStatus(workspaceId);
  const at = new Date().toISOString();
  const next: SyncStatus = {};
  for (const src of ["gsc", "ga4"] as const) {
    const o = outcome[src];
    if (!o) continue; // not connected this run — its old status no longer applies
    next[src] = {
      ...o,
      at,
      failures: o.ok ? 0 : (prev[src]?.failures ?? 0) + 1,
      lastOkAt: o.ok ? at : prev[src]?.lastOkAt ?? null,
    };
  }
  await setWorkspaceSetting(workspaceId, STATUS_KEY, Object.keys(next).length ? JSON.stringify(next) : "");
}

export const EARNED_BACKFILL_KEY = "analytics:earned_backfill_at";

/** Queue the history pull once for the key events (roadmap step 1a); recorded when queued, so it never repeats. */
async function queueEarnedBackfillOnce(workspaceId: string): Promise<void> {
  const { getSetting } = await import("@/lib/settings");
  if (await getSetting(EARNED_BACKFILL_KEY, workspaceId)) return;
  const state = await queueAnalyticsBackfill(workspaceId);
  if (state === "queued" || state === "running") await setWorkspaceSetting(workspaceId, EARNED_BACKFILL_KEY, new Date().toISOString());
}

/** Sync every workspace that has a connector configured. For the scheduler. */
export async function syncAllWorkspaces(): Promise<{ workspaces: number; rowsWritten: number }> {
  const workspaces = await db.workspace.findMany({ where: { deletedAt: null }, select: { id: true } });
  let rowsWritten = 0;
  let touched = 0;
  for (const w of workspaces) {
    try {
      const out = await syncWorkspaceAnalytics(w.id);
      if (out.sources.length) touched++;
      rowsWritten += out.rowsWritten;
      // Key events arrived with roadmap step 1a (2026-12-17): a GA4 site's history is pulled once more, in the
      // background, so its key events go back as far as its sessions do.
      if (out.sources.includes("ga4")) await queueEarnedBackfillOnce(w.id).catch(() => undefined);
    } catch (e) {
      console.error(`[analytics] sync failed for ${w.id}:`, e instanceof Error ? e.message : e);
    }
    // Get found (2026-12-19): once a week, every live article's page read again (A) and asked of Google's URL
    // Inspection (B); the GA4 property's websites checked on every sync (D). Each its own try; the scheduler's only.
    try {
      const { recheckAllLiveWeekly } = await import("@/lib/live-seo");
      const r = await recheckAllLiveWeekly(w.id);
      if (typeof r === "object") console.log(`[live-seo] ${w.id}: ${r.checked} live pages read, ${r.off} show Google something else, ${r.unread} unread`);
    } catch (e) {
      console.error(`[live-seo] weekly read failed for ${w.id}:`, e instanceof Error ? e.message : e);
    }
    try {
      const { inspectAllWeekly } = await import("@/lib/analytics/url-inspection");
      const r = await inspectAllWeekly(w.id);
      if (typeof r === "object") console.log(`[index] ${w.id}: ${r.asked} asked, ${r.indexed} indexed, ${r.refused} refused`);
    } catch (e) {
      console.error(`[index] weekly inspection failed for ${w.id}:`, e instanceof Error ? e.message : e);
    }
    try {
      const { refreshGa4SiteCheck } = await import("@/lib/analytics/ga4-site");
      await refreshGa4SiteCheck(w.id);
    } catch (e) {
      console.error(`[ga4-site] check failed for ${w.id}:`, e instanceof Error ? e.message : e);
    }
    // Keyword volumes once a month by themselves (roadmap step 1b) — the scheduler's job only, never "Sync now".
    try {
      const { refreshVolumesMonthly } = await import("@/lib/keyword-positions");
      const v = await refreshVolumesMonthly(w.id);
      if (v === "refreshed" || v === "failed") console.log(`[keywords] monthly volume refresh for ${w.id}: ${v}`);
    } catch (e) {
      console.error(`[keywords] monthly volume refresh failed for ${w.id}:`, e instanceof Error ? e.message : e);
    }
  }
  return { workspaces: touched, rowsWritten };
}

/** What a page may say about the workspace's Search Console: read, refused, failing, or not set up. */
export async function searchAccess(workspaceId: string): Promise<Access> {
  const [cfg, status] = await Promise.all([getGscConfig(workspaceId).catch(() => null), readSyncStatus(workspaceId).catch((): SyncStatus => ({}))]);
  return accessOf(!!cfg, status.gsc);
}
