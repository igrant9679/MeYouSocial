import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requireMembership, canEdit } from "@/lib/acl";
import { db } from "@/lib/db";
import { setProjectEditStatusAction, setProjectStatusAction } from "@/app/actions/production";

// Edit Bay: kanban on EditStatus.
//
// One screen since 2026-12-11 (the owner's "3. Smaller leftovers"): the head line every redesigned page has; the board
// stays. The arrow that moves a project on shows to editors only — the actions need one (it showed to viewers and
// failed for them).

const COLUMNS = [
  { key: "assembly",    label: "Assembly",     color: "var(--amber-on)", soft: "var(--amber-soft)" },
  { key: "rough_cut",   label: "Rough cut",    color: "var(--blue-on)", soft: "var(--blue-soft)" },
  { key: "vfx",         label: "VFX",          color: "var(--violet-on)", soft: "var(--violet-soft)" },
  { key: "sound_music", label: "Sound & music", color: "var(--cyan-on)", soft: "var(--cyan-soft)" },
  { key: "color",       label: "Color grading", color: "var(--green-on)", soft: "var(--green-soft)" },
] as const;

export default async function EditBayPage() {
  const { workspace, membership } = await requireMembership();
  const editor = canEdit(membership.role);
  const projects = await db.contentProject.findMany({
    where: { channel: { workspaceId: workspace.id }, status: "editing" },
    include: { channel: { select: { name: true, accentColor: true } }, script: { select: { id: true } } },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3" data-page-head>
        <div className="flex-1 min-w-48 flex items-baseline gap-x-3 gap-y-1 flex-wrap">
          <h1 className="font-mono text-xl font-bold leading-tight m-0">Edit Bay</h1>
          <p className="text-xs text-[var(--mute)] m-0">
            {projects.length === 0
              ? "The projects being edited land here, on their own board."
              : `${projects.length} project${projects.length === 1 ? "" : "s"} in editing, by stage. ${editor ? "The arrow moves one to the next stage; after Color grading it goes to Scheduled." : "An editor moves them on."}`}
          </p>
        </div>
      </div>

      {projects.length === 0 && <div className="card text-center py-12"><p className="text-sm text-[var(--mute)]">No projects in editing.</p></div>}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        {COLUMNS.map((col) => {
          const items = projects.filter((p) => (p.editStatus ?? "assembly") === col.key);
          const next = COLUMNS[COLUMNS.findIndex((c) => c.key === col.key) + 1];
          return (
            <section key={col.key} className="card" style={{ background: `color-mix(in srgb, ${col.soft} 33%, transparent)` }}>
              <div className="flex items-center gap-2 mb-2">
                <span className="w-2 h-2 rounded-full" style={{ background: col.color }} />
                <h3 className="font-mono font-bold text-xs uppercase tracking-wider" style={{ color: col.color }}>{col.label}</h3>
                <span className="text-xs text-[var(--mute)]">({items.length})</span>
              </div>
              <ul className="m-0 p-0 flex flex-col gap-2">
                {items.length === 0 && <li className="text-2xs text-[var(--mute)] py-2 text-center">—</li>}
                {items.map((p) => (
                  <li key={p.id} className="bg-[var(--bg)] border border-[var(--line)] rounded-lg p-2.5">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="w-6 h-6 rounded-md text-white grid place-items-center text-micro font-mono font-bold" style={{ background: p.channel.accentColor ?? "var(--accent)" }}>{p.channel.name.slice(0, 2).toUpperCase()}</span>
                      <span className="flex-1" />
                      {!editor ? null : next ? (
                        <form action={setProjectEditStatusAction} title={`Move to ${next.label}`}>
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="editStatus" value={next.key} />
                          <button type="submit" className="w-6 h-6 rounded-md grid place-items-center hover:bg-[var(--zebra)]"><ArrowRight className="w-3.5 h-3.5" style={{ color: next.color }} /></button>
                        </form>
                      ) : (
                        <form action={setProjectStatusAction} title="Move to Scheduled">
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="status" value="scheduled" />
                          <button type="submit" className="w-6 h-6 rounded-md grid place-items-center hover:bg-[var(--zebra)]"><ArrowRight className="w-3.5 h-3.5" style={{ color: "var(--teal-on)" }} /></button>
                        </form>
                      )}
                    </div>
                    {p.script ? (
                      <Link href={`/scripts/${p.script.id}`} className="font-semibold text-sm hover:text-[var(--accent-on)]">{p.title}</Link>
                    ) : (
                      <div className="font-semibold text-sm">{p.title}</div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
