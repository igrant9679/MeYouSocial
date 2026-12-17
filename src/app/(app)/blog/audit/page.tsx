import Link from "next/link";
import { ChevronDown, ExternalLink, Search } from "lucide-react";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import {
  auditItemToIdeaAction,
  clearContentAuditAction,
  runContentAuditAction,
  setAuditItemStatusAction,
} from "@/app/actions/content-audit";
import { RECOMMENDATION_HUE, parseFindings, type Recommendation } from "@/lib/content-audit";
import { EmptyState } from "@/components/EmptyState";
import { FlashNotice } from "@/components/FlashNotice";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";
import { decodeEntities } from "@/lib/html-safety";
import { ResearchResultLink, ShowSelected } from "@/components/ResearchResultLink";
import {
  AUDIT_SHOWS,
  SHOW_LABEL,
  auditControls,
  auditCounts,
  auditHeadButton,
  auditHref,
  canClearAudit,
  nextAfter,
  pickAuditOpen,
  readAuditState,
  recLabel,
  statusLabel,
  visibleAudit,
} from "@/lib/articles-tabs-view";

// FR-15 — the existing-content audit, as one screen since 2026-12-10 (the
// "Articles' tabs" mock-ups): the posts in one list with chips, ONE opened
// beside it with its one next step. Recommendations only: this page cannot
// delete, rewrite or republish anything on the live site. The decisions are
// pure in lib/articles-tabs-view.ts (`npm run eval:articles-tabs`).

const MENU_ITEM = "w-full text-left px-2.5 py-1.5 rounded-md hover:bg-[var(--panel)] focus:bg-[var(--panel)] outline-none flex flex-col";

