import type { PropertyOffer } from "@/lib/ga4-tag";
import { getSetting } from "@/lib/settings";
import { explainGoogleError, googleApi } from "@/lib/google/service-account";
import {
  analyticsCredentialToken,
  resolveAnalyticsCredential,
  type AnalyticsCredential,
} from "@/lib/google/analytics-oauth";

/**
 * GA4 (Google Analytics 4) connector — sessions, users and conversions for the
 * workspace's own site, via the Data API.
 *
 * Same credential model as the Search Console connector (see
 * resolveAnalyticsCredential): the workspace's connected Google account →
 * its own pasted SA → the platform Drive SA. Config is per-workspace.
 */

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";

export type Ga4Config = { cred: AnalyticsCredential; propertyId: string; identity: string };

/** Accepts "123456789", "properties/123456789", or a pasted admin URL. */
export function normalizePropertyId(input: string): string {
  const raw = input.trim();
  if (!raw) return "";
  const digits = raw.match(/(\d{6,})/);
  return digits ? digits[1] : "";
}

export async function getGa4Config(workspaceId?: string | null): Promise<Ga4Config | null> {
  const [cred, propRaw] = await Promise.all([
    resolveAnalyticsCredential(workspaceId, "ga4:service_account"),
    getSetting("ga4:property_id", workspaceId).catch(() => ""),
  ]);
  const propertyId = normalizePropertyId(propRaw ?? "");
  if (!cred || !propertyId) return null;
  return { cred, propertyId, identity: cred.identity };
}

export async function ga4Configured(workspaceId?: string | null): Promise<boolean> {
  return (await getGa4Config(workspaceId)) !== null;
}

/**
 * Live probe: run a tiny report. This exercises the exact permission the app
 * needs, so a pass here means real queries will work — stronger than reading
 * metadata. An empty-but-successful report is still a pass (a new property
 * legitimately has no data).
 */
export async function ga4Verify(workspaceId?: string | null): Promise<{ ok: boolean; message: string }> {
  const cfg = await getGa4Config(workspaceId);
  if (!cfg) return { ok: false, message: "Connect a Google account (or paste a service account) and set a GA4 property ID first." };
  try {
    const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
    const data = await googleApi<{ rows?: Array<{ metricValues?: Array<{ value: string }> }>; rowCount?: number }>(
      `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(cfg.propertyId)}:runReport`,
      token,
      {
        method: "POST",
        body: {
          dateRanges: [{ startDate: "28daysAgo", endDate: "yesterday" }],
          metrics: [{ name: "sessions" }],
          limit: 1,
        },
      },
    );
    const sessions = data.rows?.[0]?.metricValues?.[0]?.value ?? "0";
    return { ok: true, message: `Connected to property ${cfg.propertyId} — ${sessions} sessions in the last 28 days.` };
  } catch (e) {
    const raw = e instanceof Error ? e.message : "Verification failed";
    // ⚠ Was `/permission|403/` alone, which misdiagnoses a DISABLED API as a
    // missing grant — they're both 403 PERMISSION_DENIED and need opposite
    // actions. explainGoogleError separates them.
    return {
      ok: false,
      message: explainGoogleError(raw, {
        grantHint:
          cfg.cred.kind === "oauth"
            ? `The connected Google account (${cfg.identity}) needs at least Viewer access to this GA4 property.`
            : `Grant ${cfg.identity} the Viewer role on this property (GA4 → Admin → Property access management).`,
      }),
    };
  }
}

export type Ga4Row = { dimensions: string[]; metrics: string[] };

/** Comfortably under the Data API's 250k per request. */
const GA4_PAGE = 100_000;

/** Every row, page by page (offset), up to `maxRows` — same reason as gscQueryAll. */
export async function ga4RunReportAll(
  workspaceId: string | null | undefined,
  opts: { startDate: string; endDate: string; dimensions?: string[]; metrics?: string[]; maxRows?: number },
): Promise<Ga4Row[]> {
  const max = opts.maxRows ?? 200_000;
  const out: Ga4Row[] = [];
  while (out.length < max) {
    const want = Math.min(GA4_PAGE, max - out.length);
    const page = await ga4RunReport(workspaceId, { ...opts, limit: want, offset: out.length });
    out.push(...page);
    if (page.length < want) break;
  }
  return out;
}

/**
 * Run a report. Dimensions/metrics are GA4 API names, e.g.
 * dimensions ["pagePath"], metrics ["sessions","totalUsers"].
 */
export async function ga4RunReport(
  workspaceId: string | null | undefined,
  opts: { startDate: string; endDate: string; dimensions?: string[]; metrics?: string[]; limit?: number; offset?: number },
): Promise<Ga4Row[]> {
  const cfg = await getGa4Config(workspaceId);
  if (!cfg) return [];
  const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
  const data = await googleApi<{
    rows?: Array<{ dimensionValues?: Array<{ value: string }>; metricValues?: Array<{ value: string }> }>;
  }>(
    `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(cfg.propertyId)}:runReport`,
    token,
    {
      method: "POST",
      body: {
        dateRanges: [{ startDate: opts.startDate, endDate: opts.endDate }],
        dimensions: (opts.dimensions ?? ["pagePath"]).map((name) => ({ name })),
        metrics: (opts.metrics ?? ["sessions"]).map((name) => ({ name })),
        limit: Math.min(opts.limit ?? 100, GA4_PAGE),
        ...(opts.offset ? { offset: opts.offset } : {}),
      },
    },
  );
  return (data.rows ?? []).map((r) => ({
    dimensions: (r.dimensionValues ?? []).map((d) => d.value),
    metrics: (r.metricValues ?? []).map((m) => m.value),
  }));
}

