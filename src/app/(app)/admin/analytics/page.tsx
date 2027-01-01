import { stop } from "@/lib/sentence";
import Link from "next/link";
import { CheckCircle2, AlertTriangle, CirclePlay, Search, BarChart3, RefreshCw, KeyRound, LogIn } from "lucide-react";
import { requireRole, isPlatformOperator } from "@/lib/acl";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { getGscConfig } from "@/lib/analytics/gsc";
import { getGa4Config } from "@/lib/analytics/ga4";
import { youtubeOauthConnected, youtubeRedirectUri, getYoutubeOauthConfig } from "@/lib/youtube/oauth";
import { analyticsOauthConnected, analyticsRedirectUri, type AnalyticsCredential } from "@/lib/google/analytics-oauth";
import { getPublicUrl } from "@/lib/public-url";
import {
  saveGscAction,
  clearGscAction,
  saveGa4Action,
  clearGa4Action,
  saveYoutubeOauthAction,
  connectYoutubeAction,
  disconnectYoutubeAction,
  connectGoogleAnalyticsAction,
  disconnectGoogleAnalyticsAction,
  syncAnalyticsNowAction,
  backfillAnalyticsAction,
  linkUnmatchedPageAction,
  checkGa4SiteAction,
  checkSearchAccessAction,
  usePropertyAction,
  useGa4PropertyAction,
} from "@/app/actions/analytics-connections";
import { readSyncStatus, readUnmatched, SOURCE_LABEL, BACKFILL_SETTING } from "@/lib/analytics/sync";
import { connectedSiteHost, ga4EventCounts, readGa4SiteCheck } from "@/lib/analytics/ga4-site";
import { ga4SiteVerdict, ga4VerdictLine, wrongVisits, looksLikeLead, orderEvents } from "@/lib/get-found";
import { keyEventSetupLine, readKeyEventSetup } from "@/lib/key-events";
import { readAiSearchStatus } from "@/lib/ai-search";
import { getSetting } from "@/lib/settings";
import { ACCESS_MARK, accessOf, askForAccess, askForBoth, addItYourself, refusedSays, type Access } from "@/lib/search-access";
import { askForViewer, offerLine } from "@/lib/ga4-tag";
import { AskMessage } from "@/components/AskMessage";
import { formatZonedMoment, formatDay } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";

// Settings → Analytics: the real-data inputs (Search Console, GA4, YouTube).
// Deliberately separate from API keys: these are per-workspace *connections* to
// the company's own properties, not provider credentials.

