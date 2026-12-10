import Link from "next/link";
import { ArrowRight, KanbanSquare, Plus, Tags, ListChecks } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { setProjectStatusAction, createProjectAction, setProjectTopicAction } from "@/app/actions/production";
import { DeleteButton } from "@/components/DeleteButton";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { UPLOAD_STEPS, readChecklist, checklistDone } from "@/lib/upload-checklist";
import { RowMenu, RowMenuDone } from "@/components/RowMenu";
import { PRODUCTION_STAGES, addOpen, boardSentence, cardControls, nextStage } from "@/lib/video-tabs-view";

const MENU_ITEM = "text-left px-3 py-2 text-sm hover:bg-[var(--zebra)] focus:bg-[var(--zebra)] outline-none flex flex-col min-w-0 w-full";

// Configurable Production Board: all content by status, with click-to-advance.
// Drag-and-drop is omitted v1; the forward arrow is the supported way to advance a stage.
// Since 2026-12-10 (the "Video's tabs" mock-ups): a head with ONE New project (the quick-add folds behind it, `add=1`,
// open by itself on an empty board), and each card's one button is "Move to <next stage>"; the project page, the Topic
// and Delete sit under ⋯ (`cardControls`: the old card's controls under the old conditions).

const STATUSES = PRODUCTION_STAGES.map((st) => ({
  key: st.key,
  label: st.label,
  // Theme tokens, not hex, so dark mode follows (tracker #18).
  color: `var(--${st.hue}-on)`,
  soft: `var(--${st.hue}-soft)`,
}));

