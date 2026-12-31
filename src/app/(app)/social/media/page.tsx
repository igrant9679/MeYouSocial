import Link from "next/link";
import { Images, PenSquare, X } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { SubmitButton } from "@/components/SubmitButton";
import { DeleteButton } from "@/components/DeleteButton";
import { EmptyState } from "@/components/EmptyState";
import { SocialHeader } from "@/components/SocialPostCard";
import { FlashNotice } from "@/components/FlashNotice";
import { MediaTickBar } from "@/components/MediaTickBar";
import { updateMediaAction, uploadMediaAction } from "@/app/actions/media-library";
import {
  SHOWN, readState, mediaHref, kindOf, nameFor, altFor, factsLine, tileLabel, countLine, shownNote, composeHref, openOf, addOpen,
  type MediaLike, type MediaState,
} from "@/lib/social/media-view";

// Social posts → Media (Socialmonials parity, phase 4, 2026-10-17): the workspace's images — and since E-SOC-08 its
// videos, with the length and frame size read from each — kept for reuse. A description here is what Caption
// Studio's "from image descriptions" writes from.
//
// One screen since 2026-12-09 (the "Media" mock-up, the owner's "Build Media"): the library as a grid, ONE primary
// button (Add to the library, which unfolds the upload), the picture pressed opened beside the grid with its name,
// description, Save, Use in a new post and Delete, and a bar for ticked pictures only once one is ticked. The
// decisions are pure in `lib/social/media-view.ts` (`npm run eval:media`); the view is the address (`open`, `add`),
// and `mediaHref` is every action's `back`. It owns no data.

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const inputCls = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs w-full";
const FORM_ID = "use-media";
const GRID_ID = "media-grid";

