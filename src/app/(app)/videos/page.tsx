import Link from "next/link";
import { Clapperboard, Play, Tags } from "lucide-react";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { SubmitButton } from "@/components/SubmitButton";
import { cancelRenderAction, deleteRenderAction, processRenderNowAction, retryRenderAction, setRenderTopicAction } from "@/app/actions/videos";
import { AutoRefresh } from "@/components/AutoRefresh";
import { getVideoProviderSetting, PAID_VIDEO_PROVIDERS } from "@/lib/video";
import { renderStandaloneBrandedShortAction, deleteBrandedShortAction } from "@/app/actions/branded-video";
import { brandedShortReadiness } from "@/lib/branded-video";
import { HelpTip } from "@/components/HelpTip";
import { VIDEO_TIPS } from "@/lib/help-tips";
import { EmptyState } from "@/components/EmptyState";
import { Banner } from "@/components/SocialPostCard";
import { parseScenes } from "@/lib/captions";
import { boardProgress } from "@/lib/video-progress";
import { RowMenu, RowMenuDone } from "@/components/RowMenu";
import { readRendersQuery, renderChips, renderControls, renderLabel, rendersHref, rendersSentence } from "@/lib/video-tabs-view";
import { brandedShortForPost, renderVideoForPost } from "@/lib/video-to-post";
import { videoToPostAction } from "@/app/actions/video-to-post";
import { UseInPostButton } from "@/components/UseInPostButton";

const MENU_ITEM = "text-left px-3 py-2 text-sm hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full";

// Phase 4 — short-form video renders. Queue → render → play. Mock provider by
// default; Google video (Gemini Omni Flash) activates via USE_MOCK_VIDEO=false + a Google key.
// Since 2026-12-10 (the "Video's tabs" mock-ups): ONE list with status chips (`only`), a row's next step its one button
// and the rest under ⋯ (`renderControls`: the old row's buttons under the old conditions), a finished cut opened under
// its row (`watch`). The view is the address.

const STATUS_HUE: Record<string, string> = {
  queued: "amber",
  rendering: "blue",
  done: "green",
  failed: "rose",
};

