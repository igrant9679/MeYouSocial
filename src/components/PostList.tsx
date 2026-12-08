import Link from "next/link";
import { CalendarDays, ExternalLink, ListOrdered, ListPlus, Lock, LockOpen, Plus, Shuffle, Trash2, Undo2 } from "lucide-react";
import { db } from "@/lib/db";
import { isFullyAutonomous } from "@/lib/autonomy";
import { networkFor } from "@/lib/social/networks";
import { formatInZone, getPostingTimeZone } from "@/lib/social/slots";
import { listCategories } from "@/lib/social/categories";
import { loadPostList, listCounts, listIds, SOURCES } from "@/lib/social/post-lists";
import {
  GROUPED, MENU_TEXT, WHEN_HEAD, filtersOn, isFiltered, isReversed, listHref, orderChoices, pagerWords, problemLine,
  rowMenu, rowType, splitTitle, typeChips, weekGroup, type ListFilter, type ListTab, type MenuKey,
} from "@/lib/social/post-list-view";
import { problemsForPosts } from "@/lib/social/validate";
import { bulkPostsAction, swapQueuedPostsAction } from "@/app/actions/social-lists";
import { duplicateSocialPostAction, publishNowAction, setEvergreenAction, unscheduleSocialPostAction } from "@/app/actions/social";
import { compact, resultsForPosts, type PostResult } from "@/lib/social/post-results";
import { DeleteButton } from "@/components/DeleteButton";
import { mayHavePosted } from "@/lib/social/unknown-outcome";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { Banner, MediaThumbs, listKeys, STATUS_STYLE } from "@/components/SocialPostCard";
import { RememberTicks } from "@/components/RememberTicks";
import { PostListToolbar } from "@/components/PostListToolbar";
import { RowMenu, RowMenuDone } from "@/components/RowMenu";

/**
 * Queue · Sent · Drafts — one list (Socialmonials parity 2026-10-17; laid out again 2026-12-08 after the owner's
 * "Build Queue, Sent, Drafts" from the mock-up). A one-line head with ONE New post button, a toolbar line (search,
 * the types as buttons with counts, one Filters fold, the order), the posts grouped by week, each row's actions in
 * one menu (`rowMenu` — the same actions under the same conditions as the icons it replaces), and the bar for
 * ticked posts drawn only once something is ticked. Drafts say on the draft why it can't go out, from the rules
 * every path that schedules asks (lib/social/validate.ts).
 *
 * Server component: the bulk actions are a server-action form the row boxes join through the `form` attribute (so
 * no form is ever nested inside another — the nesting trap that once made the Inbox's Dismiss submit the wrong
 * action); each menu entry is its own small form.
 */

const TITLES: Record<ListTab, { title: string; sentence: (n: number) => string }> = {
  queue: { title: "Queue", sentence: (n) => (n ? `${n} post${n === 1 ? "" : "s"} waiting to go out. When the time comes, each publishes on its own.` : "Nothing is waiting to go out.") },
  sent: { title: "Sent", sentence: (n) => (n ? `${n} post${n === 1 ? "" : "s"} published, partly published or failed: the record of what went out.` : "Nothing has been sent yet.") },
  drafts: { title: "Drafts", sentence: (n) => (n ? `${n} draft${n === 1 ? "" : "s"}. Nothing here goes anywhere until someone queues, schedules or approves it.` : "No drafts.") },
};

/**
 * The columns, as whole class names so Tailwind finds them: a tick on Queue and Drafts for editors, Results on Sent,
 * the menu for editors. Below `md` a row is a card and these don't apply.
 */
