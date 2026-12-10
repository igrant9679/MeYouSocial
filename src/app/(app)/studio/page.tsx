import Link from "next/link";
import { Clapperboard, Plus } from "lucide-react";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { getActiveChannel } from "@/lib/channel";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { studioState } from "@/lib/studio";
import { StateChip } from "@/components/StageShell";
import { SoftGetForm } from "@/components/SoftGetForm";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";
import {
  chips, emptyLine, everyScriptHref, keepRow, readStudioQuery, rowLine, rowNext, rowState, scriptHref, shownLine, studioHref, videoSentence,
} from "@/lib/video-view";

// Video (2026-11-19, the owner's "Name by format"; ONE list since 2026-12-09, the "Video" mock-up and the owner's
// "Build Video"): the scripts in draft as one list with one next step a row, chips for whether they have words yet,
// and the renders running under it. ONE primary button, New script (the page the Scripts tab's button opens). The view
// is the address (`only`, `ch`); it owns no data. The rail shows Video only while the studio is shown; opened while it
// is off, this page says how to turn it on.

const SHOWN = 30;

export default async function VideoStage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { workspace, membership } = await requireMembership();
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");
  const { active } = await getActiveChannel();
  const admin = canAdmin(membership.role);
  const editor = canEdit(membership.role);
  const studio = await studioState(workspace.id);
  if (!studio.show) {
    return (
      <div>
        <Head sentence="The video studio isn't shown for this workspace." />
        <p className="text-sm mb-4 flex items-center gap-1.5">
          <Clapperboard className="w-4 h-4" />
          {studio.channels === 0
            ? <>Scripts, thumbnails, video renders and the production board appear here once a YouTube channel exists{admin ? <> — <Link href="/channels" className="underline">add one under Channels</Link></> : " (an admin adds one under Channels)"}.</>
            : <>The video studio is switched off for this workspace{admin ? <> — <Link href="/setup" className="underline">turn it on under Settings</Link></> : ""}. Nothing was deleted.</>}
        </p>
      </div>
    );
  }

  const channels = await db.channel.findMany({ where: { workspaceId: workspace.id }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  const q = readStudioQuery(sp, channels.map((c) => c.id));
  const inDraft = { channel: { workspaceId: workspace.id }, status: "draft", ...(q.ch ? { channelId: q.ch } : {}) };
  const chipWhere = q.only === "empty" ? { wordCount: 0 } : q.only === "written" ? { wordCount: { gt: 0 } } : {};
  const [empty, written, scripts, renders] = await Promise.all([
    db.script.count({ where: { ...inDraft, wordCount: 0 } }),
    db.script.count({ where: { ...inDraft, wordCount: { gt: 0 } } }),
    db.script.findMany({
      where: { ...inDraft, ...chipWhere },
      orderBy: { updatedAt: "desc" },
      take: SHOWN,
      select: { id: true, title: true, workflow: true, wordCount: true, durationSeconds: true, updatedAt: true, outline: true, channel: { select: { name: true } } },
    }),
    db.videoRender.findMany({
      where: { workspaceId: workspace.id, status: { in: ["queued", "rendering"] } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, status: true, createdAt: true },
    }),
  ]);
  const running = scripts.length
    ? new Set((await db.agentRun.findMany({ where: { scriptId: { in: scripts.map((s) => s.id) }, status: { in: ["queued", "running"] } }, select: { scriptId: true } })).map((r) => r.scriptId))
    : new Set<string>();
  const rows = scripts
    .map((s) => ({
      id: s.id, title: s.title, workflow: s.workflow, wordCount: s.wordCount, durationSeconds: s.durationSeconds, updatedAt: s.updatedAt,
      channelName: s.channel.name,
      hasOutline: !!readJson<{ markdown?: string }>(s.outline ?? null, {}).markdown?.trim(),
      agentRunning: running.has(s.id),
    }))
    // The query already filtered; this keeps the page and the chips' rule one rule.
    .filter((s) => keepRow(q.only, s.wordCount));
  const total = q.only === "empty" ? empty : q.only === "written" ? written : empty + written;
  const many = channels.length > 1;
  const more = shownLine(rows.length, total);

  return (
    <div className="flex flex-col gap-4">
      <Head sentence={videoSentence(empty + written, renders.length)}>
        {many && (
          // SoftGetForm is a hidden form; its fields join it by `form=` and it goes as the channel changes.
          <>
            <SoftGetForm id="video-filters" action="/studio" sync={{ ch: q.ch ?? "" }} />
            {q.only !== "all" && <input type="hidden" form="video-filters" name="only" value={q.only} />}
            <label className="flex items-center gap-2 text-xs font-semibold">
              Channel
              <select form="video-filters" name="ch" defaultValue={q.ch ?? ""} className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal min-w-44" data-video-channel>
                <option value="">All channels</option>
                {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          </>
        )}
        {editor && (
          <Link href="/scripts/new" className="btn primary" data-new-script>
            <Plus className="w-4 h-4" aria-hidden /> New script
          </Link>
        )}
      </Head>

      <section aria-label="Scripts in draft" className="card flex flex-col" data-scripts-in-draft>
        <div className="flex flex-wrap items-center gap-2 pb-2">
          <h2 className="font-mono font-bold text-base m-0 mr-1.5">Scripts in draft</h2>
          <nav className="flex flex-wrap items-center gap-1" aria-label="By words" data-video-chips>
            {chips({ empty, written }, q.only).map((c) => (
              <Link
                key={c.key}
                href={studioHref({ only: c.key, ch: q.ch })}
                scroll={false}
                aria-current={c.on ? "true" : undefined}
                className="text-xs font-semibold px-2.5 py-1 rounded-full border"
                style={c.on ? { background: "var(--ink)", color: "var(--bg)", borderColor: "var(--ink)" } : { borderColor: "var(--line-2)", color: "var(--slate)" }}
                data-video-chip={c.key}
              >
                {c.label} <span className="font-mono">{c.n}</span>
              </Link>
            ))}
          </nav>
          <span className="flex-1" />
          <Link href={everyScriptHref(q.ch, active?.id ?? null)} className="text-xs font-semibold underline" data-every-script>Every script of the channel</Link>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-[var(--mute)] m-0 py-3 border-t border-[var(--line)]" data-video-empty>{emptyLine(q.only, empty + written)}</p>
        ) : (
          <ul className="m-0 p-0 list-none">
            {rows.map((s) => {
              const state = rowState(s);
              const href = scriptHref(s);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 py-2.5 border-t border-[var(--line)]" data-script-row>
                  <span className="min-w-24 flex justify-center"><StateChip label={state.label} hue={state.hue} /></span>
                  <span className="flex-[1_1_26rem] min-w-0 flex flex-col gap-0.5">
                    <Link href={href} className="text-sm font-semibold hover:underline line-clamp-1">{s.title}</Link>
                    <span className="text-2xs text-[var(--mute)]" data-script-line>{rowLine(s, tz, many)}</span>
                  </span>
                  <Link href={href} className="btn sm">{rowNext(s, editor)}</Link>
                </li>
              );
            })}
          </ul>
        )}
        {more && <p className="text-2xs text-[var(--mute)] m-0 pt-2 border-t border-[var(--line)]" data-video-more>{more}</p>}
      </section>

      <section aria-label="Renders running" className="card flex flex-col gap-2" data-renders-running>
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <h2 className="font-mono font-bold text-base m-0">Renders running</h2>
          <span className="flex-[1_1_22rem] text-sm text-[var(--mute)]">
            {renders.length ? `${renders.length} running. Each shows its scenes as they finish.` : "Nothing is rendering. A render that runs shows here with each scene as it finishes."}
          </span>
          <Link href="/videos" className="btn sm">Open Renders</Link>
        </div>
        {renders.length > 0 && (
          <ul className="m-0 p-0 list-none">
            {renders.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-2 border-t border-[var(--line)]">
                <StateChip label={r.status} hue={r.status === "rendering" ? "amber" : "violet"} />
                <span className="flex-1 min-w-48 text-sm">Render started {formatZonedMoment(r.createdAt, tz)}</span>
                <Link href={`/videos/${r.id}`} className="btn sm">Open</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** The head line: the icon tile, the stage's name and one sentence, the page's controls, its ONE primary button. */
function Head({ sentence, children }: { sentence: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3" data-page-head>
      <span className="w-9 h-9 rounded-xl grid place-items-center flex-shrink-0" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>
        <Clapperboard className="w-5 h-5" strokeWidth={2.25} aria-hidden />
      </span>
      <div className="flex-[1_1_20rem] min-w-0 flex items-baseline gap-x-3 flex-wrap">
        <h1 className="font-mono font-bold text-xl leading-tight m-0">Video</h1>
        <p className="text-xs text-[var(--mute)] m-0" data-video-sentence>{sentence}</p>
      </div>
      {children && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{children}</div>}
    </div>
  );
}
