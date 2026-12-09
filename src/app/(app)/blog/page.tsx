import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { redirect } from "next/navigation";
import { requireMembership, canEdit, canAdmin } from "@/lib/acl";
import { getPostingTimeZone } from "@/lib/social/slots";
import { db } from "@/lib/db";
import { SubmitButton } from "@/components/SubmitButton";
import { discoverBlogIdeasAction } from "@/app/actions/blog-ideas";
import { blockingCheckResults } from "@/lib/blog-gates";
import { motifSummaryLabel, parseMotifs } from "@/lib/motifs";
import { EmptyState } from "@/components/EmptyState";
import { FlashNotice } from "@/components/FlashNotice";
import { ArticlesHead } from "@/components/ArticlesHead";
import { ArticleList } from "./ArticleList";
import { boardArticles, listArticles } from "@/lib/article-list";
import {
  COLUMN_EMPTY, STEP_HUE, STEP_LABEL, allHref, boardColumns, cardChips, chips, filterCount, filtered, readListState, shortDay,
  shownLine, weekSummary,
} from "@/lib/articles-view";

// All articles (`/blog`) — since 2026-12-09 (the "Articles" mock-ups, the owner's "Build Articles") one toolbar over
// a board or a list: the head with the Board / List switch and ONE primary New article; the status chips (counted
// within the other filters), a search box and Filters folding Topic and Reviewer, all in the address for BOTH views
// (the board was unfiltered before); the board's four columns, a card's chips as before plus how many checks hold
// it; the list's table with the bulk bar only once something is ticked; this week and the top ideas folded at the
// foot. The address and the words are pure in `lib/articles-view.ts` (`npm run eval:articles`). It owns no data.
//
// ⚠ ONE Articles page, two framings (audit B1.2): /blog/board redirects here (`?view=list`), because old URLs keep working.

const inputCls = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs";

