import { getSetting } from "@/lib/settings";
import { explainGoogleError, googleApi } from "@/lib/google/service-account";
import { canRead, oldAddress, sameWebsite, type Property } from "@/lib/search-access";
import {
  analyticsCredentialToken,
  resolveAnalyticsCredential,
  type AnalyticsCredential,
} from "@/lib/google/analytics-oauth";

/**
 * Google Search Console connector — real ranking data (clicks, impressions,
 * position) for the workspace's own site.
 *
 * Access is via a service account: paste its JSON here, then add the SA's email
 * as a user on the property in Search Console. No OAuth dance, and it matches
 * the Drive-storage pattern the app already uses.
 *
 * Config is per-workspace (each company has its own site). Credential
 * resolution (see resolveAnalyticsCredential): the workspace's connected
 * Google account (OAuth) → the workspace's own pasted SA → the platform Drive
 * SA, so an operator running one Google project can grant that single SA
 * access to every property instead of pasting the same JSON repeatedly.
 */

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";

export type GscConfig = { cred: AnalyticsCredential; siteUrl: string; identity: string };

/**
 * Search Console is picky about the site identifier: a Domain property is
 * `sc-domain:example.com`, a URL-prefix property is the exact origin WITH the
 * trailing slash. Normalize the common paste mistakes rather than fail later.
 */
