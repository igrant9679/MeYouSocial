import Link from "next/link";
import { Film, Star, Link2, Upload } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { DeleteButton } from "@/components/DeleteButton";
import { Banner } from "@/components/SocialPostCard";
import { createAssetAction, toggleAssetFavoriteAction } from "@/app/actions/production";
import { importMarkersAction } from "@/app/actions/final-pass";
import { ASSET_CHIPS, assetsHref, readAssetsState } from "@/lib/production-tabs-view";

// centralized B-roll/shot list library; favorites; channel scope.
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): a head line with ONE filled Add an asset (editors,
// `?add=1` opens the form; open by itself while the library is empty), one toolbar line (search, channel, chips All ·
// Favourites with counts), Import a shot list folded under it, then the library. The star and Delete show to editors
// only — their actions need one (they showed to viewers and failed for them). An import now says how many it added
// (`imported`, which the page never read).

// max-w-full + min-w-0: a long channel name in a dropdown can't widen the page on a phone (found on production, 12-11).
const field = "border border-[var(--line-2)] rounded-lg p-2 text-sm max-w-full min-w-0";
const label = "text-micro font-mono uppercase tracking-wider text-[var(--mute)]";

export default async function AssetsPage({ searchParams }: { searchParams: Promise<{ q?: string; favs?: string; channelId?: string; add?: string; imported?: string }> }) {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const sp = await searchParams;
  const view = readAssetsState(sp);
  const imported = /^\d{1,5}$/.test(sp.imported ?? "") ? Number(sp.imported) : null;
  const channels = await db.channel.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" } });

  // The owner, not "no channel": unowned assets showed to every company.
  const base = [
    { workspaceId: workspace.id },
    view.channelId ? { channelId: view.channelId } : {},
    view.q ? { OR: [{ name: { contains: view.q } }, { url: { contains: view.q } }] } : {},
  ];
  const [assets, total, allCount, favCount] = await Promise.all([
    db.asset.findMany({
      where: { AND: [...base, view.favs ? { favorite: true } : {}] },
      orderBy: [{ favorite: "desc" }, { createdAt: "desc" }],
      include: { channel: { select: { name: true, accentColor: true } } },
    }),
    db.asset.count({ where: { workspaceId: workspace.id } }),
    db.asset.count({ where: { AND: base } }),
    db.asset.count({ where: { AND: [...base, { favorite: true }] } }),
  ]);
  const addOpen = editor && (view.add || total === 0);
  const filtered = !!(view.q || view.channelId);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Assets</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {total === 0
              ? "A shared library of B-roll and shots to reuse across channels. A script's marked shots land here too."
              : `${total} B-roll clip${total === 1 ? "" : "s"} and shot${total === 1 ? "" : "s"}, favourites first — a script's marked shots land here too.`}
          </p>
        </div>
        {editor && !addOpen && (
          <Link href={assetsHref({ ...view, add: true })} scroll={false} className="btn primary sm whitespace-nowrap" data-asset-add-open>Add an asset</Link>
        )}
      </div>

      {imported != null && <Banner kind="ok" text={imported === 0 ? "Nothing to import: no line read as a marker." : `Imported ${imported} marker${imported === 1 ? "" : "s"} as assets.`} />}

      {addOpen && (
        <form action={createAssetAction} className="card flex flex-wrap items-end gap-2 mb-3" data-asset-add>
          <label className="flex flex-col gap-1 min-w-0 max-w-full">
            <span className={label}>Kind</span>
            <select name="kind" className={field}>
              <option value="broll">B-roll</option>
              <option value="stock">Stock</option>
              <option value="animation">Animation</option>
              <option value="upload">Upload</option>
              <option value="link">Link</option>
            </select>
          </label>
          <label className="flex-1 min-w-[200px] flex flex-col gap-1">
            <span className={label}>Name</span>
            <input name="name" required placeholder="e.g. cold-open city skyline" className={field} />
          </label>
          <label className="flex-1 min-w-[200px] flex flex-col gap-1">
            <span className={label}>URL (optional)</span>
            <input name="url" className={`${field} font-mono`} />
          </label>
          <label className="flex flex-col gap-1 min-w-0 max-w-full">
            <span className={label}>Channel</span>
            <select name="channelId" className={field}>
              <option value="">All channels</option>
              {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <SubmitButton className="btn primary sm">Add asset</SubmitButton>
          {total > 0 && <Link href={assetsHref({ ...view, add: false })} scroll={false} className="btn sm">Close</Link>}
        </form>
      )}

      {total > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3" data-asset-toolbar>
          <form className="flex flex-wrap items-center gap-2 flex-[1_1_20rem] min-w-0">
            {view.favs && <input type="hidden" name="favs" value="1" />}
            <input name="q" defaultValue={view.q} placeholder="Search names and links" aria-label="Search assets" className={`${field} !py-1 flex-1 min-w-40`} />
            {channels.length > 1 && (
              <select key={`channelId:${view.channelId ?? ""}`} name="channelId" defaultValue={view.channelId ?? ""} aria-label="Channel" className={`${field} !py-1`}>
                <option value="">Every channel</option>
                {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            <button type="submit" className="btn sm">Search</button>
            {filtered && <Link href={assetsHref({ favs: view.favs })} className="text-2xs underline text-[var(--mute)]">Clear</Link>}
          </form>
          <div className="flex items-center gap-2">
            {ASSET_CHIPS.map(([k, text]) => {
              const on = (k === "favs") === view.favs;
              return (
                <Link key={k} href={assetsHref({ q: view.q, channelId: view.channelId, favs: k === "favs" })} scroll={false} aria-current={on ? "true" : undefined}
                  className="btn sm !rounded-full" style={on ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
                  {text} <span className="tabular-nums text-2xs font-bold">{k === "favs" ? favCount : allCount}</span>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      {/* import markers from external tools */}
      {editor && (
        <details className="mb-3 text-xs" data-asset-import>
          <summary className="cursor-pointer text-[var(--mute)] inline-flex items-center gap-1.5"><Upload className="w-3.5 h-3.5" /> Import a shot list or markers (Premiere Pro, Frame.io, CSV)</summary>
          <form data-keep={"asset-markers"} action={importMarkersAction} className="card flex flex-col gap-2 mt-2">
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 min-w-0 max-w-full">
                <span className={label}>Source</span>
                <select name="source" className={field}>
                  <option value="premiere_marker">Premiere Pro markers</option>
                  <option value="frameio">Frame.io comments</option>
                  <option value="csv">Generic CSV</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 min-w-0 max-w-full">
                <span className={label}>Channel scope (optional)</span>
                <select name="channelId" className={field}>
                  <option value="">All channels</option>
                  {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 min-w-0 max-w-full">
              <span className={label}>Paste markers (one per line, optional comma-separated `timecode, name, note`)</span>
              <textarea name="raw" required rows={6} placeholder={"00:01:23, Establishing wide, Cold open\n00:04:05, B-roll laptop close-up"} className={`${field} font-mono`} />
            </label>
            <div className="flex justify-end"><SubmitButton className="btn sm">Import as assets</SubmitButton></div>
          </form>
        </details>
      )}

      <ul className="m-0 p-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3" data-asset-list>
        {assets.length === 0 && (
          <li className="text-sm text-[var(--mute)] col-span-full text-center py-10 list-none">
            {total === 0 ? "No assets yet." : view.favs ? "No favourite here." : "Nothing matches."}
          </li>
        )}
        {assets.map((a) => (
          <li key={a.id} className="card flex items-center gap-3 list-none">
            <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--cyan-soft)", color: "var(--cyan-on)" }}>
              <Film className="w-5 h-5" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-semibold text-sm truncate">{a.name}</div>
              <div className="text-2xs text-[var(--mute)]">{a.kind}{a.channel ? ` · ${a.channel.name}` : ""}</div>
            </div>
            {a.url && <a href={a.url} target="_blank" rel="noopener" className="btn sm" title="Open the link"><Link2 className="w-3.5 h-3.5" /></a>}
            {editor ? (
              <form action={toggleAssetFavoriteAction}>
                <input type="hidden" name="id" value={a.id} />
                <button type="submit" title={a.favorite ? "Remove from favourites" : "Add to favourites"}>
                  <Star className="w-4 h-4" style={{ color: a.favorite ? "var(--amber-on)" : "var(--mute)" }} fill={a.favorite ? "currentColor" : "none"} />
                </button>
              </form>
            ) : a.favorite ? (
              <Star className="w-4 h-4" style={{ color: "var(--amber-on)" }} fill="currentColor" aria-label="A favourite" />
            ) : null}
            {editor && <DeleteButton kind="asset" id={a.id} name={a.name} returnTo={assetsHref(view)} iconOnly />}
          </li>
        ))}
      </ul>
    </div>
  );
}
