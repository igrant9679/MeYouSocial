import Link from "next/link";
import { ChevronDown, Download } from "lucide-react";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { connectWordPressAction, disconnectWordPressAction, resendSeoFieldsAction, savePublishSettingsAction, testWordPressAction } from "@/app/actions/blog-wp";
import { lastProbe, lastSeoDetection, latestPublishReport } from "@/lib/wp-health";
import { liveSeoMismatches } from "@/lib/live-seo";
import { HELPER_DOWNLOAD, seoPluginAdvice } from "@/lib/wp-seo-detect";
import { getPostingTimeZone } from "@/lib/social/slots";
import { formatZonedMoment } from "@/lib/zoned-dates";
import {
  FIXED_NAMES,
  SEO_FIELDS,
  SEO_FIELD_LABELS,
  SEO_PLUGINS,
  SEO_PLUGIN_LABELS,
  effectiveFieldMap,
  isSeoPlugin,
  parseSlugRules,
} from "@/lib/seo-plugins";
import { addSitePageAction, deleteSitePageAction, importPublishedAsPagesAction } from "@/app/actions/blog-optimize";
import { EmptyState } from "@/components/EmptyState";
import { FlashNotice } from "@/components/FlashNotice";
import { loadInventory } from "@/lib/link-inventory";
import { readSiteLinksAction } from "@/app/actions/link-inventory";
import {
  GROUP_NAME,
  groupsShown,
  landingSummary,
  readWebsiteOpen,
  reportRows,
  websiteControls,
  websiteHref,
  type WebsiteGroup,
} from "@/lib/articles-tabs-view";

/**
 * Website — where articles publish: WordPress connected directly, or any other
 * site through a downloaded HTML file. One screen since 2026-12-10 (the
 * "Articles' tabs" mock-ups): five groups, each a one-line summary, ONE open at
 * a time (`?open=`), and the last publish beside them. The controls are the
 * old page's under its old conditions (`websiteControls`, checked by
 * `npm run eval:articles-tabs`); the actions are unchanged and save in place,
 * so the open group stays open.
 *
 * Moved here from /blog/settings 2026-08-12; the old URL redirects here.
 */

function parseList(json: string): string[] {
  try {
    const raw = JSON.parse(json);
    return Array.isArray(raw) ? raw.filter((s): s is string => typeof s === "string") : [];
  } catch {
    return [];
  }
}

const TONE = {
  ok: { background: "var(--green-soft)", color: "var(--green-on)" },
  warn: { background: "var(--amber-soft)", color: "var(--amber-on)" },
  none: { background: "var(--panel)", color: "var(--ink)" },
} as const;
const MARK = { ok: "✓", warn: "!", none: "–" } as const;

