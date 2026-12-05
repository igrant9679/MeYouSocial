import Link from "next/link";
import { Copy, Pencil, Search, Send, Trash2, Undo2, ExternalLink, ListPlus, Eye, RotateCw, ArrowUp, ArrowDown, CalendarDays, ListOrdered, Shuffle, Repeat, Lock, LockOpen } from "lucide-react";
import { db } from "@/lib/db";
import { isFullyAutonomous } from "@/lib/autonomy";
import { networkFor } from "@/lib/social/networks";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { listCategories } from "@/lib/social/categories";
import { loadPostList, listCounts, listIds, SOURCES, TYPES, DELETABLE_POST_STATUSES, NATURAL_SORT, type ListFilter, type ListTab } from "@/lib/social/post-lists";
import { bulkPostsAction, swapQueuedPostsAction } from "@/app/actions/social-lists";
import { duplicateSocialPostAction, publishNowAction, setEvergreenAction, unscheduleSocialPostAction } from "@/app/actions/social";
import { compact, resultsForPosts, topPerformers, type PostResult } from "@/lib/social/post-results";
import { DeleteButton } from "@/components/DeleteButton";
import { mayHavePosted } from "@/lib/social/unknown-outcome";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { Banner, MediaThumbs, listKeys, STATUS_STYLE } from "@/components/SocialPostCard";
import { RememberTicks } from "@/components/RememberTicks";

/**
 * Queue · Sent · Drafts — the three Socialmonials list tabs (2026-10-17), one
 * component so a filter, a column and a bulk action mean the same thing on
 * each. Server component: filters are a GET form, bulk actions a server-action
 * form the row checkboxes join through the `form` attribute (so no form is
 * ever nested inside another — the nesting trap that once made the Inbox's
 * Dismiss submit the wrong action).
 */

const TITLES: Record<ListTab, { title: string; sentence: (n: number) => string }> = {
  queue: { title: "Queue", sentence: (n) => (n ? `${n} post${n === 1 ? "" : "s"} waiting to go out. When the time comes, each publishes on its own.` : "Nothing is waiting to go out.") },
  sent: { title: "Sent", sentence: (n) => (n ? `${n} post${n === 1 ? "" : "s"} published, partly published or failed — the record of what actually went out.` : "Nothing has been sent yet.") },
  drafts: { title: "Drafts", sentence: (n) => (n ? `${n} draft${n === 1 ? "" : "s"} — nothing here goes anywhere until someone queues, schedules or approves it.` : "No drafts.") },
};