export default async function ContentAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const s = readAuditState(sp);
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const [stored, conn, sitePages] = await Promise.all([
    db.contentAuditItem.findMany({
      where: { workspaceId: workspace.id },
      orderBy: [{ status: "asc" }, { slopScore: "desc" }],
      take: 300,
    }),
    db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id }, select: { id: true } }),
    // ⚠ A run can only read WordPress posts or the site inventory. With
    // neither, it completes having scanned nothing and stores nothing — so
    // offering "Run the audit" is offering a button that cannot change the
    // page. Say what is missing instead.
    db.sitePage.count({ where: { workspaceId: workspace.id } }),
  ]);
  // Titles read from WordPress before 2026-12-10 kept its entities (&#8217;).
  const items = stored.map((i) => ({ ...i, title: decodeEntities(i.title) }));
  const canRead = Boolean(conn) || sitePages > 0;
  const counts = auditCounts(items);
  const shown = visibleAudit(items, s);
  const open = pickAuditOpen(shown, items, s.open);
  const lastRun = items.reduce<Date | null>((acc, i) => (!acc || i.auditedAt > acc ? i.auditedAt : acc), null);
  const head = auditHeadButton({ role: membership.role, canRead, hasRows: items.length > 0 });
  const clear = canClearAudit(membership.role, items.length);
  const ok = typeof sp.ok === "string" ? sp.ok.slice(0, 300) : null;

  const sentence = items.length
    ? `${items.length} live post${items.length === 1 ? "" : "s"} read${lastRun ? ` on ${formatZonedMoment(lastRun, tz)}` : ""}. ${counts.todo} need${counts.todo === 1 ? "s" : ""} something done; ${counts.keep} ${counts.keep === 1 ? "is" : "are"} fine as ${counts.keep === 1 ? "it is" : "they are"}.`
    : "Reads what is already live and says what to do about each post. Nothing here changes your site.";

  return (
    <main className="p-6 w-full flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" data-audit-head>
        <h1 className="font-mono font-bold text-2xl leading-tight m-0">Content audit</h1>
        <p className="text-sm text-[var(--mute)] m-0 flex-1 min-w-64">{sentence}</p>
        {head?.kind === "connect" && <Link href="/website" className="btn primary">{head.label}</Link>}
        {head?.kind === "run" && (
          <form action={runContentAuditAction}>
            <SubmitButton className="btn primary" pendingText="Reading your posts…">{head.label}</SubmitButton>
          </form>
        )}
        {clear && (
          <details className="relative" data-audit-more>
            <summary className="btn cursor-pointer list-none inline-flex items-center gap-1">More <ChevronDown className="w-4 h-4" aria-hidden /></summary>
            <div role="menu" aria-label="More" className="absolute right-0 z-30 mt-1 p-1.5 card !shadow-lg flex flex-col w-72 max-w-[calc(100vw-2rem)] text-xs">
              <form action={clearContentAuditAction} role="none">
                <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Clearing…">
                  <span className="font-semibold">Clear results</span>
                  <span className="text-2xs text-[var(--mute)] font-normal">Empties this list. Your site is untouched.</span>
                </SubmitButton>
              </form>
            </div>
          </details>
        )}
      </div>

      <FlashNotice flash={ok ? { kind: "ok", text: ok } : null} />

      {items.length === 0 ? (
        <EmptyState
          line={canRead ? "Nothing has been audited yet — a run scores your live posts with the same checks an article must pass before it goes out." : "There is nothing for the audit to read yet."}
          note={
            !canRead
              ? "It reads the posts on a connected WordPress site, or the pages in your site inventory. With neither, a run would find nothing to score."
              : conn
                ? "It reads the posts on your WordPress site."
                : `Without a WordPress connection it reads the ${sitePages} page${sitePages === 1 ? "" : "s"} in your site inventory, which is slower and sees less.`
          }
          action={null}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2" data-audit-toolbar>
            <form action="/blog/audit" className="flex-[0_1_18rem] min-w-48 relative">
              {s.show !== "todo" && <input type="hidden" name="show" value={s.show} />}
              <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--mute)]" aria-hidden />
              <input type="search" name="q" defaultValue={s.q} placeholder="Find a post by its title" aria-label="Find a post by its title" className="w-full !pl-8" />
            </form>
            {AUDIT_SHOWS.map((k) => {
              const on = s.show === k;
              return (
                <Link
                  key={k}
                  href={auditHref({ show: k, q: s.q })}
                  aria-current={on ? "true" : undefined}
                  className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-full border text-sm font-semibold"
                  style={on ? { background: "var(--ink)", color: "var(--bg)", borderColor: "var(--ink)" } : { borderColor: "var(--line-2)" }}
                  data-audit-chip={k}
                >
                  {SHOW_LABEL[k]}
                  <span className="text-2xs px-1.5 rounded-full" style={{ background: on ? "color-mix(in srgb, var(--bg) 22%, transparent)" : "var(--panel)" }}>{counts[k]}</span>
                </Link>
              );
            })}
          </div>

          <div className="flex flex-wrap items-start gap-4">
            <section aria-label="Posts" className="card !p-1.5 flex-[1_1_28rem] max-w-2xl min-w-0 flex flex-col" data-audit-list>
              {shown.length === 0 ? (
                <p className="text-sm text-[var(--mute)] m-0 p-3">{s.q ? "No post here has that in its title." : s.show === "aside" ? "Nothing is done or set aside yet." : "Nothing here."}</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col">
                  {shown.map((i) => {
                    const hue = RECOMMENDATION_HUE[i.recommendation as Recommendation] ?? "cyan";
                    const cur = open?.id === i.id;
                    const state = statusLabel(i.status);
                    return (
                      <li key={i.id}>
                        {/* On a phone the post sits under the list: a press brings it into view (Research's row link). */}
                        <ResearchResultLink
                          href={auditHref({ ...s, open: i.id })}
                          current={cur}
                          pane={AUDIT_PANE}
                          className="flex items-center gap-2.5 min-h-14 px-2.5 py-2 rounded-lg"
                          style={cur ? { background: "var(--accent-soft)", boxShadow: "inset 3px 0 0 var(--accent)" } : undefined}
                          data-audit-row={i.id}
                        >
                          <span className="tag shrink-0 min-w-16 justify-center" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{recLabel(i.recommendation)}</span>
                          <span className="flex-1 min-w-0 flex flex-col">
                            <b className="text-sm truncate">{i.title}</b>
                            <span className="text-xs text-[var(--mute)]">
                              {i.slopScore != null ? `Score ${i.slopScore}` : "Not scored"}
                              {i.wordCount != null ? ` · ${i.wordCount.toLocaleString("en-GB")} words` : ""}
                              {state ? ` · ${state.toLowerCase()}` : ""}
                            </span>
                          </span>
                        </ResearchResultLink>
                      </li>
                    );
                  })}
                </ul>
              )}
              <details className="mx-1 mt-1 border-t border-[var(--line)]" data-audit-how>
                <summary className="min-h-11 flex items-center px-1.5 cursor-pointer text-sm font-semibold">How the audit scores</summary>
                <ul className="m-0 mb-2 pl-6 pr-2 flex flex-col gap-1 text-sm text-[var(--mute)]">
                  <li>It only reads what is live. Nothing here changes your site, and retire always means a redirect, never a deletion.</li>
                  <li>It scores each post with the checks an article must pass before it goes out: filler phrasing, unsourced claims, thin text, links. Higher is worse.</li>
                  <li>Rankings are known only for articles published from Publisher. The rest are scored on their text alone, so weigh that before retiring one.</li>
                  {!conn && <li>No WordPress connection: it reads the pages in your site inventory instead, which is slower and sees less.</li>}
                </ul>
              </details>
            </section>

            {open && <AuditPanel item={open} role={membership.role} back={(id: string | null) => auditHref({ ...s, open: id })} next={nextAfter(shown, open.id)} />}
          </div>
        </>
      )}
    </main>
  );
}

