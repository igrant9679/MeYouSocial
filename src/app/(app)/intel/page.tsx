import Link from "next/link";
import { TrendingUp, Bookmark, Sparkles, SlidersHorizontal } from "lucide-react";
import { requireMembership } from "@/lib/acl";
import { db } from "@/lib/db";
import { searchIntel, isFastGrowing, formatNum, intelThumbUrl, formatVph } from "@/lib/intel";
import { OutlierChip } from "@/components/OutlierChip";
import { ChannelAvatar } from "@/components/ChannelAvatar";
import { toggleBookmarkAction } from "@/app/actions/bookmarks";
import { autoIndexHandleAction, indexSearchResultsAction } from "@/app/actions/intel";
import { SubmitButton } from "@/components/SubmitButton";
import { daysAgo } from "@/lib/request-time";
import { intelFiltersOpen, intelHref, intelOffer, intelSentence, intelShow, readIntelState, type IntelShow } from "@/lib/research-tabs-view";

// MU-02 — Intel dashboard. Implements:
//   NL search · explicit filters · velocity tag
//   outlier severity bands · bookmark · curated modules
//
// One screen since 2026-12-11 (the owner's "Research and Ideas remaining tabs"): ONE search line (the box and Search,
// the filled button — unless an empty search offers to pull from YouTube, which then is) with the filters folded
// under it (open while one is set), the curated modules while nothing is searched, and ONE list with chips Videos ·
// Channels (`show`; a query naming channels leads with them). A row opens its page; its bookmark toggles in place.
// Bookmarks is the strip's tab beside this one. Decisions in lib/research-tabs-view.ts.