export default async function WebsitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const open = readWebsiteOpen(sp);
  const [conn, pages, exportable] = await Promise.all([
    db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id } }),
    db.sitePage.findMany({ where: { workspaceId: workspace.id }, orderBy: { title: "asc" }, take: 100 }),
    db.blogPost.findMany({
      where: { workspaceId: workspace.id, status: { in: ["final_approval", "published"] } },
      orderBy: { updatedAt: "desc" },
      take: 12,
      select: { id: true, title: true, status: true },
    }),
  ]);
  const can = websiteControls(membership.role, Boolean(conn));
  const [probe, report, tz, detection, liveSeo] = conn
    ? await Promise.all([lastProbe(workspace.id), latestPublishReport(workspace.id), getPostingTimeZone(workspace.id).catch(() => "UTC"), lastSeoDetection(workspace.id), liveSeoMismatches(workspace.id).catch(() => null)])
    : [null, null, "UTC", null, null];
  const plugin = conn && isSeoPlugin(conn.seoPlugin) ? conn.seoPlugin : "none";
  // Whether the SEO plugin chosen is the one the site was last seen running (2026-12-10, LSI's "0 of 6 arrived").
  const seoAdvice = conn ? seoPluginAdvice(plugin, detection) : null;
  const seoNeedsLook = seoAdvice?.tone === "warn";
  const activeMap = effectiveFieldMap(plugin, conn?.seoFieldMap);
  const slugRules = parseSlugRules(conn?.slugRules);
  // E-ART-12: every known page and who links to whom.
  const { inv } = await loadInventory(workspace.id);
  const host = conn ? conn.baseUrl.replace(/^https?:\/\//, "") : "";
  const flashText = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, 300) : null);
  const ok = flashText("ok");
  const err = flashText("err");

  const answering = conn?.status === "connected" && (probe?.ok ?? true);
  const summary: Record<WebsiteGroup, { line: string; tag: string; tone: keyof typeof TONE }> = {
    connection: conn
      // The last check outranks the stored status: a test that failed says so here as well as beside the groups.
      ? { line: `WordPress at ${host}, as ${conn.username}`, tag: answering ? "In place" : "Not answering", tone: answering ? "ok" : "warn" }
      : { line: "No site connected. Articles can still be downloaded as HTML.", tag: "Missing", tone: "warn" },
    landing: {
      line: conn
        ? landingSummary({
          seoPlugin: conn.seoPlugin, publishAsDraft: conn.publishAsDraft, categories: parseList(conn.defaultCategories), tags: parseList(conn.defaultTags),
          slugMaxWords: slugRules.maxWords, stripStopWords: slugRules.stripStopWords, prefix: slugRules.prefix ?? null, template: conn.template ?? null,
        })
        : "",
      tag: seoNeedsLook ? "Check the SEO plugin" : "In place", tone: seoNeedsLook ? "warn" : "ok",
    },
    links: {
      line: `${inv.nodes.size} page${inv.nodes.size === 1 ? "" : "s"} known, ${inv.links} link${inv.links === 1 ? "" : "s"} between them${inv.orphans.length ? ` · ${inv.orphans.length} nobody links to` : ""}`,
      tag: inv.orphans.length ? `${inv.orphans.length} alone` : inv.nodes.size ? "All linked" : "None yet",
      tone: inv.orphans.length ? "warn" : inv.nodes.size ? "ok" : "none",
    },
    pages: { line: pages.length ? `${pages.length} page${pages.length === 1 ? "" : "s"} the writer may link to` : "None recorded yet", tag: `${pages.length} page${pages.length === 1 ? "" : "s"}`, tone: "none" },
    export: {
      line: exportable.length ? `${exportable.length} article${exportable.length === 1 ? "" : "s"} ready, for a site that isn't WordPress` : "Nothing approved or published yet",
      tag: `${exportable.length} ready`, tone: "none",
    },
  };

  return (
    <main className="w-full flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" data-website-head>
        <h1 className="font-mono font-bold text-2xl leading-tight m-0">Website</h1>
        <p className="text-sm text-[var(--mute)] m-0 flex-1 min-w-64">
          {conn ? <>Articles publish to <b className="text-[var(--ink)]">{host}</b> (WordPress).</> : "No site is connected: articles can be downloaded as HTML for any site."}{" "}
          How many go out by themselves is the publishing dial on <Link href="/setup/automation" className="underline">Settings → Automation</Link>.
        </p>
        {!conn && can.connect && open !== "connection" && <Link href={websiteHref("connection")} className="btn primary" scroll={false}>Connect WordPress</Link>}
      </div>

      <FlashNotice flash={ok ? { kind: "ok", text: ok } : err ? { kind: "err", text: err } : null} />

      <div className="flex flex-wrap items-start gap-4">
        <div className="flex-[1.5_1_34rem] min-w-0 flex flex-col gap-2.5">
          {groupsShown(Boolean(conn)).map((g) => {
            const isOpen = open === g;
            const sum = summary[g];
            return (
              <section key={g} className="card !p-0" id={g === "links" ? "internal-links" : undefined} data-website-group={g}>
                <Link
                  href={websiteHref(isOpen ? null : g)}
                  scroll={false}
                  aria-expanded={isOpen}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-13 px-4 py-2.5 rounded-[inherit]"
                >
                  <b className="basis-44 shrink-0 text-base">{GROUP_NAME[g]}</b>
                  <span className="flex-1 min-w-56 text-sm text-[var(--mute)]">{sum.line}</span>
                  <span className="tag" style={TONE[sum.tone]}>{sum.tag}</span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden />
                </Link>
                {isOpen && (
                  <div className="px-4 pb-4 pt-1 flex flex-col gap-3" data-website-open={g}>
                    {g === "connection" && (!can.connect ? (
                      <p className="text-sm text-[var(--mute)] m-0">An admin connects a WordPress site here.</p>
                    ) : (
                      <>
                        <form action={connectWordPressAction} className="flex flex-col gap-3">
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">The site&apos;s address (https)</span>
                            <input name="baseUrl" type="url" required placeholder="https://example.com" defaultValue={conn?.baseUrl ?? ""} className="w-full" />
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="text-sm flex flex-col gap-1">
                              <span className="text-xs font-semibold">WordPress username</span>
                              <input name="username" required defaultValue={conn?.username ?? ""} className="w-full" />
                            </label>
                            <label className="text-sm flex flex-col gap-1">
                              <span className="text-xs font-semibold">Application password{conn ? " (type it again to change it)" : ""}</span>
                              <input name="appPassword" type="password" required placeholder="xxxx xxxx xxxx xxxx" className="w-full font-code text-xs" autoComplete="off" />
                            </label>
                          </div>
                          <p className="text-xs text-[var(--mute)] m-0">Make one in WordPress under Users → Profile → Application Passwords. It is stored encrypted, and the connection is tested when you save.</p>
                          <div><SubmitButton className="btn primary" pendingText="Testing…">Save and test</SubmitButton></div>
                        </form>
                        {can.disconnect && (
                          <form action={disconnectWordPressAction} className="border-t border-[var(--line)] pt-3 flex flex-wrap items-center gap-2">
                            <span className="text-xs text-[var(--mute)] flex-1 min-w-48">Disconnecting stops articles publishing to the site until one is connected again.</span>
                            <SubmitButton className="btn" pendingText="Disconnecting…">Disconnect</SubmitButton>
                          </form>
                        )}
                      </>
                    ))}

                    {g === "landing" && conn && seoAdvice && detection && (
                      <div className="rounded-lg px-3 py-2.5 text-sm flex flex-col gap-2" style={TONE[seoAdvice.tone]} data-seo-advice={seoAdvice.tone}>
                        <p className="m-0">{seoAdvice.text}</p>
                        {seoAdvice.needsHelper && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                            <a href={HELPER_DOWNLOAD} download className="btn" data-helper-download>
                              <Download className="w-4 h-4" aria-hidden /> Download the helper plugin
                            </a>
                            <span className="text-xs flex-1 min-w-56">
                              {can.editLanding ? "Then in WordPress: Plugins → Add New Plugin → Upload Plugin, choose the file, Activate. Then press Test the connection." : "A WordPress admin installs it under Plugins → Add New Plugin → Upload Plugin."}
                            </span>
                          </div>
                        )}
                        <span className="text-xs opacity-80">The site was checked {formatZonedMoment(new Date(detection.at), tz)}.</span>
                      </div>
                    )}

                    {g === "landing" && conn && (
                      <form action={savePublishSettingsAction} className="flex flex-col gap-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">SEO plugin</span>
                            <select key={`seoPlugin:${conn.seoPlugin}`} name="seoPlugin" defaultValue={conn.seoPlugin} className="w-full" disabled={!can.editLanding}>
                              {SEO_PLUGINS.map((p) => <option key={p} value={p}>{SEO_PLUGIN_LABELS[p]}</option>)}
                            </select>
                          </label>
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">Author (WordPress username or id)</span>
                            <input name="defaultAuthor" defaultValue={conn.defaultAuthor ?? ""} placeholder="Blank: the connected user" className="w-full" disabled={!can.editLanding} />
                          </label>
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">Categories (commas between)</span>
                            <input name="defaultCategories" defaultValue={parseList(conn.defaultCategories).join(", ")} placeholder="None" className="w-full" disabled={!can.editLanding} />
                          </label>
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">Tags (commas between)</span>
                            <input name="defaultTags" defaultValue={parseList(conn.defaultTags).join(", ")} placeholder="None" className="w-full" disabled={!can.editLanding} />
                          </label>
                        </div>
                        <p className="text-xs text-[var(--mute)] m-0">Categories and tags are matched by name and made if they don&apos;t exist. An article&apos;s own terms win over these.</p>
                        <label className="flex items-start gap-2 text-sm">
                          <input type="checkbox" name="publishAsDraft" defaultChecked={conn.publishAsDraft} disabled={!can.editLanding} className="mt-1" />
                          <span><b>Hand it over as a WordPress draft</b> instead of publishing it. It stays at final approval here until someone publishes it on the site.</span>
                        </label>
                        <div className="flex flex-wrap items-end gap-3">
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">Address: most words</span>
                            <input name="slugMaxWords" type="number" min={1} max={15} defaultValue={slugRules.maxWords} className="w-24" disabled={!can.editLanding} />
                          </label>
                          <label className="text-sm flex flex-col gap-1">
                            <span className="text-xs font-semibold">Address starts with</span>
                            <input name="slugPrefix" defaultValue={slugRules.prefix ?? ""} placeholder="Nothing" className="w-40" disabled={!can.editLanding} />
                          </label>
                          <label className="flex items-center gap-2 text-sm min-h-11">
                            <input type="checkbox" name="slugStripStopWords" defaultChecked={slugRules.stripStopWords} disabled={!can.editLanding} /> Leave out words like “the” and “of”
                          </label>
                        </div>
                        <details className="rounded-lg border border-[var(--line)]" data-landing-more>
                          <summary className="min-h-11 flex items-center px-3 cursor-pointer text-sm font-semibold">More: the post template and the SEO plugin&apos;s field names</summary>
                          <div className="px-3 pb-3 flex flex-col gap-3">
                            <label className="text-sm flex flex-col gap-1">
                              <span className="text-xs font-semibold">Post template (a theme file, e.g. <span className="font-code">template-fullwidth.php</span>)</span>
                              <input name="template" defaultValue={conn.template ?? ""} placeholder="Blank: the theme's usual post template" className="w-full font-code text-xs" disabled={!can.editLanding} />
                              <span className="text-xs text-[var(--mute)]">WordPress quietly uses its usual template when the file isn&apos;t in the active theme, so check the first article published with it.</span>
                            </label>
                            {FIXED_NAMES.has(plugin) ? (
                              <p className="text-xs text-[var(--mute)] m-0">{SEO_PLUGIN_LABELS[plugin]} takes its fields at an address of its own, under fixed names, so there are none to change here.</p>
                            ) : (<>
                            <p className="text-xs text-[var(--mute)] m-0">
                              WordPress keeps a field only when the plugin lets other apps write it. Every publish reads the post back and says which fields arrived (The last publish, beside this): trust that, not these names.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {SEO_FIELDS.map((f) => (
                                <label key={f} className="text-sm flex flex-col gap-1">
                                  <span className="text-xs font-semibold">{SEO_FIELD_LABELS[f]}</span>
                                  <input name={`seo_${f}`} defaultValue={activeMap[f] ?? ""} placeholder="not mapped" className="w-full font-code text-xs" disabled={!can.editLanding} />
                                </label>
                              ))}
                            </div>
                            </>)}
                          </div>
                        </details>
                        {can.editLanding ? <div><SubmitButton className="btn primary">Save</SubmitButton></div> : <p className="text-xs text-[var(--mute)] m-0">An admin changes how articles land.</p>}
                      </form>
                    )}

                    {g === "links" && (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm text-[var(--mute)] m-0 flex-1 min-w-64" data-site-links-summary>
                            {inv.lastCrawl ? <>WordPress last read {formatZonedMoment(inv.lastCrawl, tz)}.</> : conn ? "WordPress hasn't been read yet, so only the articles' own links are counted." : "Without WordPress, only the articles' own links are counted."}
                          </p>
                          {can.readLinks && (
                            <form action={readSiteLinksAction}>
                              <SubmitButton className="btn" pendingText="Reading…">Read links from WordPress</SubmitButton>
                            </form>
                          )}
                        </div>
                        {inv.orphans.length > 0 ? (
                          <div data-site-links>
                            <h3 className="text-sm font-semibold m-0 mb-1">{inv.orphans.length} page{inv.orphans.length === 1 ? "" : "s"} nobody links to</h3>
                            <ul className="m-0 p-0 list-none flex flex-col text-sm" data-orphans>
                              {inv.orphans.slice(0, 15).map((n) => (
                                <li key={n.url} className="flex items-center gap-2 min-w-0 min-h-9 border-b border-[var(--line)] last:border-0" data-orphan={n.kind}>
                                  {n.articleId
                                    ? <Link href={`/blog/${n.articleId}?open=improve#internal-links`} className="font-semibold hover:underline truncate flex-1">{n.title}</Link>
                                    : <a href={n.href} target="_blank" rel="noreferrer" className="font-semibold hover:underline truncate flex-1">{n.title}</a>}
                                  <span className="text-xs text-[var(--mute)] shrink-0">{n.kind === "article" ? "article" : n.kind === "wordpress" ? "on WordPress" : "added by hand"}</span>
                                </li>
                              ))}
                            </ul>
                            {inv.orphans.length > 15 && <p className="text-xs text-[var(--mute)] m-0 mt-1">and {inv.orphans.length - 15} more.</p>}
                            <p className="text-xs text-[var(--mute)] m-0 mt-2">An article&apos;s Improve it lists the other articles that mention its focus keyword, each a click from linking to it.</p>
                          </div>
                        ) : (
                          <p className="text-sm m-0">{inv.nodes.size > 0 ? "Every known page has at least one link to it." : "No pages are known yet: publish an article or record a site page."}</p>
                        )}
                      </>
                    )}

                    {g === "pages" && (
                      <>
                        <p className="text-sm text-[var(--mute)] m-0">Pages of your site the writer may link to from a draft. The audit reads them too.</p>
                        {can.editPages && (
                          <form action={addSitePageAction} className="flex flex-wrap items-center gap-2">
                            <input name="url" type="url" required placeholder="https://…" aria-label="The page's address" className="flex-[1_1_15rem] font-code text-xs" />
                            <input name="title" required placeholder="The page's title" aria-label="The page's title" className="flex-[1_1_10rem]" />
                            <input name="topic" placeholder="Topic (optional)" aria-label="Topic (optional)" className="flex-[0_1_9rem]" />
                            <SubmitButton className="btn" pendingText="Adding…">Add</SubmitButton>
                          </form>
                        )}
                        {pages.length === 0 ? (
                          <EmptyState
                            variant="inline"
                            line="No site pages recorded yet."
                            note={can.editPages ? "The audit and the writer's link suggestions read these. Add your main pages above, or add every published article." : "The audit and the writer's link suggestions read these. An editor records the pages."}
                            action={can.editPages ? { label: "Add every published article", run: importPublishedAsPagesAction, pendingText: "Adding…" } : null}
                          />
                        ) : (
                          <>
                            <ul className="m-0 p-0 list-none flex flex-col text-sm">
                              {pages.map((p) => (
                                <li key={p.id} className="flex items-center gap-2 min-h-11 border-b border-[var(--line)] last:border-0">
                                  <b className="shrink-0 max-w-[40%] truncate">{p.title}</b>
                                  <span className="font-code text-xs text-[var(--mute)] truncate flex-1">{p.url}</span>
                                  {p.topic && <span className="text-xs text-[var(--mute)] shrink-0">{p.topic}</span>}
                                  {can.editPages && (
                                    <form action={deleteSitePageAction} className="shrink-0">
                                      <input type="hidden" name="id" value={p.id} />
                                      <SubmitButton className="btn sm" pendingText="Removing…" aria-label={`Remove ${p.title}`}>Remove</SubmitButton>
                                    </form>
                                  )}
                                </li>
                              ))}
                            </ul>
                            {can.editPages && (
                              <form action={importPublishedAsPagesAction}>
                                <SubmitButton className="btn" pendingText="Adding…">Add every published article</SubmitButton>
                              </form>
                            )}
                          </>
                        )}
                      </>
                    )}

                    {g === "export" && (
                      <>
                        <p className="text-sm text-[var(--mute)] m-0">
                          For a site that isn&apos;t WordPress: one complete HTML file per article — title, description, structured data and text, its pictures inside — ready to paste into your site or host as it is.{" "}
                          <b className="text-[var(--ink)]">Set its share picture on your site after</b>: a picture inside the file can&apos;t be one.
                        </p>
                        {exportable.length === 0 ? (
                          <EmptyState
                            variant="inline"
                            line="Nothing is at final approval, so there is nothing to download."
                            note="An article appears here once every required check has passed."
                            action={{ label: "See what's being written", href: "/publish" }}
                          />
                        ) : (
                          <ul className="m-0 p-0 list-none flex flex-col text-sm" data-exports>
                            {exportable.map((p) => (
                              <li key={p.id} className="flex items-center gap-2 min-h-11 border-b border-[var(--line)] last:border-0">
                                <b className="flex-1 min-w-0 truncate">{p.title}</b>
                                <span className="tag shrink-0" style={p.status === "published" ? TONE.ok : { background: "var(--violet-soft)", color: "var(--violet-on)" }}>{p.status === "published" ? "Published" : "Approved"}</span>
                                <a href={`/api/blog-export/${p.id}`} className="btn sm shrink-0" download><Download className="w-3.5 h-3.5" aria-hidden /> Download</a>
                              </li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>

        {conn && (
          <aside id="health" aria-label="The last publish" className="card flex-[1_1_22rem] max-w-md min-w-0 flex flex-col gap-3 scroll-mt-20" data-wp-health={probe ? (probe.ok ? "ok" : "failing") : "unchecked"}>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold m-0 flex-1">The last publish</h2>
              {can.test && (
                <form action={testWordPressAction}>
                  <SubmitButton className="btn sm" pendingText="Testing…">Test the connection</SubmitButton>
                </form>
              )}
            </div>
            <p className="text-sm m-0">
              {probe
                ? <><b style={{ color: probe.ok ? "var(--green-on)" : "var(--rose-on)" }}>{probe.ok ? "✓ Answering" : "✗ Not answering"}</b> <span className="text-[var(--mute)]">· checked {formatZonedMoment(new Date(probe.at), tz)}: {probe.detail}{!probe.ok && probe.fails > 1 ? ` (${probe.fails} checks in a row)` : ""}</span></>
                : <span className="text-[var(--mute)]">Not checked since it was saved. The engine checks it every few hours.</span>}
            </p>
            {report ? (
              <>
                <div className="rounded-lg p-3 flex flex-col gap-1" style={{ background: "var(--panel)" }} data-publish-report>
                  <Link href={`/blog/${report.postId}`} className="text-sm font-bold hover:underline">{report.title.slice(0, 120)}</Link>
                  <span className="text-xs text-[var(--mute)]">
                    {report.at ? formatZonedMoment(new Date(report.at), tz) : "When: not recorded"}
                    {report.link ? <> · <a href={report.link} target="_blank" rel="noreferrer" className="underline">open it on the site</a></> : null}
                  </span>
                </div>
                <ul className="m-0 p-0 list-none flex flex-col gap-2.5" data-live-summary>
                  {reportRows(report, { seoPluginNeedsLook: seoNeedsLook }).map((r) => (
                    <li key={r.what} className="flex items-start gap-2.5 text-sm" data-report-row={r.tone}>
                      <span aria-hidden className="shrink-0 w-5.5 h-5.5 rounded-full grid place-items-center font-bold text-xs" style={TONE[r.tone]}>{MARK[r.tone]}</span>
                      <span className="flex-1 min-w-0"><b>{r.what}</b><br /><span className="text-[var(--mute)]">{r.detail}</span></span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-[var(--mute)] m-0">Nothing published to it from here yet.</p>
            )}

            {/* Get found, part A (2026-12-19): what each live page shows Google, read after each publish and weekly. */}
            {liveSeo && liveSeo.live > 0 && plugin !== "none" && (
              <section id="live-seo" className="border-t border-[var(--line)] pt-3 flex flex-col gap-2 scroll-mt-20" data-live-seo={liveSeo.mismatched.length ? "off" : "ok"}>
                <h3 className="text-sm font-bold m-0">What the live pages show Google</h3>
                <p className="text-sm m-0">
                  {liveSeo.read === 0
                    ? "No live page's title has been read yet. The engine reads every live article once a week."
                    : liveSeo.mismatched.length === 0
                      ? <><b style={{ color: "var(--green-on)" }}>✓</b> All {liveSeo.read} live page{liveSeo.read === 1 ? "" : "s"} read show Google the title and description Publisher wrote.</>
                      : <><b style={{ color: "var(--amber-on)" }}>{liveSeo.mismatched.length} of {liveSeo.read}</b> live page{liveSeo.read === 1 ? "" : "s"} show Google something else:</>}
                  {liveSeo.read > 0 && liveSeo.read < liveSeo.live && <span className="text-[var(--mute)]"> ({liveSeo.live - liveSeo.read} not read yet.)</span>}
                </p>
                {liveSeo.mismatched.length > 0 && (
                  <>
                    <ul className="m-0 p-0 list-none flex flex-col gap-2 text-sm" data-live-seo-list>
                      {liveSeo.mismatched.slice(0, 25).map((m) => (
                        <li key={m.postId} className="flex flex-col gap-0.5" data-live-seo-row={m.postId}>
                          <Link href={`/blog/${m.postId}?open=results`} className="font-semibold hover:underline">{m.title.slice(0, 100)}</Link>
                          {m.checks.map((c) => (
                            <span key={c.tag} className="text-xs text-[var(--mute)]"><span className="font-code">{c.tag}</span> · {c.note}</span>
                          ))}
                        </li>
                      ))}
                    </ul>
                    {liveSeo.mismatched.length > 25 && <p className="text-xs text-[var(--mute)] m-0">and {liveSeo.mismatched.length - 25} more.</p>}
                    {membership.role === "ADMIN" ? (
                      <form action={resendSeoFieldsAction} className="flex flex-col gap-1.5">
                        {liveSeo.mismatched.slice(0, 50).map((m) => <input key={m.postId} type="hidden" name="postId" value={m.postId} />)}
                        <div>
                          <SubmitButton className="btn primary" pendingText="Sending and reading back…">
                            Re-send SEO fields to {Math.min(liveSeo.mismatched.length, 50) === 1 ? "this one" : `these ${Math.min(liveSeo.mismatched.length, 50)}`}
                          </SubmitButton>
                        </div>
                        <span className="text-xs text-[var(--mute)]">Sends each article&apos;s SEO title and description to the site again, as Re-push SEO meta does, reads back what the site kept, and reads each page again. It changes what these pages tell Google.</span>
                      </form>
                    ) : (
                      <p className="text-xs text-[var(--mute)] m-0">An admin can send their SEO fields again from here.</p>
                    )}
                  </>
                )}
                {liveSeo.lastRun && <span className="text-xs text-[var(--mute)]">Last weekly read {formatZonedMoment(new Date(liveSeo.lastRun.at), tz)}: {liveSeo.lastRun.checked} page{liveSeo.lastRun.checked === 1 ? "" : "s"}{liveSeo.lastRun.unread ? `, ${liveSeo.lastRun.unread} couldn't be read` : ""}.</span>}
              </section>
            )}
          </aside>
        )}
      </div>
    </main>
  );
}