export default async function MediaLibraryPage({ searchParams }: { searchParams: Promise<SP> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const state = readState(sp);
  const where = { workspaceId: workspace.id };
  const [items, total, videos] = await Promise.all([
    db.mediaItem.findMany({ where, orderBy: { createdAt: "desc" }, take: SHOWN }),
    db.mediaItem.count({ where }),
    db.mediaItem.count({ where: { ...where, contentType: { startsWith: "video/" } } }),
  ]);
  // A picture older than the newest 120, opened from a link, is looked up on its own.
  const lookedUp = state.open && !items.some((m) => m.id === state.open)
    ? await db.mediaItem.findFirst({ where: { id: state.open, workspaceId: workspace.id } })
    : null;
  const { item: cur, missing } = openOf(state, items, lookedUp);
  const here = mediaHref(state);
  const closed = mediaHref(state, { open: null });
  const showAdd = addOpen(state, total, editor);
  const ok = one(sp.ok);
  const err = one(sp.err);
  const flash = ok ? { kind: "ok" as const, text: ok } : err ? { kind: "err" as const, text: err } : null;
  const counted = countLine(total - videos, videos);
  const note = shownNote(items.length, total);
  const side = !!cur || missing;

  return (
    <div className="p-4 md:p-6 w-full" data-page-gutter>
      <SocialHeader
        icon={<Images className="w-6 h-6" strokeWidth={2.25} />}
        title="Media"
        blurb="Images and videos kept for reuse: attach them to a post, or have Caption Studio write a caption for each from its description."
        wrap
      >
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {counted && <span className="tag whitespace-nowrap" data-media-count>{counted}</span>}
          {editor && total > 0 && <Link href="/social/captions?s=images" className="btn sm" data-media-captions>Write captions from their descriptions</Link>}
          {editor && total > 0 && (
            <Link href={mediaHref(state, { add: !state.add })} scroll={false} className="btn primary" aria-expanded={showAdd} data-media-add>
              <Images className="w-4 h-4" aria-hidden /> Add to the library
            </Link>
          )}
        </div>
      </SocialHeader>

      {showAdd && (
        <form action={uploadMediaAction} encType="multipart/form-data" className="card mb-3 flex flex-wrap items-end gap-3" data-media-upload>
          <input type="hidden" name="back" value={mediaHref(state, { add: true })} />
          <label className="flex-1 min-w-64 flex flex-col gap-1 text-xs font-semibold">
            Images or videos
            <input type="file" name="files" multiple required accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/quicktime,video/webm" className="text-xs font-normal" />
            <span className="text-2xs text-[var(--mute)] font-normal">Up to 20 at once. PNG, JPEG, GIF or WebP up to 15 MB; MP4, MOV or WebM up to 60 MB.</span>
          </label>
          <label className="flex-[2_1_20rem] flex flex-col gap-1 text-xs font-semibold">
            Description (optional; applies to all, edit each after)
            <input name="description" maxLength={600} className={`${inputCls} font-normal`} placeholder="What the picture shows: Caption Studio writes from this" />
          </label>
          <SubmitButton className="btn sm" pendingText="Uploading…">Add them</SubmitButton>
          {total > 0 && <Link href={mediaHref(state, { add: false })} scroll={false} className="btn sm">Cancel</Link>}
        </form>
      )}

      <FlashNotice flash={flash} />

      {total === 0 ? (
        <EmptyState line="The library is empty." note="Images and videos you upload here can be attached to any post, and their descriptions become captions in Caption Studio." />
      ) : (
        <div className={side ? "grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_22rem]" : ""}>
          <section aria-label="The library" className={side ? "order-2 lg:order-none min-w-0" : "min-w-0"}>
            <ul id={GRID_ID} className="grid gap-3 m-0 p-0 list-none grid-cols-[repeat(auto-fill,minmax(140px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]">
              {items.map((m) => (
                <Tile key={m.id} m={m} on={cur?.id === m.id} state={state} editor={editor} />
              ))}
            </ul>
            {note && <p className="text-2xs text-[var(--mute)] mt-2 mb-0" data-media-shown>{note}</p>}
          </section>

          {cur && <Open m={cur} editor={editor} here={here} closed={closed} />}
          {missing && (
            <aside className="card text-xs order-1 lg:order-none" data-media-missing>
              That picture isn’t in this library (it may have been deleted).{" "}
              <Link href={closed} scroll={false} className="underline font-semibold text-[var(--accent-on)]">Close</Link>
            </aside>
          )}
        </div>
      )}

      {editor && total > 0 && (
        <>
          <form id={FORM_ID} method="get" action="/social/compose" hidden />
          <MediaTickBar formId={FORM_ID} name="media" gridId={GRID_ID} />
        </>
      )}
    </div>
  );
}

/** One picture in the grid: pressing it opens it beside the grid; an editor's box ticks it for a new post. */
function Tile({ m, on, state, editor }: { m: MediaLike; on: boolean; state: MediaState; editor: boolean }) {
  const name = nameFor(m);
  const url = storage.url(m.key);
  return (
    <li
      className="relative card !p-0 overflow-hidden flex flex-col"
      style={on ? { borderColor: "var(--accent)", boxShadow: "0 0 0 2px var(--accent)" } : undefined}
      data-media-tile={m.id}
      {...(on ? { "data-on": "" } : {})}
      {...(kindOf(m.contentType) === "video" ? { "data-media-video": "" } : {})}
    >
      <Link href={mediaHref(state, { open: m.id })} scroll={false} aria-label={tileLabel(m, on)} aria-current={on ? "true" : undefined} className="flex flex-col no-underline text-inherit">
        {kindOf(m.contentType) === "video" ? (
          <video src={url} preload="metadata" muted playsInline aria-hidden className="w-full aspect-[4/3] object-cover bg-black" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" loading="lazy" className="w-full aspect-[4/3] object-cover" />
        )}
        <span className="flex flex-col gap-0.5 px-2.5 py-2 min-w-0">
          {name
            ? <span className="text-xs font-semibold truncate">{name}</span>
            : <span className="text-xs font-semibold text-[var(--amber-on)]" data-media-unnamed>No name yet</span>}
          <span className="text-2xs text-[var(--mute)] font-mono" data-media-facts>{factsLine(m)}</span>
        </span>
      </Link>
      {editor && (
        <input
          type="checkbox"
          name="media"
          value={m.id}
          form={FORM_ID}
          aria-label={`Tick ${name ?? "this picture"} for a new post`}
          className="absolute top-2 left-2 w-5 h-5 m-0 cursor-pointer"
          data-media-tick
        />
      )}
    </li>
  );
}

/** The picture open beside the grid: seen whole, its name and description, and what can be done with it. */
function Open({ m, editor, here, closed }: { m: MediaLike; editor: boolean; here: string; closed: string }) {
  const name = nameFor(m);
  const url = storage.url(m.key);
  const video = kindOf(m.contentType) === "video";
  return (
    <aside aria-label="The picture open" className="card flex flex-col gap-3 order-1 lg:order-none lg:sticky lg:under-strip min-w-0" data-media-open={m.id}>
      <div className="flex items-center gap-2 min-w-0">
        <strong className={`flex-1 min-w-0 truncate text-sm ${name ? "" : "text-[var(--amber-on)]"}`}>{name ?? "No name yet"}</strong>
        <Link href={closed} scroll={false} aria-label="Close" className="btn sm !px-2"><X className="w-4 h-4" aria-hidden /></Link>
      </div>
      {video ? (
        <video src={url} controls preload="metadata" className="w-full max-h-[60vh] rounded-lg border border-[var(--line)] bg-black" />
      ) : (
        <a href={url} target="_blank" rel="noreferrer" aria-label="Open full size (a new tab)">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={altFor(m)} className="w-full max-h-80 object-contain rounded-lg border border-[var(--line)]" />
        </a>
      )}
      <p className="text-2xs text-[var(--mute)] font-mono m-0" data-media-facts>
        {factsLine(m)}
        {!video && <>{" · "}<a href={url} target="_blank" rel="noreferrer" className="underline">Open full size</a></>}
      </p>
      {editor ? (
        // The form is `display: contents`, so Save, Use in a new post and Delete share one row — Delete draws its own
        // confirmation form, which can't sit inside this one.
        <div className="flex flex-wrap items-center gap-2">
          <form data-keep={`media:${m.id}`} key={m.id} action={updateMediaAction} className="contents">
            <input type="hidden" name="id" value={m.id} />
            <input type="hidden" name="back" value={here} />
            <label className="basis-full flex flex-col gap-1 text-xs font-semibold">
              Name
              <input name="name" defaultValue={name ?? ""} maxLength={200} placeholder="A name to find it by" className={`${inputCls} font-normal`} />
            </label>
            <label className="basis-full flex flex-col gap-1 text-xs font-semibold">
              Description
              <textarea name="description" defaultValue={m.description ?? ""} rows={3} maxLength={600} placeholder="What the picture shows. Caption Studio writes from this." className={`${inputCls} font-normal`} />
            </label>
            <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
          </form>
          <Link href={composeHref([m.id])} className="btn sm" data-media-use><PenSquare className="w-3 h-3" aria-hidden /> Use in a new post</Link>
          <DeleteButton kind="mediaItem" id={m.id} name={name ?? "this picture"} returnTo={closed} label="Delete" />
        </div>
      ) : (
        <p className="text-xs m-0" data-media-description>{m.description ?? <span className="text-[var(--mute)]">No description yet.</span>}</p>
      )}
      {editor && !video && <p className="text-2xs text-[var(--mute)] m-0">A branded frame is added in Compose (Add frame), once the picture is attached to a post.</p>}
    </aside>
  );
}
