import Link from "next/link";
import { cookies } from "next/headers";
import type { Prisma } from "@prisma/client";
import { ExternalLink, Plus, Search } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { CHANNEL_COOKIE } from "@/lib/channel";
import { pickActiveChannel } from "@/lib/channel-summary";
import { OUTLIER_MIN_VIEWS, intelThumbUrl, formatNum, formatVph } from "@/lib/intel";
import { MIN_VIDEOS, researchTopicSuggestions } from "@/lib/research-topics";
import { matchTopic, prepareTopics } from "@/lib/topic-match";
import { studioState } from "@/lib/studio";
import { alreadyAnIdea, openWorkIndex, KIND_LABEL } from "@/lib/idea-duplicates";
import { formatDay } from "@/lib/zoned-dates";
import { SoftGetForm } from "@/components/SoftGetForm";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { OutlierChip } from "@/components/OutlierChip";
import { StateChip } from "@/components/StageShell";
import { Tag } from "@/components/IdeaChips";
import { ResearchIdeaTitle } from "@/components/ResearchIdeaTitle";
import { ResearchResultLink, ShowSelected } from "@/components/ResearchResultLink";
import { ideaFromResearchAction } from "@/app/actions/ideas";
import { toggleBookmarkAction } from "@/app/actions/bookmarks";
import { addCompetitorAction } from "@/app/actions/competitors";
import {
  PAGE, SCOPES, SCOPE_LABEL, SCOPE_TITLE, SELECTED_PANE,
  inScopes, isSort, isVideoFormat, matchesFormat, matchesTopic, parseScopes, parseShown, parseSubs, pickCurrent,
  queryWords, researchHref, scopeCounts, scopesParam, sortResults, toggleScope,
  type Listed, type ResearchView, type Scope, type Sort,
} from "@/lib/research-search";

// Research's overview is ONE search with two panes (2026-12-05, the "Research
// search" mock-up; the owner's "proceed on all the way thru"): the places to
// look in, the results, and the selected result with ONE primary button,
// "Make an idea". Until then it was the strong outliers grouped by Topic with
// a "Make it an idea" fold on every row.
//
// It owns NO data and asks nobody outside. It searches what Publisher already
// holds for the workspace — the videos Intel indexed, the sources saved in a
// channel's research library, the bookmarks — and what it does goes through
// actions that already existed: `ideaFromResearchAction`, `toggleBookmarkAction`,
// `addCompetitorAction`. ⚠ Typing here never searches YouTube or the web;
// Intel's "search YouTube and index" is the way more arrives. Don't word the
// box as if it looked outside.
//
// Everything a view is made of is in the address (lib/research-search.ts), so
// a search can be linked, and making an idea comes back to the same search.
//
// The Topic on a row is a keyword match (lib/topic-match.ts) computed at render
// and labelled so. It is never stored: a stored guess would be a number this
// app invented. ⚠ IDE-09: it is matched over the whole set that was loaded,
// and the Topic filter counts the whole set — never only the rows shown.
//
// Readable by every member. A viewer gets the search, the list and the facts,
// and no button that changes anything: making an idea, bookmarking and
// tracking a channel are an editor's here. (`toggleBookmarkAction` itself is
// `requireMembership`, and Intel's own pages still show its button to viewers —
// that is older than this screen and not changed by it.)

type SP = Partial<Record<"q" | "in" | "format" | "sort" | "topic" | "subsMin" | "subsMax" | "n" | "at" | "ok" | "err", string>>;

const FIND = "research-find";
const MARK = "research-mark";
const TRACK = "research-track";
/** Videos looked at for one view. The order asked for decides which ones a cut keeps. */
const LOAD_CAP = 1000;
const SOURCE_CAP = 300;
const lbl = "text-micro font-mono uppercase tracking-wider text-[var(--mute)]";

type VideoRow = Listed & {
  kind: "video"; id: string; title: string; youtubeId: string; thumb: string | null;
  channel: { id: string; name: string | null; youtubeId: string; subscribers: number | null };
  viewsPerHour: number | null; viewsPerSub: number | null; publishedAt: Date | null; measuredAt: Date | null;
  tracked: boolean; markedAt: Date | null;
};
type SourceRow = Listed & {
  kind: "source"; id: string; title: string; ref: string; srcKind: string; channelId: string; channelName: string;
  wordCount: number; readState: string; readNote: string | null; starred: boolean; createdAt: Date;
  /** Saved without a title: the list shows its link, and the idea box starts empty. */
  untitled: boolean;
};
type Row = VideoRow | SourceRow;

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const isLink = (ref: string) => /^https?:\/\//i.test(ref);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** What a saved source is, in a word. Stored kinds: a link's reader (web, reddit, github, youtube, social), a file's type, or an AI report. */
function sourceKind(kind: string): { label: string; hue: string } {
  if (kind === "ai_research") return { label: "Report", hue: "violet" };
  if (kind === "youtube") return { label: "Transcript", hue: "rose" };
  if (kind === "reddit") return { label: "Discussion", hue: "violet" };
  if (kind === "social") return { label: "Social post", hue: "violet" };
  if (kind === "github") return { label: "GitHub", hue: "blue" };
  if (["pdf", "word", "text", "image"].includes(kind)) return { label: "File", hue: "blue" };
  return { label: "Web page", hue: "blue" };
}
const READ: Record<string, string> = { ready: "Read", reading: "Being read", failed: "Not read", unread: "Not read yet" };

