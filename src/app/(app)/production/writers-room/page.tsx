import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { Clock, PenLine, ArrowRight } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { setProjectStatusAction } from "@/app/actions/production";
import { requestNow } from "@/lib/request-time";
import { formatDay } from "@/lib/zoned-dates";
import { MINE_CHIPS, dueSoon, queueHref, queueOpen, readQueueState } from "@/lib/production-tabs-view";

// Writer's Room. Projects in Research/Writing, due-soon, per-assignee filter.
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): a head line, chips Everyone's · Mine with counts,
// the projects as a list (soonest target first) and the one pressed opened beside it (`open`, the first while none is
// — `queueOpen`) with Edit script and its ONE filled button, Move to recording (editors: the action needs one). Moving
// it takes it out of this list, so the next one opens.

const PATH = "/production/writers-room";

export default async function WritersRoomPage({ searchParams }: { searchParams: Promise<{ mine?: string; open?: string }> }) {
  const { workspace, user, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const view = readQueueState(await searchParams);

  const all = await db.contentProject.findMany({
    where: { channel: { workspaceId: workspace.id }, status: "research_writing" },
    include: {
      channel: { select: { name: true, accentColor: true } },
      script: { select: { id: true, wordCount: true } },
      assignees: { include: { user: { select: { email: true, name: true } } } },
    },
    orderBy: { publishDate: { sort: "asc", nulls: "last" } },
  });
  const mineList = all.filter((p) => p.assignees.some((a) => a.userId === user.id));
  const projects = view.mine ? mineList : all;
  const opened = queueOpen(projects, view.open);
  const now = requestNow();
  const soonCount = projects.filter((p) => dueSoon(p.publishDate, now)).length;

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Writer&apos;s Room</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {all.length === 0
              ? "The projects being researched and written land here."
              : `${all.length} project${all.length === 1 ? "" : "s"} being researched and written, soonest target first${soonCount > 0 ? ` — ${soonCount} due within five days` : ""}.`}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3" data-wr-chips>
        {MINE_CHIPS.map(([k, label]) => {
          const on = (k === "mine") === view.mine;
          return (
            <Link key={k} href={queueHref(PATH, { mine: k === "mine" })} scroll={false} aria-current={on ? "true" : undefined}
              className="btn sm !rounded-full" style={on ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
              {label} <span className="tabular-nums text-2xs font-bold">{k === "mine" ? mineList.length : all.length}</span>
            </Link>
          );
        })}
      </div>

      {projects.length === 0 ? (
        <div className="card text-center py-12">
          <p className="text-sm text-[var(--mute)] m-0">
            {view.mine && all.length > 0 ? "Nothing in writing is assigned to you." : "No projects in writing right now."}
          </p>
          {all.length === 0 && <Link href="/production" className="text-xs underline" style={{ color: "var(--accent-on)" }}>Open the Board</Link>}
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <div className="card !py-1.5 flex-[1_1_26rem] min-w-0" data-wr-list>
            {projects.map((p) => {
              const on = opened?.id === p.id;
              return (
                <Link key={p.id} href={queueHref(PATH, { mine: view.mine, open: p.id })} scroll={false} aria-current={on ? "true" : undefined}
                  className="flex items-center gap-2 py-2 px-2 -mx-2 rounded-lg border-b border-[var(--line)] last:border-0 hover:bg-[var(--zebra)]"
                  style={on ? { background: "var(--accent-soft)" } : undefined} data-wr-row={p.id}>
                  <span className="w-7 h-7 rounded-lg text-white grid place-items-center text-micro font-mono font-bold shrink-0" style={{ background: p.channel.accentColor ?? "var(--accent-strong)" }}>
                    {p.channel.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate">{p.title}</span>
                    <span className="block text-2xs text-[var(--mute)] truncate">{p.channel.name}{p.script ? ` · ${p.script.wordCount}w` : ""}</span>
                  </span>
                  {dueSoon(p.publishDate, now) && (
                    <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded shrink-0" style={{ background: "var(--brand-soft)", color: "var(--brand-on)" }}>
                      <Clock className="inline w-3 h-3 mr-0.5" />Due soon
                    </span>
                  )}
                  {p.publishDate && <span className="font-mono text-micro text-[var(--mute)] shrink-0 hidden sm:inline">{formatDay(new Date(p.publishDate))}</span>}
                </Link>
              );
            })}
          </div>

          {opened && (
            <div className="card flex-[1_1_22rem] min-w-0 md:sticky md:under-strip flex flex-col gap-2" data-wr-open={opened.id}>
              <div className="flex items-start gap-2">
                <h2 className="text-sm font-semibold flex-1 m-0">{opened.title}</h2>
                <Link href={`/production/projects/${opened.id}`} className="text-2xs underline shrink-0" style={{ color: "var(--accent-on)" }}>Open the project</Link>
              </div>
              <p className="text-2xs text-[var(--mute)] m-0">
                {opened.channel.name}
                {opened.publishDate ? ` · target ${formatDay(new Date(opened.publishDate))}` : " · no target date"}
                {opened.script ? ` · ${opened.script.wordCount} words so far` : " · no script yet"}
              </p>
              {opened.assignees.length > 0 && (
                <p className="text-2xs text-[var(--mute)] m-0">
                  Assigned: {opened.assignees.map((a) => `${a.user.name ?? a.user.email}${a.role ? ` (${a.role})` : ""}`).join(", ")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-1">
                {opened.script && (
                  <Link href={`/scripts/${opened.script.id}`} className="btn sm flex items-center gap-1.5"><PenLine className="w-3.5 h-3.5" /> Edit script</Link>
                )}
                {editor && (
                  <form action={setProjectStatusAction} className="ml-auto">
                    <input type="hidden" name="id" value={opened.id} />
                    <input type="hidden" name="status" value="recording" />
                    <SubmitButton className="btn primary sm flex items-center gap-1.5">Move to recording <ArrowRight className="w-3.5 h-3.5" /></SubmitButton>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
