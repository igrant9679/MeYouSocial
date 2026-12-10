import Link from "next/link";
import { Clapperboard, Plus, Search } from "lucide-react";
import { requireChannel } from "@/lib/channel";
import { canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { DeleteButton } from "@/components/DeleteButton";
import { SoftGetForm } from "@/components/SoftGetForm";
import { StateChip } from "@/components/StageShell";
import { getPostingTimeZone } from "@/lib/social/slots";
import { rowLine, rowNext, scriptHref } from "@/lib/video-view";
import {
  readScriptsQuery, scriptsHref, scriptsEmpty, scriptsFoot, scriptsSentence, shownStatus, statusChips, statusHue, statusName,
} from "@/lib/video-tabs-view";

// The Scripts tab (2026-12-10, the "Video's tabs" mock-ups): every script of a channel — not only the drafts the
// overview lists — found by its title, narrowed by its status, in the order asked. The view is the address (`q`, `only`,
// `order`); several channels get a Channel picker, which goes through /scripts?ch=. A row is its title, one line, ONE
// button (Open, or Write it) and Delete. ONE primary button, New script. It owns no data.

const SHOWN = 50;

export default async function ChannelScriptsPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { channel, workspace, membership } = await requireChannel(id);
  const editor = canEdit(membership.role);
  const q = readScriptsQuery(sp);
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");

  const grouped = await db.script.groupBy({ by: ["status"], where: { channelId: id }, _count: { _all: true } });
  const counts: Record<string, number> = Object.fromEntries(grouped.map((g) => [g.status, g._count._all]));
  const total = Object.values(counts).reduce((n, c) => n + c, 0);
  const status = shownStatus(counts, q.only);
  const where = {
    channelId: id,
    ...(status ? { status } : {}),
    ...(q.q ? { title: { contains: q.q, mode: "insensitive" as const } } : {}),
  };
  const [scripts, matching] = await Promise.all([
    db.script.findMany({
      where,
      orderBy: q.order === "title" ? { title: "asc" } : { updatedAt: "desc" },
      take: SHOWN,
      select: { id: true, title: true, status: true, workflow: true, wordCount: true, durationSeconds: true, updatedAt: true, outline: true },
    }),
    db.script.count({ where }),
  ]);
  const running = scripts.length
    ? new Set((await db.agentRun.findMany({ where: { scriptId: { in: scripts.map((s) => s.id) }, status: { in: ["queued", "running"] } }, select: { scriptId: true } })).map((r) => r.scriptId))
    : new Set<string>();
  const rows = scripts.map((s) => ({
    ...s,
    channelName: channel.name,
    hasOutline: !!readJson<{ markdown?: string }>(s.outline ?? null, {}).markdown?.trim(),
    agentRunning: running.has(s.id),
  }));
  // A delete comes back to the list (its path: revalidatePath takes a path, not a query).
  const back = `/channels/${id}/scripts`;
  const foot = scriptsFoot(rows.length, matching, !!q.q);
  const form = "scripts-filters";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" data-page-head>
        <span className="w-9 h-9 rounded-xl grid place-items-center flex-shrink-0" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}>
          <Clapperboard className="w-5 h-5" strokeWidth={2.25} aria-hidden />
        </span>
        <div className="flex-[1_1_20rem] min-w-0 flex items-baseline gap-x-3 flex-wrap">
          <h1 className="font-mono font-bold text-xl leading-tight m-0">Scripts</h1>
          <p className="text-sm text-[var(--mute)] m-0" data-scripts-sentence>{scriptsSentence(channel.name, counts)}</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {/* The channel is picked in the channel's own header above (its Channel picker), not here. */}
          {editor && (
            <Link href="/scripts/new" className="btn primary" data-new-script>
              <Plus className="w-4 h-4" aria-hidden /> New script
            </Link>
          )}
        </div>
      </div>

      <section aria-label="Every script of the channel" className="card flex flex-col" data-scripts-list>
        <SoftGetForm id={form} action={`/channels/${id}/scripts`} defaults={{ order: "edited" }} sync={{ q: q.q, order: q.order }} />
        {status && <input type="hidden" form={form} name="only" value={status} />}
        <div className="flex flex-wrap items-center gap-2 pb-2">
          <label className="flex items-center gap-2 flex-[1_1_16rem] max-w-sm border border-[var(--line-2)] rounded-lg px-2.5 py-1.5 bg-[var(--bg)]">
            <Search className="w-4 h-4 text-[var(--mute)] shrink-0" aria-hidden />
            <input type="search" name="q" form={form} defaultValue={q.q} placeholder="Find a script by its title" aria-label="Find a script" className="flex-1 min-w-0 text-sm border-0 outline-none bg-transparent" data-scripts-search />
          </label>
          <nav className="flex flex-wrap items-center gap-1" aria-label="By status" data-scripts-chips>
            {statusChips(counts, status ?? "all").map((c) => (
              <Link
                key={c.key}
                href={scriptsHref(id, { ...q, only: c.key })}
                scroll={false}
                aria-current={c.on ? "true" : undefined}
                className="text-sm font-semibold px-3 py-1 rounded-full border"
                style={c.on ? { background: "var(--ink)", color: "var(--bg)", borderColor: "var(--ink)" } : { borderColor: "var(--line-2)", color: "var(--slate)" }}
                data-scripts-chip={c.key}
              >
                {c.label} <span className="font-mono">{c.n}</span>
              </Link>
            ))}
          </nav>
          <span className="flex-1" />
          <label className="flex items-center gap-2 text-sm font-semibold">
            Order
            <select form={form} name="order" defaultValue={q.order} className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal" data-scripts-order>
              <option value="edited">Last edited</option>
              <option value="title">Title</option>
            </select>
          </label>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-[var(--mute)] m-0 py-3 border-t border-[var(--line)]" data-scripts-empty>{scriptsEmpty(q.q, status, total)}</p>
        ) : (
          <ul className="m-0 p-0 list-none">
            {rows.map((s) => {
              const href = scriptHref(s);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3.5 gap-y-2 py-2.5 border-t border-[var(--line)]" data-script-row>
                  <span className="min-w-24 flex justify-center">
                    {s.agentRunning ? <StateChip label="Agent writing" hue="blue" /> : <StateChip label={statusName(s.status)} hue={statusHue(s.status)} />}
                  </span>
                  <span className="flex-[1_1_26rem] min-w-0 flex flex-col gap-0.5">
                    <Link href={href} className="text-sm font-semibold hover:underline line-clamp-1">{s.title}</Link>
                    <span className="text-xs text-[var(--mute)]" data-script-line>{rowLine(s, tz, false)}</span>
                  </span>
                  <Link href={href} className="btn sm">{rowNext(s, editor)}</Link>
                  {/* Deleting a script is an editor's (lib/deletable.ts); a viewer's press was refused, so it isn't offered. */}
                  {editor && <DeleteButton kind="script" id={s.id} name={s.title} confirmName returnTo={back} iconOnly />}
                </li>
              );
            })}
          </ul>
        )}
        {foot && <p className="text-xs text-[var(--mute)] m-0 pt-2 border-t border-[var(--line)]" data-scripts-foot>{foot}</p>}
      </section>
    </div>
  );
}