const COLS: Record<string, string> = {
  "ticks+menu": "md:grid-cols-[1.25rem_minmax(0,6fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)_2.5rem]",
  "results+menu": "md:grid-cols-[minmax(0,6fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)_2.5rem]",
  plain: "md:grid-cols-[minmax(0,6fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.4fr)]",
  results: "md:grid-cols-[minmax(0,6fr)_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.5fr)]",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const MENU_ITEM = "text-left px-3 py-2 hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full";

/** A menu entry's two lines. */
function Entry({ k, hint }: { k: MenuKey; hint?: string }) {
  return (
    <>
      <span className="text-sm font-semibold">{MENU_TEXT[k].label}</span>
      <span className="text-2xs text-[var(--mute)]">{hint ?? MENU_TEXT[k].hint}</span>
    </>
  );
}

/** A menu entry that is a server action: a form of its own, closed by RowMenuDone once the action has finished. */
function ActionEntry({ k, action, fields, hint, op }: {
  k: MenuKey;
  action: (fd: FormData) => Promise<void>;
  fields: Record<string, string>;
  hint?: string;
  op?: string;
}) {
  return (
    <form action={action}>
      <RowMenuDone />
      {Object.entries(fields).map(([n, v]) => <input key={n} type="hidden" name={n} value={v} />)}
      <SubmitButton role="menuitem" className={MENU_ITEM} name={op ? "op" : undefined} value={op} pendingText="Working…" data-menu-entry={k}>
        <Entry k={k} hint={hint} />
      </SubmitButton>
    </form>
  );
}

export async function PostList({
  tab,
  workspaceId,
  editor,
  filter,
  flash,
  banner,
}: {
  tab: ListTab;
  workspaceId: string;
  editor: boolean;
  filter: ListFilter;
  flash: { ok?: string; err?: string };
  /** A notice under the head (the Queue's "paused" line). */
  banner?: React.ReactNode;
}) {
  const [{ rows, total, page, pages, counts: typeCounts, top }, counts, tz, accounts, used] = await Promise.all([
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
    ? `${counts.drafts} draft${counts.drafts === 1 ? "" : "s"}. ⚠ Full autonomy is on: the engine gives a draft without a time the next free slot within about half an hour, unless it’s held or a network would refuse it. Held drafts${heldCount ? ` (${heldCount})` : ""} stay here until someone queues them.`
    : tab === "drafts" && counts.drafts && heldCount
      ? `${TITLES.drafts.sentence(counts.drafts)} ${heldCount} held: Queue all leaves ${heldCount === 1 ? "it" : "them"}.`
      : TITLES[tab].sentence(tab === "queue" ? counts.queue : tab === "sent" ? counts.sent : counts.drafts);
  const ids = rows.map((r) => r.row.id);
  // Sent: each post's results (E-SOC-14). Drafts: why each can't go out, by the network rules.
  const [results, problems] = await Promise.all([
    tab === "sent" ? resultsForPosts(ids) : Promise.resolve(new Map<string, PostResult>()),
    tab === "drafts" ? problemsForPosts(workspaceId, ids) : Promise.resolve(new Map<string, Array<{ label: string; reason: string }>>()),
  ]);
  const filtered = isFiltered(filter);
  const ticks = editor && tab !== "sent";
  // Every post in the list, for the remembered ticks (2026-12-04): a tick lasts
  // across tabs, pages and the editor, until its post leaves this list.
  const tickable = ticks && rows.length > 0 ? await listIds(workspaceId, tab as Exclude<ListTab, "sent">) : [];

  // The list's own address with its filters and page — where actions come back to.
  const here = listHref(tab, filter);
  const reversed = isReversed(tab, filter);
  const words = pagerWords(tab, reversed);
  const cols = COLS[tab === "sent" ? (editor ? "results+menu" : "results") : ticks ? "ticks+menu" : "plain"];
  const now = new Date();
  const editHref = (id: string) => `/social/${id}/edit?back=${encodeURIComponent(here)}`;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      {/* pt-1: the stage strip above is sticky and sits 4 px over the top of the page's first line. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3 pt-1" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">{TITLES[tab].title}</h1>
          <p className="text-xs text-[var(--mute)] m-0" data-list-sentence>{sentence}</p>
        </div>
        {editor && (
          <Link href="/social/compose" className="btn primary whitespace-nowrap" data-new-post>
            <Plus className="w-4 h-4" /> New post
          </Link>
        )}
      </div>
      {banner}
      {flash.ok && <Banner kind="ok" text={flash.ok} />}
      {flash.err && <Banner kind="err" text={flash.err} />}

      <PostListToolbar
        action={`/social/${tab}`}
        chips={typeChips(tab, filter, typeCounts)}
        current={{ q: filter.q ?? "", category: filter.category ?? "", profile: filter.profile ?? "", source: filter.source ?? "", sort: filter.sort ?? "", type: filter.type ?? "" }}
        filtersOn={filtersOn(filter)}
        clearHref={filtered ? `/social/${tab}` : null}
        categories={categories}
        profiles={accounts.map((a) => ({ value: a.accountId, label: `${networkFor(a.platform)?.label ?? a.platform} · ${a.displayName ?? a.username ?? a.accountId}${a.status !== "connected" ? " (disconnected)" : ""}` }))}
        sources={SOURCES.map((s) => ({ value: s.value, label: s.label }))}
        order={orderChoices(tab)}
      />

      {rows.length === 0 ? (
        <EmptyState
          line={filtered ? "Nothing matches these filters." : TITLES[tab].sentence(0)}
          action={filtered ? { label: "Clear the filters", href: `/social/${tab}` } : editor ? { label: "Compose a post", href: "/social/compose" } : null}
        />
      ) : (
        <section aria-label={TITLES[tab].title} className="card !p-0" data-post-list>
          {/* The bar for ticked posts — its own form, drawn once something is ticked; the row boxes join it via form="bulk".
              The form is `display: contents` so the sticky bar's box is the whole list, not the form; top-9 is the stage
              strip's 36 px (measured 2026-12-08), so the bar rests just under it while the list scrolls — from md up: on a phone
              it wraps to three rows and stays at the top of the list. */}
          {ticks && (
            <form id="bulk" action={bulkPostsAction} className="contents">
              <input type="hidden" name="back" value={here} />
              <RememberTicks
                workspaceId={workspaceId}
                list={tab as Exclude<ListTab, "sent">}
                formId="bulk"
                name="ids"
                inList={tickable}
                onPage={ids}
                bar={{
                  className: "md:sticky md:top-9 z-20 flex flex-wrap items-center gap-2 m-2 mb-0 px-3 py-2 rounded-lg text-xs border border-[var(--line-2)] bg-[var(--panel)] shadow-md",
                  children: (
                    <>
                      {tab === "queue" && (
                        <>
                          <SubmitButton className="btn sm" name="op" value="unschedule" pendingText="…"><Undo2 className="w-3 h-3" /> Move to drafts</SubmitButton>
                          <span className="inline-flex items-center gap-1">
                            <input type="number" name="days" min={-90} max={90} defaultValue={1} aria-label="Days to shift by (negative is earlier)" className="w-14 text-xs border border-[var(--line-2)] rounded-lg px-1.5 py-1 bg-[var(--bg)]" />
                            <SubmitButton className="btn sm" name="op" value="shift" pendingText="…" title={`Move each ticked post by this many days, keeping its time of day in ${tz} (negative is earlier)`}><CalendarDays className="w-3 h-3" /> Shift days</SubmitButton>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <input type="date" name="date" aria-label="Day to move them to" className="text-xs border border-[var(--line-2)] rounded-lg px-1.5 py-1 bg-[var(--bg)]" />
                            <SubmitButton className="btn sm" name="op" value="moveto" pendingText="…" title={`Move the ticked posts to this day, each keeping its time of day in ${tz}`}>Move to day</SubmitButton>
                          </span>
                          <SubmitButton className="btn sm" name="op" value="reslot" pendingText="…" title="Put the ticked posts in the earliest free posting slots, in their current order"><ListOrdered className="w-3 h-3" /> Re-slot</SubmitButton>
                          <SubmitButton className="btn sm" name="op" value="shuffle" pendingText="…" title="The same times, in a different order"><Shuffle className="w-3 h-3" /> Shuffle</SubmitButton>
                        </>
                      )}
                      {tab === "drafts" && <SubmitButton className="btn sm" name="op" value="queue" pendingText="…"><ListPlus className="w-3 h-3" /> Add to queue</SubmitButton>}
                      {tab === "drafts" && <SubmitButton className="btn sm" name="op" value="hold" pendingText="…" title={fullAuto ? "Keep the ticked drafts here: the engine won't queue them" : "Keep the ticked drafts here: Queue all leaves them, and full autonomy won't queue them if it's switched on"}><Lock className="w-3 h-3" /> Hold</SubmitButton>}
                      {tab === "drafts" && heldCount > 0 && <SubmitButton className="btn sm" name="op" value="release" pendingText="…" title={fullAuto ? "Let go of the ticked drafts: the engine may queue them" : "Let go of the ticked drafts: Queue all includes them again"}><LockOpen className="w-3 h-3" /> Let go</SubmitButton>}
                      <SubmitButton className="btn sm" name="op" value="delete" pendingText="…" title="Deletes drafts, scheduled and failed posts. Sent posts are the record and are never deleted here."><Trash2 className="w-3 h-3" /> Delete</SubmitButton>
                    </>
                  ),
                }}
              />
            </form>
          )}

          <div aria-hidden className={`max-md:hidden md:grid ${cols} gap-x-4 px-4 py-2 text-2xs font-semibold text-[var(--mute)]`} data-list-columns>
            {ticks && <span />}
            <span>Post</span>
            <span>Accounts</span>
            <span>Category</span>
            <span>{WHEN_HEAD[tab]}</span>
            {tab === "sent" && <span title="Impressions · engagement (likes, comments, shares, saves) · clicks — the latest reading of each network, summed">Results</span>}
            {editor && <span />}
          </div>

          {rows.map(({ row: p, source, addedBy, onSlot }, i) => {
            // A heading where the week changes (Queue by when it goes out, Sent by when it went out).
            const at = tab === "sent" ? p.publishedAt ?? p.updatedAt : p.scheduledAt;
            const week = GROUPED[tab] ? weekGroup(at, now, tz) : null;
            const prevAt = i > 0 ? (tab === "sent" ? rows[i - 1].row.publishedAt ?? rows[i - 1].row.updatedAt : rows[i - 1].row.scheduledAt) : null;
            const heading = week && (i === 0 || weekGroup(prevAt, now, tz).key !== week.key) ? week.label : null;
            // Neighbours in this list, for Earlier / Later (E-SOC-05) — only in the natural, soonest-first order.
            const prev = rows[i - 1]?.row;
            const next = rows[i + 1]?.row;
            const swappable = (o?: typeof p) => tab === "queue" && !reversed && p.status === "scheduled" && o?.status === "scheduled";
            const menu = rowMenu(tab, {
              status: p.status, approval: p.approval, hasTargets: p.targets.length > 0, held: Boolean(p.heldAt),
              evergreen: p.evergreen, recycled: Boolean(p.recycledFromId), swapUp: swappable(prev), swapDown: swappable(next),
            });
            const st = STATUS_STYLE[p.status] ?? STATUS_STYLE.draft;
            const type = rowType(tab, p, onSlot);
            const unsent = p.status === "draft" || p.status === "scheduled";
            const { title, body } = splitTitle(p.text);
            const short = (title ?? body).replace(/\s+/g, " ").trim().slice(0, 60) || "(image only)";
            const mainHref = editor && unsent ? editHref(p.id) : `/social/${p.id}`;
            const unsure = [...new Set(p.targets.filter((t) => t.status === "failed" && mayHavePosted(t.error)).map((t) => networkFor(t.provider)?.label ?? t.provider))];
            const problem = problemLine(problems.get(p.id) ?? []);
            const keys = listKeys(p.mediaKeys);
            const res = results.get(p.id);
            return (
              <div key={p.id} data-post-row={p.id}>
                {heading && (
                  <h2 className="m-0 px-4 py-1.5 border-t border-[var(--line)] bg-[var(--zebra)] font-mono text-2xs font-semibold" data-week-head>{heading}</h2>
                )}
                <div className={`md:grid ${cols} md:gap-x-4 md:items-start max-md:flex max-md:flex-wrap max-md:items-start max-md:gap-x-3 max-md:gap-y-2 px-4 py-3 border-t border-[var(--line)] text-xs`}>
                  {ticks && (
                    <input type="checkbox" name="ids" value={p.id} form="bulk" aria-label={`Tick: ${short}`} className="mt-1 w-4 h-4" />
                  )}
                  {/* The post: its picture, its first line as a title when it has one, two lines of the rest, where it came from. */}
                  <div className="flex gap-3 min-w-0 max-md:flex-1 max-md:basis-[calc(100%-2rem)]">
                    {keys.length ? (
                      <div className="flex-shrink-0"><MediaThumbs keys={keys.slice(0, 1)} size="h-12 w-12" /></div>
                    ) : (
                      <span className="flex-shrink-0 h-12 w-12 rounded-lg border border-dashed border-[var(--line-2)] grid place-items-center text-micro text-[var(--mute)]">none</span>
                    )}
                    <div className="min-w-0 flex flex-col gap-0.5">
                      {title && <Link href={mainHref} className="text-sm font-semibold leading-snug hover:underline">{title}</Link>}
                      {title ? (
                        <p className="m-0 line-clamp-2 leading-snug whitespace-pre-wrap">{body}</p>
                      ) : (
                        <Link href={mainHref} className="line-clamp-2 leading-snug whitespace-pre-wrap hover:underline">{body || <span className="text-[var(--mute)]">(no text)</span>}</Link>
                      )}
                      <p className="m-0 text-micro text-[var(--mute)]">
                        Added {formatInZone(p.createdAt, tz)}{addedBy ? ` · by ${addedBy}` : ""} · {SOURCES.find((s) => s.value === source)?.label}
                        {p.campaign && <> · campaign <Link href={`/social/campaigns/${p.campaign.id}`} className="hover:underline">{p.campaign.name}</Link></>}
                        {p.topic && <> · {p.topic.name}</>}
                      </p>
                      {tab === "sent" && p.targets.some((t) => t.status === "failed") && (
                        <p className="m-0 text-micro" style={{ color: "var(--rose-on)" }}>
                          {p.targets.filter((t) => t.status === "failed").map((t) => `${networkFor(t.provider)?.label ?? t.provider}: ${(t.error ?? "failed").slice(0, 120)}`).join(" · ")}
                        </p>
                      )}
                      {problem && (
                        <div className="mt-1 rounded-lg px-2.5 py-1.5 text-2xs flex flex-wrap items-center gap-2" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-draft-problem>
                          <span className="flex-1 min-w-48">{problem.line}</span>
                          {editor && <Link href={editHref(p.id)} className="btn sm whitespace-nowrap">Fix it in the editor</Link>}
                          {problem.reasons.length > 0 && (
                            <details className="basis-full">
                              <summary className="cursor-pointer font-semibold">Why each</summary>
                              <ul className="m-0 mt-1 pl-4 flex flex-col gap-0.5">{problem.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
                            </details>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Accounts: each network; on Sent a link to the live post, a failed one in red. */}
                  <div className="flex flex-wrap gap-x-2.5 gap-y-1 min-w-0 max-md:basis-full" aria-label="Accounts">
                    {p.targets.map((t) => {
                      const net = networkFor(t.provider);
                      const failed = tab === "sent" && t.status === "failed";
                      const name = (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${net?.label ?? t.provider}${t.accountName ? ` · ${t.accountName}` : ""}${tab === "sent" ? ` · ${t.status}` : ""}`} style={failed ? { color: "var(--rose-on)" } : undefined}>
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: net?.color ?? "var(--mute)" }} />
                          {net?.label ?? t.provider}
                          {tab === "sent" && t.platformPostUrl && <ExternalLink className="w-2.5 h-2.5" aria-label="opens the live post" />}
                        </span>
                      );
                      return tab === "sent" && t.platformPostUrl
                        ? <a key={t.id} href={t.platformPostUrl} target="_blank" rel="noreferrer" className="hover:underline">{name}</a>
                        : <span key={t.id}>{name}</span>;
                    })}
                    {p.targets.length === 0 && <span className="text-[var(--mute)]">No account yet</span>}
                  </div>
                  <div className="min-w-0">
                    {p.category ? <span className="font-mono text-micro px-1.5 py-0.5 rounded-full inline-block" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>{p.category}</span> : <span className="text-[var(--mute)] max-md:hidden">None</span>}
                  </div>
                  {/* When: the time first on Queue and Sent; the state first on Drafts. */}
                  <div className="flex flex-col items-start gap-1 min-w-0">
                    {tab !== "drafts" && at && <b className="font-mono text-xs whitespace-nowrap">{formatInZone(at, tz)}</b>}
                    <span className="font-mono text-micro px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ background: st.bg, color: st.fg }}>{type ?? cap(st.label)}</span>
                    {top.ids.has(p.id) && (
                      <span className="font-mono text-micro px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} title="Among the best-engaged tenth of posts sent in the last 90 days" data-top-performer>★ Top performer</span>
                    )}
                    {tab === "sent" && p.evergreen && <span className="font-mono text-micro text-[var(--mute)]" data-evergreen>evergreen · every {p.recycleEveryDays}d</span>}
                    {tab === "drafts" && p.heldAt && (
                      <span className="font-mono text-micro px-1.5 py-0.5 rounded-full inline-flex items-center gap-1" style={{ background: "var(--indigo-soft)", color: "var(--indigo-on)" }} title={`Held ${formatInZone(p.heldAt, tz)}: ${fullAuto ? "the engine won't queue it" : "Queue all leaves it"}; queueing or scheduling it lets go`} data-held>
                        <Lock className="w-2.5 h-2.5" /> Held
                      </span>
                    )}
                    {tab === "drafts" && (
                      // A draft can carry a proposed time (Caption Studio, posts held for approval) — shown so nobody mistakes it for an undated one.
                      <span className="font-mono text-micro text-[var(--mute)]">{p.scheduledAt ? `proposed ${formatInZone(p.scheduledAt, tz)}` : "No time yet"}</span>
                    )}
                  </div>
                  {tab === "sent" && (
                    <div className="min-w-0 max-md:basis-full" data-results={p.id}>
                      {res ? (
                        <span className="font-mono text-2xs tabular-nums" title={`Latest reading ${formatInZone(res.measuredAt, tz)}`}>
                          <b>{compact(res.impressions)}</b> <span className="text-[var(--mute)]">impr</span> · <b>{compact(res.engagement)}</b> <span className="text-[var(--mute)]">eng</span> · <b>{compact(res.clicks)}</b> <span className="text-[var(--mute)]">clicks</span>
                        </span>
                      ) : (
                        <span className="text-micro text-[var(--mute)]">{p.status === "failed" ? "—" : "not measured yet"}</span>
                      )}
                    </div>
                  )}
                  {editor && (
                    <div className="flex justify-end max-md:ml-auto">
                      <RowMenu label={`Actions for ${short}`}>
                        {menu.map((k) => {
                          switch (k) {
                            case "edit": return <Link key={k} role="menuitem" href={editHref(p.id)} className={MENU_ITEM} data-menu-entry={k}><Entry k={k} /></Link>;
                            case "open": return <Link key={k} role="menuitem" href={`/social/${p.id}`} className={MENU_ITEM} data-menu-entry={k}><Entry k={k} /></Link>;
                            case "earlier": return <ActionEntry key={k} k={k} action={swapQueuedPostsAction} fields={{ a: p.id, b: prev!.id, back: here }} />;
                            case "later": return <ActionEntry key={k} k={k} action={swapQueuedPostsAction} fields={{ a: p.id, b: next!.id, back: here }} />;
                            case "hold": case "release": return <ActionEntry key={k} k={k} action={bulkPostsAction} fields={{ ids: p.id, back: here }} op={k} />;
                            case "retry": return <ActionEntry key={k} k={k} action={publishNowAction} fields={{ id: p.id, back: here }} hint={unsure.length ? `Check ${unsure.join(", ")} first: the send there timed out and may have posted` : undefined} />;
                            case "publish": return <ActionEntry key={k} k={k} action={publishNowAction} fields={{ id: p.id, back: here }} />;
                            case "unschedule": return <ActionEntry key={k} k={k} action={unscheduleSocialPostAction} fields={{ id: p.id, back: here }} />;
                            case "duplicate": case "repost": return <ActionEntry key={k} k={k} action={duplicateSocialPostAction} fields={{ id: p.id, back: here }} />;
                            case "evergreen-on": case "evergreen-off": return <ActionEntry key={k} k={k} action={setEvergreenAction} fields={{ id: p.id, on: k === "evergreen-on" ? "1" : "0", back: here }} />;
                            case "delete": return (
                              <div key={k} className="px-1 pt-1 border-t border-[var(--line)] mt-1" data-menu-entry={k}>
                                <DeleteButton kind="socialPost" id={p.id} name={short} returnTo={here} className="btn sm w-full !justify-start" />
                              </div>
                            );
                          }
                        })}
                      </RowMenu>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {pages > 1 && (
            <nav aria-label="Pages" className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-t border-[var(--line)] text-xs" data-list-pager>
              {page > 1 && <Link href={listHref(tab, filter, { page: page - 1 })} className="btn sm">{words.back}</Link>}
              <span className="text-[var(--mute)]">Page {page} of {pages} · {total} post{total === 1 ? "" : "s"}</span>
              {page < pages && <Link href={listHref(tab, filter, { page: page + 1 })} className="btn sm">{words.next}</Link>}
            </nav>
          )}
        </section>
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
