import Link from "next/link";
import { ExternalLink, Gauge, Check, X } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { Banner } from "@/components/SocialPostCard";
import { SITE_SECTIONS, readSiteState, siteHref, siteOpen, siteSections } from "@/lib/measure-tabs-view";
import { EmptyState } from "@/components/EmptyState";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CsvButton } from "@/components/CsvButton";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";
import { startSiteAuditAction } from "@/app/actions/site-audit";
import { ISSUES, isIssueCode, SEVERITY_LABEL, SEVERITY_ORDER, type IssueCode, type Severity } from "@/lib/site-audit/checks";
import { MAX_PAGES, siteOf } from "@/lib/site-audit/crawl";
import { FIELD_LABEL, type FieldMetric } from "@/lib/site-audit/pagespeed";
import { defaultAuditUrl, liveAuditJob, parseSummary } from "@/lib/site-audit/run";

// Measure → Site audit (2026-12-01, the owner's "Build site audit"): the
// website read the way a search engine reads it — what's broken, what costs
// rankings or clicks, and how fast the main pages are for real visitors. Every
// figure is measured by the audit named in the header; a dash is "not
// measured", never zero.
//
// One screen since 2026-12-11 (the owner's "2. Measures"): a head line with the run form (Run audit the one filled
// button, editors), the figures, then chips What it found · Pages · The site as a whole · Page speed · Earlier audits
// (two or more finished) with ONE shown (`show`); a finding pressed opens beside the list (`open`, the most severe
// while none is pressed — `siteOpen`), its pages listed there. `audit` picks an earlier audit, as before.

type SP = { ok?: string; err?: string; audit?: string; show?: string; open?: string };

const HUE: Record<Severity, string> = { error: "rose", warning: "amber", notice: "blue" };
const OK_TEXT: Record<string, string> = {
  started: `Audit started. It reads up to ${MAX_PAGES} pages and checks page speed, which takes a few minutes; this page updates by itself.`,
  running: "An audit is already running — it carries on, and this page updates by itself.",
};

const cell = "py-1.5 px-2 border-b border-[var(--line)] max-md:flex max-md:justify-between max-md:gap-3 max-md:py-1 max-md:px-0 max-md:border-0 max-md:text-right max-md:before:content-[attr(data-label)] max-md:before:text-[var(--mute)] max-md:before:text-left max-md:before:font-mono max-md:before:text-micro max-md:before:uppercase";
const num = `${cell} text-right font-mono tabular-nums`;
const th = "py-1.5 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]";

