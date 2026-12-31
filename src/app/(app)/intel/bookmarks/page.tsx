import Link from "next/link";
import { Bookmark, ChevronRight } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { matchTopic, prepareTopics } from "@/lib/topic-match";
import { studioState } from "@/lib/studio";
import { ResearchIdeaForm } from "@/components/ResearchIdeaForm";
import { alreadyAnIdea, openWorkIndex } from "@/lib/idea-duplicates";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { formatNum, formatVph, intelThumbUrl } from "@/lib/intel";
import { OutlierChip } from "@/components/OutlierChip";
import { ChannelAvatar } from "@/components/ChannelAvatar";
import { toggleBookmarkAction, updateBookmarkAction } from "@/app/actions/bookmarks";
import { AiAssist } from "@/components/AiAssist";
import { EmptyState } from "@/components/EmptyState";
import { SubmitButton } from "@/components/SubmitButton";
import { BOOKMARK_CHIPS, bookmarkCounts, bookmarkParts, bookmarkShown, bookmarksHref, openOrFirst, readBookmarksState } from "@/lib/research-tabs-view";

// Bookmarks page. Team-shared per-workspace.
//
// One screen since 2026-12-11 (the owner's "Research and Ideas remaining tabs"): chips All · Videos · Channels, one
// list, and the bookmark pressed opens beside it (`open`; the first while none is asked for) with the old row's
// controls under its conditions (`bookmarkParts`): a video's Make an idea (editors) is the filled button, a channel
// keeps its tags and notes; anyone may remove. The bookmark actions don't redirect, so the view stays as it was.