export function normalizeSiteUrl(input: string): string {
  const raw = input.trim();
  if (!raw) return "";
  if (raw.startsWith("sc-domain:")) return raw.toLowerCase();
  // A bare domain is ambiguous; treat it as a domain property, which is what
  // most people mean when they type "example.com".
  if (!/^https?:\/\//i.test(raw)) return `sc-domain:${raw.replace(/^www\./i, "").replace(/\/.*$/, "").toLowerCase()}`;
  return raw.endsWith("/") ? raw : `${raw}/`;
}

export async function getGscConfig(workspaceId?: string | null): Promise<GscConfig | null> {
  const [cred, siteRaw] = await Promise.all([
    resolveAnalyticsCredential(workspaceId, "gsc:service_account"),
    getSetting("gsc:site_url", workspaceId).catch(() => ""),
  ]);
  const siteUrl = normalizeSiteUrl(siteRaw ?? "");
  if (!cred || !siteUrl) return null;
  return { cred, siteUrl, identity: cred.identity };
}

export async function gscConfigured(workspaceId?: string | null): Promise<boolean> {
  return (await getGscConfig(workspaceId)) !== null;
}

/** Every property Google lists for the credential in use. */
async function properties(workspaceId: string | null | undefined, cfg: GscConfig): Promise<Property[]> {
  const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
  return (await googleApi<{ siteEntry?: Property[] }>("https://www.googleapis.com/webmasters/v3/sites", token)).siteEntry ?? [];
}

/**
 * The same website under another name that this workspace's own account can read, when Google refuses the one that was typed.
 * ⚠ Null for the shared credential: what that sees belongs to other companies.
 */
export async function otherNames(workspaceId: string): Promise<{ offer: string | null; old: string | null }> {
  const cfg = await getGscConfig(workspaceId);
  if (!cfg || cfg.cred.kind === "platform_sa") return { offer: null, old: null };
  const listed = await properties(workspaceId, cfg);
  return { offer: sameWebsite(listed, cfg.siteUrl), old: oldAddress(listed, cfg.siteUrl) };
}

export const otherProperty = async (workspaceId: string): Promise<string | null> => (await otherNames(workspaceId)).offer;

/**
 * Live probe: list the properties this service account can actually see, and
 * confirm the configured site is among them. Returns an actionable message —
 * "not shared with the SA" is by far the most common setup mistake.
 */
export async function gscVerify(workspaceId?: string | null): Promise<{ ok: boolean; message: string; sites?: string[] }> {
  const cfg = await getGscConfig(workspaceId);
  if (!cfg) return { ok: false, message: "Connect a Google account (or paste a service account) and set a site URL first." };
  try {
    const listed = await properties(workspaceId, cfg);
    // ⚠ One the account was never confirmed on is listed too, and reads nothing.
    const sites = listed.filter(canRead).map((s) => s.siteUrl);
    if (!sites.length) {
      return {
        ok: false,
        message:
          cfg.cred.kind === "oauth"
            ? `${cfg.identity} can't see any Search Console properties. Open Search Console with that account, or connect a different one.`
            : `No properties are shared with ${cfg.identity}. In Search Console → Settings → Users and permissions, add that address as a user.`,
        sites,
      };
    }
    if (!sites.includes(cfg.siteUrl)) {
      // Name the visible properties only when the credential is this
      // workspace's own — a shared credential's list belongs to other tenants.
      const own = cfg.cred.kind !== "platform_sa";
      const other = own ? sameWebsite(listed, cfg.siteUrl) : null;
      if (other) return { ok: false, message: `${cfg.identity} can't read "${cfg.siteUrl}", but can read "${other}", which is the same website. Enter that as the site.`, sites };
      const old = own ? oldAddress(listed, cfg.siteUrl) : null;
      if (old) return { ok: false, message: `${cfg.identity} can't read "${cfg.siteUrl}", only "${old}". Google keeps the two apart, and the one with http:// holds next to nothing. Get access under "Get access to your search figures" below.`, sites };
      return {
        ok: false,
        message: own
          ? `${cfg.identity} can see ${sites.length} propert${sites.length === 1 ? "y" : "ies"} (${sites.slice(0, 3).join(", ")}) but not "${cfg.siteUrl}". Copy the identifier exactly as Search Console shows it.`
          : `The credential in use can't see "${cfg.siteUrl}". Copy the identifier exactly as Search Console shows it, and make sure access was granted.`,
        sites: own ? sites : undefined,
      };
    }
    return { ok: true, message: `Connected to ${cfg.siteUrl}.`, sites };
  } catch (e) {
    const raw = e instanceof Error ? e.message : "Verification failed";
    // A disabled Search Console API and an ungranted service account both come
    // back as 403 — explainGoogleError tells them apart and names the fix.
    return {
      ok: false,
      message: explainGoogleError(raw, {
        grantHint:
          cfg.cred.kind === "oauth"
            ? `The connected Google account (${cfg.identity}) needs access to this property in Search Console.`
            : `Add ${cfg.identity} as a user on this property in Search Console → Settings → Users and permissions.`,
      }),
    };
  }
}

export type GscRow = { keys: string[]; clicks: number; impressions: number; ctr: number; position: number };

/** `generativeAi` = performance in Google's AI features only (AI Overviews, AI Mode); unset = everything. */
export type GscScope = "generativeAi";

/** The API's own page ceiling. */
const GSC_PAGE = 25_000;

/**
 * Every row, page by page (startRow), up to `maxRows`. The sync capped page ×
 * date at 500 rows, so the long tail — most blog posts — was never matched
 * (MEA-07).
 */
export async function gscQueryAll(
  workspaceId: string | null | undefined,
  opts: { startDate: string; endDate: string; dimensions?: string[]; maxRows?: number; scope?: GscScope },
): Promise<GscRow[]> {
  const max = opts.maxRows ?? 100_000;
  const out: GscRow[] = [];
  while (out.length < max) {
    const want = Math.min(GSC_PAGE, max - out.length);
    const page = await gscQuery(workspaceId, { ...opts, rowLimit: want, startRow: out.length });
    out.push(...page);
    if (page.length < want) break;
  }
  return out;
}

/**
 * Query Search Analytics. `dimensions` is typically ["query"] or ["page"].
 * Dates are YYYY-MM-DD; GSC data lags ~2 days, so callers should not ask for
 * today and treat an empty result as "no data yet", never as zero traffic.
 */
export async function gscQuery(
  workspaceId: string | null | undefined,
  opts: { startDate: string; endDate: string; dimensions?: string[]; rowLimit?: number; startRow?: number; scope?: GscScope },
): Promise<GscRow[]> {
  const cfg = await getGscConfig(workspaceId);
  if (!cfg) return [];
  const token = await analyticsCredentialToken(workspaceId, cfg.cred, SCOPE);
  const data = await googleApi<{ rows?: GscRow[] }>(
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(cfg.siteUrl)}/searchAnalytics/query`,
    token,
    {
      method: "POST",
      body: {
        startDate: opts.startDate,
        endDate: opts.endDate,
        dimensions: opts.dimensions ?? ["query"],
        rowLimit: Math.min(opts.rowLimit ?? 100, GSC_PAGE),
        ...(opts.startRow ? { startRow: opts.startRow } : {}),
        // Google's AI features only (2026-12-17, roadmap step 1c): web results, data from 18 May 2026, and no
        // `position` in the rows — Google doesn't give one there.
        ...(opts.scope === "generativeAi" ? { type: "web", scope: "generativeAi" } : {}),
      },
    },
  );
  return data.rows ?? [];
}