export default async function ProductionBoardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { workspace, membership } = await requireMembership();
  // Viewers see the board; moving, tagging and deleting are an editor's (E-VID-12).
  const editor = canEdit(membership.role);
  const [projects, channels, topics] = await Promise.all([
    db.contentProject.findMany({
      where: { channel: { workspaceId: workspace.id } },
      include: {
        channel: { select: { id: true, name: true, accentColor: true } },
        script: { select: { id: true, wordCount: true } },
        topic: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.channel.findMany({ where: { workspaceId: workspace.id }, orderBy: { createdAt: "asc" } }),
    db.topic.findMany({
      where: { workspaceId: workspace.id, status: "active" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const canAdd = editor && channels.length > 0;
  const adding = addOpen(sp, projects.length, canAdd);
  const hidden = (fields: Record<string, string>) => Object.entries(fields).map(([n, v]) => <input key={n} type="hidden" name={n} value={v} />);
  const field = "border border-[var(--line-2)] rounded-lg p-2 text-sm font-normal";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3" data-page-head>
        <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--teal-soft)", color: "var(--teal-on)" }}>
          <KanbanSquare className="w-5 h-5" strokeWidth={2.25} aria-hidden />
        </span>
        <div className="flex-1 min-w-0 flex items-baseline gap-x-3 flex-wrap">
          <h1 className="font-mono font-bold text-xl leading-tight m-0">Production</h1>
          <p className="text-sm text-[var(--mute)] m-0" data-board-sentence>{boardSentence(projects.map((p) => p.status))}</p>
        </div>
        {canAdd && (
          <Link href={adding && projects.length > 0 ? "/production" : "/production?add=1"} scroll={false} className="btn primary flex items-center gap-1.5" aria-expanded={adding} data-new-project>
            <Plus className="w-4 h-4" aria-hidden /> New project
          </Link>
        )}
      </div>

      {/* Quick-add, folded behind New project. */}
      {adding && (
        <form action={createProjectAction} className="card flex flex-wrap items-end gap-2.5" data-board-add>
          <label className="flex-[2_1_16rem] flex flex-col gap-1 text-sm font-semibold">
            Working title
            <input name="title" required placeholder="What the video is about" className={field} />
          </label>
          <label className="flex-[1_1_11rem] flex flex-col gap-1 text-sm font-semibold">
            Channel
            <select name="channelId" className={field}>
              {channels.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </label>
          {topics.length > 0 && (
            <label className="flex-[1_1_11rem] flex flex-col gap-1 text-sm font-semibold">
              Topic
              <select name="topicId" defaultValue="" className={field}>
                <option value="">None</option>
                {topics.map((t) => (<option key={t.id} value={t.id}>{t.name}</option>))}
              </select>
            </label>
          )}
          <SubmitButton className="btn" pendingText="Adding…">Add to Idea</SubmitButton>
          {projects.length > 0 && <Link href="/production" scroll={false} className="btn">Cancel</Link>}
        </form>
      )}

      {/* A blank board said nothing (tracker #8): say what a project is and how one gets here. */}
      {projects.length === 0 && (
        <EmptyState
          line="No projects on the board yet."
          note={editor
            ? (channels.length ? "A project is one video tracked from idea to published. Add one above, or open a script and use More → Track in production." : "A project belongs to a channel — add a channel first, then projects can be tracked here.")
            : "A project is one video tracked from idea to published. An editor adds them here, or from a script's More → Track in production."}
        />
      )}

      {/* Kanban */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 items-start" data-board>
        {STATUSES.map((s) => {
          const items = projects.filter((p) => p.status === s.key);
          return (
            <section key={s.key} aria-label={s.label} className="card !p-2.5 flex flex-col gap-2 xl:min-h-64" style={{ background: `color-mix(in srgb, ${s.soft} 33%, transparent)` }} data-board-column={s.key}>
              <div className="flex items-center gap-2 px-0.5">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ background: s.color }} />
                <h2 className="font-mono font-bold text-sm m-0" style={{ color: s.color }}>{s.label}</h2>
                <span className="font-mono text-xs px-1.5 rounded-full bg-[var(--zebra)] text-[var(--slate)]">{items.length}</span>
              </div>
              <ul className="m-0 p-0 list-none flex flex-col gap-2">
                {items.length === 0 && <li className="text-xs text-[var(--mute)] py-3 text-center">Nothing here</li>}
                {items.map((p) => {
                  const next = nextStage(p.status);
                  const ctl = cardControls(p, editor, topics.length > 0);
                  return (
                    <li key={p.id} className="bg-[var(--bg)] border border-[var(--line)] rounded-lg p-2.5 flex flex-col gap-1.5" data-board-card>
                      <div className="flex items-start gap-2">
                        <span className="w-6 h-6 rounded-md text-white grid place-items-center text-micro font-mono font-bold shrink-0" style={{ background: p.channel.accentColor ?? "var(--accent)" }}>{p.channel.name.slice(0, 2).toUpperCase()}</span>
                        {p.script ? (
                          <Link href={`/scripts/${p.script.id}`} className="flex-1 min-w-0 font-semibold text-sm leading-tight hover:text-[var(--accent-on)]">{p.title}</Link>
                        ) : (
                          <Link href={`/production/projects/${p.id}`} className="flex-1 min-w-0 font-semibold text-sm leading-tight hover:text-[var(--accent-on)]">{p.title}</Link>
                        )}
                        <RowMenu label={`More for ${p.title}`}>
                          {ctl.menu.map((k) => {
                            switch (k) {
                              case "project": return <Link key={k} role="menuitem" href={`/production/projects/${p.id}`} className={MENU_ITEM} data-menu-entry={k}>Open the project</Link>;
                              case "topic": return (
                                <form key={k} action={setProjectTopicAction} className="px-3 py-2 flex flex-col gap-1" data-menu-entry={k}>
                                  <RowMenuDone />
                                  {hidden({ id: p.id })}
                                  <span className="text-xs font-semibold text-[var(--mute)]">Topic</span>
                                  <span className="flex items-center gap-1.5">
                                    <select key={`topicId:${p.topicId ?? ""}`} name="topicId" defaultValue={p.topicId ?? ""} aria-label="Topic" className="text-sm border border-[var(--line-2)] rounded-md px-1.5 py-1 flex-1 min-w-0">
                                      <option value="">No topic</option>
                                      {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                                    </select>
                                    <SubmitButton role="menuitem" className="btn sm" pendingText="…">Set</SubmitButton>
                                  </span>
                                </form>
                              );
                              case "delete": return (
                                <div key={k} className="px-1 pt-1 border-t border-[var(--line)] mt-1" data-menu-entry={k}>
                                  <DeleteButton kind="contentProject" id={p.id} name={p.title} confirmName returnTo="/production" className="btn sm w-full !justify-start" />
                                </div>
                              );
                              default: return null;
                            }
                          })}
                        </RowMenu>
                      </div>
                      <div className="text-xs text-[var(--mute)]">{p.channel.name}{p.script ? ` · ${p.script.wordCount.toLocaleString("en-US")} words` : ""}</div>
                      {/* The project page, and how far its upload checklist is (E-VID-04). */}
                      <Link href={`/production/projects/${p.id}`} className="text-xs font-semibold text-[var(--accent-on)] hover:underline inline-flex items-center gap-1" data-upload-count>
                        <ListChecks className="w-3.5 h-3.5" aria-hidden /> Upload {checklistDone(readChecklist(p.uploadChecklist))} of {UPLOAD_STEPS.length}
                      </Link>
                      {!(editor && topics.length > 0) && p.topic && (
                        <div className="text-xs inline-flex items-center gap-1" style={{ color: "var(--indigo-on)" }}>
                          <Tags className="w-3 h-3" aria-hidden /> {p.topic.name}
                        </div>
                      )}
                      {ctl.button === "move" && next && (
                        <form action={setProjectStatusAction}>
                          {hidden({ id: p.id, status: next.key })}
                          <SubmitButton className="btn sm w-full justify-center flex items-center gap-1.5 !whitespace-normal text-center" pendingText="Moving…" data-board-move={next.key}>
                            Move to {next.label} <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden />
                          </SubmitButton>
                        </form>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
