import { Layers, Trash2, Sparkles, Plus, Copy, Pencil } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { requireChannel } from "@/lib/channel";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { cloneTemplateAction, deleteTemplateAction, updateTemplateAction, duplicateTemplateAction } from "@/app/actions/templates";

// Templates manager. Lists built-in + custom; clone-from-video; custom
// templates are editable in place, built-ins are duplicated to customize
// (they're shared install-wide, so editing one would rewrite it for every
// workspace — the copy is what makes it yours).

export default async function ChannelTemplatesPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ focus?: string }> }) {
  const { id } = await params;
  const { focus } = await searchParams;
  await requireChannel(id);

  const templates = await db.template.findMany({
    where: { OR: [{ channelId: id }, { channelId: null }] },
    orderBy: [{ channelId: "desc" }, { name: "asc" }],
  });
  const custom = templates.filter((t) => t.channelId === id);
  const builtIn = templates.filter((t) => t.channelId === null);
  const focused = focus ? templates.find((t) => t.id === focus) : null;
  const focusedStructure = focused ? readJson<{ ai?: string; sections?: string[]; sources?: string[] }>(focused.structure, {}) : null;

  return (
    <div>
      <div className="flex items-center gap-3 mb-4">
        <span className="w-10 h-10 rounded-xl grid place-items-center" style={{ background: "var(--indigo-soft)", color: "var(--indigo-on)" }}>
          <Layers className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h2 className="font-mono font-bold text-lg leading-tight">Templates</h2>
          <p className="text-xs text-[var(--mute)]">{builtIn.length} built-in · {custom.length} custom</p>
        </div>
      </div>

      {/* Clone from video(s) */}
      <form data-keep={`template-new:${id}`} action={cloneTemplateAction} className="card mb-5">
        <h3 className="font-mono font-bold text-sm mb-2 flex items-center gap-2"><Sparkles className="w-4 h-4" style={{ color: "var(--indigo-on)" }} /> Clone a template from a video</h3>
        <p className="text-xs text-[var(--mute)] mb-3">Paste 1 YouTube URL/handle to clone its structure, or 2-3 to synthesize a hybrid template.</p>
        <input type="hidden" name="channelId" value={id} />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2 mb-2">
          <label className="flex flex-col gap-1 md:col-span-2">
            <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Template name</span>
            <input name="name" required placeholder="e.g. My listicle template" className="border border-[var(--line-2)] rounded-lg p-2 text-sm" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Kind</span>
            <select name="kind" className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
              <option value="long">Long-form</option>
              <option value="short">Shorts</option>
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">References (1-3 YouTube URLs or @handles, comma or newline-separated)</span>
          <textarea name="references" required rows={3} placeholder="@example-channel, https://youtube.com/watch?v=…" className="border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono" />
        </label>
        <div className="flex justify-end mt-2"><SubmitButton className="btn primary sm flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" /> Clone</SubmitButton></div>
      </form>

      {/* Focused template detail — read-only + duplicate for built-ins,
          editable in place for this channel's own templates. */}
      {focused && (() => {
        const isCustom = focused.channelId === id;
        const sectionLines = Array.isArray(focusedStructure?.sections)
          ? focusedStructure!.sections!.map((s) => (typeof s === "string" ? s : JSON.stringify(s))).join("\n")
          : "";
        const bodyText = focusedStructure?.ai ?? sectionLines;
        return (
          <section className="card mb-5">
            <div className="flex items-center mb-2">
              <h3 className="font-mono font-bold text-sm flex items-center gap-2">{focused.name}</h3>
              <span className="text-micro font-mono uppercase tracking-wider ml-2 px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }}>{focused.source}</span>
              <span className="text-xs text-[var(--mute)] ml-2">· {focused.kind}</span>
              <span className="flex-1" />
              {!isCustom && (
                <form action={duplicateTemplateAction}>
                  <input type="hidden" name="id" value={focused.id} />
                  <input type="hidden" name="channelId" value={id} />
                  <SubmitButton className="btn sm" pendingText="Copying…" title="Built-ins are shared install-wide, so they can't be edited directly — this makes an editable copy for this channel">
                    <Copy className="w-3.5 h-3.5" /> Duplicate to customize
                  </SubmitButton>
                </form>
              )}
            </div>
            {focusedStructure?.sources && focusedStructure.sources.length > 0 && (
              <p className="text-xs text-[var(--mute)] mb-2 font-mono">Sources: {focusedStructure.sources.join(" · ")}</p>
            )}
            {isCustom ? (
              <form data-keep={`template:${focused.id}`} action={updateTemplateAction} className="flex flex-col gap-2">
                <input type="hidden" name="id" value={focused.id} />
                <input type="hidden" name="channelId" value={id} />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <label className="flex flex-col gap-1 md:col-span-2">
                    <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Name</span>
                    <input name="name" required maxLength={80} defaultValue={focused.name} className="border border-[var(--line-2)] rounded-lg p-2 text-sm" />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Kind</span>
                    <select key={`kind:${focused.kind}`} name="kind" defaultValue={focused.kind} className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
                      <option value="long">Long-form</option>
                      <option value="short">Shorts</option>
                    </select>
                  </label>
                </div>
                <label className="flex flex-col gap-1">
                  <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">
                    Structure {focusedStructure?.ai ? "(free-form outline the writer follows)" : "(one section per line)"}
                  </span>
                  <textarea name="body" required rows={14} defaultValue={bodyText}
                    className="border border-[var(--line-2)] rounded-lg p-2.5 text-xs font-mono resize-y" />
                </label>
                <div className="flex justify-end">
                  <SubmitButton className="btn primary sm" pendingText="Saving…"><Pencil className="w-3.5 h-3.5" /> Save template</SubmitButton>
                </div>
              </form>
            ) : (
              bodyText && (
                <pre className="text-xs whitespace-pre-wrap bg-[var(--zebra)] rounded-md p-3 font-mono max-h-96 overflow-auto">{bodyText}</pre>
              )
            )}
          </section>
        );
      })()}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Custom */}
        <section className="card">
          <h3 className="font-mono font-bold text-sm mb-3">Custom templates ({custom.length})</h3>
          {custom.length === 0 && <p className="text-xs text-[var(--mute)] text-center py-3">No custom templates yet — clone one above.</p>}
          <ul className="m-0 p-0">
            {custom.map((t) => (
              <li key={t.id} className="border-t border-[var(--line)] first:border-t-0 py-2 flex items-center gap-2 text-sm">
                <Layers className="w-3.5 h-3.5" style={{ color: "var(--indigo-on)" }} />
                <a href={`/channels/${id}/templates?focus=${t.id}`} className="flex-1 font-semibold hover:text-[var(--accent-on)]">{t.name}</a>
                <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }}>{t.kind}</span>
                <a href={`/channels/${id}/templates?focus=${t.id}`} className="btn sm" title="View and edit"><Pencil className="w-3.5 h-3.5" /></a>
                <form action={deleteTemplateAction}>
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="channelId" value={id} />
                  <button type="submit" className="btn sm" title="Delete"><Trash2 className="w-3.5 h-3.5" /></button>
                </form>
              </li>
            ))}
          </ul>
        </section>

        {/* Built-in */}
        <section className="card">
          <h3 className="font-mono font-bold text-sm mb-3">Built-in templates ({builtIn.length})</h3>
          <ul className="m-0 p-0 grid grid-cols-1 gap-1">
            {builtIn.map((t) => (
              <li key={t.id} className="py-1.5 flex items-center gap-2 text-sm border-t border-[var(--line)] first:border-t-0">
                <Layers className="w-3.5 h-3.5 text-[var(--mute)]" />
                <a href={`/channels/${id}/templates?focus=${t.id}`} className="flex-1 hover:text-[var(--accent-on)]" title="View — duplicate to customize">{t.name}</a>
                <span className="text-micro font-mono uppercase tracking-wider px-1.5 py-0.5 rounded text-[var(--mute)]" style={{ background: "var(--zebra)" }}>{t.kind}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