export async function PostList({
  tab,
  workspaceId,
  editor,
  filter,
  flash,
}: {
  tab: ListTab;
  workspaceId: string;
  editor: boolean;
  filter: ListFilter;
  flash: { ok?: string; err?: string };
}) {
  const [{ rows, total, page, pages }, counts, tz, accounts, used] = await Promise.all([
    loadPostList(workspaceId, tab, filter),
    listCounts(workspaceId),
    getPostingTimeZone(workspaceId),
    db.zernioAccount.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" }, select: { accountId: true, platform: true, displayName: true, username: true, status: true } }),
    db.socialPost.findMany({ where: { workspaceId, category: { not: null } }, distinct: ["category"], select: { category: true } }),
  ]);
  const categories = await listCategories(workspaceId, used.map((u) => u.category));
  // Drafts under full autonomy (SOC-04): the sweep gives an undated draft a
  // slot within about half an hour unless a person held it — say so.
  const [fullAuto, heldCount] = tab === "drafts"
    ? await Promise.all([isFullyAutonomous(workspaceId), db.socialPost.count({ where: { workspaceId, status: "draft", heldAt: { not: null } } })])
    : [false, 0];
  const sentence = tab === "drafts" && counts.drafts && fullAuto
    ? `${counts.drafts} draft${counts.drafts === 1 ? "" : "s"} — ⚠ full autonomy is on: the engine gives a draft without a time the next free slot within about half an hour. Held drafts${heldCount ? ` (${heldCount})` : ""} stay here until someone queues them.`
    : tab === "drafts" && counts.drafts && heldCount
      ? `${TITLES.drafts.sentence(counts.drafts)} ${heldCount} held — Queue all leaves ${heldCount === 1 ? "it" : "them"}.`
      : TITLES[tab].sentence(tab === "queue" ? counts.queue : tab === "sent" ? counts.sent : counts.drafts);
  // Sent: each post's results and the 90-day top performers (E-SOC-14).
  const [results, top] = tab === "sent"
    ? await Promise.all([resultsForPosts(rows.map((r) => r.row.id)), topPerformers(workspaceId)])
    : [new Map<string, PostResult>(), { ids: new Set<string>() }];
  const filtered = Boolean(filter.q || filter.category || filter.type || filter.profile || filter.source);
  // Every post in the list, for the remembered ticks (2026-12-04): a tick lasts
  // across tabs, pages and the editor, until its post leaves this list.
  const tickable = editor && tab !== "sent" && rows.length > 0 ? await listIds(workspaceId, tab) : [];

  // The list's own URL with the current filters — where actions come back to.
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries({ q: filter.q, category: filter.category, type: filter.type, profile: filter.profile, source: filter.source, sort: filter.sort })) if (v) qs.set(k, String(v));
  // The other way round from the tab's natural order (tracker #21).
  const reversed = Boolean(filter.sort && filter.sort !== NATURAL_SORT[tab]);
  if (page > 1) qs.set("page", String(page));
  const here = `/social/${tab}${qs.toString() ? `?${qs.toString()}` : ""}`;
  const pageHref = (p: number) => {
    const c = new URLSearchParams(qs);
    if (p > 1) c.set("page", String(p)); else c.delete("page");
    return `/social/${tab}${c.toString() ? `?${c.toString()}` : ""}`;
  };
  const sel = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs";

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex items-baseline gap-3 flex-wrap mb-3">
        <h1 className="font-mono text-2xl font-bold m-0">{TITLES[tab].title}</h1>
        <p className="text-sm text-[var(--mute)] m-0" data-list-sentence>{sentence}</p>
      </div>
      {flash.ok && <Banner kind="ok" text={flash.ok} />}
      {flash.err && <Banner kind="err" text={flash.err} />}

      {/* Search + filters — a plain GET form, so a filtered list is a link. */}
      <form method="get" action={`/social/${tab}`} className="card mb-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 flex-1 min-w-56 border border-[var(--line-2)] rounded-lg px-2 py-1.5">
          <Search className="w-3.5 h-3.5 text-[var(--mute)]" />
          <input name="q" defaultValue={filter.q ?? ""} placeholder="Search posts" className="flex-1 text-xs border-0 outline-none bg-transparent" />
        </label>
        <select key={`category:${filter.category ?? ""}`} name="category" defaultValue={filter.category ?? ""} className={sel} aria-label="Category">
          <option value="">Category: all</option>
          <option value="__none__">No category</option>
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select key={`type:${filter.type ?? ""}`} name="type" defaultValue={filter.type ?? ""} className={sel} aria-label="Type">
          <option value="">Type: all</option>
          {TYPES[tab].map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <select key={`profile:${filter.profile ?? ""}`} name="profile" defaultValue={filter.profile ?? ""} className={sel} aria-label="Social profile">
          <option value="">Social profiles: all</option>
          {accounts.map((a) => (
            <option key={a.accountId} value={a.accountId}>{networkFor(a.platform)?.label ?? a.platform} · {a.displayName ?? a.username ?? a.accountId}{a.status !== "connected" ? " (disconnected)" : ""}</option>
          ))}
        </select>
        <select key={`source:${filter.source ?? ""}`} name="source" defaultValue={filter.source ?? ""} className={sel} aria-label="Source">
          <option value="">Source: all</option>
          {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select key={`sort:${filter.sort ?? ""}`} name="sort" defaultValue={filter.sort ?? ""} className={sel} aria-label="Order">
          <option value="">{tab === "queue" ? "Soonest first" : "Newest first"}</option>
          <option value={NATURAL_SORT[tab] === "asc" ? "desc" : "asc"}>{tab === "queue" ? "Latest first" : "Oldest first"}</option>
        </select>
        <button className="btn sm primary" type="submit">Apply</button>
        {filtered && <Link href={`/social/${tab}`} className="btn sm">Clear</Link>}
      </form>

      {/* Bulk toolbar — its own form; row checkboxes join it via form="bulk". */}
      {editor && rows.length > 0 && tab !== "sent" && (
        <form id="bulk" action={bulkPostsAction} className="flex flex-wrap items-center gap-2 mb-2 text-xs">
          <input type="hidden" name="back" value={here} />
          {/* The label, and the ticked posts on other pages as hidden inputs (lib/social/ticked-posts.ts). */}
          <RememberTicks workspaceId={workspaceId} list={tab} formId="bulk" name="ids" inList={tickable} onPage={rows.map((r) => r.row.id)} />
          {tab === "queue" && <SubmitButton className="btn sm" name="op" value="unschedule" pendingText="…"><Undo2 className="w-3 h-3" /> Move to drafts</SubmitButton>}
          {tab === "queue" && (
            <>
              <span className="inline-flex items-center gap-1">
                <input type="number" name="days" min={-90} max={90} defaultValue={1} aria-label="Days to shift by (negative is earlier)" className="w-14 text-xs border border-[var(--line-2)] rounded-lg px-1.5 py-1" />
                <SubmitButton className="btn sm" name="op" value="shift" pendingText="…" title={`Move each ticked post by this many days, keeping its time of day in ${tz} (negative is earlier)`}><CalendarDays className="w-3 h-3" /> Shift days</SubmitButton>
              </span>
              <span className="inline-flex items-center gap-1">
                <input type="date" name="date" aria-label="Day to move them to" className="text-xs border border-[var(--line-2)] rounded-lg px-1.5 py-1" />
                <SubmitButton className="btn sm" name="op" value="moveto" pendingText="…" title={`Move the ticked posts to this day, each keeping its time of day in ${tz}`}>Move to day</SubmitButton>
              </span>
              <SubmitButton className="btn sm" name="op" value="reslot" pendingText="…" title="Put the ticked posts in the earliest free posting slots, in their current order"><ListOrdered className="w-3 h-3" /> Re-slot</SubmitButton>
              <SubmitButton className="btn sm" name="op" value="shuffle" pendingText="…" title="The same times, in a different order"><Shuffle className="w-3 h-3" /> Shuffle</SubmitButton>
            </>
          )}
          {tab === "drafts" && <SubmitButton className="btn sm" name="op" value="queue" pendingText="…"><ListPlus className="w-3 h-3" /> Add to queue</SubmitButton>}
          {tab === "drafts" && <SubmitButton className="btn sm" name="op" value="hold" pendingText="…" title={fullAuto ? "Keep the ticked drafts here — the engine won't queue them" : "Keep the ticked drafts here — Queue all leaves them, and full autonomy won't queue them if it's switched on"}><Lock className="w-3 h-3" /> Hold</SubmitButton>}
          {tab === "drafts" && heldCount > 0 && <SubmitButton className="btn sm" name="op" value="release" pendingText="…" title={fullAuto ? "Let go of the ticked drafts — the engine may queue them" : "Let go of the ticked drafts — Queue all includes them again"}><LockOpen className="w-3 h-3" /> Let go</SubmitButton>}
          <SubmitButton className="btn sm" name="op" value="delete" pendingText="…" title="Deletes drafts, scheduled and failed posts. Sent posts are the record and are never deleted here."><Trash2 className="w-3 h-3" /> Delete</SubmitButton>
        </form>
      )}

      {rows.length === 0 ? (
        <EmptyState
          line={filtered ? "Nothing matches these filters." : TITLES[tab].sentence(0)}
          action={filtered ? { label: "Clear the filters", href: `/social/${tab}` } : editor ? { label: "Compose a post", href: "/social/compose" } : null}
        />
      ) : (
        <div className="card !p-0 overflow-x-auto">
          {/* Below md each row is a card (E-SOC-13): the 1000 px table scrolled sideways on a phone. */}
          <table className="w-full text-xs border-collapse max-md:block" data-post-list>
            <thead className="max-md:hidden">
              <tr className="text-left text-[var(--mute)]">
                {editor && tab !== "sent" && <th className="py-2 px-2 w-6 border-b-2 border-[var(--line)]" />}
                <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">Attachments</th>
                <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">Message</th>
                <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">Category</th>
                <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">{tab === "sent" ? "Result" : "Type"}</th>
                <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)]">{tab === "sent" ? "Posted on" : tab === "queue" ? "Post on" : "Networks"}</th>
                {tab === "sent" && <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right" title="Impressions · engagement (likes, comments, shares, saves) · clicks — the latest reading of each network, summed">Results</th>}
                <th className="py-2 px-2 font-mono text-micro uppercase tracking-wider border-b-2 border-[var(--line)] text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {rows.map(({ row: p, source, addedBy, onSlot }, i) => {
                // Neighbours in this list, for earlier / later (E-SOC-05).
                const prev = rows[i - 1]?.row;
                const next = rows[i + 1]?.row;
                // Earlier/later read the list top to bottom — only in the natural, soonest-first order.
                const swappable = (o?: typeof p) => tab === "queue" && !reversed && p.status === "scheduled" && o?.status === "scheduled";
                const st = STATUS_STYLE[p.status] ?? STATUS_STYLE.draft;
                const typeLabel =
                  tab === "queue" ? (p.status === "publishing" ? "Publishing now" : onSlot ? "Queued" : "Scheduled")
                  : tab === "drafts" ? (p.approval === "pending" ? "Awaiting approval" : p.approval === "changes" ? "Changes requested" : "Draft")
                  : st.label;
                // Drafts can carry a proposed time (Caption Studio, posts held for
                // approval) — shown so nobody mistakes it for an unscheduled draft.
                const when = tab === "sent" ? p.publishedAt ?? p.updatedAt : p.scheduledAt;
                // The queue holds "publishing" rows too, which are neither editable nor sendable.
                const unsent = p.status === "draft" || p.status === "scheduled";
                const unsure = [...new Set(p.targets.filter((t) => t.status === "failed" && mayHavePosted(t.error)).map((t) => networkFor(t.provider)?.label ?? t.provider))];
                return (
                  <tr key={p.id} className="align-top border-b border-[var(--line)] last:border-0 max-md:flex max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-1.5 max-md:p-3">
                    {editor && tab !== "sent" && (
                      <td className="py-2 px-2 max-md:p-0"><input type="checkbox" name="ids" value={p.id} form="bulk" aria-label="Select this post" /></td>
                    )}
                    <td className="py-2 px-2 w-24 max-md:p-0 max-md:w-auto">{listKeys(p.mediaKeys).length ? <MediaThumbs keys={listKeys(p.mediaKeys).slice(0, 1)} size="h-16 w-16" /> : <span className="text-micro text-[var(--mute)]">—</span>}</td>
                    <td className="py-2 px-2 md:min-w-72 max-w-xl max-md:p-0 max-md:basis-full max-md:order-first">
                      <p className="m-0 whitespace-pre-wrap line-clamp-4 leading-snug">{p.text || <span className="text-[var(--mute)]">(no text)</span>}</p>
                      <p className="m-0 mt-1 text-micro text-[var(--mute)]">
                        Added {formatInZone(p.createdAt, tz)}{addedBy ? ` · by ${addedBy}` : ""} · {SOURCES.find((s) => s.value === source)?.label}
                        {p.campaign && <> · campaign <Link href={`/social/campaigns/${p.campaign.id}`} className="hover:underline">{p.campaign.name}</Link></>}
                        {p.topic && <> · {p.topic.name}</>}
                      </p>
                      {tab === "sent" && p.targets.some((t) => t.status === "failed") && (
                        <p className="m-0 mt-1 text-micro" style={{ color: "var(--rose-on)" }}>
                          {p.targets.filter((t) => t.status === "failed").map((t) => `${networkFor(t.provider)?.label ?? t.provider}: ${(t.error ?? "failed").slice(0, 120)}`).join(" · ")}
                        </p>
                      )}
                    </td>
                    <td className="py-2 px-2 whitespace-nowrap max-md:p-0">{p.category ? <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>{p.category}</span> : <span className="text-[var(--mute)]">—</span>}</td>
                    <td className="py-2 px-2 whitespace-nowrap max-md:p-0">
                      <span className="font-mono text-micro px-1.5 py-0.5 rounded-full" style={{ background: st.bg, color: st.fg }}>{typeLabel}</span>
                      {top.ids.has(p.id) && (
                        <span className="block mt-1 font-mono text-micro px-1.5 py-0.5 rounded-full w-fit" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} title="Among the best-engaged tenth of posts sent in the last 90 days" data-top-performer>★ Top performer</span>
                      )}
                      {tab === "sent" && p.evergreen && <span className="block mt-1 font-mono text-micro text-[var(--mute)]" data-evergreen>evergreen · every {p.recycleEveryDays}d</span>}
                      {tab === "drafts" && p.heldAt && (
                        <span className="mt-1 font-mono text-micro px-1.5 py-0.5 rounded-full w-fit inline-flex items-center gap-1" style={{ background: "var(--indigo-soft)", color: "var(--indigo-on)" }} title={`Held ${formatInZone(p.heldAt, tz)} — ${fullAuto ? "the engine won't queue it" : "Queue all leaves it"}; queueing or scheduling it lets go`} data-held>
                          <Lock className="w-2.5 h-2.5" /> Held
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2 md:min-w-40 max-md:p-0 max-md:basis-full">
                      <div className="flex flex-wrap gap-1 mb-1">
                        {p.targets.map((t) => {
                          const net = networkFor(t.provider);
                          const live = tab === "sent" && t.platformPostUrl;
                          const chip = (
                            <span className="inline-flex items-center gap-1 font-mono text-micro px-1.5 py-0.5 rounded-full border" title={`${net?.label ?? t.provider}${t.accountName ? ` · ${t.accountName}` : ""}${tab === "sent" ? ` · ${t.status}` : ""}`}
                              style={{ borderColor: tab === "sent" && t.status === "failed" ? "var(--rose)" : "var(--line-2)" }}>
                              <span className="w-1.5 h-1.5 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
                              {net?.label ?? t.provider}
                              {live && <ExternalLink className="w-2.5 h-2.5" />}
                            </span>
                          );
                          return live ? <a key={t.id} href={t.platformPostUrl!} target="_blank" rel="noreferrer">{chip}</a> : <span key={t.id}>{chip}</span>;
                        })}
                        {p.targets.length === 0 && <span className="text-micro text-[var(--mute)]">no account yet</span>}
                      </div>
                      {when && <span className="font-mono text-micro text-[var(--mute)]">{tab === "drafts" ? "proposed " : ""}{formatInZone(when, tz)}</span>}
                    </td>
                    {tab === "sent" && (() => {
                      const res = results.get(p.id);
                      return (
                        <td className="py-2 px-2 whitespace-nowrap text-right max-md:p-0 max-md:text-left max-md:basis-full" data-results={p.id}>
                          {res ? (
                            <span className="font-mono text-2xs tabular-nums" title={`Latest reading ${formatInZone(res.measuredAt, tz)}`}>
                              <b>{compact(res.impressions)}</b> <span className="text-[var(--mute)]">impr</span> · <b>{compact(res.engagement)}</b> <span className="text-[var(--mute)]">eng</span> · <b>{compact(res.clicks)}</b> <span className="text-[var(--mute)]">clicks</span>
                            </span>
                          ) : (
                            <span className="text-micro text-[var(--mute)]">{p.status === "failed" ? "—" : "not measured yet"}</span>
                          )}
                        </td>
                      );
                    })()}
                    <td className="py-2 px-2 max-md:p-0 max-md:basis-full">
                      {editor && (
                        <div className="flex flex-wrap justify-end max-md:justify-start gap-1">
                          {swappable(prev) && (
                            <form action={swapQueuedPostsAction}><input type="hidden" name="a" value={p.id} /><input type="hidden" name="b" value={prev!.id} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" pendingText="…" title="Earlier — swap times with the post above"><ArrowUp className="w-3 h-3" /></SubmitButton></form>
                          )}
                          {swappable(next) && (
                            <form action={swapQueuedPostsAction}><input type="hidden" name="a" value={p.id} /><input type="hidden" name="b" value={next!.id} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" pendingText="…" title="Later — swap times with the post below"><ArrowDown className="w-3 h-3" /></SubmitButton></form>
                          )}
                          {/* The editor comes back here, filters and page kept — saving used to land on the Calendar. */}
                          {unsent ? <Link href={`/social/${p.id}/edit?back=${encodeURIComponent(here)}`} className="btn sm" title="Edit"><Pencil className="w-3 h-3" /></Link>
                            : <Link href={`/social/${p.id}`} className="btn sm" title="Each network's result, link and error"><Eye className="w-3 h-3" /></Link>}
                          {/* A failed or partly-posted post is retried here — only its failed
                              legs are sent again (SOC-20: Sent offered only Duplicate). */}
                          {tab === "sent" && (p.status === "failed" || p.status === "partial") && (
                            <form action={publishNowAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" pendingText="…" title={unsure.length ? `Check ${unsure.join(", ")} first — the send there timed out and may have posted` : "Retry the networks that failed"}><RotateCw className="w-3 h-3" /></SubmitButton></form>
                          )}
                          {tab === "queue" && p.status === "scheduled" && (
                            <form action={unscheduleSocialPostAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" pendingText="…" title="Move back to drafts"><Undo2 className="w-3 h-3" /></SubmitButton></form>
                          )}
                          {tab === "drafts" && p.status === "draft" && (
                            <form action={bulkPostsAction}><input type="hidden" name="ids" value={p.id} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" name="op" value={p.heldAt ? "release" : "hold"} pendingText="…" title={p.heldAt ? "Let go — Queue all includes it again, and under full autonomy the engine may queue it" : "Hold — keep it here: the engine won't queue it and Queue all leaves it"} aria-pressed={Boolean(p.heldAt)}>
                                {p.heldAt ? <LockOpen className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                              </SubmitButton></form>
                          )}
                          {unsent && p.targets.length > 0 && p.approval !== "pending" && p.approval !== "changes" && (
                            <form action={publishNowAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" pendingText="…" title="Publish now"><Send className="w-3 h-3" /></SubmitButton></form>
                          )}
                          <form action={duplicateSocialPostAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={here} />
                            <SubmitButton className="btn sm" pendingText="…" title={tab === "sent" ? "Repost — a copy goes to drafts" : "Duplicate to drafts"}><Copy className="w-3 h-3" /></SubmitButton></form>
                          {/* A post that went out can become evergreen (E-SOC-14) — never a recycled copy. */}
                          {tab === "sent" && (p.status === "posted" || p.status === "partial") && !p.recycledFromId && (
                            <form action={setEvergreenAction}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="on" value={p.evergreen ? "0" : "1"} /><input type="hidden" name="back" value={here} />
                              <SubmitButton className="btn sm" pendingText="…" title={p.evergreen ? "Stop recycling this post" : "Make evergreen — recycle it into a free slot after its cooldown"} aria-pressed={p.evergreen}>
                                <Repeat className="w-3 h-3" />
                              </SubmitButton></form>
                          )}
                          {DELETABLE_POST_STATUSES.includes(p.status) && (
                            <DeleteButton kind="socialPost" id={p.id} name={p.text.replace(/\s+/g, " ").trim().slice(0, 60) || "(image only)"} returnTo={here} iconOnly />
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center gap-2 mt-3 text-xs">
          {page > 1 && <Link href={pageHref(page - 1)} className="btn sm">← Newer</Link>}
          <span className="text-[var(--mute)]">Page {page} of {pages} · {total} post{total === 1 ? "" : "s"}</span>
          {page < pages && <Link href={pageHref(page + 1)} className="btn sm">Older →</Link>}
        </div>
      )}
    </div>
  );
}

/** Parse the list's searchParams into a ListFilter, bounded. */
export function listFilterFrom(sp: Record<string, string | undefined>): ListFilter {
  const s = (v?: string, n = 120) => (v ?? "").trim().slice(0, n) || undefined;
  return {
    q: s(sp.q, 200),
    category: s(sp.category, 40),
    type: s(sp.type, 20),
    profile: s(sp.profile, 80),
    source: s(sp.source, 20),
    page: Math.max(1, parseInt(sp.page ?? "1", 10) || 1),
    sort: sp.sort === "asc" || sp.sort === "desc" ? sp.sort : undefined,
  };
}