export default async function BlogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const admin = canAdmin(membership.role);
  const tz = await getPostingTimeZone(workspace.id);
  const sp = await searchParams;
  const state = readListState(sp);
  const { q } = state;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const ok = one(sp.ok);
  const err = one(sp.err);
  const flash = ok ? { kind: "ok" as const, text: ok } : err ? { kind: "err" as const, text: err } : null;

  const now = new Date();
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + 7);

  const [topics, members, total, list, board, topIdeas, scheduled, renders] = await Promise.all([
    db.topic.findMany({ where: { workspaceId: workspace.id }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.membership.findMany({ where: { workspaceId: workspace.id, status: "active" }, select: { userId: true, user: { select: { name: true, email: true } } } })
      .then((ms) => ms.map((m) => ({ userId: m.userId, name: m.user.name ?? m.user.email ?? m.userId })).sort((a, b) => a.name.localeCompare(b.name))),
    db.blogPost.count({ where: { workspaceId: workspace.id } }),
    state.view === "list" ? listArticles(workspace.id, q) : Promise.resolve(null),
    state.view === "board" ? boardArticles(workspace.id, q) : Promise.resolve(null),
    db.blogIdea.findMany({
      where: { workspaceId: workspace.id, status: { in: ["discovered", "approved"] } },
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: 4,
    }),
    db.blogPost.findMany({
      where: { workspaceId: workspace.id, scheduledAt: { gte: now, lte: weekEnd } },
      select: { id: true, title: true, scheduledAt: true },
    }),
    db.videoRender.findMany({
      where: { workspaceId: workspace.id, status: { in: ["queued", "rendering"] } },
      select: { id: true, title: true, createdAt: true },
      take: 6,
    }),
  ]);
  if (list && q.page > list.pages) redirect(allHref(state, { page: list.pages }));
  const counts = (list ?? board)?.counts ?? {};
  const shown = list ? list.total : board ? board.posts.length : 0;

  // How many required checks hold each card in review or at final approval (the card says so).
  const failing = new Map<string, number>();
  for (const p of board?.posts ?? []) {
    if (p.status !== "draft_review" && p.status !== "final_approval") continue;
    failing.set(p.id, (await blockingCheckResults(workspace.id, p.id))?.length ?? 0);
  }

  // Week ribbon: next 7 days with scheduled publishes + active renders.
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() + i);
    d.setHours(0, 0, 0, 0);
    const dEnd = new Date(d);
    dEnd.setDate(dEnd.getDate() + 1);
    return {
      date: d,
      publishes: scheduled.filter((s) => s.scheduledAt && s.scheduledAt >= d && s.scheduledAt < dEnd),
      renders: i === 0 ? renders : [],
    };
  });
  const nameOf = new Map(topics.map((t) => [t.id, t.name]));
  const memberOf = new Map(members.map((m) => [m.userId, m.name]));

  return (
    <main className="p-6 w-full">
      <ArticlesHead
        title="All articles"
        blurb="Idea, draft, checks, published. Press an article to open it."
        editor={editor}
        newOpen={state.creating}
        openHref={allHref(state, { creating: true })}
        closeHref={allHref(state, { creating: false })}
      >
        {/* The toggle that replaced the second page. */}
        <div className="flex items-center rounded-lg border border-[var(--line)] overflow-hidden" role="group" aria-label="How to show the articles">
          {(["board", "list"] as const).map((v) => (
            <Link
              key={v}
              href={allHref(state, { view: v, page: 1 })}
              aria-current={state.view === v ? "true" : undefined}
              className="px-2.5 py-1.5 text-xs font-semibold capitalize transition-colors"
              style={state.view === v ? { background: "var(--ink)", color: "var(--bg)" } : { color: "var(--mute)" }}
            >
              {v}
            </Link>
          ))}
        </div>
      </ArticlesHead>

      <FlashNotice flash={flash} />

      {total === 0 ? (
        <section className="card mb-4">
          <EmptyState
            variant="inline"
            line="No articles yet."
            note={editor ? "Approve an idea on the Ideas board and the engine writes the first one — or press New article above." : "An editor approves an idea or creates an article; drafts appear here on their own."}
            action={editor ? { label: "Open the Ideas board", href: "/ideas" } : null}
          />
        </section>
      ) : (
        <>
          {/* ONE toolbar for both views: chips, a search, Filters folded, the count. */}
          <div className="flex flex-wrap items-center gap-2 mb-3" data-article-toolbar>
            <nav className="flex flex-wrap items-center gap-1" aria-label="By step" data-article-status>
              {chips(state, counts).map((c) => (
                <Link
                  key={c.label}
                  href={c.href}
                  aria-current={c.on ? "true" : undefined}
                  className="text-xs font-semibold px-2.5 py-1 rounded-full border"
                  style={c.on ? { background: "var(--ink)", color: "var(--bg)", borderColor: "var(--ink)" } : { borderColor: "var(--line-2)", color: "var(--slate)" }}
                  data-status-chip={c.key ?? "all"}
                >
                  {c.label} <span className="font-mono">{c.n}</span>
                </Link>
              ))}
            </nav>
            <form method="get" action="/blog" className="flex flex-wrap items-center gap-2" data-article-filters>
              {state.view === "list" && <input type="hidden" name="view" value="list" />}
              {q.status && <input type="hidden" name="status" value={q.status} />}
              <label className="text-xs">
                <span className="sr-only">Title or focus keyword</span>
                <input type="search" name="q" defaultValue={q.q} placeholder="Search titles and keywords…" className={`${inputCls} w-56`} />
              </label>
              <details className="relative" open={!!(q.topic || q.reviewer) || undefined}>
                <summary className="btn sm cursor-pointer list-none inline-flex items-center gap-1" data-filters-toggle>
                  Filters{filterCount(q)} <ChevronDown className="w-3.5 h-3.5" aria-hidden />
                </summary>
                <div className="absolute z-20 mt-1 p-3 card !shadow-lg flex flex-col gap-2 w-64">
                  <label className="text-xs flex flex-col gap-0.5">
                    Topic
                    <select key={`topic:${q.topic ?? ""}`} name="topic" defaultValue={q.topic ?? ""} className={inputCls}>
                      <option value="">Any Topic</option>
                      {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs flex flex-col gap-0.5">
                    Reviewer
                    <select key={`reviewer:${q.reviewer ?? ""}`} name="reviewer" defaultValue={q.reviewer ?? ""} className={inputCls}>
                      <option value="">Anyone</option>
                      <option value="none">No reviewer</option>
                      {members.map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                    </select>
                  </label>
                  <button className="btn sm primary self-start">Apply</button>
                </div>
              </details>
              <button className="btn sm">Search</button>
            </form>
            {filtered(q) && <Link href={allHref(state, { status: null, topic: null, reviewer: null, q: "", page: 1 })} className="text-xs underline text-[var(--mute)]">Clear</Link>}
            <span className="ml-auto text-xs text-[var(--mute)]" data-shown-line>{shownLine(shown, total)}</span>
          </div>
          {(q.topic || q.reviewer) && (
            <p className="text-2xs text-[var(--mute)] -mt-1 mb-3" data-filters-set>
              {q.topic && <>Topic: {nameOf.get(q.topic) ?? "a Topic no longer here"}</>}
              {q.topic && q.reviewer && " · "}
              {q.reviewer && <>Reviewer: {q.reviewer === "none" ? "no reviewer" : memberOf.get(q.reviewer) ?? "a former member"}</>}
            </p>
          )}

          {list && (
            <ArticleList state={state} list={list} members={members} editor={editor} admin={admin} timeZone={tz} />
          )}

          {board && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 mb-4" data-article-board>
              {boardColumns(board.posts).map((col) => (
                <section key={col.step} className="min-w-0" aria-label={STEP_LABEL[col.step]}>
                  <h2 className="flex items-center justify-between text-2xs font-mono font-bold uppercase tracking-wider mb-2 px-1" style={{ color: `var(--${STEP_HUE[col.step]}-on)` }}>
                    {STEP_LABEL[col.step]} <span>{col.items.length}</span>
                  </h2>
                  <div className="flex flex-col gap-2">
                    {col.shown.length === 0 && <div className="card text-2xs text-[var(--mute)] py-4 leading-snug">{COLUMN_EMPTY[col.step]}</div>}
                    {col.shown.map((p) => {
                      const motifs = parseMotifs(p.motifs);
                      const snap = p.snapshots[0];
                      const chipList = cardChips({
                        status: p.status,
                        topic: p.topic?.name ?? null,
                        motif: motifs.length ? motifSummaryLabel(motifs).split(" + ")[0] : null,
                        unverified: p.citations.length,
                        missingImages: !p.images.some((i) => i.role === "featured" && i.status === "approved") || !p.images.some((i) => i.role === "og" && i.status === "approved"),
                        openComments: p.comments.length,
                        failing: failing.get(p.id) ?? 0,
                        position: snap?.position ?? null,
                        clicks: snap?.clicks ?? null,
                        scheduled: p.scheduledAt ? shortDay(p.scheduledAt, tz) : null,
                      });
                      return (
                        <Link key={p.id} href={`/blog/${p.id}`} className="card lift block !p-3" data-card={p.id}>
                          <div className="text-sm font-semibold leading-snug mb-1.5">{p.title}</div>
                          {chipList.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {chipList.map((c) => (
                                <span key={c.label} className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full" style={{ background: `var(--${c.hue}-soft)`, color: `var(--${c.hue}-on)` }}>{c.label}</span>
                              ))}
                            </div>
                          )}
                        </Link>
                      );
                    })}
                    {col.more > 0 && (
                      <Link href={allHref(state, { view: "list", status: col.step, page: 1 })} className="text-2xs text-[var(--mute)] underline px-1">
                        + {col.more} more: see the list
                      </Link>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {/* This week and the top ideas, folded (they were two cards under the board). */}
      <details className="card mb-4 group/fold" data-week-fold>
        <summary className="cursor-pointer select-none list-none flex flex-wrap items-baseline gap-x-3">
          <span className="text-sm font-semibold">This week and the top ideas</span>
          <span className="text-2xs text-[var(--mute)]">{weekSummary(scheduled.length, renders.length, topIdeas.length)}</span>
          <ChevronDown className="w-4 h-4 ml-auto self-center transition-transform group-open/fold:rotate-180" aria-hidden />
        </summary>
        <div className="mt-3 flex flex-col gap-4">
          <section aria-label="The next 7 days">
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-xs font-semibold m-0 flex-1">The next 7 days</h3>
              <Link href="/blog/calendar" className="text-xs underline text-[var(--accent-on)]">Open the calendar</Link>
            </div>
            {scheduled.length === 0 && renders.length === 0 ? (
              <p className="text-xs text-[var(--mute)] m-0">Nothing is scheduled and nothing is rendering.</p>
            ) : (
              // 7 columns are unreadable on phones — below ~42rem effective width the week becomes a horizontal track.
              <div className="grid grid-flow-col auto-cols-[minmax(92px,1fr)] overflow-x-auto @2xl:grid-flow-row @2xl:auto-cols-auto @2xl:grid-cols-7 @2xl:overflow-visible gap-1.5 pb-1 @2xl:pb-0">
                {days.map((d, i) => (
                  <div key={i} className="rounded-lg border border-[var(--line)] p-1.5 min-h-[54px]" style={i === 0 ? { background: "var(--zebra)" } : undefined}>
                    <div className="font-mono text-micro text-[var(--mute)] font-bold mb-1">
                      {d.date.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit" }).toUpperCase()}
                    </div>
                    {d.publishes.map((p) => (
                      <Link key={p.id} href={`/blog/${p.id}`} className="block rounded px-1 py-0.5 mb-0.5 text-micro font-bold truncate" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>{p.title}</Link>
                    ))}
                    {d.renders.map((r) => (
                      <Link key={r.id} href="/videos" className="block rounded px-1 py-0.5 mb-0.5 text-micro font-bold truncate" style={{ background: "var(--purple-soft)", color: "var(--purple-on)" }}>🎬 {r.title}</Link>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
          <section aria-label="Top ideas">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <h3 className="text-xs font-semibold m-0 flex-1">Top ideas</h3>
              {editor && (
                <form action={discoverBlogIdeasAction}>
                  <SubmitButton className="btn sm" pendingText="Discovering…">Discover more</SubmitButton>
                </form>
              )}
              <Link href="/ideas?format=article" className="text-xs underline text-[var(--accent-on)]">Open the Ideas board</Link>
            </div>
            {topIdeas.length === 0 ? (
              <EmptyState
                variant="inline"
                line="No open ideas — nothing is queued to be written."
                note="Discovery reads your organisation profile and keyword strategy and proposes titles."
                action={editor ? { label: "Discover article ideas", run: discoverBlogIdeasAction, pendingText: "Discovering…" } : { label: "Open the Ideas board", href: "/ideas" }}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
                {topIdeas.map((i) => (
                  <div key={i.id} className="rounded-lg border border-[var(--line)] p-2.5">
                    <div className="flex items-start gap-2">
                      <span className="text-xs font-semibold leading-snug flex-1">{i.title}</span>
                      {i.priority != null && (
                        <span className="font-mono text-micro font-bold px-1.5 py-0.5 rounded-full shrink-0" style={{ background: "var(--panel)", color: "var(--mute)" }} title={i.priorityReason ?? undefined}>{i.priority}</span>
                      )}
                    </div>
                    {i.angle && <p className="text-micro text-[var(--mute)] mt-1 line-clamp-2">{i.angle}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </details>
    </main>
  );
}