export default async function ResearchSearch({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const editor = canEdit(membership.role);

  const q = (sp.q ?? "").trim().slice(0, 200);
  const words = queryWords(q);
  const format = isVideoFormat(sp.format) ? sp.format : null;
  const sort: Sort = isSort(sp.sort) ? sp.sort : "outlier";
  const subsMin = parseSubs(sp.subsMin);
  const subsMax = parseSubs(sp.subsMax);

  const videoWhere: Prisma.IntelVideoWhereInput = {
    AND: [
      { intelChannel: { workspaceId: workspace.id } },
      words.length
        ? { OR: words.map((t) => ({ title: { contains: t, mode: "insensitive" as const } })) }
        // Nothing searched: the strong outliers the overview has always listed, and whatever is bookmarked.
        : { OR: [{ outlierScore: { gte: 2 }, views: { gte: OUTLIER_MIN_VIEWS } }, { bookmarks: { some: { workspaceId: workspace.id } } }] },
      subsMin != null ? { intelChannel: { subscribers: { gte: subsMin } } } : {},
      subsMax != null ? { intelChannel: { subscribers: { lte: subsMax } } } : {},
    ],
  };
  // ⚠ nulls last: Postgres puts NULL first in a descending order, and an unscored video is not the biggest outlier.
  const videoOrder: Prisma.IntelVideoOrderByWithRelationInput =
    sort === "views" ? { views: { sort: "desc", nulls: "last" } }
    : sort === "newest" ? { publishedAt: { sort: "desc", nulls: "last" } }
    : { outlierScore: { sort: "desc", nulls: "last" } };

  const [videos, ownChannels, studio, topics, competitors, marks, jar] = await Promise.all([
    db.intelVideo.findMany({
      where: videoWhere,
      orderBy: [videoOrder, { id: "asc" }],
      take: LOAD_CAP,
      select: {
        id: true, youtubeId: true, title: true, publishedAt: true, views: true, viewsPerHour: true, viewsPerSub: true,
        outlierScore: true, format: true, thumbnailUrl: true, measuredAt: true,
        intelChannel: { select: { id: true, name: true, youtubeId: true, subscribers: true } },
      },
    }),
    db.channel.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, differentiation: true } }),
    studioState(workspace.id),
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true, keywords: true } }),
    // A channel is "tracked" when it is on a Competitors list of one of this workspace's channels.
    db.competitor.findMany({ where: { channel: { workspaceId: workspace.id } }, select: { youtubeId: true, intelChannelId: true } }),
    db.bookmark.findMany({ where: { workspaceId: workspace.id, intelVideoId: { not: null } }, select: { intelVideoId: true, createdAt: true } }),
    cookies(),
  ]);
  // Saved sources belong to a channel's library, so a workspace without a channel has none — and no Competitors list.
  const offered: Scope[] = ownChannels.length ? [...SCOPES] : ["indexed", "marked"];
  const sources = ownChannels.length
    ? await db.researchSource.findMany({
        where: {
          channel: { workspaceId: workspace.id },
          scriptId: null,
          ...(words.length
            ? { OR: words.flatMap((t) => [{ title: { contains: t, mode: "insensitive" as const } }, { content: { contains: t, mode: "insensitive" as const } }]) }
            : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: SOURCE_CAP,
        // Without the text: a saved document can be a million characters (E-ENG-13).
        select: { id: true, channelId: true, kind: true, ref: true, title: true, readState: true, readNote: true, wordCount: true, starred: true, createdAt: true, channel: { select: { name: true } } },
      })
    : [];

  const prepared = prepareTopics(topics);
  const trackedIds = new Set(competitors.flatMap((c) => [c.youtubeId, c.intelChannelId]).filter((v): v is string => !!v));
  const markedAt = new Map(marks.map((m) => [m.intelVideoId!, m.createdAt]));

  const rows: Row[] = [
    ...videos.map((v): VideoRow => {
      const tracked = offered.includes("tracked") && (trackedIds.has(v.intelChannel.youtubeId) || trackedIds.has(v.intelChannel.id));
      const marked = markedAt.get(v.id) ?? null;
      return {
        kind: "video", key: `v:${v.id}`, id: v.id, title: v.title, youtubeId: v.youtubeId, thumb: intelThumbUrl(v),
        channel: v.intelChannel,
        scopes: [tracked ? "tracked" : "indexed", ...(marked ? (["marked"] as const) : [])],
        outlier: v.outlierScore, views: v.views == null ? null : Number(v.views),
        at: v.publishedAt?.getTime() ?? 0, format: isVideoFormat(v.format) ? v.format : null,
        topicId: matchTopic(v.title, prepared)?.id ?? null,
        viewsPerHour: v.viewsPerHour, viewsPerSub: v.viewsPerSub, publishedAt: v.publishedAt, measuredAt: v.measuredAt,
        tracked, markedAt: marked,
      };
    }),
    ...sources.map((s): SourceRow => {
      const title = s.title?.trim() || (isLink(s.ref) ? s.ref : "Untitled source");
      return {
        kind: "source", key: `s:${s.id}`, id: s.id, title, ref: s.ref, srcKind: s.kind, channelId: s.channelId, channelName: s.channel.name,
        scopes: ["saved"], outlier: null, views: null, at: s.createdAt.getTime(), format: null,
        topicId: matchTopic(title, prepared)?.id ?? null,
        wordCount: s.wordCount, readState: s.readState, readNote: s.readNote, starred: s.starred, createdAt: s.createdAt,
        untitled: !s.title?.trim(),
      };
    }),
  ];

  const on = parseScopes(sp.in, offered);
  const topic = sp.topic === "none" || topics.some((t) => t.id === sp.topic) ? sp.topic! : null;
  const ofFormat = rows.filter((r) => matchesFormat(r, format));
  // Each Topic's count is over everything in the places that are on — the whole set, not the rows shown (IDE-09).
  const topicCount = new Map<string | null, number>();
  for (const r of ofFormat) if (inScopes(r, on)) topicCount.set(r.topicId, (topicCount.get(r.topicId) ?? 0) + 1);
  const ofTopic = ofFormat.filter((r) => matchesTopic(r, topic));
  const counts = scopeCounts(ofTopic);
  const listed = sortResults(ofTopic.filter((r) => inScopes(r, on)), sort);
  const shownN = parseShown(sp.n);
  const shown = listed.slice(0, shownN);
  const cur = pickCurrent(listed.map((r) => r.key), sp.at);
  const sel = cur ? listed.find((r) => r.key === cur) ?? null : null;

  const view: ResearchView = {
    q: q || null, in: scopesParam(on, offered), format, sort: sort === "outlier" ? null : sort, topic,
    subsMin: subsMin != null ? sp.subsMin!.trim() : null, subsMax: subsMax != null ? sp.subsMax!.trim() : null,
    n: shownN > PAGE ? String(shownN) : null, at: cur,
  };
  const href = (over: ResearchView = {}) => researchHref(view, over);
  const moreOn = [topic, view.subsMin, view.subsMax].filter(Boolean).length;
  const narrowed = Boolean(q || view.in || format || view.sort || moreOn);
  const topicName = (id: string | null) => (id ? topics.find((t) => t.id === id)?.name ?? null : null);

  // What the selected result needs beyond the list.
  const work = editor && sel ? await openWorkIndex(workspace.id) : [];
  const already = sel && editor ? alreadyAnIdea(work, { id: sel.kind === "video" ? sel.id : sel.key, title: sel.title }) : null;
  const videoChannels = studio.show ? ownChannels : [];
  const activeChannel = pickActiveChannel(ownChannels, jar.get(CHANNEL_COOKIE)?.value);
  const topicOptions = topics.map((t) => ({ id: t.id, name: t.name }));

  // E-IDE-22: themes among the outliers no Topic matches, suggested as Topics on Ideas → Topics.
  const unmatchedOutliers = !q ? rows.filter((r) => r.kind === "video" && r.topicId == null && (r.outlier ?? 0) >= 2).length : 0;
  const themes = editor && unmatchedOutliers >= MIN_VIDEOS
    ? (await researchTopicSuggestions(workspace.id).catch(() => null))?.suggestions.length ?? 0
    : 0;

  // Only when there is nothing at all to list: say which kind of nothing it is.
  const [channelCount, indexedVideos] = rows.length === 0
    ? await Promise.all([
        db.intelChannel.count({ where: { workspaceId: workspace.id } }),
        // A channel can be indexed with zero videos pulled (indexChannel swallows a listVideos 404/403),
        // and "nothing beat 2×" would then be a measurement that never ran.
        db.intelVideo.count({ where: { intelChannel: { workspaceId: workspace.id } } }),
      ])
    : [0, 0];

  return (
    <div data-research-page>
      {/* pt-1: the stage strip above is sticky and sits 4 px over the top of the page's first line. */}
      <section aria-label="Find in research" role="search" className="card flex flex-col gap-2.5 mb-3 mt-1" data-research-search>
        <SoftGetForm
          id={FIND}
          action="/research"
          defaults={{ sort: "outlier" }}
          sync={{ q, format: format ?? "", sort, topic: topic ?? "", subsMin: view.subsMin ?? "", subsMax: view.subsMax ?? "" }}
        >
          {view.in && <input type="hidden" name="in" value={view.in} />}
        </SoftGetForm>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-mono font-bold text-xl leading-tight m-0 mr-1">Research</h1>
          {/* The box and its button stay on one line: on a phone the pair drops under the title together. */}
          <div className="flex flex-1 min-w-56 items-center gap-2">
            <input
              type="search"
              name="q"
              form={FIND}
              defaultValue={q}
              placeholder="Search indexed videos, saved sources and bookmarks"
              aria-label="Search research"
              title="Searches what Publisher already holds for this workspace. It does not search YouTube or the web"
              className="text-sm flex-1 min-w-0 border border-[var(--line-2)] rounded-lg px-3 py-1.5"
            />
            {/* Enter in the box presses this; the selects go by themselves. Not the primary: that is Make an idea. */}
            <button type="submit" form={FIND} className="btn shrink-0"><Search className="w-4 h-4" /> Search</button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" data-research-toolbar>
          <span className={lbl}>Look in</span>
          {offered.map((s) => (
            <ScopeChip
              key={s}
              scope={s}
              href={href({ in: scopesParam(toggleScope(on, s), offered), n: null })}
              label={s === "indexed" && !offered.includes("tracked") ? "Indexed channels" : SCOPE_LABEL[s]}
              count={counts[s]}
              on={on.includes(s)}
            />
          ))}
          <span className="flex-1" />
          <select name="format" form={FIND} defaultValue={format ?? ""} aria-label="Video format" className="text-xs">
            <option value="">Long-form and Shorts</option>
            <option value="long">Long-form only</option>
            <option value="short">Shorts only</option>
          </select>
          <select name="sort" form={FIND} defaultValue={sort} aria-label="Sort" className="text-xs">
            <option value="outlier">Sort: biggest outlier</option>
            <option value="views">Sort: most views</option>
            <option value="newest">Sort: newest</option>
          </select>
          <details className="relative" open={moreOn > 0} data-research-more>
            <summary className="btn sm list-none cursor-pointer [&::-webkit-details-marker]:hidden">More filters{moreOn > 0 ? ` · ${moreOn}` : ""}</summary>
            <div className="absolute right-0 top-full mt-1 z-20 card shadow-lg w-64 flex flex-col gap-2">
              {topics.length > 0 && (
                <label className="flex flex-col gap-1">
                  <span className={lbl}>Topic, matched by keyword</span>
                  <select name="topic" form={FIND} defaultValue={topic ?? ""} className="text-xs w-full">
                    <option value="">every Topic</option>
                    {topics.map((t) => <option key={t.id} value={t.id}>{t.name} · {topicCount.get(t.id) ?? 0}</option>)}
                    <option value="none">no Topic matches · {topicCount.get(null) ?? 0}</option>
                  </select>
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className={lbl}>Channel subscribers, at least</span>
                <input type="text" inputMode="numeric" name="subsMin" form={FIND} defaultValue={view.subsMin ?? ""} placeholder="10k" className="text-xs w-full" />
              </label>
              <label className="flex flex-col gap-1">
                <span className={lbl}>Channel subscribers, at most</span>
                <input type="text" inputMode="numeric" name="subsMax" form={FIND} defaultValue={view.subsMax ?? ""} placeholder="1m" className="text-xs w-full" />
              </label>
              <p className="text-2xs text-[var(--mute)] m-0">Format and subscribers narrow videos; a saved source has neither, so it stays.</p>
              <button type="submit" form={FIND} className="btn sm self-start">Apply</button>
            </div>
          </details>
          {narrowed && <Link href="/research" className="text-xs underline" data-research-clear>Clear</Link>}
        </div>
      </section>

      {sp.ok && (
        <p role="status" className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: "var(--green-soft)", color: "var(--green-on)" }} data-research-ok>
          {sp.ok} <Link href="/ideas" className="underline">Open the Ideas board</Link>
        </p>
      )}
      {sp.err && <p role="alert" className="text-xs mb-3 px-3 py-2 rounded-lg" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }} data-research-err>{sp.err}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 items-start">
        <section aria-label="Results" className="card !p-2 flex flex-col gap-1 min-w-0" data-research-results>
          <h2 className="font-mono text-xs font-normal text-[var(--mute)] m-1.5" data-research-count>
            {q
              ? <><b className="tabular-nums">{listed.length}</b> result{listed.length === 1 ? "" : "s"} for “{clip(q, 60)}”</>
              : listed.length > 0
                ? <><b className="tabular-nums">{listed.length}</b> to start from</>
                : <>Nothing to start from yet</>}
            {listed.length > shown.length && <> · showing {shown.length}</>}
          </h2>
          {!q && listed.length > 0 && (
            <p className="text-2xs text-[var(--mute)] mx-1.5 mb-1 mt-0">
              Nothing searched yet: videos that beat their channel&apos;s average by 2× or more, bookmarks{offered.includes("saved") ? " and saved sources" : ""}.
            </p>
          )}
          {videos.length === LOAD_CAP && (
            <p className="text-2xs mx-1.5 mb-1 mt-0" style={{ color: "var(--amber-on)" }} data-research-cap>
              Only the first {LOAD_CAP.toLocaleString("en-GB")} videos in this order were looked at — add a word to narrow it.
            </p>
          )}

          {listed.length === 0 ? (
            <div className="m-1.5" data-research-empty>
              {on.length === 0
                ? <EmptyState variant="inline" line="Nothing to show. Turn on a place to look in above." />
                : ofTopic.length > 0
                  ? <EmptyState variant="inline" line={`Nothing in the places that are on. ${ofTopic.length} in the ${offered.length - on.length === 1 ? "one" : "ones"} turned off.`} action={{ label: "Look in every place", href: href({ in: null, n: null }) }} />
                  : rows.length > 0
                    ? <EmptyState variant="inline" line="Nothing matches these filters." action={{ label: "Clear the filters", href: researchHref({ q: q || null }) }} />
                    : q
                      ? <EmptyState variant="inline" line={`Nothing Publisher holds matches “${clip(q, 60)}”.`} note={editor ? "This looks through what is already indexed and saved, not YouTube. Intel can search YouTube for these words and index what it finds." : "This looks through what is already indexed and saved, not YouTube. An editor can index more in Intel."} action={editor ? { label: "Search YouTube in Intel", href: `/intel?q=${encodeURIComponent(q)}` } : null} />
                      : channelCount === 0
                        ? <EmptyState variant="inline" line="No competitor channels are indexed yet, so there is nothing to compare." action={{ label: "Add a competitor", href: "/intel" }} />
                        : indexedVideos === 0
                          ? <EmptyState variant="inline" line={`${channelCount} competitor channel${channelCount === 1 ? " is" : "s are"} indexed, but no videos have been pulled from ${channelCount === 1 ? "it" : "them"} yet.`} note="Indexing skips a channel whose uploads are not public, or when the YouTube quota is spent — nothing has been measured, so nothing can be ruled out." action={{ label: "Open Intel", href: "/intel" }} />
                          : <EmptyState variant="inline" line={`None of the ${indexedVideos} indexed videos has beaten its own channel's average by 2× yet.`} note="Search by a word to look through all of them. Outliers appear on their own as more of a competitor's videos are indexed." action={{ label: "Add a competitor", href: "/intel" }} />}
            </div>
          ) : (
            <ul className="m-0 p-0 list-none flex flex-col gap-1">
              {shown.map((r) => (
                <li key={r.key}>
                  <ResultRow r={r} current={r.key === cur} href={href({ at: r.key })} topic={topicName(r.topicId)} showTracked={offered.includes("tracked")} />
                </li>
              ))}
            </ul>
          )}
          {listed.length > shown.length && (
            <Link href={href({ n: String(shownN + PAGE) })} scroll={false} className="btn sm self-center my-1" data-research-more-rows>
              Show {Math.min(PAGE, listed.length - shown.length)} more
            </Link>
          )}
          {themes > 0 && (
            <Link href="/ideas/topics#from-research" className="text-2xs underline text-[var(--mute)] mx-1.5 my-1" data-research-themes={themes}>
              {themes} theme{themes === 1 ? "" : "s"} among the outliers no Topic matches, suggested as Topics →
            </Link>
          )}
        </section>

        {sel && (
          <>
            {/* The two side forms the pane's buttons name by `form`: a form can't sit inside the idea form. */}
            {sel.kind === "video" && editor && (
              <form id={MARK} action={toggleBookmarkAction} hidden>
                <input type="hidden" name="intelVideoId" value={sel.id} />
              </form>
            )}
            {sel.kind === "video" && editor && activeChannel && !sel.tracked && (
              <form id={TRACK} action={addCompetitorAction} hidden>
                <input type="hidden" name="channelId" value={activeChannel.id} />
                <input type="hidden" name="youtubeId" value={sel.channel.youtubeId} />
              </form>
            )}
            <section
              id={SELECTED_PANE}
              aria-label="Selected result"
              className="card min-w-0 scroll-mt-14 lg:sticky lg:top-14 lg:max-h-[calc(100vh/var(--ui-zoom,1)_-_10rem)] lg:overflow-y-auto"
              data-research-selected={sel.key}
            >
              <ShowSelected at={sel.key} />
              {/* On a narrow screen the pane sits under the list: the way back to the row that opened it. */}
              <a href={`#r-${sel.key}`} className="lg:hidden inline-block text-2xs underline text-[var(--mute)] mb-2" data-research-back>Back to the results</a>
              {editor ? (
                // ⚠ key: the title box holds what a person typed, and the next result must start from its own title.
                <form key={sel.key} action={ideaFromResearchAction} className="flex flex-col gap-3" data-research-idea-form>
                  <input type="hidden" name={sel.kind === "video" ? "videoId" : "sourceId"} value={sel.id} />
                  <input type="hidden" name="back" value={href()} />
                  <Selected sel={sel} editor topicLabel={topicName(sel.topicId)} hasTopics={topics.length > 0} showTracked={offered.includes("tracked")} trackFor={activeChannel && sel.kind === "video" && !sel.tracked ? activeChannel.name : null} />
                  <div className="flex flex-col gap-2 p-3 rounded-lg border border-[var(--line)]" data-research-idea>
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="flex-[3_1_16rem] min-w-0">
                        <ResearchIdeaTitle original={sel.kind === "source" && sel.untitled ? "" : sel.title} videoId={sel.kind === "video" ? sel.id : undefined} canRemix={topics.length > 0} />
                      </div>
                      <label className="flex-[1_1_8rem] min-w-0 flex flex-col gap-1">
                        <span className={lbl}>Format</span>
                        <select name="format" defaultValue="article" className="text-sm w-full" aria-label="Which kind of idea to make">
                          <option value="article">Article</option>
                          {videoChannels.map((c) => <option key={c.id} value={`video:${c.id}`}>Video{videoChannels.length > 1 ? ` · ${c.name}` : ""}</option>)}
                          <option value="social">Social post</option>
                        </select>
                      </label>
                      {topics.length > 0 && (
                        <label className="flex-[1_1_10rem] min-w-0 flex flex-col gap-1">
                          <span className={lbl}>Topic</span>
                          <select name="topicId" defaultValue={sel.topicId ?? ""} className="text-sm w-full" title={sel.topicId ? "Matched by keyword — change it if the match is wrong" : "No Topic matched this title — pick one if it belongs"}>
                            <option value="">no Topic yet</option>
                            {topicOptions.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === sel.topicId ? " (matched)" : ""}</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                    {already && (
                      <p className="m-0 text-2xs" style={{ color: "var(--amber-on)" }} data-already-idea={`${already.kind}:${already.id}`}>
                        Already {already.sim === 1 ? "made into" : "close to"} the {KIND_LABEL[already.kind]}{" "}
                        <Link href={already.href} className="underline">“{clip(already.title, 60)}”</Link>
                      </p>
                    )}
                  </div>
                </form>
              ) : (
                <div className="flex flex-col gap-3">
                  <Selected sel={sel} editor={false} topicLabel={topicName(sel.topicId)} hasTopics={topics.length > 0} showTracked={offered.includes("tracked")} trackFor={null} />
                  <p className="m-0 text-xs text-[var(--mute)]" data-read-only>Read-only — an editor makes ideas from research.</p>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

/** A place to look in: a link that turns it on or off and keeps the rest of the view. */
function ScopeChip({ scope, href, label, count, on }: { scope: Scope; href: string; label: string; count: number; on: boolean }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "true" : undefined}
      title={`${SCOPE_TITLE[scope]}. ${on ? "On — press to leave it out" : "Off — press to look in it"}`}
      data-scope={scope}
      className="font-mono text-2xs px-2 py-0.5 rounded-full border"
      style={on
        ? { background: "var(--blue-soft)", color: "var(--blue-on)", borderColor: "var(--blue)" }
        : { background: "var(--panel)", color: "var(--mute)", borderColor: "var(--line)" }}
    >
      {label} · <span className="tabular-nums">{count}</span>
    </Link>
  );
}

function ResultRow({ r, current, href, topic, showTracked }: { r: Row; current: boolean; href: string; topic: string | null; showTracked: boolean }) {
  const kind = r.kind === "video" ? { label: r.format === "short" ? "Short" : "Video", hue: "rose" } : sourceKind(r.srcKind);
  const from = r.kind === "video"
    ? [r.channel.name ?? "Unnamed channel", showTracked && r.tracked ? "a channel you track" : null, r.markedAt ? "bookmarked" : null]
    : [isLink(r.ref) ? hostOf(r.ref) : null, `saved ${formatDay(r.createdAt)}`];
  const meta = r.kind === "video"
    ? [`${formatNum(r.views)} views`, r.viewsPerHour != null ? `${formatVph(r.viewsPerHour)} an hour` : null, r.format === "short" ? "Short" : r.format === "long" ? "Long-form" : null, r.publishedAt ? `published ${formatDay(r.publishedAt)}` : null]
    : [r.wordCount > 0 ? `${r.wordCount.toLocaleString("en-GB")} words` : null, READ[r.readState] ?? null, r.starred ? "starred" : null];
  return (
    <ResearchResultLink
      id={`r-${r.key}`}
      href={href}
      current={current}
      className="flex items-start gap-2.5 p-2.5 rounded-lg border scroll-mt-14 hover:bg-[var(--zebra)]"
      style={current ? { background: "var(--blue-soft)", borderColor: "var(--blue)" } : { borderColor: "transparent" }}
      data-research-row={r.key}
    >
      <span className="flex-1 min-w-0 flex flex-col gap-1">
        <span className="flex flex-wrap items-center gap-1.5">
          <StateChip label={kind.label} hue={kind.hue} />
          <span className="text-xs text-[var(--mute)] min-w-0 break-words">{from.filter(Boolean).join(" · ")}</span>
        </span>
        <span className="text-sm font-bold leading-snug break-words">{r.title}</span>
        <span className="text-xs text-[var(--mute)]">{meta.filter(Boolean).join(" · ")}</span>
        {topic && <span><Tag hue="violet" title="Its title matches this Topic by keyword">{topic}</Tag></span>}
      </span>
      {r.kind === "video" && <OutlierChip score={r.outlier} size="xs" />}
    </ResearchResultLink>
  );
}

/** The selected result: its buttons on top, then what it is and what was measured. No figure here is computed for show. */
function Selected({ sel, editor, topicLabel, hasTopics, showTracked, trackFor }: {
  sel: Row; editor: boolean; topicLabel: string | null; hasTopics: boolean; showTracked: boolean;
  /** The channel whose Competitors list "Track this channel" adds to; null = no button. */
  trackFor: string | null;
}) {
  const video = sel.kind === "video" ? sel : null;
  const source = sel.kind === "source" ? sel : null;
  const kind = video ? { label: video.format === "short" ? "Short" : "Video", hue: "rose" } : sourceKind(source!.srcKind);
  const watch = video ? (video.format === "short" ? `https://www.youtube.com/shorts/${video.youtubeId}` : `https://www.youtube.com/watch?v=${video.youtubeId}`) : null;

  const facts: string[] = [];
  if (video) {
    facts.push(video.outlier != null
      ? `${video.outlier.toFixed(1)}× its channel's average for ${video.format === "short" ? "Shorts" : video.format === "long" ? "long-form videos" : "this format"}${video.views != null ? `, measured on ${formatNum(video.views)} views` : ""}`
      : "Not scored: under 1,000 views, or too few videos of this format on its channel to compare");
    if (video.viewsPerHour != null) facts.push(`${formatVph(video.viewsPerHour)} views an hour on average since it was published — a lifetime average, not a recent pulse`);
    if (video.markedAt) facts.push(`Bookmarked on ${formatDay(video.markedAt)}`);
    if (showTracked) facts.push(video.tracked ? "From a channel on a Competitors list" : "Its channel is indexed, but on no Competitors list");
  } else if (source) {
    facts.push(`${kind.label}${isLink(source.ref) && hostOf(source.ref) ? ` from ${hostOf(source.ref)}` : ""}, saved ${formatDay(source.createdAt)} in ${source.channelName}'s research library`);
    if (source.readNote) facts.push(clip(source.readNote, 160));
    if (source.starred) facts.push("Starred, so every script on that channel can use it");
  }
  if (topicLabel) facts.push(`Its title matches your Topic “${topicLabel}” by keyword`);
  else if (hasTopics) facts.push("No Topic's name or phrases appear in its title");

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-[var(--line)]" data-research-actions>
        {editor && <SubmitButton className="btn primary" pendingText="Adding…" title="Adds it to the Ideas board as Discovered, with the title, format and Topic below"><Plus className="w-4 h-4" /> Make an idea</SubmitButton>}
        {video && editor && (
          <button type="submit" form={MARK} className="btn" aria-pressed={!!video.markedAt} title={video.markedAt ? "Take it out of Bookmarks" : "Keep it in Bookmarks"} data-research-mark>
            {video.markedAt ? "Bookmarked" : "Bookmark"}
          </button>
        )}
        {watch && <a href={watch} target="_blank" rel="noopener noreferrer" className="btn">Open on YouTube <ExternalLink className="w-3.5 h-3.5" /></a>}
        {video && <Link href={`/intel/videos/${video.id}`} className="btn" title="The video's own page: the player, every figure, and Ask about this video">Open its page</Link>}
        {source && isLink(source.ref) && <a href={source.ref} target="_blank" rel="noopener noreferrer" className="btn">Open the source <ExternalLink className="w-3.5 h-3.5" /></a>}
        {source && <Link href={`/channels/${source.channelId}/research?focus=${source.id}`} className="btn" title="Its text, in the research library it was saved to">Open in the library</Link>}
        {trackFor && (
          <button type="submit" form={TRACK} className="btn" title={`Adds this channel to ${trackFor}'s Competitors list and opens it. Reads the channel from YouTube once`} data-research-track>
            Track this channel
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-4">
        {video?.thumb && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={video.thumb} alt="" className="w-56 max-w-full aspect-video rounded-lg object-cover border border-[var(--line)] shrink-0" />
        )}
        <div className="flex-[1_1_16rem] min-w-0 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <StateChip label={kind.label} hue={kind.hue} />
            <span className="text-xs text-[var(--mute)] min-w-0 break-words">
              {video
                ? <Link href={`/intel/channels/${video.channel.id}`} className="hover:underline">{video.channel.name ?? "Unnamed channel"}</Link>
                : isLink(source!.ref) ? hostOf(source!.ref) : "Attached to the library"}
            </span>
          </div>
          <h2 className="font-mono font-bold text-lg leading-snug m-0 break-words" data-research-title>{sel.title}</h2>
          <p className="text-xs text-[var(--mute)] m-0">
            {video
              ? [video.format === "short" ? "Short" : video.format === "long" ? "Long-form" : null, video.publishedAt ? `published ${formatDay(video.publishedAt)}` : "publish date not read"].filter(Boolean).join(" · ")
              : `saved ${formatDay(source!.createdAt)}`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" data-research-tiles>
        {video ? (
          <>
            <Tile label="Views" value={formatNum(video.views)} sub={video.views == null ? "not read" : video.measuredAt ? `read ${formatDay(video.measuredAt)}` : "read when first indexed"} />
            <Tile label="Views an hour" value={formatVph(video.viewsPerHour)} sub={video.viewsPerHour != null ? "average since it was published" : "not measured"} />
            <Tile label="Outlier" value={<OutlierChip score={video.outlier} label />} sub="views ÷ its channel's average" />
            <Tile label="Channel subscribers" value={formatNum(video.channel.subscribers)} sub={video.viewsPerSub != null ? `${video.viewsPerSub.toFixed(2)} views per subscriber` : ""} />
          </>
        ) : (
          <>
            <Tile label="Length" value={source!.wordCount > 0 ? source!.wordCount.toLocaleString("en-GB") : "—"} sub={source!.wordCount > 0 ? "words" : "not counted"} />
            <Tile label="Saved" value={formatDay(source!.createdAt)} sub={`in ${source!.channelName}'s library`} />
            <Tile label="Reading" value={READ[source!.readState] ?? "—"} sub={source!.starred ? "starred" : ""} />
          </>
        )}
      </div>

      <div className="flex flex-col gap-1.5" data-research-why>
        <h3 className={`${lbl} m-0`}>{video && (video.outlier ?? 0) >= 2 ? "Why it stands out" : "What is known about it"}</h3>
        <ul className="m-0 pl-4 flex flex-col gap-1 text-sm list-disc">
          {facts.map((f) => <li key={f} className="break-words">{f}</li>)}
        </ul>
      </div>
    </>
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub: string }) {
  return (
    <div className="flex-[1_1_8rem] min-w-0 flex flex-col gap-0.5 px-3 py-2.5 rounded-lg bg-[var(--zebra)]">
      <span className={lbl}>{label}</span>
      <span className="font-mono font-bold text-xl leading-tight">{value}</span>
      {sub && <span className="text-2xs text-[var(--mute)]">{sub}</span>}
    </div>
  );
}