export default async function VideosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const view = readRendersQuery(sp);
  const flash = typeof sp.flash === "string" ? sp.flash : undefined;
  const flashErr = typeof sp.flashErr === "string" ? sp.flashErr : undefined;
  const { workspace, membership } = await requireMembership();
  const admin = canAdmin(membership.role);
  const editor = canEdit(membership.role);
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const [renders, todayCount, providerSetting, topics] = await Promise.all([
    db.videoRender.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { topic: { select: { name: true } } },
    }),
    db.videoRender.count({
      where: { workspaceId: workspace.id, status: { in: ["rendering", "done"] }, updatedAt: { gte: dayStart } },
    }),
    getVideoProviderSetting(workspace.id),
    db.topic.findMany({
      where: { workspaceId: workspace.id, status: "active" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  const [brandedReadiness, brandedShorts] = await Promise.all([
    brandedShortReadiness(workspace.id),
    db.brandedShort.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "desc" }, take: 12 }),
  ]);
  // E-VID-06: money only at the operator's prices — a day with no priced render shows none.
  const todayRenders = renders.filter((r) => (r.status === "done" || r.status === "rendering") && r.updatedAt >= dayStart);
  const todayPriced = todayRenders.filter((r) => r.costEstimate != null);
  const todaySpend = todayPriced.reduce((a, r) => a + (r.costEstimate ?? 0), 0);
  const posts = new Map(
    (
      await db.blogPost.findMany({
        where: { id: { in: renders.map((r) => r.blogPostId).filter((x): x is string => !!x) } },
        select: { id: true, title: true },
      })
    ).map((p) => [p.id, p.title]),
  );
  // The Branded short fold's own facts, counted from the shorts its grid shows.
  const brandedFailed = brandedShorts.filter((s) => s.status === "failed").length;
  const brandedRendering = brandedShorts.filter((s) => s.status === "rendering").length;

  const counts: Record<string, number> = {};
  for (const r of renders) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const chipList = renderChips(counts, view.only);
  const onKey = chipList.find((c) => c.on)?.key ?? "all";
  const shown = onKey === "all" ? renders : renders.filter((r) => r.status === onKey);
  const videoOf = (r: (typeof renders)[number]) => r.assembledUrl ?? r.storedUrl ?? r.outputUrl ?? null;

  return (
    // Full width like the rest of the app (the shell main already pads 24px —
    // the old p-6 here double-padded on top of it).
    <main className="w-full flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" data-page-head>
        <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>
          <Clapperboard className="w-5 h-5" strokeWidth={2.25} aria-hidden />
        </span>
        <div className="flex-1 min-w-0 flex items-baseline gap-x-3 flex-wrap">
          <h1 className="font-mono font-bold text-xl leading-tight m-0">Renders</h1>
          <p className="text-sm text-[var(--mute)] m-0" data-renders-sentence>{rendersSentence(counts)}</p>
        </div>
      </div>

      {/* What an action just did: right under the header, above everything else. */}
      {renders.some((r) => r.status === "queued" || r.status === "rendering") && <AutoRefresh />}
      {flash && <Banner kind="ok" text={flash} />}
      {flashErr && <Banner kind="err" text={flashErr} />}

      {/* Today and the provider, one line: a fact to glance at before Render now (the bar turns rose at the cap). */}
      <div className="card !py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm" data-renders-today>
        <span className="font-semibold shrink-0 inline-flex items-center gap-1.5">
          Today <HelpTip text={VIDEO_TIPS.budget} side="bottom" wide />
        </span>
        <div className="w-40 h-2.5 rounded-full bg-[var(--panel)] overflow-hidden shrink-0" aria-hidden>
          <div
            className="h-full rounded-full anim-grow"
            style={{
              width: `${Math.min(100, (todayCount / env.VIDEO_DAILY_RENDER_CAP) * 100)}%`,
              background: todayCount >= env.VIDEO_DAILY_RENDER_CAP ? "var(--rose)" : "var(--amber)",
            }}
          />
        </div>
        <span className="font-mono text-sm font-bold tabular-nums shrink-0">
          {todayCount} of {env.VIDEO_DAILY_RENDER_CAP} renders{todayPriced.length ? ` · about $${todaySpend.toFixed(2)}` : ""}
        </span>
        <span className="flex-1" />
        <span className="text-[var(--mute)] inline-flex items-center gap-1">
          {providerSetting === "mock" ? "Mock (no cost)" : providerSetting === "google" ? "Google (Gemini Omni Flash)" : "Provider: auto"} · up to {env.VIDEO_MAX_SECONDS} s a scene
          <HelpTip text={VIDEO_TIPS.provider} side="bottom" wide />
        </span>
        <Link href="/admin/api-keys" className="underline font-semibold">Change in Settings → Keys</Link>
      </div>

      {renders.length === 0 ? (
        <EmptyState
          line="No videos have been rendered yet."
          note={editor ? "A render starts from a published article — open one and use Create video package in its Going out group." : "An editor packages a video from an approved or published article."}
          action={editor ? { label: "Open Articles", href: "/blog" } : null}
        />
      ) : (
        <section aria-label="Every render" className="card flex flex-col" data-renders-list>
          <div className="flex flex-wrap items-center gap-2 pb-2">
            <nav className="flex flex-wrap items-center gap-1" aria-label="By status" data-renders-chips>
              {chipList.map((c) => (
                <Link
                  key={c.key}
                  href={rendersHref({ only: c.key })}
                  scroll={false}
                  aria-current={c.on ? "true" : undefined}
                  className="text-sm font-semibold px-3 py-1 rounded-full border"
                  style={c.on ? { background: "var(--ink)", color: "var(--bg)", borderColor: "var(--ink)" } : { borderColor: "var(--line-2)", color: "var(--slate)" }}
                  data-renders-chip={c.key}
                >
                  {c.label} <span className="font-mono">{c.n}</span>
                </Link>
              ))}
            </nav>
            <span className="flex-1" />
            <span className="text-xs text-[var(--mute)]">
              A render starts from an article: its Going out group → Create video package, or <Link href="/setup/automation" className="underline">Automation</Link>.
            </span>
          </div>
          {shown.length === 0 && <p className="text-sm text-[var(--mute)] m-0 py-3 border-t border-[var(--line)]">No render in this group.</p>}
          <ul className="m-0 p-0 list-none">
            {shown.map((r) => {
              const hue = STATUS_HUE[r.status] ?? "cyan";
              const video = r.status === "done" ? videoOf(r) : null;
              const ctl = renderControls({ status: r.status, hasVideo: !!video, postable: editor && renderVideoForPost(r).ok }, { admin, editor }, topics.length > 0);
              const watching = view.watch === r.id && !!video;
              const progress = boardProgress(r.status, parseScenes(r.scenes)).line;
              const from = r.blogPostId ? posts.get(r.blogPostId) : undefined;
              const line = [r.provider, `${r.seconds} s`, r.aspect, r.costEstimate != null ? `about $${r.costEstimate.toFixed(2)}` : null].filter(Boolean).join(" · ");
              const hidden = (fields: Record<string, string>) => Object.entries(fields).map(([n, v]) => <input key={n} type="hidden" name={n} value={v} />);
              return (
                <li key={r.id} className="py-2.5 border-t border-[var(--line)] flex flex-col gap-2" data-render-row={r.status}>
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
                    <span className="min-w-24 flex justify-center">
                      <span className="font-mono text-micro font-bold uppercase tracking-wider px-1.5 py-0.5 rounded whitespace-nowrap" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{renderLabel(r.status)}</span>
                    </span>
                    <span className="flex-[1_1_26rem] min-w-0 flex flex-col gap-0.5">
                      <Link href={`/videos/${r.id}`} className="text-sm font-semibold hover:underline line-clamp-1">{r.title}</Link>
                      <span className="text-xs text-[var(--mute)]">
                        {line}
                        {from && <> · from <Link href={`/blog/${r.blogPostId}`} className="underline">{from}</Link></>}
                        {topics.length === 0 && r.topic && <span className="inline-flex items-center gap-1 ml-1" style={{ color: "var(--indigo-on)" }}><Tags className="w-3 h-3" aria-hidden /> {r.topic.name}</span>}
                      </span>
                      {progress && <span className="text-xs font-semibold" style={{ color: `var(--${hue}-on)` }} data-render-progress>{progress}</span>}
                      {r.status === "failed" && r.error && <span className="text-xs" style={{ color: "var(--rose-on)" }}>{r.error}</span>}
                      {r.status === "done" && PAID_VIDEO_PROVIDERS.has(r.provider) && !r.storedUrl && !r.assembledUrl && (
                        <span className="text-xs text-[var(--mute)]">Google&apos;s video links expire after ~2 days and need the Google key for retrieval — download promptly.</span>
                      )}
                    </span>
                    {ctl.button === "retry" ? (
                      <form action={retryRenderAction}>{hidden({ id: r.id })}<SubmitButton className="btn sm" pendingText="Queuing…" data-render-button="retry">Retry</SubmitButton></form>
                    ) : ctl.button === "renderNow" ? (
                      <form action={processRenderNowAction}>{hidden({ id: r.id, back: "list" })}<SubmitButton className="btn sm flex items-center gap-1.5" pendingText="Starting…" title="Shows what it costs first, then renders in the background" data-render-button="renderNow"><Play className="w-3.5 h-3.5" aria-hidden /> Render now</SubmitButton></form>
                    ) : ctl.button === "watch" ? (
                      <Link href={rendersHref({ only: onKey, watch: watching ? null : r.id })} scroll={false} className="btn sm" aria-expanded={watching} data-render-button="watch">{watching ? "Hide the cut" : "Watch"}</Link>
                    ) : (
                      <Link href={`/videos/${r.id}`} className="btn sm" data-render-button="storyboard">Storyboard</Link>
                    )}
                    {ctl.menu.length > 0 && (
                      <RowMenu label={`More for ${r.title}`}>
                        {ctl.menu.map((k) => {
                          switch (k) {
                            case "storyboard": return <Link key={k} role="menuitem" href={`/videos/${r.id}`} className={MENU_ITEM} data-menu-entry={k}>Open the storyboard</Link>;
                            case "retry": return <form key={k} action={retryRenderAction}><RowMenuDone />{hidden({ id: r.id })}<SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Queuing…" data-menu-entry={k}>Retry</SubmitButton></form>;
                            case "renderNow": return <form key={k} action={processRenderNowAction}><RowMenuDone />{hidden({ id: r.id, back: "list" })}<SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Starting…" data-menu-entry={k}>Render now<span className="text-xs text-[var(--mute)] font-normal">Shows what it costs first</span></SubmitButton></form>;
                            case "cancel": return <form key={k} action={cancelRenderAction}><RowMenuDone />{hidden({ id: r.id })}<SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Cancelling…" data-menu-entry={k}>Cancel the render</SubmitButton></form>;
                            case "post": return <form key={k} action={videoToPostAction}><RowMenuDone />{hidden({ kind: "render", id: r.id, from: "list" })}<SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Opening Compose…" data-menu-entry={k}>Use in a post<span className="text-xs text-[var(--mute)]">Keep it in Media and open Compose with it attached</span></SubmitButton></form>;
                            case "topic": return (
                              <form key={k} action={setRenderTopicAction} className="px-3 py-2 flex flex-col gap-1" data-menu-entry={k}>
                                <RowMenuDone />
                                {hidden({ id: r.id })}
                                <span className="text-xs font-semibold text-[var(--mute)]">Topic</span>
                                <span className="flex items-center gap-1.5">
                                  <select key={`topicId:${r.topicId ?? ""}`} name="topicId" defaultValue={r.topicId ?? ""} aria-label="Topic" className="text-sm border border-[var(--line-2)] rounded-md px-1.5 py-1 flex-1 min-w-0">
                                    <option value="">No topic</option>
                                    {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                  </select>
                                  <SubmitButton role="menuitem" className="btn sm" pendingText="…">Set</SubmitButton>
                                </span>
                              </form>
                            );
                            case "delete": return <form key={k} action={deleteRenderAction}><RowMenuDone />{hidden({ id: r.id })}<SubmitButton role="menuitem" className={MENU_ITEM + " !text-[var(--rose-on)]"} pendingText="Deleting…" data-menu-entry={k}>Delete</SubmitButton></form>;
                            default: return null;
                          }
                        })}
                      </RowMenu>
                    )}
                  </div>
                  {watching && video && (
                    <div className="sm:ml-28 flex flex-wrap items-end gap-3" data-render-watch>
                      {/* The assembled cut is the real deliverable; then our stored copy; `outputUrl` (scene 1 on a
                          multi-scene board, and Google's link expires in ~2 days) only when we hold nothing (VID-10). */}
                      <video src={video} controls preload="metadata" className="rounded-lg max-h-72 border border-[var(--line)]" />
                      {r.assembledUrl && <span className="text-xs text-[var(--mute)]">The full cut: every scene joined.</span>}
                    </div>
                  )}
                  {/* The prompt, as before; folded, it is long and repeats the storyboard. */}
                  {r.prompt && (
                    <details className="sm:ml-28 text-xs text-[var(--slate)]">
                      <summary className="cursor-pointer text-[var(--mute)]">The prompt</summary>
                      <p className="m-0 mt-1">{r.prompt}</p>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Branded shorts — a title card from the workspace BrandKit; no blog post
          needed. Renders free locally when Chrome is present, else HeyGen cloud.
          Folded to one line above the list: the form makes another, and its shorts
          are in the grid inside (not in the render list below). A failed short is
          told nowhere else, so the fold opens by itself while one is there. */}
      <details className="card" open={brandedFailed > 0} data-branded-short>
        <summary className="cursor-pointer text-sm font-semibold">
          Branded short <HelpTip text={VIDEO_TIPS.brandedShort} side="bottom" wide />{" "}
          <span className="font-normal text-[var(--mute)]">
            · {brandedShorts.length > 0 ? `${brandedShorts.length} inside` : "none yet"}
            {brandedRendering > 0 ? ` · ${brandedRendering} rendering` : ""}
            {brandedFailed > 0 ? <b style={{ color: "var(--rose-on)" }}> · {brandedFailed} failed</b> : null}
            {" · "}
            {brandedReadiness.mode === "local"
              ? "Renders free on this server."
              : brandedReadiness.mode === "cloud"
                ? "Renders on HeyGen's cloud (pay-per-credit)."
                : "Not set up yet."}
          </span>
        </summary>
        <p className="text-2xs text-[var(--mute)] mt-2 mb-2">
          A 6-second vertical title card in this workspace&apos;s brand colours — straight from a headline, no blog post required.
        </p>
        {editor && brandedReadiness.ready ? (
          <form action={renderStandaloneBrandedShortAction} className="flex flex-wrap items-end gap-2">
            <label className="flex-1 min-w-52 text-2xs text-[var(--mute)]">
              Headline
              <input name="title" required maxLength={160} placeholder="Turn every post into a branded short" className="w-full text-sm mt-0.5" />
            </label>
            <label className="w-40 text-2xs text-[var(--mute)]">
              Eyebrow
              <input name="eyebrow" maxLength={40} placeholder="NEW POST" className="w-full text-sm mt-0.5" />
            </label>
            <SubmitButton className="btn primary" pendingText="Rendering… (~1–2 min)">Render short</SubmitButton>
          </form>
        ) : !brandedReadiness.ready ? (
          <p className="text-xs px-2.5 py-1.5 rounded-lg inline-block" style={{ background: "var(--amber-soft)", color: "var(--amber-on)" }}>
            Add a HeyGen key under <Link href="/admin/api-keys" className="underline">Settings → Keys</Link>, or run the app where Chrome is installed for free local rendering.
          </p>
        ) : null}

        {brandedShorts.length > 0 && (
          <div className="grid grid-cols-2 @2xl:grid-cols-4 @5xl:grid-cols-6 gap-3 mt-3">
            {brandedShorts.map((s) => (
              <div key={s.id} className="rounded-xl border border-[var(--line)] overflow-hidden flex flex-col">
                {s.status === "done" && (s.storedUrl || s.videoUrl) ? (
                  <video src={s.storedUrl ?? s.videoUrl!} controls preload="none" className="w-full bg-black" />
                ) : (
                  <div className="aspect-[9/16] grid place-items-center text-micro text-center px-1" style={{ background: "var(--panel)", color: "var(--mute)" }}>
                    {s.status === "rendering" ? "Rendering…" : s.error ? "Failed" : s.status}
                  </div>
                )}
                <div className="p-1.5 flex items-center gap-1">
                  <span className="font-mono text-micro px-1 py-0.5 rounded-full shrink-0" style={{ background: `var(--${s.status === "done" ? "green" : s.status === "failed" ? "rose" : "amber"}-soft)`, color: `var(--${s.status === "done" ? "green" : s.status === "failed" ? "rose" : "amber"}-on)` }}>
                    {s.status}
                  </span>
                  <span className="text-micro text-[var(--mute)] flex-1 truncate" title={s.error ?? s.title}>{s.title}</span>
                  {editor && (
                    <form action={deleteBrandedShortAction}>
                      <input type="hidden" name="id" value={s.id} />
                      <button className="text-micro text-[var(--mute)] hover:text-[var(--rose-on)]" title="Delete">✕</button>
                    </form>
                  )}
                </div>
                {editor && brandedShortForPost(s).ok && (
                  <div className="px-1.5 pb-1.5">
                    <UseInPostButton kind="branded" id={s.id} from="list" className="text-micro underline inline-flex items-center gap-1" />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </details>
    </main>
  );
}