/**
 * The websites this property measures (get found, part D, 2026-12-19) — Admin API v1beta
 * `properties/{id}/dataStreams`, its web streams' default addresses. `analytics.readonly` is enough. An app-only
 * property comes back as an empty list. Null when GA4 isn't connected here; throws when Google refuses.
 */
export async function ga4WebStreams(workspaceId: string | null | undefined): Promise<Stream[] | null> {
  const cfg = await getGa4Config(workspaceId);
  if (!cfg) return null;
  return streamsOf(await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE), cfg.propertyId);
}

type Stream = { name: string; uri: string | null; tag: string | null };

async function streamsOf(token: string, propertyId: string): Promise<Stream[]> {
  const out: Stream[] = [];
  let pageToken = "";
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({ pageSize: "50", ...(pageToken ? { pageToken } : {}) });
    const data = await googleApi<{
      dataStreams?: Array<{ type?: string; displayName?: string; webStreamData?: { defaultUri?: string; measurementId?: string } }>;
      nextPageToken?: string;
    }>(`https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(propertyId)}/dataStreams?${q}`, token, { method: "GET" });
    for (const s of data.dataStreams ?? []) {
      if (s.type !== "WEB_DATA_STREAM") continue;
      out.push({ name: s.displayName ?? "", uri: s.webStreamData?.defaultUri ?? null, tag: s.webStreamData?.measurementId ?? null });
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return out;
}

/** At most this many properties are looked through for the one a website sends to. */
const MAX_LOOKED = 200;
const AT_ONCE = 10;

/**
 * The property, among those this workspace's own account can see, that takes one of `tags`. Null when none does.
 * ⚠ Never for the shared credential: what that sees belongs to other companies. Throws when Google refuses the list, or when
 * none was found but not every property could be looked at: "the account can't see it" may be said only after a whole look.
 */
export async function ga4PropertyOf(workspaceId: string, tags: string[]): Promise<PropertyOffer | null> {
  const cfg = await getGa4Config(workspaceId);
  if (!cfg || cfg.cred.kind === "platform_sa" || !tags.length) return null;
  const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
  const seen: Array<{ id: string; name: string }> = [];
  let pageToken = "";
  do {
    const q = new URLSearchParams({ pageSize: "200", ...(pageToken ? { pageToken } : {}) });
    const data = await googleApi<{ accountSummaries?: Array<{ propertySummaries?: Array<{ property?: string; displayName?: string }> }>; nextPageToken?: string }>(
      `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?${q}`, token, { method: "GET" });
    for (const p of (data.accountSummaries ?? []).flatMap((a) => a.propertySummaries ?? [])) {
      const id = (p.property ?? "").replace("properties/", "");
      if (id && id !== cfg.propertyId) seen.push({ id, name: p.displayName || `Property ${id}` });
    }
    pageToken = data.nextPageToken ?? "";
  } while (pageToken && seen.length < MAX_LOOKED);
  let missed = !!pageToken || seen.length > MAX_LOOKED;
  for (let i = 0; i < Math.min(seen.length, MAX_LOOKED); i += AT_ONCE) {
    const read = await Promise.all(seen.slice(i, Math.min(i + AT_ONCE, MAX_LOOKED)).map(async (p) => {
      const streams = await streamsOf(token, p.id).catch(() => null);
      if (!streams) missed = true;
      return { p, tag: streams?.find((s) => s.tag && tags.includes(s.tag))?.tag };
    }));
    const hit = read.find((r) => r.tag);
    if (!hit?.tag) continue;
    const { p, tag } = hit;
    const sessions28 = await googleApi<{ rows?: Array<{ metricValues?: Array<{ value: string }> }> }>(
      `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(p.id)}:runReport`, token,
      { method: "POST", body: { dateRanges: [{ startDate: "28daysAgo", endDate: "yesterday" }], metrics: [{ name: "sessions" }], limit: 1 } },
    ).then((d) => Number(d.rows?.[0]?.metricValues?.[0]?.value ?? 0) || 0).catch(() => null);
    return { ...p, tag, sessions28 };
  }
  if (missed) throw new Error("not every property could be looked at");
  return null;
}

/**
 * The events this property marks as key events (2026-12-17, roadmap step 1a) — Admin API v1beta
 * `properties/{id}/keyEvents`, `analytics.readonly` is enough. An empty list is real: the site marks none, so
 * every key-event figure is "not measured", never 0. Null when GA4 isn't connected here.
 */
export async function ga4KeyEventNames(workspaceId: string | null | undefined): Promise<string[] | null> {
  const cfg = await getGa4Config(workspaceId);
  if (!cfg) return null;
  const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
  const names: string[] = [];
  let pageToken = "";
  for (let i = 0; i < 10; i++) {
    const q = new URLSearchParams({ pageSize: "200", ...(pageToken ? { pageToken } : {}) });
    const data = await googleApi<{ keyEvents?: Array<{ eventName?: string }>; nextPageToken?: string }>(
      `https://analyticsadmin.googleapis.com/v1beta/properties/${encodeURIComponent(cfg.propertyId)}/keyEvents?${q}`,
      token,
      { method: "GET" },
    );
    for (const k of data.keyEvents ?? []) if (k.eventName) names.push(k.eventName);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return names;
}