export default async function AnalyticsConnectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { workspace, user } = await requireRole("ADMIN");
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const isOperator = isPlatformOperator(user.email);
  const { ok, err } = await searchParams;

  // E-MEA-09: when the 16 months of history were last pulled, and whether a pull is under way.
  // Roadmap step 1 (2026-12-17): which key events GA4 counts here, and whether Google gave its AI figures.
  const [keySetup, aiStatus] = await Promise.all([readKeyEventSetup(workspace.id), readAiSearchStatus(workspace.id)]);
  const [backfilledAt, backfillRunning] = await Promise.all([
    getSetting(BACKFILL_SETTING, workspace.id).catch(() => ""),
    db.job.count({ where: { name: "analytics.backfill", refId: `analytics-backfill:${workspace.id}`, state: { in: ["queued", "running"] } } }),
  ]);
  const [gsc, ga4, yt, ytCfg, gaOauth, origin, rows, driveSa, syncStatus, unmatched, linkable] = await Promise.all([
    getGscConfig(workspace.id),
    getGa4Config(workspace.id),
    youtubeOauthConnected(workspace.id),
    getYoutubeOauthConfig(workspace.id),
    analyticsOauthConnected(workspace.id),
    getPublicUrl(),
    db.workspaceSetting.findMany({
      where: {
        workspaceId: workspace.id,
        key: { in: ["gsc:site_url", "ga4:property_id", "youtube_oauth:client_id", "gsc:service_account", "ga4:service_account"] },
      },
    }),
    db.setting.findUnique({ where: { key: "gdrive:service_account" } }),
    readSyncStatus(workspace.id),
    // E-MEA-10: what had traffic but matched no post, and the articles that
    // could be it (published, no live URL in the app).
    readUnmatched(workspace.id).catch(() => null),
    db.blogPost.findMany({
      where: { workspaceId: workspace.id, status: "published", publishedUrl: null },
      orderBy: { publishedAt: { sort: "desc", nulls: "last" } },
      select: { id: true, title: true },
      take: 100,
    }),
  ]);
  const val = new Map(rows.map((r) => [r.key, r.value]));
  // Get found, part D (2026-12-19): which websites the property measures (kept by the sync), and the events the site
  // records — read live here, since only an admin opens this page.
  const [ga4Check, siteHostNow, events] = ga4
    ? await Promise.all([
      readGa4SiteCheck(workspace.id).catch(() => null),
      connectedSiteHost(workspace.id).catch(() => null),
      ga4EventCounts(workspace.id).then((r) => ({ rows: r, error: null as string | null })).catch((e: unknown) => ({ rows: [] as Array<{ name: string; count: number }>, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) })),
    ])
    : [null, null, null];
  const ga4V = ga4 ? ga4SiteVerdict(ga4Check, siteHostNow) : null;
  const gscAccess = accessOf(Boolean(gsc), syncStatus.gsc), gaAccess = accessOf(Boolean(ga4), syncStatus.ga4);
  const ask = gsc ? askForAccess({ identity: gsc.identity, site: gsc.siteUrl, company: workspace.name }) : null;
  const askViewer = ga4 && ga4V?.kind === "other-tag" ? askForViewer({ identity: ga4.identity, site: ga4V.site, tag: ga4V.sends[0], company: workspace.name }) : null;
  // Both are missing, and for the same address: one message asks for both (2027-01-01).
  const both = gsc && gscAccess === "refused" && !syncStatus.gsc?.offer && ask && askViewer && !ga4Check?.offer && ga4V?.kind === "other-tag" && ga4?.identity === gsc.identity
    ? askForBoth({ identity: gsc.identity, site: gsc.siteUrl, tag: ga4V.sends[0], company: workspace.name }) : null;
  const keyNames = new Set(keySetup?.names ?? []);
  const orderedEvents = events ? orderEvents(events.rows, keyNames) : [];
  const sharedSaEmail = (() => {
    try {
      return (JSON.parse(driveSa?.value ?? "{}") as { client_email?: string }).client_email ?? "";
    } catch {
      return "";
    }
  })();

  return (
    <main className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Analytics connections</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            Real performance data for <b>{workspace.name}</b>{stop(workspace.name)} Each connection is verified live when you save — nothing here
            guesses. Provider API keys live under <Link href="/admin/api-keys" className="underline">API keys</Link>.
          </p>
        </div>
      </div>

      {ok && (
        <div className="card mb-4 flex items-center gap-2" style={{ background: "var(--green-soft)", borderColor: "var(--green)" }}>
          <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "var(--green-on)" }} />
          <span className="text-sm">{ok}</span>
        </div>
      )}
      {err && (
        <div className="card mb-4 flex items-center gap-2" style={{ background: "var(--rose-soft)", borderColor: "var(--rose)" }}>
          <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: "var(--rose-on)" }} />
          <span className="text-sm">{err}</span>
        </div>
      )}

      {/* ── Google OAuth client (shared by every Connect button) ────────── */}
      <form action={saveYoutubeOauthAction} className="card mb-3">
        <div className="flex items-center gap-2 mb-1">
          <KeyRound className="w-4 h-4" style={{ color: "var(--violet-on)" }} />
          <h2 className="font-mono font-bold text-sm flex-1">Google OAuth client</h2>
          <Status on={Boolean(ytCfg)} label="not saved" />
        </div>
        <div className="text-2xs text-[var(--mute)] mb-2 leading-relaxed">
          One OAuth client per workspace powers every &ldquo;Connect&rdquo; below. In Google Cloud Console →{" "}
          <i>APIs &amp; Services → Credentials</i>, create an <b>OAuth client ID</b> (type: Web application) and register{" "}
          <b>both</b> redirect URIs:
          <code className="font-mono text-micro px-1.5 py-0.5 rounded ml-1 inline-block" style={{ background: "var(--zebra)" }}>
            {analyticsRedirectUri(origin)}
          </code>
          <code className="font-mono text-micro px-1.5 py-0.5 rounded ml-1 inline-block" style={{ background: "var(--zebra)" }}>
            {youtubeRedirectUri(origin)}
          </code>
        </div>
        {/* Step-by-step, embedded so nobody has to leave the page to learn the
            dance. <details> keeps the card compact and needs no client JS. */}
        <details className="mb-2 text-2xs text-[var(--mute)] leading-relaxed">
          <summary className="cursor-pointer font-bold select-none">Step-by-step: create the OAuth client in Google Cloud Console</summary>
          <ol className="list-decimal ml-4 mt-1.5 space-y-1">
            <li>
              Open <a href="https://console.cloud.google.com" target="_blank" rel="noreferrer" className="underline">console.cloud.google.com</a> and
              pick the Google Cloud <b>project</b> to use (or create one — top bar → project picker → New project). Check the
              project name in the top bar before every later step: Cloud Console links can silently switch projects.
            </li>
            <li>
              <i>APIs &amp; Services → OAuth consent screen</i>: configure it once — User type <b>External</b>, fill in the app
              name and your email, then <b>Publish</b>{" "}it to &ldquo;In production&rdquo;. Leaving it in Testing makes every
              connection expire after 7 days.
            </li>
            <li>
              <i>APIs &amp; Services → Enabled APIs</i>: enable what the connectors call — <b>Google Search Console API</b>,{" "}
              <b>Google Analytics Data API</b> and <b>Google Analytics Admin API</b> for the analytics connects;{" "}
              <b>YouTube Data API v3</b> and <b>YouTube Analytics API</b> for the YouTube connect.
            </li>
            <li>
              <i>APIs &amp; Services → Credentials → Create credentials → OAuth client ID</i>: Application type{" "}
              <b>Web application</b>, any name. Under <b>Authorized redirect URIs</b> add BOTH URIs shown above,
              character-for-character.
            </li>
            <li>
              Copy the <b>Client ID</b> and <b>Client secret</b> Google shows you into the fields below and hit{" "}
              <b>Save client</b>. (The secret is shown once — if you lose it, make a new secret on the same client.)
            </li>
            <li>
              Hit a <b>Connect</b> button. If Google warns the app is unverified, choose <i>Advanced → Go to (app name)</i> —
              expected for a private client, verification is only needed for public apps.
            </li>
          </ol>
        </details>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-52 text-2xs text-[var(--mute)]">
            OAuth client ID
            <input name="client_id" defaultValue={val.get("youtube_oauth:client_id") ?? ""} placeholder="…apps.googleusercontent.com" className="w-full text-sm font-mono mt-0.5" />
          </label>
          <label className="flex-1 min-w-40 text-2xs text-[var(--mute)]">
            Client secret {ytCfg?.clientSecret ? <span style={{ color: "var(--green-on)" }}>· stored</span> : ""}
            <input name="client_secret" type="password" placeholder={ytCfg?.clientSecret ? "•••••• (leave blank to keep)" : "GOCSPX-…"} className="w-full text-sm font-mono mt-0.5" autoComplete="off" />
          </label>
          <SubmitButton className="btn" pendingText="Saving…">Save client</SubmitButton>
        </div>
      </form>

      {/* ── This workspace's Google account (GSC + GA4 in one consent) ──── */}
      <div className="card mb-3">
        <div className="flex items-center gap-2 mb-1">
          <LogIn className="w-4 h-4" style={{ color: "var(--green-on)" }} />
          <h2 className="font-mono font-bold text-sm flex-1">Google account (Search Console + GA4)</h2>
          <Status on={gaOauth.connected} label="not connected" />
        </div>
        <p className="text-2xs text-[var(--mute)] mb-2 leading-relaxed">
          Sign in with <b>this company&apos;s own Google account</b> — one consent grants read access for both connectors
          below, no service account to create. The account must be able to see the Search Console property and GA4 property.
        </p>
        {gaOauth.connected ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs flex-1 font-mono">{gaOauth.account || "Google account connected."}</span>
            <form action={disconnectGoogleAnalyticsAction}>
              <SubmitButton className="btn" pendingText="Disconnecting…">Disconnect</SubmitButton>
            </form>
          </div>
        ) : (
          <form action={connectGoogleAnalyticsAction}>
            <SubmitButton className="btn primary" pendingText="Redirecting…" disabled={!ytCfg}>
              <LogIn className="w-4 h-4" /> Connect with Google
            </SubmitButton>
            {!ytCfg && <span className="text-2xs text-[var(--mute)] ml-2">Save the OAuth client above first.</span>}
          </form>
        )}
        {/* The shared platform service account is no longer a fallback for
            tenants (it was granted on several companies' properties); only
            the operator can enable it per workspace, so only they see it. */}
        {!gaOauth.connected && (
          <p className="text-micro text-[var(--mute)] mt-2 leading-relaxed">
            Fallback while no account is connected: a service-account JSON of this workspace&apos;s own, pasted below.
            {isOperator && sharedSaEmail && (
              <> The shared platform service account (<code className="font-mono px-1 rounded" style={{ background: "var(--zebra)" }}>{sharedSaEmail}</code>) is used only for workspaces listed in the platform setting <code className="font-mono">analytics:platform_sa_workspaces</code>.</>
            )}
          </p>
        )}
      </div>

      {/* ── Search Console ─────────────────────────────────────────────── */}
      <form action={saveGscAction} className="card mb-3">
        <div className="flex items-center gap-2 mb-1">
          <Search className="w-4 h-4" style={{ color: "var(--blue-on)" }} />
          <h2 className="font-mono font-bold text-sm flex-1">Google Search Console</h2>
          <AccessMark access={gscAccess} />
        </div>
        <p className="text-2xs text-[var(--mute)] mb-2 leading-relaxed">
          Queries, clicks, impressions and average position for your site. Runs on the connected Google account above when
          there is one; otherwise paste a <b>service-account</b> JSON and add its email as a user in Search Console →{" "}
          <i>Settings → Users and permissions</i>.
        </p>
        {gsc && <CredLine cred={gsc.cred} />}
        <label className="block text-2xs text-[var(--mute)] mb-2">
          Site / property
          <input
            name="site_url"
            defaultValue={val.get("gsc:site_url") ?? ""}
            placeholder="sc-domain:example.com  or  https://example.com/"
            className="w-full text-sm font-mono mt-0.5"
          />
          <span className="text-micro">Domain property → <code>sc-domain:example.com</code>. URL-prefix → the exact origin.</span>
        </label>
        <label className="block text-2xs text-[var(--mute)] mb-2">
          Service account JSON {val.get("gsc:service_account") ? <span style={{ color: "var(--green-on)" }}>· stored</span> : sharedSaEmail ? "(optional — falls back to the shared one)" : ""}
          <textarea name="service_account" rows={3} placeholder='{"client_email":"…","private_key":"…"}' className="w-full text-2xs font-mono mt-0.5" />
        </label>
        <div className="flex items-center gap-2">
          <SubmitButton className="btn" pendingText="Verifying…">Save &amp; verify</SubmitButton>
          {gsc && (
            <SubmitButton className="btn" formAction={clearGscAction} pendingText="Clearing…">Disconnect</SubmitButton>
          )}
        </div>
      </form>

      {gsc && gscAccess === "refused" && syncStatus.gsc && (
        <section id="search-access" className="card mb-3 scroll-mt-20 flex flex-col gap-2" style={{ borderColor: "var(--rose)" }} data-search-access>
          <div className="flex flex-wrap items-center gap-2">
            <Search className="w-4 h-4 shrink-0" style={{ color: "var(--rose-on)" }} />
            <h2 className="font-mono font-bold text-sm flex-1 min-w-48 m-0">{both ? "Get access to your search figures and visits" : "Get access to your search figures"}</h2>
            <form action={checkSearchAccessAction}>
              <SubmitButton className="btn sm" pendingText="Asking Google…">Check again</SubmitButton>
            </form>
          </div>
          <p className="text-sm m-0">{refusedSays(syncStatus.gsc, gsc.siteUrl)}</p>
          {syncStatus.gsc.offer ? (
            <form action={usePropertyAction} className="flex flex-wrap items-center gap-2" data-search-offer>
              <p className="text-sm m-0 flex-1 min-w-52">{`The connected account can read the same website as ${syncStatus.gsc.offer}.`}</p>
              <SubmitButton className="btn primary" pendingText="Reading it…">Use this one</SubmitButton>
            </form>
          ) : ask ? (
            <>
              {syncStatus.gsc.old && <p className="text-sm m-0" data-search-old>{addItYourself(syncStatus.gsc.old, gsc.identity)}</p>}
              <p className="text-sm m-0">{both ? `The website's Google Analytics is missing too (below), so this message asks for both. Send it to whoever looks after the website; it takes them five minutes. Publisher sends nothing itself, and notices within six hours that it was let in.` : `Send this to whoever looks after the website. It takes them two minutes. Publisher sends nothing itself, and notices within six hours that it was let in.`}</p>
              <AskMessage key={both ? "both" : "search"} message={both ?? ask} url={gsc.identity} what="email address" />
              {gsc.cred.kind === "oauth" && (
                <p className="text-xs text-[var(--mute)] m-0">{`Does another Google account of yours already open this site in Search Console? Then disconnect ${gsc.identity} above and connect that one.`}</p>
              )}
            </>
          ) : (
            <p className="text-sm m-0">Publisher doesn&apos;t know the connected account&apos;s email address. Disconnect it above and connect it again, then come back here.</p>
          )}
        </section>
      )}

      {/* ── GA4 ────────────────────────────────────────────────────────── */}
      <form action={saveGa4Action} className="card mb-3">
        <div className="flex items-center gap-2 mb-1">
          <BarChart3 className="w-4 h-4" style={{ color: "var(--amber-on)" }} />
          <h2 className="font-mono font-bold text-sm flex-1">Google Analytics 4</h2>
          <AccessMark access={gaAccess === "ok" && ga4V && wrongVisits(ga4V) ? "elsewhere" : gaAccess} />
        </div>
        <p className="text-2xs text-[var(--mute)] mb-2 leading-relaxed">
          Sessions, users and conversions per page. Runs on the connected Google account above when there is one; a pasted
          service account needs <b>Viewer</b> under GA4 → <i>Admin → Property access management</i>. Saving runs a real
          report as the test.
        </p>
        {ga4 && <CredLine cred={ga4.cred} />}
        <label className="block text-2xs text-[var(--mute)] mb-2">
          Property ID
          <input
            name="property_id"
            defaultValue={val.get("ga4:property_id") ?? ""}
            placeholder="123456789"
            className="w-full text-sm font-mono mt-0.5"
          />
          <span className="text-micro">The numeric property id (GA4 → Admin → Property details) — <b>not</b> the G-XXXX measurement ID.</span>
        </label>
        <label className="block text-2xs text-[var(--mute)] mb-2">
          Service account JSON {val.get("ga4:service_account") ? <span style={{ color: "var(--green-on)" }}>· stored</span> : sharedSaEmail ? "(optional — falls back to the shared one)" : ""}
          <textarea name="service_account" rows={3} placeholder='{"client_email":"…","private_key":"…"}' className="w-full text-2xs font-mono mt-0.5" />
        </label>
        <div className="flex items-center gap-2">
          <SubmitButton className="btn" pendingText="Verifying…">Save &amp; verify</SubmitButton>
          {ga4 && (
            <SubmitButton className="btn" formAction={clearGa4Action} pendingText="Clearing…">Disconnect</SubmitButton>
          )}
        </div>
      </form>

      {/* ── Get found, part D: is GA4 measuring the right site? ────────── */}
      {ga4 && ga4V && (
        <section id="ga4-site" className="card mb-3 scroll-mt-20" data-ga4-site={ga4V.kind}>
          <div className="flex items-center gap-2 mb-1">
            <BarChart3 className="w-4 h-4" style={{ color: "var(--amber-on)" }} />
            <h2 className="font-mono font-bold text-sm flex-1">Is GA4 measuring the right site?</h2>
            <form action={checkGa4SiteAction}>
              <SubmitButton className="btn sm" pendingText="Reading GA4…">Check now</SubmitButton>
            </form>
          </div>
          <p className="text-sm m-0 mb-1" style={{ color: ga4V.kind === "ok" ? "var(--green-on)" : ga4V.kind === "unknown" ? "var(--mute)" : "var(--amber-on)" }}>
            {ga4VerdictLine(ga4V)}
          </p>
          {ga4V.kind === "other-tag" && (ga4Check?.offer ? (
            <form action={useGa4PropertyAction} className="flex flex-wrap items-center gap-2 mb-2" data-ga4-offer>
              <p className="text-sm m-0 flex-1 min-w-52">{offerLine(ga4Check.offer, ga4V.site)}</p>
              <SubmitButton className="btn primary" pendingText="Reading it…">Use this one</SubmitButton>
            </form>
          ) : both ? (
            <p className="text-sm m-0 mb-2" data-ga4-both>{ga4Check?.offer === null ? "The connected account can't see that property. " : ""}<a href="#search-access" className="underline font-semibold">The message above</a>{" asks for it, together with Search Console. Once the address is added, press Check now and it offers you the property."}</p>
          ) : askViewer ? (
            <div className="flex flex-col gap-2 mb-2" data-ga4-ask>
              <p className="text-sm m-0">{`${ga4Check?.offer === null ? "The connected account can't see that property." : "Publisher couldn't look through every property the connected account can see, so press Check now again in a few minutes. If it still isn't offered, the account has no access to it."} Send this to whoever looks after the website's Analytics. Publisher sends nothing itself; once the address is added, ${ga4?.cred.kind === "platform_sa" ? "enter the property's ID above" : "press Check now and it offers you the property"}.`}</p>
              <AskMessage message={askViewer} url={ga4!.identity} what="email address" />
            </div>
          ) : null)}
          {ga4Check && (
            <p className="text-2xs text-[var(--mute)] m-0 mb-2">
              {ga4Check.streams ? <>Websites it measures: {ga4Check.streams.length ? ga4Check.streams.map((s) => s.uri ?? s.name).join(", ") : "none"}. </> : null}
              {ga4Check.sessions28 !== null ? <>{ga4Check.sessions28} visit{ga4Check.sessions28 === 1 ? "" : "s"} in 28 days. </> : null}
              {ga4Check.searchClicks28 !== null ? <>Google search sent the site {ga4Check.searchClicks28} clicks over the same days. </> : null}
              {siteHostNow ? <>The connected site: {siteHostNow}. </> : null}
              {ga4Check.siteTags?.length ? <>Its home page sends to {ga4Check.siteTags.join(", ")}. </> : null}
              Read {formatZonedMoment(new Date(ga4Check.at), tz)}; the sync reads it again every few hours.
            </p>
          )}
          <details className="rounded-lg border border-[var(--line)]" data-ga4-events open={orderedEvents.some((e) => looksLikeLead(e.name) && !e.key)}>
            <summary className="min-h-11 flex items-center px-3 cursor-pointer text-sm font-semibold">
              The events the site records{orderedEvents.length ? ` (${orderedEvents.length})` : ""}, the ones that look like leads first
            </summary>
            <div className="px-3 pb-3 flex flex-col gap-2">
              {events?.error ? (
                <p className="text-xs m-0" style={{ color: "var(--amber-on)" }}>GA4 didn&apos;t list them: {events.error}</p>
              ) : orderedEvents.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0">GA4 recorded no events in the last 28 days.</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col text-xs">
                  {orderedEvents.slice(0, 40).map((e) => (
                    <li key={e.name} className="flex items-center gap-2 min-h-8 border-b border-[var(--line)] last:border-0" data-ga4-event={e.name}>
                      <span className="font-code flex-1 min-w-0 truncate">{e.name}</span>
                      <span className="text-[var(--mute)] shrink-0">{e.count.toLocaleString("en-US")} in 28 days</span>
                      {e.key
                        ? <span className="tag shrink-0" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>Key event</span>
                        : looksLikeLead(e.name) ? <span className="tag shrink-0" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>Looks like a lead</span> : null}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-[var(--mute)] m-0">
                A lead counts in Measure only once GA4 marks its event as a key event. Publisher only reads GA4, so marking is
                yours: in GA4, Admin → Data display → Events, then the star (Mark as key event) beside the event. The next
                sync counts it.
              </p>
            </div>
          </details>
        </section>
      )}

      {/* ── YouTube OAuth ──────────────────────────────────────────────── */}
      <div className="card mb-3">
        <div className="flex items-center gap-2 mb-1">
          <CirclePlay className="w-4 h-4" style={{ color: "var(--rose-on)" }} />
          <h2 className="font-mono font-bold text-sm flex-1">YouTube (your channel)</h2>
          <Status on={yt.connected} label="not connected" />
        </div>
        <p className="text-2xs text-[var(--mute)] mb-2 leading-relaxed">
          Uploading and your own channel&apos;s view/watch-time data. This needs <b>OAuth</b>, not a key — YouTube won&apos;t let a
          service account touch a channel. (The Data API key under <Link href="/admin/api-keys" className="underline">API keys</Link> only
          reads public data.) Uses the Google OAuth client at the top of this page.
        </p>

        {yt.connected ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs flex-1">{yt.channel || "Channel connected."}</span>
            <form action={disconnectYoutubeAction}>
              <SubmitButton className="btn" pendingText="Disconnecting…">Disconnect</SubmitButton>
            </form>
          </div>
        ) : (
          <form action={connectYoutubeAction}>
            <SubmitButton className="btn" pendingText="Redirecting…" disabled={!ytCfg}>
              <CirclePlay className="w-4 h-4" /> Connect YouTube
            </SubmitButton>
            {!ytCfg && <span className="text-2xs text-[var(--mute)] ml-2">Save the OAuth client at the top of the page first.</span>}
          </form>
        )}
      </div>

      {/* Sync — the join between these connections and Insights. */}
      {(gsc || ga4) && (
        <div className="card mb-3 flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-52">
            <h2 className="font-mono font-bold text-sm mb-0.5">Sync to Insights</h2>
            <p className="text-2xs text-[var(--mute)] leading-relaxed">
              Pulls per-day clicks, impressions, position and sessions into each published post, which is what fills the
              search &amp; traffic panels on <Link href="/insights" className="underline">Insights</Link>. Runs automatically
              every few hours — Search Console data lags about two days, so more often wouldn&apos;t show more.
              Posts are matched by their published URL, falling back to slug.
            </p>
          </div>
          <form action={syncAnalyticsNowAction}>
            <SubmitButton className="btn" pendingText="Syncing…"><RefreshCw className="w-3.5 h-3.5" /> Sync now</SubmitButton>
          </form>
          <form action={backfillAnalyticsAction} data-backfill>
            <SubmitButton className="btn" pendingText="Queueing…" disabled={backfillRunning > 0}
              title="Search Console keeps 16 months; this pulls all of it into Insights, in the background">
              {backfillRunning > 0 ? "Pulling history…" : "Pull 16 months of history"}
            </SubmitButton>
          </form>
          <p className="basis-full m-0 text-2xs text-[var(--mute)]" data-backfill-status>
            {backfillRunning > 0
              ? <>The history is being pulled now — <Link href="/admin/jobs" className="underline">Jobs</Link> shows how far it is.</>
              : backfilledAt
                ? <>The last 16 months were pulled {formatZonedMoment(new Date(backfilledAt), tz)}; the regular sync keeps the last ten days fresh.</>
                : <>Only the last ten days have been synced so far. A first working connection pulls the history by itself; this does it for a site connected before then.</>}
          </p>
          {/* The last run per source (MEA-06) — a failure used to reach only the server log. */}
          {(syncStatus.gsc || syncStatus.ga4) && (
            <ul className="basis-full m-0 p-0 list-none text-2xs flex flex-col gap-0.5">
              {(["gsc", "ga4"] as const).map((src) => {
                const st = syncStatus[src];
                if (!st) return null;
                return (
                  <li key={src} style={st.ok ? undefined : { color: "var(--rose-on)" }}>
                    <b>{SOURCE_LABEL[src]}</b> · last sync {formatZonedMoment(new Date(st.at), tz)} ·{" "}
                    {st.ok ? st.message : <>failed{st.failures > 1 ? ` ${st.failures} times in a row` : ""}: {st.message}{st.lastOkAt ? ` (last good ${formatDay(new Date(st.lastOkAt), tz)})` : " (never succeeded)"}</>}
                  </li>
                );
              })}
            </ul>
          )}
          {/* Roadmap step 1: what GA4 counts as a result here, and Google's AI figures. */}
          {(ga4 || gsc) && (
            <ul className="basis-full m-0 p-0 list-none text-2xs flex flex-col gap-0.5" data-earned-status>
              {ga4 && <li data-key-events><b>Key events</b> · {keyEventSetupLine(keySetup)}</li>}
              {gsc && (
                <li data-ai-search style={aiStatus && !aiStatus.ok ? { color: "var(--rose-on)" } : undefined}>
                  <b>Google&apos;s AI figures</b> ·{" "}
                  {!aiStatus
                    ? "Not read yet — the next Search Console sync asks for each page's clicks and appearances in AI Overviews and AI Mode."
                    : aiStatus.ok
                      ? `${aiStatus.message}, ${formatDay(new Date(aiStatus.start), "UTC")} – ${formatDay(new Date(aiStatus.end), "UTC")}.`
                      : `Google didn't give them: ${aiStatus.message}`}
                </li>
              )}
            </ul>
          )}
          {/* E-MEA-10: which pages had traffic but match no post. */}
          {unmatched && unmatched.pages.length > 0 && (
            <div className="basis-full text-2xs mt-1 pt-2 border-t border-[var(--line)]">
              <p className="font-semibold m-0">
                {unmatched.total} page{unmatched.total === 1 ? "" : "s"} had traffic but match no post
                {unmatched.total > unmatched.pages.length ? ` — the ${unmatched.pages.length} busiest below` : ""}
              </p>
              <p className="text-[var(--mute)] m-0 mb-1.5">
                Usually your home, service or contact pages. If one is an article published by hand, link it to that article
                and the next sync attaches its numbers{linkable.length === 0 ? " — every published article already has a URL" : ""}.
              </p>
              <ul className="m-0 p-0 list-none flex flex-col gap-1">
                {unmatched.pages.map((pg) => (
                  <li key={pg.path} className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono break-all">{pg.url ?? pg.path}</span>
                    <span className="text-[var(--mute)]">
                      {[pg.clicks ? `${pg.clicks} click${pg.clicks === 1 ? "" : "s"}` : null, pg.sessions ? `${pg.sessions} session${pg.sessions === 1 ? "" : "s"}` : null].filter(Boolean).join(" · ")}
                    </span>
                    {pg.url && linkable.length > 0 && (
                      <form action={linkUnmatchedPageAction} className="flex items-center gap-1">
                        <input type="hidden" name="url" value={pg.url} />
                        <select name="postId" defaultValue="" className="text-2xs max-w-56" aria-label="The article this page is">
                          <option value="">link to an article…</option>
                          {linkable.map((b) => <option key={b.id} value={b.id}>{b.title.slice(0, 70)}</option>)}
                        </select>
                        <SubmitButton className="btn sm" pendingText="Linking…">Link</SubmitButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="card text-xs text-[var(--mute)] leading-relaxed">
        <p className="mb-1">
          <strong>Why these matter:</strong> recommendations are only as good as the data behind them. Until a source is
          connected, anything that would depend on it reports “no data” rather than guessing — the same truthfulness rule the
          rest of the app follows.
        </p>
        <p>
          Worth adding: a <b>search key</b> (Tavily, Serper or Exa) for keyword and competitor research — without one the free public search (Exa) is used, at its rate limit —
          that one lives under <Link href="/admin/api-keys" className="underline">API keys → Search</Link>. Social activity comes from
          <Link href="/admin/connections" className="underline"> Connections</Link> (Unipile).
        </p>
      </div>
    </main>
  );
}

// Module-level, not created during render (PRF-04).
const Status = ({ on, label }: { on: boolean; label: string }) => (
  <span
    className="font-mono text-micro font-bold px-2 py-0.5 rounded-full shrink-0"
    style={{ background: on ? "var(--green-soft)" : "var(--zebra)", color: on ? "var(--green-on)" : "var(--mute)" }}
  >
    {on ? "connected" : label}
  </span>
);

const AccessMark = ({ access }: { access: Access }) => {
  const { text, tone } = ACCESS_MARK[access];
  return (
    <span className="font-mono text-micro font-bold px-2 py-0.5 rounded-full shrink-0" data-access={access}
      style={tone === "mute" ? { background: "var(--zebra)", color: "var(--mute)" } : { background: `var(--${tone}-soft)`, color: `var(--${tone}-on)` }}>
      {text}
    </span>
  );
};

// Name the credential a connector actually runs on, so "connected" never
// hides WHOSE access is being used.
const credLabel = (cred: AnalyticsCredential) =>
  cred.kind === "oauth"
    ? `this workspace's Google account (${cred.identity})`
    : cred.kind === "own_sa"
      ? `this workspace's own service account (${cred.identity})`
      : `the shared platform service account (${cred.identity})`;
const CredLine = ({ cred }: { cred: AnalyticsCredential }) => (
  <p className="text-micro font-mono mb-2" style={{ color: cred.kind === "platform_sa" ? "var(--amber-on)" : "var(--green-on)" }}>
    Running on {credLabel(cred)}.
  </p>
);
