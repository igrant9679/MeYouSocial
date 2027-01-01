import { Suspense } from "react";
import Link from "next/link";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { formatInZone, getPostingTimeZone, zonedParts, zonedTimeToUtc } from "@/lib/social/slots";
import { PUBLISH_HOURS_KEY, publishHours, publishWindow } from "@/lib/publish-hours";
import { parsePublishDay } from "@/lib/client-article";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { getModes, isGloballyPaused } from "@/lib/governance";
import { blockingCheckResults, publishHold } from "@/lib/blog-gates";
import { SubmitButton } from "@/components/SubmitButton";
import { advanceBlogStatusAction } from "@/app/actions/blog";
import { markPublishedManuallyAction } from "@/app/actions/blog-export";
import { StateChip } from "@/components/StageShell";
import { EmptyState } from "@/components/EmptyState";
import { BrokenDescriptionsSection } from "@/components/BrokenDescriptions";
import { UnsourcedSection } from "@/components/Unsourced";
import { AddLiveLink } from "@/components/AddLiveLink";
import { handDay, handDayShort, handoffStatus } from "@/lib/web-handoff";
import { handoffsFor } from "@/lib/web-handoff-data";
import { formatShortDay } from "@/lib/zoned-dates";
import { seenFor } from "@/lib/seen-live-run";
import { FlashNotice } from "@/components/FlashNotice";
import { languageName } from "@/lib/writing-language";
import { ArticlesHead } from "@/components/ArticlesHead";
import {
  STEP_HUE, STEP_LABEL, STEPS, articleHref, doingLine, finalEmptyLine, headSentence, heldLine, nextLine, nextPublishRun, orderDoing,
  publishDayName, shortDay, stepTiles, wordsIn, type Step,
} from "@/lib/articles-view";

// Articles stage (2026-11-19, the owner's "Name by format"; it was the Publish stage, and the article list of the
// Drafts stage). Since 2026-12-09 (the "Articles" mock-ups, the owner's "Build Articles") one overview: the head with
// ONE primary New article, the four steps as tiles (each opens the list at its step), Needs doing — what is being
// written, the step nearest to going out first, each row with its one next step (a held article's "Fix the check"
// opens the article at the group where the check is fixed) —, Final approval (Publish now, Download HTML, Open and
// the by-hand publish, under the old conditions) and Published (the six newest, View live, the box that adds a
// missing live link for an admin). The words and order are pure in `lib/articles-view.ts` (`npm run eval:articles`).
// It owns no data.

/** Rows Needs doing reads, then shows the first of in its order; the rest are on All articles. */
const DOING_READ = 30;
const DOING_SHOWN = 12;

