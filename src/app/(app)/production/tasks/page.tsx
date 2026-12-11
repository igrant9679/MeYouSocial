import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { Plus } from "lucide-react";
import { requireMembership, canAdmin, canEdit } from "@/lib/acl";
import { MINE_CHIPS, readTasksState, taskAddOpen, tasksHref } from "@/lib/production-tabs-view";
import { db } from "@/lib/db";
import { createTaskAction, saveAutoTaskRulesAction } from "@/app/actions/production";
import { TaskBoard } from "@/components/TaskBoard";
import { closeStaleAutoTasks, getAutoTaskRules } from "@/lib/auto-tasks";
import { requestNow } from "@/lib/request-time";

// The production task board: drag-and-drop kanban with a WIP limit, aging
// flags, per-person capacity, and the auto-task rules that turn pipeline
// events into work items.
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): a head line with ONE filled New task (editors —
// the action needs one; the form showed to viewers and failed for them), chips Everyone's · Mine with counts, the
// add form only when asked for or the board is empty (`taskAddOpen`), the board (a viewer reads it: no drag, Move or
// Delete — the actions need an editor), then capacity and the rules (their Save no longer filled).

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ mine?: string; add?: string }> }) {
  const { workspace, user, membership } = await requireMembership();
  const view = readTasksState(await searchParams);
  const mine = view.mine ? "1" : undefined;
  const admin = canAdmin(membership.role);
  const editor = canEdit(membership.role);
  // Auto-tasks the pipeline has moved past close before the board is read (VID-16).
  await closeStaleAutoTasks(workspace.id).catch(() => 0);
  const where = {
    workspaceId: workspace.id,
    ...(mine === "1" ? { assigneeId: user.id } : {}),
  };

  const [tasks, members, projects, rules, everyone, mineCount] = await Promise.all([
    db.task.findMany({
      where,
      include: { assignee: { select: { email: true, name: true } }, contentProject: { select: { id: true, title: true } } },
      orderBy: [{ status: "asc" }, { dueDate: { sort: "asc", nulls: "last" } }],
    }),
    db.membership.findMany({ where: { workspaceId: workspace.id, status: "active" }, include: { user: { select: { id: true, email: true, name: true } } } }),
    db.contentProject.findMany({ where: { channel: { workspaceId: workspace.id } }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 50 }),
    getAutoTaskRules(workspace.id),
    db.task.count({ where: { workspaceId: workspace.id } }),
    db.task.count({ where: { workspaceId: workspace.id, assigneeId: user.id } }),
  ]);
  const addOpen = taskAddOpen(editor, view.add, everyone);
  const openTasks = tasks.filter((t) => t.status !== "done").length;

  // Open (not-done) tasks per assignee — the capacity strip.
  const open = tasks.filter((t) => t.status !== "done" && t.assignee);
  const byPerson = new Map<string, number>();
  for (const t of open) {
    const name = (t.assignee!.name ?? t.assignee!.email ?? "?").split(/[@\s]/)[0];
    byPerson.set(name, (byPerson.get(name) ?? 0) + 1);
  }
  const capacity = [...byPerson.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  const capacityMax = Math.max(1, ...capacity.map((c) => c.count));

  const now = requestNow();
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Tasks</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {everyone === 0
              ? "Individual to-dos, with a work-in-progress limit, ageing flags and per-person capacity."
              : `${openTasks} open, ${tasks.length - openTasks} done${view.mine ? " — yours" : ""}.${editor ? " Drag a card to move it." : ""}`}
          </p>
        </div>
        {editor && !addOpen && (
          <Link href={tasksHref({ mine: view.mine, add: true })} scroll={false} className="btn primary sm whitespace-nowrap flex items-center gap-1" data-task-add-open><Plus className="w-3.5 h-3.5" /> New task</Link>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3" data-task-chips>
        {MINE_CHIPS.map(([k, label]) => {
          const on = (k === "mine") === view.mine;
          return (
            <Link key={k} href={tasksHref({ mine: k === "mine" })} scroll={false} aria-current={on ? "true" : undefined}
              className="btn sm !rounded-full" style={on ? { background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" } : undefined} data-chip={k}>
              {label} <span className="tabular-nums text-2xs font-bold">{k === "mine" ? mineCount : everyone}</span>
            </Link>
          );
        })}
      </div>

      {/* New-task form — when asked for (`?add=1`) or the board is empty. */}
      {addOpen && <form action={createTaskAction} className="card flex flex-wrap items-end gap-2 mb-5" data-task-add>
        <label className="flex-1 min-w-[220px] flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">New task</span>
          <input name="title" required placeholder="Title" className="border border-[var(--line-2)] rounded-lg p-2 text-sm" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Assignee</span>
          <select name="assigneeId" className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="">Unassigned</option>
            {members.map((m) => (<option key={m.user.id} value={m.user.id}>{m.user.name ?? m.user.email}</option>))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Due</span>
          <input type="date" name="dueDate" className="border border-[var(--line-2)] rounded-lg p-2 text-sm" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Project (optional)</span>
          <select name="contentProjectId" className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="">—</option>
            {projects.map((p) => (<option key={p.id} value={p.id}>{p.title}</option>))}
          </select>
        </label>
        <SubmitButton className="btn primary flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add</SubmitButton>
        {everyone > 0 && <Link href={tasksHref({ mine: view.mine })} scroll={false} className="btn sm">Close</Link>}
      </form>}

      {/* Drag-and-drop board (select fallback on every card for keyboard/touch) */}
      <TaskBoard
        key={tasks.map((t) => `${t.id}:${t.status}:${t.updatedAt.getTime()}`).join("|")}
        wipLimit={rules.wipLimit}
        editor={editor}
        tasks={tasks.map((t) => ({
          id: t.id,
          title: t.title,
          assignee: t.assignee ? (t.assignee.name ?? t.assignee.email ?? "").split(/[@\s]/)[0] : null,
          due: t.dueDate ? t.dueDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : null,
          overdue: !!t.dueDate && t.dueDate.getTime() < now && t.status !== "done",
          aging: t.status !== "done" && now - t.updatedAt.getTime() > 3 * 86400000,
          status: t.status,
          project: t.contentProject?.title ?? null,
        }))}
      />

      {/* Capacity + auto-task rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-4">
        <section className="card">
          <h3 className="font-mono text-sm font-bold mb-2">Capacity — open tasks per person</h3>
          {capacity.length === 0 ? (
            <p className="text-xs text-[var(--mute)]">No open tasks assigned.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {capacity.map((c) => (
                <div key={c.name} className="grid grid-cols-[90px_1fr_26px] items-center gap-2 text-xs">
                  <span className="truncate font-mono">@{c.name}</span>
                  <span className="h-[10px] rounded-full bg-[var(--panel)] overflow-hidden">
                    <span
                      className="block h-full rounded-full anim-grow"
                      style={{
                        width: `${Math.min(100, (c.count / Math.max(1, capacityMax)) * 100)}%`,
                        background: c.count >= rules.wipLimit ? "var(--rose)" : c.count >= rules.wipLimit - 1 ? "var(--amber)" : "var(--green)",
                      }}
                    />
                  </span>
                  <b className="font-mono text-right tabular-nums">{c.count}</b>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card">
          <h3 className="font-mono text-sm font-bold mb-1">Auto-created tasks</h3>
          <p className="text-2xs text-[var(--mute)] mb-2">
            Pipeline events become work items automatically, deduped against open tasks. Assignment: the post&apos;s
            reviewer or author when set, else the first admin.
          </p>
          {admin ? (
            <form action={saveAutoTaskRulesAction} className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" name="reviewTask" defaultChecked={rules.reviewTask} />
                Draft parks at review → task for the reviewer (due 2d)
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" name="assetTask" defaultChecked={rules.assetTask} />
                Post reaches approval missing images → task for the author (due 1d)
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" name="renderFailTask" defaultChecked={rules.renderFailTask} />
                Video render fails → task for an admin (due 1d)
              </label>
              <label className="flex items-center gap-2 text-xs mt-1">
                WIP limit for In progress:
                <input type="number" name="wipLimit" min={1} max={20} defaultValue={rules.wipLimit} className="w-16 font-mono text-xs border border-[var(--line-2)] rounded-lg p-1" />
              </label>
              <div className="mt-1"><SubmitButton className="btn sm">Save rules</SubmitButton></div>
            </form>
          ) : (
            <ul className="text-xs text-[var(--mute)] pl-4 list-disc">
              <li>Review task: {rules.reviewTask ? "on" : "off"}</li>
              <li>Missing-images task: {rules.assetTask ? "on" : "off"}</li>
              <li>Render-failure task: {rules.renderFailTask ? "on" : "off"}</li>
              <li>WIP limit: {rules.wipLimit} (admins can change these)</li>
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
