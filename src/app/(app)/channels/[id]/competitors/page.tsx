import Link from "next/link";
import { Check, Plus, Search } from "lucide-react";
import { requireChannel } from "@/lib/channel";
import { canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { parseChannelQuery, youtubeConfigured, youtubeFor, type YTChannelSummary } from "@/lib/youtube";
import { OUTLIER_MIN_VIEWS, formatNum } from "@/lib/intel";
import { INTEL_READ_UPLOADS } from "@/lib/intel-index";
import { INTEL_REFRESH_DAYS } from "@/lib/sweep-plan";
import { matchTopic, prepareTopics } from "@/lib/topic-match";
import { formatDay } from "@/lib/zoned-dates";
import {
  OUTLIER_DAYS, OUTLIER_MIN_SCORE, competitorsHref, competitorsPath, filterRows, isChannelRef, isSort, measure,
  sortRows, topTopics, type CompetitorsView, type Sort,
} from "@/lib/competitors-list";
import { addCompetitorAction, readCompetitorAction, removeCompetitorAction } from "@/app/actions/competitors";
import { ChannelAvatar } from "@/components/ChannelAvatar";
import { CompetitorsHead } from "@/components/CompetitorsHead";
import { EmptyState } from "@/components/EmptyState";
import { Tag } from "@/components/IdeaChips";
import { SoftGetForm } from "@/components/SoftGetForm";
import { SubmitButton } from "@/components/SubmitButton";

// Competitors is ONE table with ONE primary button (2026-12-05, the
// "Competitors" mock-up; the owner's "proceed on all the way thru"). Until then
// it was a search card, a results card, a handle card and a list of cards that
// showed two figures frozen on the day a channel was tracked.
//
// It owns NO data. A row is a `Competitor` joined to what Intel holds for the
// same YouTube channel; every figure is one Intel read (`indexIntelChannel`) or
// arithmetic over the uploads that read stored (`lib/competitors-list.ts`).
// ⚠ Nothing is estimated: a channel Intel never read shows the two figures from
// the day it was tracked, said to be that, and a dash with its reason elsewhere.
// ⚠ A search is a real YouTube call (100 units from a pool workspaces may
// share). It runs only when asked, only for an editor, and the provider keeps
// it for 24 hours (IDE-13); an exact @handle, link or id is one lookup instead.

const VIEW = "competitors-view";
const FIND = "competitors-find";

/** Videos looked at per channel: more than a month of weekly reads can hold. */
const VIDEOS_PER_CHANNEL = 60;

// ⚠ Headers wrap on purpose: on one line each, the eight columns ran 203 px past the card at 1024 px and hid Actions.
const th = "py-1.5 px-2 font-mono text-micro uppercase tracking-wider font-semibold text-[var(--mute)] border-b border-[var(--line-2)] align-bottom";
// Below `md` a row is a card of "label: value" lines (INVARIANTS "Wide report tables become cards on phones").
// ⚠ A column added here needs its `data-label`, or its line on a phone has no name.
const td = "py-2 px-2 border-b border-[var(--line)] align-middle max-md:flex max-md:justify-between max-md:gap-3 max-md:py-1 max-md:px-0 max-md:border-0 max-md:text-right max-md:before:content-[attr(data-label)] max-md:before:text-[var(--mute)] max-md:before:text-left max-md:before:font-mono max-md:before:text-micro max-md:before:uppercase";
const tdPlain = "py-2 px-2 border-b border-[var(--line)] align-middle max-md:block max-md:py-1 max-md:px-0 max-md:border-0";

type Snapshot = { subs?: number; views?: number; name?: string; thumb?: string };

/** A figure nobody measured: a dash, and why. */
function Dash({ why }: { why: string }) {
  return (
    <span className="text-[var(--mute)]" title={why}>
      <span aria-hidden>—</span>
      <span className="sr-only">Not known: {why}</span>
    </span>
  );
}

export default async function ChannelCompetitorsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; f?: string; sort?: string; again?: string }>;
}) {
  const { id } = await params;
  const { channel, workspace, membership } = await requireChannel(id);
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const query = (sp.q ?? "").trim().slice(0, 200);
  const f = (sp.f ?? "").trim().slice(0, 100);
  const sort: Sort = isSort(sp.sort) ? sp.sort : "outliers";
  const view: CompetitorsView = { q: editor ? query : "", f, sort };
  const path = competitorsPath(id);
  /** Where this page's forms come back to: the view as it stands. */
  const back = competitorsHref(id, view);

  const [competitors, topics, real] = await Promise.all([
    db.competitor.findMany({ where: { channelId: id }, orderBy: { createdAt: "asc" } }),
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, select: { id: true, name: true, keywords: true } }),
    // A key and no mock: the only state in which a read is real, and the weekly re-read runs.
    youtubeConfigured(workspace.id),
  ]);
  const ytIds = competitors.map((c) => c.youtubeId).filter((x): x is string => !!x);
  const intelIds = competitors.map((c) => c.intelChannelId).filter((x): x is string => !!x);
  const intel = ytIds.length || intelIds.length
    ? await db.intelChannel.findMany({
        where: { workspaceId: workspace.id, OR: [{ youtubeId: { in: ytIds } }, { id: { in: intelIds } }] },
        select: {
          id: true, youtubeId: true, handle: true, name: true, subscribers: true, uploadFrequency: true, thumbnailUrl: true, lastIndexedAt: true,
          videos: {
            select: { title: true, views: true, outlierScore: true, publishedAt: true, measuredAt: true },
            orderBy: { publishedAt: "desc" },
            take: VIDEOS_PER_CHANNEL,
          },
        },
      })
    : [];
  const byYoutube = new Map(intel.map((c) => [c.youtubeId, c]));
  const byId = new Map(intel.map((c) => [c.id, c]));
  const prepared = prepareTopics(topics);
  const topicName = new Map(topics.map((t) => [t.id, t.name]));
  const now = new Date().getTime();

  const all = competitors.map((c) => {
    const snap = readJson<Snapshot>(c.metricsSnapshot, {});
    const held = (c.youtubeId ? byYoutube.get(c.youtubeId) : undefined) ?? (c.intelChannelId ? byId.get(c.intelChannelId) : undefined) ?? null;
    const videos = held?.videos ?? [];
    const m = measure(
      videos.map((v) => ({
        views: v.views == null ? null : Number(v.views),
        outlierScore: v.outlierScore,
        publishedAt: v.publishedAt?.getTime() ?? null,
        measuredAt: v.measuredAt?.getTime() ?? null,
      })),
      now,
      OUTLIER_MIN_VIEWS,
    );
    return {
      id: c.id,
      youtubeId: c.youtubeId,
      name: held?.name ?? snap.name ?? c.youtubeHandle ?? c.youtubeId ?? "Unnamed channel",
      handle: held?.handle ?? c.youtubeHandle ?? null,
      thumb: held?.thumbnailUrl ?? snap.thumb ?? null,
      // Intel's figure when it has read the channel; else the one stored on the day it was tracked.
      subs: held ? held.subscribers : typeof snap.subs === "number" ? snap.subs : null,
      outliers: m.outliers,
      held,
      m,
      uploads: videos.length,
      // Matched by keyword over the read uploads' titles; computed here, never stored.
      topics: topTopics(videos.map((v) => matchTopic(v.title, prepared)?.id ?? null)),
      trackedAt: c.createdAt,
    };
  });
  const rows = sortRows(filterRows(all, f), sort);
  const trackedIds = new Set(ytIds);

  // The search runs only when asked, and only for an editor.
  const asked = query ? parseChannelQuery(query).kind : "search";
  let results: YTChannelSummary[] = [];
  let refused = "";
  if (query && editor) {
    const yt = youtubeFor(workspace.id);
    try {
      results = asked === "search" ? await yt.searchChannels(query, 8) : await yt.findChannel(query).then((c) => (c ? [c] : []));
    } catch (e) {
      // The provider's message is "YouTube API <path> HTTP <status>": only the status is shown.
      refused = (e instanceof Error ? e.message : "").match(/HTTP \d{3}/)?.[0] ?? "no answer";
    }
  }

  // A channel just removed: offer it back. The name comes from Intel's own row, never from the address.
  const again = editor && isChannelRef(sp.again) && !trackedIds.has(sp.again) ? sp.again : null;
  const againName = again
    ? (await db.intelChannel.findFirst({ where: { workspaceId: workspace.id, youtubeId: again }, select: { name: true } }))?.name ?? null
    : null;

  const read = all.filter((r) => r.held);
  const lastRead = read.reduce<Date | null>((m, r) => (r.held!.lastIndexedAt && (!m || r.held!.lastIndexedAt > m) ? r.held!.lastIndexedAt : m), null);
  const unread = all.length - read.length;
  const summary = [
    `${all.length} channel${all.length === 1 ? "" : "s"} tracked`,
    unread > 0 && all.length > 0 ? `${unread} not read yet` : null,
    read.length > 0 ? (real ? "re-read every week" : "not being re-read") : null,
    lastRead ? `last read ${formatDay(lastRead)}` : null,
  ].filter(Boolean).join(" · ");
  const showActions = editor || read.length > 0;

  return (
    <div className="w-full" data-competitors-page>
      <SoftGetForm id={VIEW} action={path} defaults={{ sort: "outliers" }} sync={{ f, sort }}>
        {view.q && <input type="hidden" name="q" value={view.q} />}
      </SoftGetForm>
      {editor && (
        <SoftGetForm id={FIND} action={path} defaults={{ sort: "outliers" }} sync={{ q: query }}>
          {f && <input type="hidden" name="f" value={f} />}
          <input type="hidden" name="sort" value={sort} />
        </SoftGetForm>
      )}

      {/* Above the head: with the Track panel open, under it would be a screen away. */}
      {again && (
        <div className="card mb-3 flex flex-wrap items-center gap-2 !py-2" role="status" data-track-again>
          <span className="text-sm flex-1 min-w-48">
            {againName ? `${againName} is no longer tracked. What Intel read about it is kept.` : "That channel is no longer tracked."}
          </span>
          <form action={addCompetitorAction}>
            <input type="hidden" name="channelId" value={id} />
            <input type="hidden" name="youtubeId" value={again} />
            <input type="hidden" name="back" value={back} />
            <SubmitButton className="btn sm" pendingText="Tracking…" title="Looks the channel up on YouTube and tracks it again">Track it again</SubmitButton>
          </form>
          <Link href={back} scroll={false} className="btn sm">Dismiss</Link>
        </div>
      )}

      <CompetitorsHead
        canTrack={editor}
        startOpen={Boolean(query)}
        lead={
          <>
            <h1 className="font-mono font-bold text-xl leading-tight m-0">Competitors</h1>
            <span
              className="text-xs text-[var(--mute)]"
              title={real
                ? `Each week Publisher re-reads the channels Intel holds that have gone ${INTEL_REFRESH_DAYS} days unread, a few on each pass`
                : "Publisher has no YouTube key it can use for this workspace (Settings → Keys), so nothing is re-read by itself"}
              data-competitors-summary
            >
              {summary}
            </span>
          </>
        }
        toolbar={all.length > 1 && (
          // On a phone the box and the order share one line under the title, the box taking what is left.
          <div className="flex items-center gap-2 max-sm:w-full">
            <input
              type="search"
              name="f"
              form={VIEW}
              defaultValue={f}
              placeholder="Filter this list"
              aria-label="Filter the tracked channels by name or handle"
              className="text-sm w-44 max-sm:w-auto max-sm:flex-1 max-sm:min-w-0 border border-[var(--line-2)] rounded-lg px-3 py-1.5"
            />
            <select name="sort" form={VIEW} defaultValue={sort} aria-label="Sort" className="text-xs">
              <option value="outliers">Sort: most outliers</option>
              <option value="subs">Sort: most subscribers</option>
              <option value="name">Sort: name</option>
            </select>
          </div>
        )}
        panel={
          <>
            {/* One line; on a phone the button drops under the box, which keeps the width a handle needs. */}
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                name="q"
                form={FIND}
                defaultValue={query}
                autoFocus
                placeholder="Channel name, a topic, or @handle"
                aria-label="Find a channel on YouTube"
                className="text-sm flex-1 min-w-48 border border-[var(--line-2)] rounded-lg px-3 py-1.5"
              />
              {/* Not the primary: the screen's one primary is Track a channel. */}
              <button type="submit" form={FIND} className="btn shrink-0"><Search className="w-4 h-4" /> Search YouTube</button>
            </div>
            <p className="text-2xs text-[var(--mute)] m-0">
              A name or a topic is a YouTube search: 100 units of a daily allowance workspaces may share, kept for 24 hours so the same search costs
              nothing twice. An exact @handle, a channel link or a channel id is one lookup.
            </p>
            {query && (
              <div data-track-results>
                <div className="text-xs font-mono uppercase text-[var(--mute)] mb-2">
                  {refused || (!real && results.length === 0)
                    ? `No answer for “${query}”`
                    : asked === "search"
                      ? `${results.length} result${results.length === 1 ? "" : "s"} for “${query}”`
                      : results.length ? `The channel at “${query}”` : `No channel at “${query}”`}
                </div>
                {results.length > 0 && !real && (
                  <p className="text-2xs m-0 mb-2 px-2 py-1 rounded-md" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
                    Made up, not real: this workspace is on the YouTube stand-in, so nothing listed here was read from YouTube.
                  </p>
                )}
                {results.length === 0 ? (
                  <p className="text-sm text-[var(--mute)] m-0">
                    {refused
                      ? `YouTube refused the request (${refused}). If the day's allowance is spent it works again tomorrow; otherwise the YouTube key under Settings → Keys needs a look.`
                      : !real
                        ? "Publisher has no YouTube key it can use for this workspace, so a search finds nothing. The key is set under Settings → Keys."
                        : asked === "search"
                          ? "Nothing came back. Try a broader term, or the channel's exact @handle."
                          : "YouTube has no channel there. Check the @handle as YouTube shows it, or search by name."}
                  </p>
                ) : (
                  <ul className="m-0 p-0 flex flex-col gap-2 list-none">
                    {results.map((r) => (
                      <li key={r.id} className="flex items-center gap-3 border-t border-[var(--line)] first:border-t-0 pt-2 first:pt-0" data-track-result>
                        <ChannelAvatar name={r.name} url={r.thumbnailUrl} size={36} />
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-sm truncate">{r.name}</div>
                          <div className="text-2xs text-[var(--mute)] font-mono truncate">
                            {r.handle ?? r.id} · {formatNum(r.subscribers)} subscribers · {formatNum(r.videoCount)} videos
                          </div>
                        </div>
                        {trackedIds.has(r.id) ? (
                          <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded flex items-center gap-1" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>
                            <Check className="w-3 h-3" /> Tracked
                          </span>
                        ) : (
                          <form action={addCompetitorAction}>
                            <input type="hidden" name="channelId" value={id} />
                            {/* The resolved id, not the name: re-resolving a display name through search can land on a
                                different channel than the one just pressed. */}
                            <input type="hidden" name="youtubeId" value={r.id} />
                            <input type="hidden" name="back" value={back} />
                            <SubmitButton className="btn sm" pendingText="Tracking…"><Plus className="w-3.5 h-3.5" /> Track</SubmitButton>
                          </form>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        }
      />

      {all.length === 0 ? (
        <EmptyState
          line={`No channel is tracked for ${channel.name} yet.`}
          note={editor
            ? "Press Track a channel and add the channels your audience also watches. Their uploads are measured against each channel's own average, and the ones that beat it seed ideas."
            : "An editor or an admin tracks channels."}
        />
      ) : rows.length === 0 ? (
        <div className="card flex flex-wrap items-center gap-3 !py-5" data-competitors-none>
          <p className="text-sm m-0 flex-1 min-w-48">No tracked channel matches that filter.</p>
          <Link href={competitorsHref(id, view, { f: null })} scroll={false} className="btn sm">Clear the filter</Link>
        </div>
      ) : (
        <div className="card md:overflow-x-auto">
          <table className="w-full text-sm border-collapse max-md:block" data-narrow-cards data-competitors-table>
            <thead className="max-md:hidden">
              <tr className="text-left">
                <th className={th}>Channel</th>
                <th className={`${th} text-right`}>Subscribers</th>
                <th className={`${th} text-right`} title="Measured over the uploads in its last read">Uploads a week</th>
                <th className={`${th} text-right`} title="The mean over the uploads in its last read">Average views</th>
                <th className={th} title={`Uploads from the last ${OUTLIER_DAYS} days at ${OUTLIER_MIN_SCORE}× or more of the channel's own average`}>Outliers, {OUTLIER_DAYS} days</th>
                <th className={th}>Last upload</th>
                <th className={th} title="Matched by keyword over the titles of its read uploads">Matches your Topic</th>
                {showActions && <th className={`${th} text-right`}>Actions</th>}
              </tr>
            </thead>
            <tbody className="max-md:block">
              {rows.map((r) => {
                const none = "Publisher has not read this channel's uploads yet";
                const more = r.topics.length - 2;
                return (
                  <tr key={r.id} className="max-md:block max-md:border-b max-md:border-[var(--line)] max-md:py-2 max-md:last:border-b-0" data-competitor-row>
                    <td className={tdPlain}>
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ChannelAvatar name={r.name} url={r.thumb} size={32} />
                        <div className="min-w-0">
                          {r.held
                            ? <Link href={`/intel/channels/${r.held.id}`} className="font-semibold text-sm hover:underline block truncate max-w-40 xl:max-w-64">{r.name}</Link>
                            : <span className="font-semibold text-sm block truncate max-w-40 xl:max-w-64">{r.name}</span>}
                          <span className="text-2xs text-[var(--mute)] font-mono block truncate max-w-40 xl:max-w-64">
                            {r.handle ?? r.youtubeId ?? "no handle"} · {r.held?.lastIndexedAt ? `read ${formatDay(r.held.lastIndexedAt)}` : "not read yet"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Subscribers" className={`${td} md:text-right font-mono`}>
                      {r.subs == null
                        ? <Dash why={r.held ? "YouTube did not give a subscriber count" : "No subscriber count was stored when it was tracked"} />
                        : (
                          <span title={r.held ? "As Intel last read it" : `As read on the day it was tracked, ${formatDay(r.trackedAt)}`}>
                            {formatNum(r.subs)}
                            {!r.held && <span className="block text-micro text-[var(--mute)] font-sans">when tracked</span>}
                          </span>
                        )}
                    </td>
                    <td data-label="Uploads a week" className={`${td} md:text-right font-mono`}>
                      {r.held?.uploadFrequency != null
                        ? r.held.uploadFrequency.toFixed(1)
                        : <Dash why={r.held ? "Fewer than two dated uploads were read, so there is no pace to measure" : none} />}
                    </td>
                    <td data-label="Average views" className={`${td} md:text-right font-mono`}>
                      {r.m.avgViews != null
                        ? (
                          <span title={`The mean over the ${r.m.base} upload${r.m.base === 1 ? "" : "s"} in its last read`}>
                            {formatNum(r.m.avgViews)}
                            <span className="block text-micro text-[var(--mute)] font-sans">over {r.m.base} upload{r.m.base === 1 ? "" : "s"}</span>
                          </span>
                        )
                        : <Dash why={r.held ? "No upload with a view count has been read" : none} />}
                    </td>
                    <td data-label={`Outliers, ${OUTLIER_DAYS} days`} className={td}>
                      {r.m.outliers == null
                        ? <Dash why={r.held ? "No upload has been read for this channel" : none} />
                        : r.m.outliers > 0
                          ? <Tag hue="green" title={`${r.m.outliers} of the ${r.m.recent} uploads read from the last ${OUTLIER_DAYS} days`}>{r.m.outliers} of {r.m.recent}</Tag>
                          : (
                            <span className="text-xs text-[var(--mute)]" title={r.m.recent ? `None of the ${r.m.recent} uploads read from the last ${OUTLIER_DAYS} days` : `No upload from the last ${OUTLIER_DAYS} days has been read`}>
                              {r.m.recent ? `None of ${r.m.recent}` : "None"}
                            </span>
                          )}
                    </td>
                    <td data-label="Last upload" className={`${td} whitespace-nowrap text-xs`}>
                      {r.m.lastUpload != null ? formatDay(new Date(r.m.lastUpload)) : <Dash why={r.held ? "No dated upload has been read" : none} />}
                    </td>
                    <td data-label="Matches your Topic" className={td}>
                      {r.uploads === 0
                        ? <Dash why={r.held ? "No upload has been read, so there is nothing to match" : none} />
                        : r.topics.length === 0
                          ? <span className="text-xs text-[var(--mute)]" title={topics.length ? "None of its read uploads' titles match an active Topic's keywords" : "This workspace has no active Topic"}>{topics.length ? "No match" : "No Topics yet"}</span>
                          : (
                            <span className="inline-flex flex-wrap gap-1 max-md:justify-end">
                              {r.topics.slice(0, 2).map((t) => (
                                <Tag key={t.id} hue="indigo" title={`Matched by keyword: ${t.count} of its ${r.uploads} read uploads`}>{topicName.get(t.id) ?? "Topic"}</Tag>
                              ))}
                              {more > 0 && <Tag title={r.topics.slice(2).map((t) => topicName.get(t.id) ?? "Topic").join(", ")}>+{more}</Tag>}
                            </span>
                          )}
                    </td>
                    {showActions && (
                      <td className={`${tdPlain} max-md:pt-2`}>
                        <div className="flex items-center gap-1.5 md:justify-end">
                          {r.held
                            ? <Link href={`/intel/channels/${r.held.id}`} className="btn sm whitespace-nowrap">Its videos</Link>
                            : editor && real && (r.youtubeId || r.handle) && (
                              <form action={readCompetitorAction}>
                                <input type="hidden" name="id" value={r.id} />
                                <input type="hidden" name="channelId" value={id} />
                                <input type="hidden" name="back" value={back} />
                                <SubmitButton className="btn sm whitespace-nowrap" pendingText="Reading…" title="Reads its figures and its latest uploads from YouTube now (about four units)">Read its uploads</SubmitButton>
                              </form>
                            )}
                          {editor && (
                            <form action={removeCompetitorAction}>
                              <input type="hidden" name="id" value={r.id} />
                              <input type="hidden" name="channelId" value={id} />
                              <input type="hidden" name="back" value={back} />
                              <SubmitButton className="btn sm" pendingText="Removing…" title="Stops tracking it. What Intel read about it is kept">Remove</SubmitButton>
                            </form>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {all.length > 0 && (
        <p className="text-2xs text-[var(--mute)] mt-2 mb-0 max-w-4xl" data-competitors-notes>
          Every figure is as Publisher last read it from YouTube; a read lists a channel&apos;s latest {INTEL_READ_UPLOADS} uploads. Average views is
          the mean over the uploads in the last read. An outlier is an upload at {OUTLIER_MIN_SCORE}× or more of its channel&apos;s own average for its
          format, with at least {OUTLIER_MIN_VIEWS.toLocaleString("en-GB")} views; the column counts those among the read uploads published in the
          last {OUTLIER_DAYS} days. Topics are matched by keyword over the titles of the read uploads. A dash is a figure nobody measured: point at
          it for the reason. Tracked channels seed idea discovery.
        </p>
      )}
    </div>
  );
}