const fmtS = (ms: number | null | undefined) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)} s`);
const shortUrl = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "") || u;

function Chip({ sev, children }: { sev: Severity; children: React.ReactNode }) {
  return (
    <span className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ background: `var(--${HUE[sev]}-soft)`, color: `var(--${HUE[sev]}-on)` }}>
      {children}
    </span>
  );
}

function Tile({ label, value, sub, delta, goodWhenUp }: { label: string; value: string; sub?: string; delta?: number | null; goodWhenUp?: boolean }) {
  const good = delta != null && (goodWhenUp ? delta > 0 : delta < 0);
  return (
    <div className="rounded-xl border border-[var(--line)] p-3 flex flex-col gap-1">
      <span className="text-2xs text-[var(--mute)] leading-tight">{label}</span>
      <div className="flex items-baseline gap-2">
        <span className="font-mono font-bold text-2xl tabular-nums">{value}</span>
        {delta != null && delta !== 0 && (
          <span className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full" style={{ background: `var(--${good ? "green" : "rose"}-soft)`, color: `var(--${good ? "green" : "rose"}-on)` }} title="vs the audit before">
            {delta > 0 ? "▲" : "▼"} {Math.abs(delta)}
          </span>
        )}
      </div>
      {sub && <p className="text-micro text-[var(--mute)] leading-snug m-0">{sub}</p>}
    </div>
  );
}

function Fact({ ok, label, note }: { ok: boolean | null; label: string; note: string }) {
  const hue = ok === null ? "mute" : ok ? "green-on" : "rose-on";
  return (
    <li className="flex items-start gap-2">
      <span className="mt-0.5 shrink-0" style={{ color: `var(--${hue})` }}>{ok === null ? "–" : ok ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}</span>
      <span><b>{label}</b> <span className="text-[var(--mute)]">— {note}</span></span>
    </li>
  );
}

function FieldCell({ m, fmt }: { m: FieldMetric | null | undefined; fmt: (v: number) => string }) {
  if (!m) return <>—</>;
  const hue = m.category === "FAST" ? "green" : m.category === "AVERAGE" ? "amber" : m.category === "SLOW" ? "rose" : null;
  return (
    <span title={m.category ? FIELD_LABEL[m.category] : undefined} style={hue ? { color: `var(--${hue}-on)` } : undefined}>
      {fmt(m.p75)}{m.category ? ` · ${FIELD_LABEL[m.category]}` : ""}
    </span>
  );
}

export default async function SiteAuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const view = readSiteState(sp);
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const editor = canEdit(membership.role);
  const [audits, live, suggested] = await Promise.all([
    db.siteAudit.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "desc" }, take: 13 }),
    liveAuditJob(workspace.id),
    defaultAuditUrl(workspace.id),
  ]);
  const inFlight = audits.find((a) => a.status === "queued" || a.status === "running") ?? null;
  // A row still "running" with no live job was cut short (a redeploy kills the container).
  const running = inFlight && live ? inFlight : null;
  const stopped = inFlight && !live ? inFlight : null;
  const finished = audits.filter((a) => a.status === "done" || a.status === "failed");
  const shown = (view.audit ? finished.find((a) => a.id === view.audit) : null) ?? finished[0] ?? null;
  // The comparison is with the last finished audit of the SAME site — another site's numbers mean nothing here.
  const auditedSite = (a: { siteUrl: string; summary: string }) => siteOf(parseSummary(a.summary).start ?? a.siteUrl);
  const previous = shown ? finished.slice(finished.indexOf(shown) + 1).find((a) => a.status === "done" && auditedSite(a) === auditedSite(shown)) ?? null : null;

  const [issues, pages] = shown && shown.status === "done"
    ? await Promise.all([
        db.siteAuditIssue.findMany({ where: { auditId: shown.id }, orderBy: [{ code: "asc" }, { url: "asc" }] }),
        db.siteAuditPage.findMany({ where: { auditId: shown.id }, orderBy: [{ errors: "desc" }, { warnings: "desc" }, { url: "asc" }] }),
      ])
    : [[], []];
  const summary = parseSummary(shown?.summary);
  const prevCounts = parseSummary(previous?.summary).counts ?? {};
  const counts = summary.counts ?? {};
  const byCode = new Map<IssueCode, typeof issues>();
  for (const i of issues) if (isIssueCode(i.code)) (byCode.get(i.code) ?? byCode.set(i.code, []).get(i.code)!).push(i);
  const codes = (Object.keys(counts).filter(isIssueCode) as IssueCode[]).sort((a, b) => SEVERITY_ORDER[ISSUES[a].severity] - SEVERITY_ORDER[ISSUES[b].severity] || (counts[b] ?? 0) - (counts[a] ?? 0));
  const fixed = previous ? (Object.keys(prevCounts).filter((c) => isIssueCode(c) && !counts[c]) as IssueCode[]) : [];
  const crawl = summary.crawl;
  const speed = summary.pagespeed;
  const sections = siteSections(finished.length);
  const show = sections.includes(view.show) ? view.show : "found";
  const openCode = siteOpen(codes, view.open) as IssueCode | null;
  const auditKey = view.audit && shown?.id === view.audit ? view.audit : null;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-1" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Site audit</h1>
          <p className="text-xs text-[var(--mute)] m-0">Your website read the way a search engine reads it — broken pages and links, titles, canonicals, sitemap, robots.txt, HTTPS — and how fast the main pages are for real visitors.</p>
        </div>
      </div>

      {sp.ok && OK_TEXT[sp.ok] && <Banner kind="ok" text={OK_TEXT[sp.ok]} />}
      {sp.err && <Banner kind="err" text={sp.err} />}

      <div className="mb-3" data-site-audit-form>
        {editor ? (
          <form action={startSiteAuditAction} className="flex flex-wrap items-end gap-2">
            <label className="text-sm flex-[0_1_28rem] min-w-60">
              <span className="sr-only">Website to audit</span>
              <input name="url" type="text" inputMode="url" required defaultValue={suggested} placeholder="https://example.com" className="w-full font-mono text-xs" />
            </label>
            <SubmitButton className="btn primary sm" pendingText="Starting…" disabled={!!running}>{running ? "Audit running…" : "Run audit"}</SubmitButton>
          </form>
        ) : (
          <p className="text-xs text-[var(--mute)] m-0">An editor or admin can run an audit.</p>
        )}
        <p className="text-micro text-[var(--mute)] mt-1.5 mb-0">
          Reads up to {MAX_PAGES} pages of this one site, starting from the address and following its links and sitemap; robots.txt is obeyed, and three pages are read at a time.
          Page speed comes from Google PageSpeed Insights for the start page and the four most linked-to pages. A few minutes; the last 12 audits are kept.
        </p>
      </div>

      {running && (
        <div className="card mb-4 text-sm" data-site-audit-running>
          <AutoRefresh seconds={8} />
          Reading <b className="font-mono">{shortUrl(running.siteUrl)}</b> — {running.pagesChecked} page{running.pagesChecked === 1 ? "" : "s"} so far
          {running.startedAt ? <>, started {formatZonedMoment(running.startedAt, tz)}</> : " (waiting for the background queue)"}.
        </div>
      )}
      {stopped && (
        <div className="card mb-4 text-sm" style={{ background: "var(--amber-soft)" }} data-site-audit-stopped>
          The audit of <b className="font-mono">{shortUrl(stopped.siteUrl)}</b> started {formatZonedMoment(stopped.createdAt, tz)} stopped before it finished (the server restarted). Run it again.
        </div>
      )}

      {!shown ? (
        !running && (
          <EmptyState
            line="No audit yet."
            note={editor ? "Run one above — it needs nothing connected, only the site's address." : "An editor or admin can run one."}
            action={null}
          />
        )
      ) : shown.status === "failed" ? (
        <div className="card text-sm" style={{ background: "var(--rose-soft)" }} data-site-audit-failed>
          The audit of <b className="font-mono">{shortUrl(shown.siteUrl)}</b> on {formatZonedMoment(shown.createdAt, tz)} failed: {shown.error ?? "no reason recorded"}.
        </div>
      ) : (
        <div data-site-audit={shown.id}>
          <p className="text-xs text-[var(--mute)] mb-2">
            <b className="text-[var(--ink)] font-mono">{shortUrl(summary.start ?? shown.siteUrl)}</b>{summary.typed ? <> ({shortUrl(summary.typed)} redirects here)</> : null}, audited {formatZonedMoment(shown.finishedAt ?? shown.createdAt, tz)}
            {previous ? <> · compared with {formatZonedMoment(previous.finishedAt ?? previous.createdAt, tz)}</> : " · the first audit of this site, so nothing to compare with yet"}.
          </p>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-2">
            <Tile label="Health" value={shown.health == null ? "—" : `${shown.health}%`} sub={shown.pagesChecked === 1 ? "of the 1 page checked has no error" : `of the ${shown.pagesChecked} pages checked have no error`} delta={shown.health != null && previous?.health != null ? shown.health - previous.health : null} goodWhenUp />
            <Tile label="Errors" value={String(shown.errors)} sub="broken for visitors or search engines" delta={previous ? shown.errors - previous.errors : null} />
            <Tile label="Warnings" value={String(shown.warnings)} sub="cost rankings or clicks" delta={previous ? shown.warnings - previous.warnings : null} />
            <Tile label="Notices" value={String(shown.notices)} sub="worth a look; often deliberate" delta={previous ? shown.notices - previous.notices : null} />
            <Tile label="Pages checked" value={String(shown.pagesChecked)} sub={crawl?.probed ? `and ${crawl.probed} more address${crawl.probed === 1 ? "" : "es"} checked for an answer` : undefined} />
          </div>
          {shown.error && <p className="text-xs mb-2" style={{ color: "var(--amber-on)" }}>{shown.error}</p>}
          {crawl && (crawl.capped || crawl.timeLimited || (summary.robots?.disallowed ?? 0) > 0) && (
            <p className="text-2xs text-[var(--mute)] mb-3" data-site-audit-limits>
              {crawl.capped && <>Stopped at {MAX_PAGES} pages; {crawl.notChecked} more were found and not read, so orphans aren&apos;t judged. </>}
              {crawl.timeLimited && <>Stopped at the time limit before every page was read. </>}
              {(summary.robots?.disallowed ?? 0) > 0 && <>{summary.robots!.disallowed} address{summary.robots!.disallowed === 1 ? "" : "es"} skipped because robots.txt blocks them. </>}
            </p>
          )}

          {/* One section at a time (2026-12-11): the chip names it. */}
          <div className="flex flex-wrap items-center gap-2 mb-3" data-site-chips>
            {SITE_SECTIONS.filter(([k]) => sections.includes(k)).map(([k, label]) => {
              const n = k === "found" ? codes.length : k === "pages" ? pages.length : k === "history" ? finished.length : null;
              return (
                <Link key={k} href={siteHref({ audit: auditKey, show: k })} scroll={false} aria-current={show === k ? "true" : undefined}
                  className="btn sm !rounded-full" style={show === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                  {label}{n != null && <span className="tabular-nums text-2xs font-bold">{n}</span>}
                </Link>
              );
            })}
          </div>

          {show === "found" && <div data-site-section="found">
          {codes.length === 0 ? (
            <p className="card text-sm">Nothing — every check passed.</p>
          ) : (
            <div className="flex flex-wrap items-start gap-3 mb-3">
              <div className="card !py-1.5 flex-[1_1_24rem] min-w-0" data-site-issues>
                {codes.map((code) => {
                  const def = ISSUES[code];
                  const n = counts[code] ?? (byCode.get(code) ?? []).length;
                  const before = previous ? prevCounts[code] ?? 0 : null;
                  const on = openCode === code;
                  return (
                    <Link key={code} href={siteHref({ audit: auditKey, show: "found", open: code })} scroll={false} aria-current={on ? "true" : undefined}
                      className="flex items-center gap-2 py-2 px-2 -mx-2 rounded-lg border-b border-[var(--line)] last:border-0 hover:bg-[var(--zebra)] text-sm"
                      style={on ? { background: "var(--accent-soft)" } : undefined} data-issue={code}>
                      <Chip sev={def.severity}>{def.severity}</Chip>
                      <span className="flex-1 min-w-0 font-semibold truncate">{def.title}</span>
                      {before !== null && before !== n && (
                        <span className="font-mono text-micro text-[var(--mute)] shrink-0" title="vs the audit before">{before === 0 ? "new" : n > before ? `+${n - before}` : `−${before - n}`}</span>
                      )}
                      <span className="font-mono tabular-nums text-xs shrink-0">{n}</span>
                    </Link>
                  );
                })}
              </div>
              {openCode && (() => {
                const def = ISSUES[openCode];
                const rows = byCode.get(openCode) ?? [];
                const n = counts[openCode] ?? rows.length;
                return (
                  <div className="card flex-[1_1_26rem] min-w-0 md:sticky md:under-strip text-xs flex flex-col gap-1.5" data-issue-open={openCode}>
                    <div className="flex items-center gap-2">
                      <Chip sev={def.severity}>{def.severity}</Chip>
                      <h2 className="text-sm font-semibold flex-1 m-0">{def.title}</h2>
                      <span className="font-mono tabular-nums shrink-0">{n}</span>
                    </div>
                    <p className="m-0"><b>Why it matters:</b> {def.why}</p>
                    <p className="m-0"><b>Fix:</b> {def.fix}</p>
                    <ul className="m-0 p-0 list-none flex flex-col gap-0.5">
                      {rows.slice(0, 50).map((r) => (
                        <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 min-w-0">
                          <a href={r.url} target="_blank" rel="noopener noreferrer" className="font-mono hover:underline break-all inline-flex items-center gap-1">{shortUrl(r.url)} <ExternalLink className="w-3 h-3 shrink-0" /></a>
                          {r.detail && <span className="text-[var(--mute)] break-all">{r.detail}</span>}
                        </li>
                      ))}
                    </ul>
                    {n > Math.min(rows.length, 50) && (
                      <p className="m-0 text-micro text-[var(--mute)]">
                        Showing {Math.min(rows.length, 50)} of {n}.
                        {rows.length > 50 && " The rest are in the table of every finding below, which downloads as CSV."}
                        {rows.length < n && ` Only the first ${rows.length} are stored.`}
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
          {fixed.length > 0 && (
            <p className="text-xs mb-3" style={{ color: "var(--green-on)" }} data-site-fixed>
              ✓ No longer found since the audit before: {fixed.map((c) => ISSUES[c].title.toLowerCase()).join("; ")}.
            </p>
          )}

          {issues.length > 0 && (
            <details className="card mb-4" data-site-issue-table>
              <summary className="cursor-pointer text-sm font-semibold">Every finding as a table ({issues.length})</summary>
              <div className="flex justify-end my-1"><CsvButton table="site-audit-findings" filename="site-audit-findings" /></div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse max-md:block" data-narrow-cards data-csv="site-audit-findings">
                  <thead className="max-md:hidden">
                    <tr className="text-left text-[var(--mute)]">
                      <th className={th}>Severity</th><th className={th}>Finding</th><th className={th}>Page</th><th className={th}>Detail</th>
                    </tr>
                  </thead>
                  <tbody className="max-md:block">
                    {[...issues].sort((a, b) => SEVERITY_ORDER[a.severity as Severity] - SEVERITY_ORDER[b.severity as Severity]).map((i) => (
                      <tr key={i.id} className="odd:bg-[var(--zebra)] max-md:block max-md:py-2 max-md:px-2">
                        <td data-label="Severity" className={cell}>{i.severity}</td>
                        <td data-label="Finding" className={cell}>{isIssueCode(i.code) ? ISSUES[i.code].title : i.code}</td>
                        <td data-label="Page" className={`${cell} font-mono break-all`}>{i.url}</td>
                        <td data-label="Detail" className={`${cell} break-all`}>{i.detail ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          </div>}

          {show === "pages" && <div data-site-section="pages">
          <div className="card overflow-x-auto mb-4">
            <div className="flex justify-end mb-1"><CsvButton table="site-audit-pages" filename="site-audit-pages" /></div>
            <table className="w-full text-xs border-collapse max-md:block" data-narrow-cards data-csv="site-audit-pages">
              <thead className="max-md:hidden">
                <tr className="text-left text-[var(--mute)]">
                  <th className={th}>Page</th>
                  <th className={`${th} text-right`}>Answer</th>
                  <th className={`${th} text-right`} title="Clicks from the start page; — = not reached by a link (found in the sitemap or as a language version)">Clicks</th>
                  <th className={th}>Title</th>
                  <th className={`${th} text-right`}>Words</th>
                  <th className={`${th} text-right`} title="Time to deliver the page">Load</th>
                  <th className={`${th} text-right`} title="Pages on the site linking to it">Links in</th>
                  <th className={`${th} text-right`}>Errors</th>
                  <th className={`${th} text-right`}>Warnings</th>
                  <th className={`${th} text-right`}>Notices</th>
                </tr>
              </thead>
              <tbody className="max-md:block">
                {pages.map((p) => (
                  <tr key={p.id} className="odd:bg-[var(--zebra)] max-md:block max-md:py-2 max-md:px-2">
                    <td data-label="Page" className={`${cell} max-w-[300px]`}>
                      <a href={p.url} target="_blank" rel="noopener noreferrer" className="font-mono hover:underline line-clamp-1 break-all">{shortUrl(p.url)}</a>
                      {p.redirectTo && <span className="block text-micro text-[var(--mute)] break-all">→ {shortUrl(p.redirectTo)}</span>}
                    </td>
                    <td data-label="Answer" className={num} style={p.status === 0 || p.status >= 400 ? { color: "var(--rose-on)" } : undefined}>{p.status || "none"}{p.redirectTo ? " (redirect)" : ""}{!p.indexable && p.status === 200 && !p.redirectTo ? " · not indexed" : ""}</td>
                    <td data-label="Clicks" className={num}>{p.depth ?? "—"}</td>
                    <td data-label="Title" className={`${cell} max-w-[260px]`}><span className="line-clamp-1">{p.title ?? "—"}</span></td>
                    <td data-label="Words" className={num}>{p.title || p.words ? p.words : "—"}</td>
                    <td data-label="Load" className={num}>{fmtS(p.ms)}</td>
                    <td data-label="Links in" className={num}>{p.inLinks}</td>
                    <td data-label="Errors" className={num} style={p.errors ? { color: "var(--rose-on)" } : undefined}>{p.errors}</td>
                    <td data-label="Warnings" className={num}>{p.warnings}</td>
                    <td data-label="Notices" className={num}>{p.notices}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>}

          {show === "site" && <div className="mb-4 max-w-3xl" data-site-section="site">
            <section className="card text-xs" data-site-facts>
              <h2 className="sr-only">The site as a whole</h2>
              <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
                {summary.https && (
                  <Fact
                    ok={summary.https.start ? summary.https.httpRedirects !== false : false}
                    label="HTTPS"
                    note={summary.https.start ? (summary.https.httpRedirects === false ? "served over https, but http:// still answers without redirecting" : summary.https.httpRedirects ? "served over https, and http:// redirects to it" : "served over https") : summary.https.httpsAnswers ? "the address audited is http://, but the site answers on https:// — audit that one" : "not served over https"}
                  />
                )}
                <Fact ok={summary.twin ? summary.twin.consolidated : null} label="www and non-www" note={summary.twin ? (summary.twin.consolidated ? `${shortUrl(summary.twin.url)} leads to the same site` : `${shortUrl(summary.twin.url)} answers on its own`) : "the other form doesn't exist, which is fine"} />
                {summary.robots && (
                  <Fact ok={summary.robots.blocksAll ? false : summary.robots.status === 200 ? true : null} label="robots.txt" note={summary.robots.blocksAll ? "blocks every page for every crawler" : summary.robots.status === 200 ? `found${summary.robots.sitemaps.length ? `, lists ${summary.robots.sitemaps.length} sitemap${summary.robots.sitemaps.length === 1 ? "" : "s"}` : ", lists no sitemap"}` : `none (answered ${summary.robots.status || "nothing"})`} />
                )}
                {summary.sitemap && (
                  <Fact ok={summary.sitemap.found.length > 0} label="XML sitemap" note={summary.sitemap.found.length ? `${summary.sitemap.urls} address${summary.sitemap.urls === 1 ? "" : "es"} in ${summary.sitemap.found.length} file${summary.sitemap.found.length === 1 ? "" : "s"} (${summary.sitemap.found.slice(0, 2).map(shortUrl).join(", ")}${summary.sitemap.found.length > 2 ? "…" : ""}); ${summary.sitemap.checked} checked` : summary.sitemap.error ?? "not found at /sitemap.xml, /sitemap_index.xml or /wp-sitemap.xml"} />
                )}
                {summary.external && (
                  <Fact ok={summary.external.links ? summary.external.broken === 0 : null} label="Links to other sites" note={!summary.external.links ? "none on the pages read (social networks aren't counted)" : `${summary.external.checked} of ${summary.external.links} checked, ${summary.external.broken} broken${summary.external.skipped ? ` (${summary.external.skipped} not checked — the first 150 are)` : ""}; social networks are skipped because they refuse automated checks`} />
                )}
              </ul>
            </section>

          </div>}

          {show === "speed" && <div className="mb-4" data-site-section="speed">
            <section className="card text-xs" data-site-speed={speed?.state ?? "none"}>
              <h2 className="text-sm font-semibold mb-1 flex items-center gap-1.5"><Gauge className="w-4 h-4" style={{ color: "var(--teal-on)" }} /> Page speed</h2>
              {!speed || speed.state !== "ok" ? (
                <p className="m-0" style={{ color: speed?.state === "skipped" ? undefined : "var(--amber-on)" }}>
                  {speed?.message ?? "Not measured."}
                  {(speed?.state === "no_key" || speed?.state === "key_refused") && membership.role === "ADMIN" && <> <Link href="/admin/api-keys" className="underline">Settings → Keys</Link></>}
                </p>
              ) : (
                <>
                  <p className="text-2xs text-[var(--mute)] mt-0 mb-2">
                    Score and lab times: Google&apos;s test on a mid-range phone. Real visitors: the 75th percentile of 28 days of Chrome users — this page&apos;s own, or the whole site&apos;s (marked) when the page has too few visits.
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse max-md:block" data-narrow-cards data-csv="site-audit-speed">
                      <thead className="max-md:hidden">
                        <tr className="text-left text-[var(--mute)]">
                          <th className={th}>Page</th>
                          <th className={`${th} text-right`} title="Lighthouse performance score, 0–100">Score</th>
                          <th className={`${th} text-right`} title="Largest Contentful Paint, lab">LCP</th>
                          <th className={`${th} text-right`} title="Real visitors: Largest Contentful Paint">Visitors LCP</th>
                          <th className={`${th} text-right`} title="Real visitors: Interaction to Next Paint">INP</th>
                          <th className={`${th} text-right`} title="Real visitors: Cumulative Layout Shift">CLS</th>
                        </tr>
                      </thead>
                      <tbody className="max-md:block">
                        {speed.results.map((r) => (
                          <tr key={r.url} className="odd:bg-[var(--zebra)] max-md:block max-md:py-2 max-md:px-2">
                            <td data-label="Page" className={`${cell} max-w-[220px]`}>
                              <a href={r.url} target="_blank" rel="noopener noreferrer" className="hover:underline line-clamp-1 font-mono">{shortUrl(r.url)}</a>
                              {r.error && <span className="block text-micro" style={{ color: "var(--amber-on)" }}>{r.error}</span>}
                              {r.opportunities.length > 0 && <span className="block text-micro text-[var(--mute)]">{r.opportunities.join(" · ")}</span>}
                            </td>
                            <td data-label="Score" className={num} style={r.score == null ? undefined : { color: `var(--${r.score >= 90 ? "green" : r.score >= 50 ? "amber" : "rose"}-on)` }}>{r.score ?? "—"}</td>
                            <td data-label="LCP" className={num}>{fmtS(r.lab.lcpMs)}</td>
                            <td data-label="Visitors LCP" className={`${num} whitespace-nowrap`}><FieldCell m={r.field?.lcp} fmt={(v) => fmtS(v)} />{r.field?.scope === "origin" ? " (site)" : ""}</td>
                            <td data-label="INP" className={`${num} whitespace-nowrap`}><FieldCell m={r.field?.inp} fmt={(v) => `${Math.round(v)} ms`} /></td>
                            <td data-label="CLS" className={`${num} whitespace-nowrap`}><FieldCell m={r.field?.cls} fmt={(v) => v.toFixed(2)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex justify-end mt-1"><CsvButton table="site-audit-speed" filename="site-audit-speed" /></div>
                </>
              )}
            </section>
          </div>}

          {show === "history" && <div className="mb-4" data-site-section="history">
          {(finished.length > 1) && (
        <section className="card text-xs" data-site-audit-history>
          <h2 className="text-sm font-semibold mb-2">Earlier audits</h2>
          <ul className="m-0 p-0 list-none flex flex-col gap-1">
            {finished.slice(0, 12).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {a.id === shown?.id ? <b>{formatZonedMoment(a.finishedAt ?? a.createdAt, tz)}</b> : <Link href={siteHref({ audit: a.id })} className="underline">{formatZonedMoment(a.finishedAt ?? a.createdAt, tz)}</Link>}
                <span className="font-mono text-[var(--mute)]">{shortUrl(a.siteUrl)}</span>
                {a.status === "failed" ? <span style={{ color: "var(--rose-on)" }}>failed</span> : (
                  <span className="font-mono">health {a.health == null ? "—" : `${a.health}%`} · {a.pagesChecked} page{a.pagesChecked === 1 ? "" : "s"} · <Chip sev="error">{a.errors}</Chip> <Chip sev="warning">{a.warnings}</Chip> <Chip sev="notice">{a.notices}</Chip></span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-micro text-[var(--mute)] mt-2 mb-0">{SEVERITY_LABEL.error}, {SEVERITY_LABEL.warning.toLowerCase()} and {SEVERITY_LABEL.notice.toLowerCase()} per audit. The last 12 are kept.</p>
        </section>
      )}
          </div>}
        </div>
      )}

      {finished.length > 1 && shown?.status !== "done" && (
        <section className="card text-xs" data-site-audit-history>
          <h2 className="text-sm font-semibold mb-2">Earlier audits</h2>
          <ul className="m-0 p-0 list-none flex flex-col gap-1">
            {finished.slice(0, 12).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                {a.id === shown?.id ? <b>{formatZonedMoment(a.finishedAt ?? a.createdAt, tz)}</b> : <Link href={siteHref({ audit: a.id })} className="underline">{formatZonedMoment(a.finishedAt ?? a.createdAt, tz)}</Link>}
                <span className="font-mono text-[var(--mute)]">{shortUrl(a.siteUrl)}</span>
                {a.status === "failed" ? <span style={{ color: "var(--rose-on)" }}>failed</span> : (
                  <span className="font-mono">health {a.health == null ? "—" : `${a.health}%`} · {a.pagesChecked} page{a.pagesChecked === 1 ? "" : "s"} · <Chip sev="error">{a.errors}</Chip> <Chip sev="warning">{a.warnings}</Chip> <Chip sev="notice">{a.notices}</Chip></span>
                )}
              </li>
            ))}
          </ul>
          <p className="text-micro text-[var(--mute)] mt-2 mb-0">{SEVERITY_LABEL.error}, {SEVERITY_LABEL.warning.toLowerCase()} and {SEVERITY_LABEL.notice.toLowerCase()} per audit. The last 12 are kept.</p>
        </section>
      )}
    </div>
  );
}