export default async function BookmarksPage({ searchParams }: { searchParams: Promise<{ ok?: string; only?: string; open?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const sp = await searchParams;
  const view = readBookmarksState(sp);
  const editor = canEdit(membership.role);
  const [items, topics, studio, ownChannels] = await Promise.all([
    db.bookmark.findMany({
      where: { workspaceId: workspace.id },
      include: { intelChannel: true, intelVideo: { include: { intelChannel: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.topic.findMany({ where: { workspaceId: workspace.id, status: "active" }, orderBy: [{ priority: "desc" }, { name: "asc" }], select: { id: true, name: true, keywords: true } }),
    studioState(workspace.id),
    db.channel.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
  ]);
  // The on-ramp's inputs: Topic options, the video channels (studio on), and
  // a keyword matcher for the pre-filled Topic (labelled as a match).
  // E-IDE-03: what each bookmark already is on the board.
  const work = editor ? await openWorkIndex(workspace.id) : [];
  const prepared = prepareTopics(topics);

  const rows = items
    .map((b) => (b.intelVideo ? { id: b.id, kind: "video" as const, b } : b.intelChannel ? { id: b.id, kind: "channel" as const, b } : null))
    .filter((r): r is NonNullable<typeof r> => r != null);
  const counts = bookmarkCounts(rows.map((r) => r.kind));
  const shown = rows.filter((r) => bookmarkShown(r.kind, view.only));
  const open = openOrFirst(shown, view.open);

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Bookmarks</h1>
          <p className="text-xs text-[var(--mute)] m-0">{rows.length ? `${rows.length} kept, shared across the whole workspace.` : "Shared across the whole workspace."}</p>
        </div>
        {rows.length > 0 && <Link href="/intel" className="btn sm whitespace-nowrap">Find more in Intel</Link>}
      </div>
      {sp.ok && <p className="text-xs mb-3 px-3 py-2 rounded-lg m-0" style={{ background: "var(--green-soft)", color: "var(--green-on)" }}>{sp.ok} <Link href="/ideas" className="underline">Open the board</Link></p>}

      {rows.length === 0 ? (
        <div className="card text-center py-12">
          <EmptyState
            variant="inline"
            line="Nothing bookmarked yet."
            note="Press the bookmark on any channel or video in Intel and it is kept here."
            action={{ label: "Open Intel", href: "/intel" }}
          />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3" data-bookmarks-chips>
            {BOOKMARK_CHIPS.map(([k, label]) => (
              <Link key={k} href={bookmarksHref({ only: k })} scroll={false} aria-current={view.only === k ? "true" : undefined}
                className="btn sm !rounded-full" style={view.only === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                {label} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
              </Link>
            ))}
          </div>

          <div className="flex flex-wrap items-start gap-4">
            <section className="card !py-1.5 flex-[1_1_28rem] min-w-0" aria-label="Bookmarks" data-bookmarks-list>
              {shown.length === 0 ? (
                <p className="text-xs text-[var(--mute)] m-0 py-2">None here. <Link href={bookmarksHref({})} className="underline">Show all {rows.length}</Link>.</p>
              ) : (
                <ul className="m-0 p-0 list-none flex flex-col">
                  {shown.map((r) => {
                    const on = open?.id === r.id;
                    const v = r.b.intelVideo;
                    const c = r.b.intelChannel;
                    return (
                      <li key={r.id} className="border-t border-[var(--line)] first:border-t-0" data-bookmark={r.id} data-bookmark-kind={r.kind}>
                        <Link href={bookmarksHref({ only: view.only, open: r.id })} scroll={false} aria-current={on ? "true" : undefined}
                          className="flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg hover:bg-[var(--zebra)]" style={on ? { background: "var(--accent-soft)" } : undefined}>
                          {v ? <OutlierChip score={v.outlierScore} /> : c ? <ChannelAvatar name={c.name} url={c.thumbnailUrl} size={28} /> : null}
                          <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                            <span className="text-sm font-semibold truncate">{v ? v.title : c?.name}</span>
                            <span className="text-2xs text-[var(--mute)] truncate">
                              {v ? `Video · ${v.intelChannel.name} · ${formatNum(v.views)} views` : `Channel · ${c?.handle ?? ""} · ${formatNum(c?.subscribers)} subs`}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            {open && openBookmark(open)}
          </div>
        </>
      )}
    </div>
  );

  function openBookmark(r: (typeof rows)[number]) {
    const parts = bookmarkParts(r.kind, editor);
    const v = r.b.intelVideo;
    const c = r.b.intelChannel;
    const tags = readJson<string[]>(r.b.tags, []);
    const thumb = v ? intelThumbUrl(v) : null;
    return (
      <section className="card flex-[1_1_24rem] min-w-0 flex flex-col gap-3 md:sticky md:under-strip" aria-label="The bookmark opened" data-bookmark-open={r.id}>
        {v && (
          <>
            {thumb && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={thumb} alt="" className="rounded-lg w-full aspect-video object-cover border border-[var(--line)]" />
            )}
            <div className="flex items-start gap-2">
              <OutlierChip score={v.outlierScore} />
              <h2 className="text-sm font-semibold leading-snug m-0 flex-1">{v.title}</h2>
            </div>
            <p className="text-xs text-[var(--mute)] m-0">
              {v.intelChannel.name} · {formatNum(v.views)} views{v.viewsPerHour != null && <span title="Views per hour since publish"> · {formatVph(v.viewsPerHour)}/hr</span>}
            </p>
          </>
        )}
        {c && (
          <div className="flex items-center gap-3">
            <ChannelAvatar name={c.name} url={c.thumbnailUrl} size={40} />
            <div className="flex-1 min-w-0">
              <h2 className="text-sm font-semibold m-0">{c.name}</h2>
              <p className="text-xs text-[var(--mute)] m-0">{c.handle} · {formatNum(c.subscribers)} subs</p>
            </div>
          </div>
        )}

        {parts.includes("idea") && v && (
          <ResearchIdeaForm videoId={v.id} videoTitle={v.title} topics={topics.map((t) => ({ id: t.id, name: t.name }))} channels={studio.show ? ownChannels : []}
            matchedTopicId={matchTopic(v.title, prepared)?.id ?? null} back="/intel/bookmarks" already={alreadyAnIdea(work, v)} />
        )}

        {parts.includes("notes") && (
          <form data-keep={`bookmark:${r.b.id}`} action={updateBookmarkAction} className="flex flex-col gap-2" data-bookmark-notes>
            <input type="hidden" name="id" value={r.b.id} />
            <label className="text-xs">
              <span className="block text-micro text-[var(--mute)] mb-1">Tags (comma-separated)</span>
              <input name="tags" defaultValue={tags.join(", ")} placeholder="comma-separated tags" className="w-full border border-[var(--line-2)] rounded-md p-1.5 text-xs font-mono" />
            </label>
            <label className="text-xs">
              <span className="block text-micro text-[var(--mute)] mb-1">Notes</span>
              <textarea name="notes" defaultValue={r.b.notes ?? ""} rows={3} placeholder="Notes..." className="w-full border border-[var(--line-2)] rounded-md p-1.5 text-xs" />
            </label>
            <AiAssist field="bookmark.note" target="notes" label="Draft" className="!mt-0" />
            <div><SubmitButton className="btn primary sm" pendingText="Saving…">Save</SubmitButton></div>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
          <Link href={v ? `/intel/videos/${v.id}` : `/intel/channels/${c?.id}`} className="btn sm">Open in Intel <ChevronRight className="w-3.5 h-3.5" /></Link>
          <form action={toggleBookmarkAction}>
            {v ? <input type="hidden" name="intelVideoId" value={v.id} /> : <input type="hidden" name="intelChannelId" value={c?.id ?? ""} />}
            <SubmitButton className="btn sm" pendingText="Removing…" title="Take it off the workspace's bookmarks"><Bookmark className="w-3.5 h-3.5" fill="currentColor" /> Remove</SubmitButton>
          </form>
        </div>
      </section>
    );
  }
}
