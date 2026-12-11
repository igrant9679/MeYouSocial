import Link from "next/link";
import { X, Link as LinkIcon } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { createSwipeAction, removeSwipeAction } from "@/app/actions/production";
import { clipSwipeAction } from "@/app/actions/final-pass";
import { SWIPE_CHIPS, readSwipesState, swipeCounts, swipesHref } from "@/lib/production-tabs-view";

// Visual swipe library (thumbnails / set design / landing pages).
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): a head line with ONE filled Add a swipe (editors,
// `?add=1`; open by itself while the library is empty) that opens Clip a URL — Clip filled — with adding one by hand
// folded under it, chips All · Thumbnails · Sets · Landing pages with counts, then the pictures. Remove shows to
// editors only (the action needs one) and also on keyboard focus, not only on hover.

// max-w-full + min-w-0: a long channel name in a dropdown can't widen the page on a phone (found on production, 12-11).
const field = "border border-[var(--line-2)] rounded-lg p-2 text-sm max-w-full min-w-0";
const label = "text-micro font-mono uppercase tracking-wider text-[var(--mute)]";

export default async function SwipesPage({ searchParams }: { searchParams: Promise<{ kind?: string; add?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const view = readSwipesState(await searchParams);

  const [everything, channels] = await Promise.all([
    db.swipe.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "desc" } }),
    db.channel.findMany({ where: { workspaceId: workspace.id } }),
  ]);
  const counts = swipeCounts(everything);
  const swipes = view.kind === "all" ? everything : everything.filter((s) => s.kind === view.kind);
  const addOpen = editor && (view.add || everything.length === 0);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Swipes</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {everything.length === 0
              ? "Pictures kept for ideas: thumbnails, sets and landing pages you liked. Paste a link and the picture is clipped from it."
              : `${everything.length} picture${everything.length === 1 ? "" : "s"} kept for ideas: thumbnails, sets and landing pages.`}
          </p>
        </div>
        {editor && !addOpen && (
          <Link href={swipesHref({ kind: view.kind, add: true })} scroll={false} className="btn primary sm whitespace-nowrap" data-swipe-add-open>Add a swipe</Link>
        )}
      </div>

      {addOpen && (
        <div className="card mb-3 flex flex-col gap-3" data-swipe-add>
          {/* Clipper: paste any URL, we extract the image. — YouTube thumbnails auto-captured. */}
          <form action={clipSwipeAction} className="flex flex-wrap items-end gap-2">
            <LinkIcon className="w-4 h-4 mb-2.5" style={{ color: "var(--pink-on)" }} />
            <label className="flex-1 min-w-60 flex flex-col gap-1">
              <span className={label}>Clip a URL</span>
              <input name="url" required placeholder="https://youtube.com/watch?v=… or any image/page URL" className={`${field} font-mono`} />
            </label>
            <select name="channelId" aria-label="Channel" className={field}>
              <option value="">No channel</option>
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <SubmitButton className="btn primary sm">Clip</SubmitButton>
            {everything.length > 0 && <Link href={swipesHref({ kind: view.kind })} scroll={false} className="btn sm">Close</Link>}
          </form>
          <details className="text-xs">
            <summary className="cursor-pointer text-[var(--mute)]">Or add one by hand — a picture&apos;s own address, a title and where it came from</summary>
            <form action={createSwipeAction} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 items-end mt-2">
              <label className="flex flex-col gap-1 min-w-0 max-w-full">
                <span className={label}>Image URL</span>
                <input name="imageUrl" required className={`${field} font-mono`} />
              </label>
              <label className="flex flex-col gap-1 min-w-0 max-w-full">
                <span className={label}>Title</span>
                <input name="title" className={field} />
              </label>
              <label className="flex flex-col gap-1 min-w-0 max-w-full">
                <span className={label}>Source URL</span>
                <input name="sourceUrl" className={`${field} font-mono`} />
              </label>
              <div className="flex items-end gap-2">
                <select name="kind" aria-label="Kind" className={`${field} flex-1`}>
                  <option value="thumbnail">Thumbnail</option>
                  <option value="set">Set/Studio</option>
                  <option value="landing">Landing</option>
                </select>
                <select name="channelId" aria-label="Channel" className={`${field} flex-1`}>
                  <option value="">No channel</option>
                  {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <SubmitButton className="btn sm">Save</SubmitButton>
              </div>
            </form>
          </details>
        </div>
      )}

      {everything.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3" data-swipe-chips>
          {SWIPE_CHIPS.map(([k, text]) => (
            <Link key={k} href={swipesHref({ kind: k })} scroll={false} aria-current={view.kind === k ? "true" : undefined}
              className="btn sm !rounded-full" style={view.kind === k ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
              {text} <span className="tabular-nums text-2xs font-bold">{counts[k]}</span>
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3" data-swipe-list>
        {swipes.length === 0 && <p className="col-span-full text-center text-sm text-[var(--mute)] py-10">{everything.length === 0 ? "No swipes yet." : "None of this kind yet."}</p>}
        {swipes.map((s) => (
          <div key={s.id} className="border border-[var(--line)] rounded-xl overflow-hidden bg-[var(--bg)] relative group">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={s.imageUrl} alt={s.title ?? ""} className="w-full aspect-video object-cover" />
            <div className="p-2">
              <div className="text-xs font-semibold truncate">{s.title ?? "Untitled"}</div>
              <div className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{s.kind}</div>
              {s.sourceUrl && <a href={s.sourceUrl} target="_blank" rel="noopener" className="text-micro text-[var(--accent-on)] truncate block">source ↗</a>}
            </div>
            {editor && (
              <form action={removeSwipeAction} className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition">
                <input type="hidden" name="id" value={s.id} />
                <button type="submit" title="Remove" aria-label={`Remove ${s.title ?? "this swipe"}`} className="w-6 h-6 rounded-full bg-black/60 text-white grid place-items-center"><X className="w-3 h-3" /></button>
              </form>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