export default async function PublishStage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; new?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const admin = canAdmin(membership.role);
  const editor = canEdit(membership.role);
  const tz = await getPostingTimeZone(workspace.id);
  const now = new Date();
  const [ready, published, wp, publishDayRaw, modes, writing, counts, approvedIdeas, paused, hoursRaw] = await Promise.all([
    db.blogPost.findMany({ where: { workspaceId: workspace.id, status: "final_approval" }, orderBy: { updatedAt: "asc" }, take: 10, select: { id: true, title: true, body: true, status: true, scheduledAt: true, wpPostId: true, refreshStartedAt: true, publishedUrl: true } }),
    db.blogPost.findMany({ where: { workspaceId: workspace.id, status: "published" }, orderBy: { publishedAt: "desc" }, take: 6, select: { id: true, title: true, publishedAt: true, publishedUrl: true, topic: { select: { name: true } } } }),
    db.wordPressConnection.findUnique({ where: { workspaceId: workspace.id }, select: { baseUrl: true } }),
    getSetting("autopilot:publish_day", workspace.id).catch(() => ""),
    getModes(workspace.id),
    db.blogPost.findMany({
      where: { workspaceId: workspace.id, status: { in: ["drafting", "draft_review"] } },
      orderBy: { updatedAt: "desc" },
      take: DOING_READ,
      select: { id: true, title: true, status: true, updatedAt: true, body: true, language: true, translationNote: true, publishedAt: true },
    }),
    db.blogPost.groupBy({ by: ["status"], where: { workspaceId: workspace.id }, _count: { _all: true } }),
    // ⚠ An empty list has to say WHY nothing is being written, and the app
    // knows which of the reasons it is (audit B6/D4): a pause, a manual mode,
    // or an empty pool of approved ideas. Naming the wrong one sends someone to
    // approve an idea that will then sit there because the pause is on.
    db.blogIdea.count({ where: { workspaceId: workspace.id, status: "approved" } }),
    isGloballyPaused(workspace.id),
    getSetting(PUBLISH_HOURS_KEY, workspace.id).catch(() => ""),
  ]);
  // Ordered by which blocker actually dominates: a pause stops everything, a
  // manual mode stops the sweep, and only then does the pool matter.
  const notDrafting = paused
    ? { why: "the global pause is on, so no AI action runs at all", label: "Open Automation", href: "/setup/automation" }
    : modes.blog_drafting === "manual"
      ? { why: "blog drafting is set to manual, so it only runs when someone asks for it", label: "Open Automation", href: "/setup/automation" }
      : approvedIdeas === 0
        ? { why: "no idea has been approved yet — drafting only ever consumes approved ideas", label: "Approve an idea", href: "/ideas" }
        : null;
  const n = Object.fromEntries(STEPS.map((s) => [s, counts.find((c) => c.status === s)?._count._all ?? 0])) as Record<Step, number>;
  // Published articles with no live link beyond the six below — admins can add it (2026-11-23).
  const unlinkedOlder = admin
    ? await db.blogPost.findMany({
        where: { workspaceId: workspace.id, status: "published", publishedUrl: null, id: { notIn: published.map((p) => p.id) } },
        orderBy: { publishedAt: "desc" },
        take: 20,
        select: { id: true, title: true, publishedAt: true, publishedUrl: true, topic: { select: { name: true } } },
      })
    : [];
  const day = publishDayName(publishDayRaw);
  // Automatic only with a website to publish to: without one nothing goes out by itself, whatever the dial says.
  const auto = modes.publishing === "auto" && !!wp;
  // The publish day has hours (roadmap step 3a): outside them what is ready waits, and the line says until when.
  const dayNum = parsePublishDay(publishDayRaw);
  const hours = publishHours(hoursRaw, dayNum !== null);
  const when = nextPublishRun(now, publishDayRaw, tz, publishWindow(now, tz, dayNum, hours, zonedParts, zonedTimeToUtc), hours);
  // What holds each article in review, as checks (their ids say where each is fixed).
  const reviewFailing = new Map<string, Awaited<ReturnType<typeof blockingCheckResults>>>();
  for (const p of writing) if (p.status === "draft_review") reviewFailing.set(p.id, await blockingCheckResults(workspace.id, p.id));
  // The checks are re-run at publish, so an article at final approval can have stopped
  // passing since it arrived (an edit, a new marker) — or be there on an override that
  // can't cover what fails. Say which check, rather than "goes out on the next cycle"
  // for an article that never will (ART-08).
  // Who was sent an article to put on the website, and what they said (lib/web-handoff.ts).
  const handoffs = await handoffsFor(workspace.id, ready.map((p) => p.id));
  const seen = await seenFor(workspace.id, ready);
  const liveAt = (id: string) => handoffs.get(id)?.live?.url ?? seen.get(id)?.url;
  const held = new Map<string, string>();
  for (const p of ready) {
    const hold = await publishHold(workspace.id, p.id);
    if (hold?.stops.length) held.set(p.id, heldLine(hold.stops, hold.overridden));
  }
  const heldInReview = [...reviewFailing.values()].filter((f) => f && f.length > 0).length;
  const tiles = stepTiles({ counts: n, held: heldInReview, heldAtFinal: held.size, newestPublished: published[0]?.publishedAt ?? null, when, auto, tz });
  const doing = orderDoing(writing).slice(0, DOING_SHOWN);
  const doingMore = n.drafting + n.draft_review - doing.length;
  const under = nextLine({ auto, when, ready: Math.max(0, n.final_approval - held.size) });
  const flash = sp.ok ? { kind: "ok" as const, text: sp.ok } : sp.err ? { kind: "err" as const, text: sp.err } : null;

  return (
    <div>
      <ArticlesHead
        title="Articles"
        blurb={headSentence({ site: wp?.baseUrl ?? null, mode: modes.publishing, day })}
        editor={editor}
        newOpen={sp.new === "1"}
        openHref="/publish?new=1"
        closeHref="/publish"
        under={(under || (admin && auto && wp)) ? (
          <p className="text-xs m-0 mt-0.5 flex flex-wrap gap-x-2" data-next-publish>
            {under && <span className="font-semibold">{under}</span>}
            {admin && auto && wp && <Link href="/setup?open=publishDay" className="underline text-[var(--accent-on)]">Change the day</Link>}
            {admin && auto && wp && <Link href="/setup?open=publishHours" className="underline text-[var(--accent-on)]">Change the hours</Link>}
          </p>
        ) : null}
      />

      <FlashNotice flash={flash} />

      <ul className="grid grid-cols-2 lg:grid-cols-4 gap-2 m-0 p-0 list-none mb-4" aria-label="Articles at each step" data-step-tiles>
        {tiles.map((t) => (
          <li key={t.step}>
            <Link href={t.href} className="card lift !p-3 flex flex-col gap-0.5 h-full" data-step-tile={t.step}>
              <span className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold leading-none" style={{ color: `var(--${STEP_HUE[t.step]}-on)` }}>{t.n}</span>
                <span className="text-sm font-semibold">{STEP_LABEL[t.step]}</span>
              </span>
              <span className={`text-2xs ${t.warn ? "font-semibold" : "text-[var(--mute)]"}`} style={t.warn ? { color: "var(--amber-on)" } : undefined}>{t.line}</span>
            </Link>
          </li>
        ))}
      </ul>

      <section className="card mb-4" aria-labelledby="needs-doing" data-needs-doing>
        <div className="flex flex-wrap items-baseline gap-x-3 mb-2">
          <h2 id="needs-doing" className="text-sm font-semibold m-0">Needs doing</h2>
          <p className="text-2xs text-[var(--mute)] m-0">What is being written, the one nearest to going out first. Each row has the one thing to do next.</p>
        </div>
        {doing.length === 0 ? (
          <EmptyState
            variant="inline"
            line={notDrafting ? `No article is drafting: ${notDrafting.why}.` : approvedIdeas > 0 ? `No article is drafting or in review right now — ${approvedIdeas} approved idea${approvedIdeas === 1 ? " is" : "s are"} queued, and the autopilot drafts them on its weekly allowance.` : "No article is drafting or in review right now."}
            action={notDrafting ? { label: notDrafting.label, href: notDrafting.href } : { label: "See the approved ideas", href: "/ideas" }}
          />
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {doing.map((p) => {
              const line = doingLine({ id: p.id, status: p.status as Step, updatedAt: p.updatedAt, words: wordsIn(p.body), failing: reviewFailing.get(p.id) ?? null, version: p.translationNote && p.language && !p.publishedAt ? languageName(p.language) : null }, now, tz);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-doing={p.id}>
                  <StateChip label={STEP_LABEL[p.status as Step] ?? p.status} hue={STEP_HUE[p.status as Step] ?? "zebra"} />
                  <div className="flex-[1_1_18rem] min-w-0">
                    <Link href={`/blog/${p.id}`} className="text-sm font-semibold hover:underline line-clamp-1">{p.title}</Link>
                    <div className={`text-2xs ${line.warn ? "font-semibold" : "text-[var(--mute)]"}`} style={line.warn ? { color: "var(--amber-on)" } : undefined}>{line.why}</div>
                  </div>
                  <Link href={line.open ? articleHref(p.id, line.open) : `/blog/${p.id}`} className="btn sm">{line.next}</Link>
                </li>
              );
            })}
          </ul>
        )}
        {doingMore > 0 && <Link href="/blog?view=list" className="text-2xs underline text-[var(--mute)] mt-1 inline-block">{doingMore} more on All articles</Link>}
      </section>

      <section className="card mb-4" aria-labelledby="final-approval" data-final-approval>
        <h2 id="final-approval" className="text-sm font-semibold mb-2">Final approval</h2>
        {ready.length === 0 ? (
          <p className="text-xs text-[var(--mute)] m-0" data-final-empty>{finalEmptyLine({ auto, when, site: !!wp })}</p>
        ) : (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {ready.map((p) => {
              // A refresh of an article published by hand goes out by hand, website or not.
              const byHand = !wp || (p.refreshStartedAt != null && p.wpPostId == null);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-ready={p.id}>
                  <StateChip label="Final approval" hue="violet" />
                  <div className="flex-[1_1_18rem] min-w-0">
                    <Link href={`/blog/${p.id}`} className="text-sm font-semibold hover:underline line-clamp-1">{p.title}</Link>
                    <div className="text-2xs text-[var(--mute)]">
                      {byHand && handDay(p.scheduledAt, (d) => formatShortDay(d, tz)) && !held.has(p.id) && <b className="text-[var(--ink)]" data-ready-day>{`${handDayShort(handDay(p.scheduledAt, (d) => formatShortDay(d, tz))!)} · `}</b>}
                      {held.has(p.id)
                        ? <span className="font-semibold" style={{ color: "var(--amber-on)" }} data-held-line>{held.get(p.id)}</span>
                        : !wp
                        ? (handoffs.get(p.id) || seen.get(p.id) ? handoffStatus(handoffs.get(p.id) ?? null, seen.has(p.id)) : "No website connected, so it can't publish by itself")
                        : byHand && seen.has(p.id)
                        ? "The new version was found on your website: check the page, then mark it refreshed"
                        : byHand
                        ? `A refresh of an article published by hand: replace the page${p.publishedUrl ? ` at ${p.publishedUrl}` : ""} with this HTML, then mark it refreshed`
                        : p.wpPostId && !p.refreshStartedAt
                        // A hand-off waits as a DRAFT on the site (ART-10): never picked up
                        // again by the sweep, and not live until someone publishes it.
                        ? "Handed to WordPress as a draft, not live yet: Publish now publishes it there"
                        : p.scheduledAt
                          ? `Set for ${formatInZone(p.scheduledAt, tz)} ${tz}`
                          : auto
                            ? when ? `Goes out ${when.today ? "today" : `on ${when.label}`} with the cycle` : "Goes out on the next cycle"
                            : "Waiting for a person"}
                    </div>
                  </div>
                  {admin && wp && !byHand && (
                    <form action={advanceBlogStatusAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton className="btn sm" pendingText="Publishing…" title={p.wpPostId && !p.refreshStartedAt ? "Publish the WordPress draft now and confirm it went live" : "Publish to WordPress now, ahead of the publish day"}>Publish now</SubmitButton>
                    </form>
                  )}
                  {/* The no-WordPress fallback: a self-contained HTML file (images embedded — the app's image URLs need a
                      session and would break on a public site), and a way to record where it went live. */}
                  <a href={`/blog/${p.id}/export`} className="btn sm" title="A self-contained HTML file of this article — add it to any site by hand">Download HTML</a>
                  {admin && byHand && !held.has(p.id) && !liveAt(p.id) && (
                    <Link href={`/blog/${p.id}?open=going#group-going`} className="btn sm" title="Make a link for the person who runs the website: they need no account" data-send-site>{handoffs.get(p.id) ? "See the link" : "Send it to someone"}</Link>
                  )}
                  <Link href={`/blog/${p.id}`} className="btn sm">Open</Link>
                  {admin && byHand && (
                    <form action={markPublishedManuallyAction} className="basis-full flex items-center gap-1.5 flex-wrap pt-1">
                      <input type="hidden" name="id" value={p.id} />
                      <input name="url" type="url" placeholder="https://… where it went live" key={liveAt(p.id) ?? ""} defaultValue={liveAt(p.id) ?? (p.refreshStartedAt ? p.publishedUrl ?? undefined : undefined)} required className="text-xs min-w-64 flex-1" aria-label="Live URL" />
                      <SubmitButton className="btn sm" pendingText="Recording…" title={p.refreshStartedAt ? "Record that the live page now has this revision" : "Record this article as published by hand — social variants and analytics key off it"}>{p.refreshStartedAt ? "Mark as refreshed" : "Mark as published"}</SubmitButton>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!wp && ready.length > 0 && (
          <p className="text-2xs text-[var(--mute)] mt-2 mb-0">
            Download HTML gives a file that stands on its own: the article, its meta title and description, and its images embedded. Add it to your site, then Mark as published with the live link.
            {" "}Add <code>?fragment=1</code> to the download link for just the article body, for pasting into a CMS block.
          </p>
        )}
      </section>

      {/* Reads every article's text, so the page doesn't wait for it. */}
      <Suspense fallback={null}><UnsourcedSection workspaceId={workspace.id} total={n.draft_review + n.final_approval + n.published} /></Suspense>
      <Suspense fallback={null}><BrokenDescriptionsSection workspaceId={workspace.id} editor={editor} /></Suspense>

      <section className="card mb-4" aria-labelledby="published" data-published>
        <div className="flex flex-wrap items-baseline gap-x-3 mb-2">
          <h2 id="published" className="text-sm font-semibold m-0">Published</h2>
          <p className="text-2xs text-[var(--mute)] m-0">{n.published > 0 ? `The ${Math.min(6, n.published) === 1 ? "newest" : `${Math.min(6, n.published)} newest`}, each with its live page.${n.published > 6 ? ` All ${n.published} are under All articles.` : ""}` : "Nothing has gone live yet."}</p>
          {n.published > 6 && <Link href="/blog?view=list&status=published" className="text-xs underline text-[var(--accent-on)] ml-auto">See all {n.published}</Link>}
        </div>
        {published.length > 0 && (
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {published.map((p) => <PublishedRow key={p.id} p={p} admin={admin} tz={tz} />)}
          </ul>
        )}
      </section>

      {/* "Add live link" (2026-11-23): older published articles with no live link would otherwise be found only one
          by one; admins get them here. */}
      {unlinkedOlder.length > 0 && (
        <section className="card mb-4" aria-labelledby="unlinked" data-unlinked>
          <h2 id="unlinked" className="text-sm font-semibold mb-2">Published without a live link</h2>
          <ul className="m-0 p-0 list-none flex flex-col divide-y divide-[var(--line)]">
            {unlinkedOlder.map((p) => <PublishedRow key={p.id} p={p} admin={admin} tz={tz} />)}
          </ul>
        </section>
      )}
    </div>
  );
}

/** One published article: its day, title and Topic, and its live link — or, for an admin, the box that adds the link it lacks. */
function PublishedRow({ p, admin, tz }: { p: { id: string; title: string; publishedAt: Date | null; publishedUrl: string | null; topic: { name: string } | null }; admin: boolean; tz: string }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2" data-published-row={p.id}>
      <span className="font-mono text-2xs text-[var(--mute)] w-14 shrink-0">{p.publishedAt ? shortDay(p.publishedAt, tz) : "—"}</span>
      <div className="flex-[1_1_18rem] min-w-0">
        <Link href={`/blog/${p.id}`} className="text-sm font-semibold hover:underline line-clamp-1">{p.title}</Link>
        <div className="text-2xs text-[var(--mute)]">
          {p.topic?.name ?? "No Topic"}
          {!p.publishedUrl && <> · no live link in Publisher{admin ? "" : " — an admin can add it"}</>}
        </div>
      </div>
      {p.publishedUrl && <a href={p.publishedUrl} target="_blank" rel="noopener noreferrer" className="btn sm">View live ↗</a>}
      {admin && !p.publishedUrl && <AddLiveLink postId={p.id} back="publish" className="basis-full" />}
    </li>
  );
}