const AUDIT_PANE = "audit-open";

function AuditPanel({ item, role, back, next }: {
  item: { id: string; url: string; title: string; recommendation: string; status: string; reason: string | null; slopScore: number | null; wordCount: number | null; position: number | null; findings: string };
  role: Parameters<typeof auditControls>[0];
  back: (id: string | null) => string;
  next: string | null;
}) {
  const hue = RECOMMENDATION_HUE[item.recommendation as Recommendation] ?? "cyan";
  const findings = parseFindings(item.findings);
  const c = auditControls(role, item);
  const state = statusLabel(item.status);
  const withOk = (href: string, text: string) => `${href}${href.includes("?") ? "&" : "?"}ok=${encodeURIComponent(text)}`;
  const verb = item.recommendation === "merge" ? "Merge" : item.recommendation === "retire" ? "Retire" : "Rewrite";
  const figures = [
    { label: "Score (higher is worse)", value: item.slopScore != null ? String(item.slopScore) : "—" },
    { label: "Words", value: item.wordCount != null ? item.wordCount.toLocaleString("en-GB") : "—" },
    // Search Console's figures for every page since roadmap step 1d (2026-12-17); the reason line has the clicks and window.
    { label: "Ranking", value: item.position != null ? `Position ${item.position.toFixed(1)}` : "No Search Console figure" },
  ];
  return (
    <section id={AUDIT_PANE} aria-label="The post" className="card flex-[1.4_1_30rem] min-w-0 flex flex-col gap-3 scroll-mt-14" data-audit-open={item.id}>
      <ShowSelected at={item.id} pane={AUDIT_PANE} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="tag" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{recLabel(item.recommendation)}</span>
        {state && <span className="tag" data-audit-state>{state}</span>}
        <span className="flex-1" />
        <a href={item.url} target="_blank" rel="noreferrer noopener" className="btn sm">Open the live page <ExternalLink className="w-3.5 h-3.5" aria-hidden /></a>
      </div>
      <h2 className="text-lg font-bold leading-snug m-0 break-words">{item.title}</h2>
      {item.reason && <p className="text-sm m-0">{item.reason}</p>}
      <div className="flex flex-wrap gap-2">
        {figures.map((f) => (
          <span key={f.label} className="flex flex-col min-w-28 px-3 py-2 rounded-lg border border-[var(--line)]">
            <span className="text-xs text-[var(--mute)]">{f.label}</span>
            <b className="text-base">{f.value}</b>
          </span>
        ))}
      </div>
      {findings.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-semibold m-0">What the audit found</h3>
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {findings.map((f) => (
              <li key={f.label} className="flex flex-wrap items-baseline gap-x-3 px-3 py-2 rounded-lg text-sm" style={{ background: "var(--panel)" }}>
                <b className="basis-36 shrink-0">{f.label}</b>
                <span className="flex-1 min-w-40">{f.detail}</span>
                <span className="text-xs text-[var(--mute)]" title="Added to the score">+{f.weight}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(c.idea || c.aside || c.reopen) ? (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--line)]" data-audit-actions>
          {c.idea && (
            <form action={auditItemToIdeaAction}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="back" value={withOk(back(next), `“${verb}: ${item.title.slice(0, 120)}” is on the Ideas board.`)} />
              <SubmitButton className="btn primary" pendingText="Making it…">{c.idea}</SubmitButton>
            </form>
          )}
          {c.aside && (
            <form action={setAuditItemStatusAction}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="status" value="dismissed" />
              <input type="hidden" name="back" value={withOk(back(next), "Set aside. It is under Done or set aside.")} />
              <SubmitButton className="btn" pendingText="Setting aside…">Set aside</SubmitButton>
            </form>
          )}
          {c.reopen && (
            <form action={setAuditItemStatusAction}>
              <input type="hidden" name="id" value={item.id} />
              <input type="hidden" name="status" value="open" />
              <input type="hidden" name="back" value={withOk(back(item.id), "Back in the list.")} />
              <SubmitButton className="btn" pendingText="Bringing it back…">Bring it back</SubmitButton>
            </form>
          )}
          <span className="text-xs text-[var(--mute)] flex-1 min-w-48">
            {c.idea ? "Making the idea opens the next post." : c.aside ? "Nothing to do. Set it aside to hide it." : item.status === "actioned" ? <>It is on the <Link href="/ideas" className="underline">Ideas board</Link>.</> : ""}
          </span>
        </div>
      ) : (
        <p className="text-xs text-[var(--mute)] m-0 pt-2 border-t border-[var(--line)]">An editor acts on these.</p>
      )}
    </section>
  );
}