export default async function IntelPage({ searchParams }: { searchParams: Promise<{ q?: string; subsMin?: string; subsMax?: string; velocityMin?: string; format?: string; language?: string; show?: string }> }) {
  const { workspace } = await requireMembership();
  const s = readIntelState(await searchParams);

  const params = {
    workspaceId: workspace.id,
    q: s.q || undefined,
    subsMin: s.subsMin,
    subsMax: s.subsMax,
    language: s.language || undefined,
    format: s.format,
  };

  // How much is indexed at all — lets the empty state distinguish "your query
  // matched nothing" from "there is nothing to match against", and keeps the
  // header honest (it used to claim "100K+ indexed channels" over a real
  // index of nine — an invented number, the exact thing this app forbids).
  // Everything on this page is scoped to THIS workspace's index.
  const [indexedCount, indexedVideos] = await Promise.all([
    db.intelChannel.count({ where: { workspaceId: workspace.id } }),
    db.intelVideo.count({ where: { intelChannel: { workspaceId: workspace.id } } }),
  ]);

  const [{ channels, videos, biasChannels }, bookmarked, trending, hotChannels, byCategory] = await Promise.all([
    searchIntel(params),
    db.bookmark.findMany({ where: { workspaceId: workspace.id }, select: { intelChannelId: true, intelVideoId: true } }),
    // A dated window, by publish date: the heading said "this week" over the
    // whole index (IDE-11).
    db.intelVideo.findMany({
      where: { outlierScore: { gte: 2 }, publishedAt: { gte: daysAgo(30) }, intelChannel: { workspaceId: workspace.id } },
      orderBy: { outlierScore: "desc" },
      take: 6,
      include: { intelChannel: true },
    }),
    // The most frequent uploaders — measured from upload dates at index.
    // "Hot new channels" ranked a velocity that is never computed, so it was
    // always empty (IDE-12).
    db.intelChannel.findMany({
      where: { uploadFrequency: { gt: 0 }, workspaceId: workspace.id },
      orderBy: { uploadFrequency: "desc" },
      take: 4,
    }),
    // Trending niches (category counts)
    db.intelChannel.groupBy({
      by: ["category"],
      where: { workspaceId: workspace.id },
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 6,
    }),
  ]);

  const bookmarkedChannels = new Set(bookmarked.map((b) => b.intelChannelId).filter(Boolean) as string[]);
  const bookmarkedVideos = new Set(bookmarked.map((b) => b.intelVideoId).filter(Boolean) as string[]);
  const show: IntelShow = intelShow(s.show, videos.length, channels.length, biasChannels);
  const offer = intelOffer(s.q, channels.length + videos.length);
  const filtersSet = [s.subsMin != null, s.subsMax != null, s.format !== "", s.language !== ""].filter(Boolean).length;
  const searching = !!s.q;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Intel</h1>
          <p className="text-xs text-[var(--mute)] m-0">{intelSentence(indexedCount, indexedVideos)}</p>
        </div>
      </div>

      {/* The search line: the box, Search, and the filters folded under it. */}
      <form className="card mb-4 flex flex-col gap-2" data-intel-search>
        <div className="flex flex-wrap items-center gap-2">
          <input name="q" defaultValue={s.q} placeholder="Search indexed channels and videos — e.g. productivity, AI experiments, @handle" aria-label="Search Intel"
            className="flex-[1_1_16rem] min-w-0 border border-[var(--line-2)] rounded-lg p-2.5 text-sm" />
          <SubmitButton className={offer ? "btn" : "btn primary"} pendingText="Searching…">Search</SubmitButton>
        </div>
        <details open={intelFiltersOpen(s)} data-intel-filters>
          <summary className="text-xs text-[var(--mute)] cursor-pointer select-none inline-flex items-center gap-1">
            <SlidersHorizontal className="w-3.5 h-3.5" /> Filters{filtersSet ? ` · ${filtersSet} set` : ""}
          </summary>
          <div className="flex flex-wrap items-end gap-3 mt-2">
            <NumField name="subsMin" label="Subs min" defaultValue={s.subsMin} />
            <NumField name="subsMax" label="Subs max" defaultValue={s.subsMax} />
            <label className="flex flex-col gap-1">
              <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Format</span>
              <select key={`format:${s.format}`} name="format" defaultValue={s.format} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
                <option value="">Both</option>
                <option value="long">Long-form</option>
                <option value="short">Shorts</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Language</span>
              <input name="language" defaultValue={s.language} placeholder="en" className="border border-[var(--line-2)] rounded-lg p-2 text-sm w-16" />
            </label>
            {filtersSet > 0 && <Link href={intelHref({ q: s.q })} className="text-xs underline text-[var(--mute)] pb-2">Clear filters</Link>}
          </div>
        </details>
      </form>

      {/* Curated modules while nothing is searched. */}
      {!searching && (trending.length > 0 || hotChannels.length > 0 || byCategory.length > 0) && (
        <div className="flex flex-wrap items-start gap-4 mb-4">
          {trending.length > 0 && (
            <section className="card flex-[2_1_30rem] min-w-0" data-intel-trending>
              <h2 className="font-mono text-sm font-bold mb-3 flex items-center gap-2">
                <TrendingUp className="w-4 h-4" style={{ color: "var(--brand-on)" }} /> Outlier videos, published in the last 30 days
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {trending.map((v) => (
                  <Link key={v.id} href={`/intel/videos/${v.id}`} className="border border-[var(--line)] rounded-xl p-3 hover:border-[var(--accent)] transition">
                    {intelThumbUrl(v) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={intelThumbUrl(v)!} alt="" className="rounded-lg mb-2 w-full aspect-video object-cover border border-[var(--line)]" />
                    )}
                    <div className="flex items-center gap-2 mb-1.5">
                      <OutlierChip score={v.outlierScore} />
                      <span className="text-xs text-[var(--mute)] font-mono">{v.format}</span>
                    </div>
                    <div className="font-semibold text-sm leading-snug mb-1.5 line-clamp-2">{v.title}</div>
                    <div className="text-xs text-[var(--mute)]">{v.intelChannel.name} · {formatNum(v.views)} views{v.viewsPerHour != null && <span title="Views per hour since publish"> · {formatVph(v.viewsPerHour)}/hr</span>}</div>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {(hotChannels.length > 0 || byCategory.length > 0) && (
            <div className="flex-[1_1_16rem] min-w-0 flex flex-col gap-3">
              {hotChannels.length > 0 && (
                <section className="card" data-intel-uploaders>
                  <h2 className="font-mono text-sm font-bold mb-2 flex items-center gap-2">
                    <TrendingUp className="w-3.5 h-3.5" style={{ color: "var(--brand-on)" }} /> Most frequent uploaders
                  </h2>
                  <ul className="m-0 p-0">
                    {hotChannels.map((c) => (
                      <li key={c.id} className="border-t border-[var(--line)] first:border-t-0 py-2 flex items-center gap-2 text-xs">
                        <ChannelAvatar name={c.name} url={c.thumbnailUrl} size={24} />
                        <span className="font-mono font-bold text-micro px-1.5 py-0.5 rounded" style={{ background: "var(--brand-soft)", color: "var(--brand-on)" }} title="Uploads per week, measured from upload dates">{c.uploadFrequency?.toFixed(1)}/wk</span>
                        <Link href={`/intel/channels/${c.id}`} className="flex-1 truncate hover:text-[var(--accent-on)]">{c.name}</Link>
                        <span className="text-[var(--mute)]">{formatNum(c.subscribers)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {byCategory.length > 0 && (
                <section className="card" data-intel-niches>
                  <h2 className="font-mono text-sm font-bold mb-2 flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5" style={{ color: "var(--violet-on)" }} /> Trending niches
                  </h2>
                  <ul className="m-0 p-0">
                    {byCategory.filter((c) => c.category).map((c) => (
                      <li key={c.category ?? "—"} className="border-t border-[var(--line)] first:border-t-0 py-1.5 flex items-center gap-2 text-xs">
                        <Link href={intelHref({ q: c.category ?? "" })} className="flex-1 hover:text-[var(--accent-on)]">{c.category}</Link>
                        <span className="text-[var(--mute)]">{c._count._all} ch</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {channels.length === 0 && videos.length === 0 ? (
        <div className="card text-center py-12" data-intel-empty>
          {/* ⚠ This box searches a LOCAL index, not YouTube. Saying "no matches"
              and stopping was a dead end on an empty index — the page looked
              broken when it simply had nothing indexed yet. Every non-empty
              query now offers a way to populate it. */}
          <p className="text-sm text-[var(--mute)] mb-1">
            No matches in your indexed channels{indexedCount === 0 ? " — nothing is indexed yet" : ""}.
          </p>
          {offer ? (
            <>
              <p className="text-2xs text-[var(--mute)] mb-3">
                Intel searches channels you&apos;ve indexed, not YouTube directly. Pull some in and they become
                searchable here.
              </p>
              {offer === "handle" ? (
                <form action={autoIndexHandleAction} className="flex items-center gap-2 justify-center">
                  <input type="hidden" name="handle" value={s.q} />
                  <SubmitButton className="btn primary sm" pendingText="Indexing…">
                    Index <code className="font-mono">{s.q}</code> from YouTube
                  </SubmitButton>
                </form>
              ) : (
                <form action={indexSearchResultsAction} className="flex items-center gap-2 justify-center">
                  <input type="hidden" name="q" value={s.q} />
                  <SubmitButton className="btn primary sm" pendingText="Searching YouTube…">
                    Search YouTube for “{s.q}” and index the results
                  </SubmitButton>
                </form>
              )}
            </>
          ) : (
            <p className="text-2xs text-[var(--mute)]">Search a keyword or an @handle to index channels.</p>
          )}
        </div>
      ) : (
        <section className="card" aria-label={searching ? "Results" : "Indexed"} data-intel-results={show}>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h2 className="font-mono text-sm font-bold m-0 mr-1">{searching ? `Results for “${s.q}”` : "Everything indexed"}</h2>
            {(["videos", "channels"] as const).map((k) => (
              <Link key={k} href={intelHref({ ...s, show: k })} scroll={false} aria-current={show === k ? "true" : undefined}
                className="btn sm !rounded-full" style={show === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {k === "videos" ? "Videos" : "Channels"} <span className="tabular-nums text-2xs font-bold">{k === "videos" ? videos.length : channels.length}</span>
              </Link>
            ))}
            <span className="text-micro text-[var(--mute)] font-mono">{show === "videos" ? "by outlier" : "by subscribers"}</span>
          </div>
          {(show === "videos" ? videos.length : channels.length) === 0 ? (
            <p className="text-xs text-[var(--mute)] m-0 py-2">No {show} match.</p>
          ) : (
            <ul className="m-0 p-0 list-none flex flex-col">
              {show === "videos"
                ? videos.map((v) => (
                    <li key={v.id} className="border-t border-[var(--line)] first:border-t-0 flex items-center gap-2" data-intel-video={v.id}>
                      <Link href={`/intel/videos/${v.id}`} className="flex-1 min-w-0 flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]">
                        {intelThumbUrl(v) && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={intelThumbUrl(v)!} alt="" className="w-20 h-11 rounded-md object-cover border border-[var(--line)] shrink-0" />
                        )}
                        <OutlierChip score={v.outlierScore} />
                        <span className="flex-1 min-w-0">
                          <span className="block font-semibold text-sm truncate">{v.title}</span>
                          <span className="block text-xs text-[var(--mute)] truncate">
                            {v.intelChannel.name} · {formatNum(v.views)} views{v.viewsPerHour != null && <span title="Views per hour since publish"> · {formatVph(v.viewsPerHour)}/hr</span>} · {v.format}
                            {v.viewsPerSub != null && <span> · v/s {v.viewsPerSub.toFixed(2)}</span>}
                          </span>
                        </span>
                      </Link>
                      <BookmarkToggle field="intelVideoId" id={v.id} on={bookmarkedVideos.has(v.id)} />
                    </li>
                  ))
                : channels.map((c) => (
                    <li key={c.id} className="border-t border-[var(--line)] first:border-t-0 flex items-center gap-2" data-intel-channel={c.id}>
                      <Link href={`/intel/channels/${c.id}`} className="flex-1 min-w-0 flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]">
                        <ChannelAvatar name={c.name} url={c.thumbnailUrl} size={36} />
                        <span className="flex-1 min-w-0">
                          <span className="font-semibold text-sm truncate flex items-center gap-1.5">
                            {c.name}
                            {isFastGrowing(c.velocityScore) && (
                              <span className="text-micro font-mono font-bold px-1.5 py-0.5 rounded-md" style={{ background: "var(--brand-soft)", color: "var(--brand-on)" }}>▲ FAST</span>
                            )}
                          </span>
                          <span className="block text-xs text-[var(--mute)] truncate">{c.handle} · {formatNum(c.subscribers)} subs{c.uploadFrequency != null ? ` · ${c.uploadFrequency.toFixed(1)} uploads/wk` : ""}</span>
                        </span>
                      </Link>
                      <BookmarkToggle field="intelChannelId" id={c.id} on={bookmarkedChannels.has(c.id)} />
                    </li>
                  ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function BookmarkToggle({ field, id, on }: { field: "intelVideoId" | "intelChannelId"; id: string; on: boolean }) {
  return (
    <form action={toggleBookmarkAction} className="shrink-0">
      <input type="hidden" name={field} value={id} />
      <button type="submit" className="btn sm" title={on ? "Bookmarked — press to remove" : "Bookmark"} aria-pressed={on} data-bookmark-toggle={on ? "on" : "off"}>
        <Bookmark className="w-3.5 h-3.5" fill={on ? "currentColor" : "none"} />
      </button>
    </form>
  );
}

function NumField({ name, label, defaultValue }: { name: string; label: string; defaultValue?: number }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{label}</span>
      <input type="number" name={name} min={0} step={1} defaultValue={defaultValue ?? ""} className="border border-[var(--line-2)] rounded-lg p-2 text-sm w-24" />
    </label>
  );
}
