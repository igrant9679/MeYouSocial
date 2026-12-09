import Link from "next/link";
import { Clapperboard, Play, Trash2, Tags } from "lucide-react";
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

// Phase 4 — short-form video renders. Queue → render → play. Mock provider by
// default; Google video (Gemini Omni Flash) activates via USE_MOCK_VIDEO=false + a Google key.

const STATUS_HUE: Record<string, string> = {
  queued: "amber",
  rendering: "blue",
  done: "green",
  failed: "rose",
};

export default async function VideosPage({ searchParams }: { searchParams: Promise<{ flash?: string; flashErr?: string }> }) {
  const sp = await searchParams;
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

  return (
    // Full width like the rest of the app (the shell main already pads 24px —
    // the old p-6 here double-padded on top of it).
    <main className="w-full">
      {/* Compact header: the blurb rides the h1's line and wraps under it on a narrow screen. */}
      <div className="flex items-center gap-3 mb-3">
        <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>
          <Clapperboard className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div className="flex-1 min-w-0 flex items-baseline gap-x-3 flex-wrap">
          <h1 className="font-mono font-bold text-xl leading-tight">Videos</h1>
          <p className="text-xs text-[var(--mute)]">
            Storyboards → scene renders → captions → voiceover. Provider:{" "}
            <b>{providerSetting === "mock" ? "mock (no cost)" : providerSetting === "google" ? "Google (Gemini Omni Flash)" : "auto"}</b>
            <HelpTip text={VIDEO_TIPS.provider} side="bottom" wide className="mx-1" />
            {" "}(<Link href="/admin/api-keys" className="underline">change in Settings → Keys</Link>) ·
            ≤{env.VIDEO_MAX_SECONDS}s per scene.
          </p>
        </div>
      </div>

      {/* What an action just did: right under the header, above everything else. */}
      {renders.some((r) => r.status === "queued" || r.status === "rendering") && <AutoRefresh />}
      {sp.flash && <Banner kind="ok" text={sp.flash} />}
      {sp.flashErr && <Banner kind="err" text={sp.flashErr} />}

      {/* Budget bar — renders + estimated spend against today's cap. One slim strip:
          a fact to glance at before Render now (the bar turns rose at the cap), not a
          block above the list. Still a card, because the track is --panel and so is the page. */}
      <div className="card !py-2 !px-3 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-micro font-bold uppercase tracking-wider text-[var(--mute)] shrink-0 inline-flex items-center gap-1.5">
          Today <HelpTip text={VIDEO_TIPS.budget} side="bottom" wide />
        </span>
        <div className="w-40 h-2.5 rounded-full bg-[var(--panel)] overflow-hidden shrink-0">
          <div
            className="h-full rounded-full anim-grow"
            style={{
              width: `${Math.min(100, (todayCount / env.VIDEO_DAILY_RENDER_CAP) * 100)}%`,
              background: todayCount >= env.VIDEO_DAILY_RENDER_CAP ? "var(--rose)" : "var(--amber)",
            }}
          />
        </div>
        <span className="font-mono text-xs font-bold tabular-nums shrink-0">
          {todayCount}/{env.VIDEO_DAILY_RENDER_CAP} renders{todayPriced.length ? ` · about $${todaySpend.toFixed(2)}` : ""}
        </span>
        <p className="text-2xs text-[var(--mute)] flex-1 min-w-64">
          The cap counts every scene render. Package videos from a published article&apos;s Going out group, or let
          autopilot do it — <Link href="/setup/automation" className="underline">Automation</Link>.
        </p>
      </div>

      {/* Branded shorts — a title card from the workspace BrandKit; no blog post
          needed. Renders free locally when Chrome is present, else HeyGen cloud.
          Folded to one line above the list: the form makes another, and its shorts
          are in the grid inside (not in the render list below). A failed short is
          told nowhere else, so the fold opens by itself while one is there. */}
      <details className="card mb-4" open={brandedFailed > 0}>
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
              </div>
            ))}
          </div>
        )}
      </details>

      {renders.length === 0 ? (
        <EmptyState
          line="No videos have been rendered yet."
          note={editor ? "A render starts from a published article — open one and use Create video package in its Going out group." : "An editor packages a video from an approved or published article."}
          action={editor ? { label: "Open Articles", href: "/blog" } : null}
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {renders.map((r) => (
            <li key={r.id} className="card">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span
                  className="font-mono text-micro px-1.5 py-0.5 rounded-full"
                  style={{ background: `var(--${STATUS_HUE[r.status] ?? "cyan"}-soft)`, color: `var(--${STATUS_HUE[r.status] ?? "cyan"}-on)` }}
                >
                  {r.status}
                </span>
                <Link href={`/videos/${r.id}`} className="text-sm font-bold flex-1 min-w-0 truncate hover:underline">{r.title}</Link>
                <span className="font-mono text-micro text-[var(--mute)]">
                  {r.provider} · {r.seconds}s · {r.aspect}{r.costEstimate != null ? ` · about $${r.costEstimate.toFixed(2)}` : ""}
                </span>
                <Link href={`/videos/${r.id}`} className="btn sm">Storyboard</Link>
                {editor && r.status === "failed" && (
                  <form action={retryRenderAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn sm" pendingText="Queuing…">Retry</SubmitButton>
                  </form>
                )}
                {editor && (r.status === "queued" || r.status === "rendering") && (
                  <form action={cancelRenderAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <SubmitButton className="btn sm" pendingText="Cancelling…">Cancel</SubmitButton>
                  </form>
                )}
                {admin && r.status === "queued" && (
                  <form action={processRenderNowAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <input type="hidden" name="back" value="list" />
                    <SubmitButton className="btn" pendingText="Starting…" title="Shows what it costs first, then renders in the background"><Play className="w-3.5 h-3.5" /> Render now</SubmitButton>
                  </form>
                )}
                {admin && (
                  <form action={deleteRenderAction}>
                    <input type="hidden" name="id" value={r.id} />
                    <button className="btn" title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
                  </form>
                )}
              </div>
              {(() => {
                const line = boardProgress(r.status, parseScenes(r.scenes)).line;
                return line ? <p className="font-mono text-micro mb-1" style={{ color: `var(--${STATUS_HUE[r.status] ?? "cyan"}-on)` }} data-render-progress>{line}</p> : null;
              })()}
              {r.blogPostId && posts.get(r.blogPostId) && (
                <p className="text-xs text-[var(--mute)] mb-1">
                  from <Link href={`/blog/${r.blogPostId}`} className="underline">{posts.get(r.blogPostId)}</Link>
                </p>
              )}
              {topics.length > 0 && editor && (
                <form action={setRenderTopicAction} className="flex items-center gap-1.5 mb-2">
                  <input type="hidden" name="id" value={r.id} />
                  <Tags className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--indigo-on)" }} />
                  <select key={`topicId:${r.topicId ?? ""}`} name="topicId" defaultValue={r.topicId ?? ""} aria-label="Topic"
                    className="text-2xs border border-[var(--line-2)] rounded-md px-1.5 py-1 max-w-[220px]">
                    <option value="">no topic</option>
                    {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <SubmitButton className="btn sm" pendingText="…">Set</SubmitButton>
                </form>
              )}
              {topics.length === 0 && r.topic && (
                <p className="font-mono text-micro mb-2 inline-flex items-center gap-1" style={{ color: "var(--indigo-on)" }}>
                  <Tags className="w-3 h-3" /> {r.topic.name}
                </p>
              )}
              <p className="text-xs text-[var(--slate)] mb-2">{r.prompt}</p>
              {/* The assembled cut is the real deliverable; then our stored copy;
                  `outputUrl` (scene 1 on a multi-scene board, and Google's link
                  expires in ~2 days) only when we hold nothing (VID-10). */}
              {r.status === "done" && (r.assembledUrl || r.storedUrl || r.outputUrl) && (
                <video src={r.assembledUrl ?? r.storedUrl ?? r.outputUrl!} controls preload="metadata" className="rounded-lg max-h-72 border border-[var(--line)]" />
              )}
              {r.status === "done" && r.assembledUrl && (
                <p className="font-mono text-micro text-[var(--mute)] mt-1">full cut · all scenes assembled</p>
              )}
              {r.status === "done" && PAID_VIDEO_PROVIDERS.has(r.provider) && !r.storedUrl && !r.assembledUrl && (
                <p className="text-micro text-[var(--mute)] mt-1">
                  Google&apos;s video links expire after ~2 days and need the Google key for retrieval — download promptly.
                </p>
              )}
              {r.status === "failed" && r.error && (
                <p className="text-xs" style={{ color: "var(--rose-on)" }}>{r.error}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
