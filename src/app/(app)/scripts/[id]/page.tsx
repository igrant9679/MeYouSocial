import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ArrowLeft, PenLine, FileText, MessageCircle, History, ListTree, Type, Bot, Clapperboard } from "lucide-react";
import { ShotList } from "@/components/ShotList";
import { requireMembership, canEdit } from "@/lib/acl";
import { elsewhereOr404 } from "@/lib/record-elsewhere";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { inheritedModelNote, modelChoices, resolveUsableModel } from "@/lib/llm";
import { modelLabel } from "@/lib/llm/models";
import { ModelOptions } from "@/components/ModelOptions";
import { formatDuration } from "@/lib/canvas/duration";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { ScriptEditor } from "./ScriptEditor";
import { bodyHash } from "@/lib/blog-gates";
import { StartOverButton } from "./StartOverButton";
import { AgentPanel } from "./AgentPanel";
import { StreamButton } from "./StreamButton";
import { ProvenanceChip } from "@/components/ProvenanceChip";
import { launchAgentAction } from "@/app/actions/agent";
import { promoteScriptAction } from "@/app/actions/production";
import { cutShortAction } from "@/app/actions/shorts";
import {
  savePlanQuestionsAction,
  generateOutlineAction,
  saveOutlineAction,
  generateScriptAction,
  updateScriptSettingsAction,
  restoreScriptVersionAction,
} from "@/app/actions/canvas";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { getPostingTimeZone } from "@/lib/social/slots";

// MU-04 — Script Canvas. Implements..15 (15 [Must] items).

export default async function CanvasPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { id } = await params;
  const { tab = "plan" } = await searchParams;
  const { workspace, membership } = await requireMembership();
  // A viewer reads the studio; every control that changes it is an editor's (E-VID-12).
  const editor = canEdit(membership.role);
  const tz = await getPostingTimeZone(workspace.id).catch(() => "UTC");

  const script = await db.script.findFirst({
    where: { id, channel: { workspaceId: workspace.id } },
    include: {
      channel: true,
      idea: true,
      template: true,
      // The latest twelve; the pane froze on the opening exchange (ENG-11).
      chat: { include: { messages: { orderBy: { createdAt: "desc" }, take: 12 } } },
      versions: { orderBy: { createdAt: "desc" }, take: 8 },
      agentRuns: { orderBy: { startedAt: "desc" }, take: 1 },
    },
  });
  if (!script) return elsewhereOr404(`/scripts/${id}`);

  const outline = readJson<{ questions?: Record<string, string>; markdown?: string }>(script.outline ?? null, {});
  const [templates, voiceProfiles] = await Promise.all([
    db.template.findMany({ where: { OR: [{ channelId: script.channelId }, { channelId: null }] }, orderBy: { name: "asc" } }),
    db.voiceProfile.findMany({ where: { channelId: script.channelId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
  ]);
  // E-VID-09: the Shots tab lists what the script asks to be filmed.
  const activeTab = (tab === "script" ? "script" : tab === "shots" ? "shots" : "plan") as "plan" | "script" | "shots";
  const [choices, inherited] = await Promise.all([
    modelChoices(workspace.id),
    // The channel's own model by name; with none, what the workspace's default (or each job's tier) means here.
    script.channel.defaultModel ? resolveUsableModel(script.channel.defaultModel, workspace.id).then(modelLabel) : inheritedModelNote(workspace.id),
  ]);
  // E-VID-11: Shorts cut from this script, each with its storyboard.
  const shorts = await db.script.findMany({ where: { cutFromId: script.id, channel: { workspaceId: workspace.id } }, select: { id: true, title: true }, orderBy: { createdAt: "desc" }, take: 6 });
  const shortBoards = shorts.length ? await db.videoRender.findMany({ where: { workspaceId: workspace.id, scriptId: { in: shorts.map((s) => s.id) } }, select: { id: true, scriptId: true } }) : [];
  const cutFrom = script.cutFromId ? await db.script.findFirst({ where: { id: script.cutFromId, channel: { workspaceId: workspace.id } }, select: { id: true, title: true } }) : null;
  // What the folded settings line says: the saved model, template and voice, worded as their pickers word them.
  const settingsModel = script.model ? (choices.find((m) => m.id === script.model)?.label ?? modelLabel(script.model)) : `Channel default (${inherited})`;
  const settingsTemplate = script.template?.name ?? "None";
  const savedVoice = voiceProfiles.find((v) => v.id === script.voiceProfileId);
  const settingsVoice = savedVoice ? `${savedVoice.label}${savedVoice.isDefault ? " (default)" : ""}` : "Channel default";

  // Zoom-corrected height: a bare 100vh here renders 22% taller than the window
  // at the XL content size. See the note at the top of globals.css.
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-4 h-[calc((100vh-120px)/var(--ui-zoom))]">
      {/* LEFT: Chat pane */}
      <aside className="card flex flex-col p-0 overflow-hidden h-full">
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg grid place-items-center" style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}><MessageCircle className="w-4 h-4" /></span>
          <div className="text-xs font-mono uppercase tracking-wider text-[var(--mute)]">Canvas chat</div>
        </div>

        <div className="flex-1 overflow-auto p-4 flex flex-col gap-2.5 text-sm min-h-[280px]">
          {script.chat ? (
            <>
              {script.chat.messages.length === 0 && (
                <p className="text-xs text-[var(--mute)] text-center mt-8">No chat yet — open the full chat to brainstorm with this script as context.</p>
              )}
              {[...script.chat.messages].reverse().map((m) => (
                <div key={m.id} className={"flex " + (m.role === "user" ? "justify-end" : "")}>
                  <div className={"rounded-2xl px-3 py-2 max-w-[85%] " + (m.role === "user" ? "bg-[var(--accent-strong)] text-white text-xs whitespace-pre-wrap" : "bg-[var(--zebra)] border border-[var(--line)] text-xs")}>
                    {/* User bubbles stay plain text — only the model's replies render as markdown. */}
                    {m.role === "user" ? m.content : <MarkdownMessage content={m.content} className="text-xs" />}
                  </div>
                </div>
              ))}
              <Link href={`/chat/${script.chat.id}`} className="text-2xs font-mono text-[var(--accent-on)] hover:underline mt-2 text-center">Open in full chat →</Link>
            </>
          ) : (
            <p className="text-xs text-[var(--mute)] text-center mt-8">No chat thread linked to this script yet.</p>
          )}
        </div>
      </aside>

      {/* RIGHT: Editor pane */}
      <main className="card flex flex-col p-0 overflow-hidden h-full">
        {/* Top toolbar */}
        <div className="px-5 py-3 border-b border-[var(--line)] flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <Link href={`/channels/${script.channelId}/scripts`} className="text-xs font-mono text-[var(--mute)] hover:text-[var(--accent-on)] flex items-center gap-1"><ArrowLeft className="w-3 h-3" /> {script.channel.name}</Link>
            {editor && <Link href={`/scripts/${script.id}/builder`} className="text-xs font-mono text-[var(--mute)] hover:text-[var(--accent-on)] flex items-center gap-1" title="Switch to the 10-step Script Builder">Builder mode →</Link>}
            <span className="flex-1" />
            {!editor && <span className="text-2xs text-[var(--mute)]" data-read-only>Read-only — an editor can change this script.</span>}
            {/* Launch agent. Disabled while a run is in flight. */}
            {editor && (() => {
              const latest = script.agentRuns[0];
              const inFlight = latest && (latest.status === "queued" || latest.status === "running");
              if (inFlight) return null;
              return (
                <form action={launchAgentAction}>
                  <input type="hidden" name="scriptId" value={script.id} />
                  <SubmitButton className="btn sm flex items-center gap-1.5" style={{ background: "var(--accent-soft)", color: "var(--accent-on)", borderColor: "var(--accent)" }} title="Run the automated research+outline+script+QA pipeline" pendingText="Starting the Agent…">
                    <Bot className="w-3.5 h-3.5" /> {script.body ? "Re-run Agent" : "Run Agent"}
                  </SubmitButton>
                </form>
              );
            })()}
            {/* E-VID-11: a 30–60 s vertical version, as its own script and storyboard. */}
            {editor && script.body && !script.cutFromId && (
              <form action={cutShortAction}>
                <input type="hidden" name="scriptId" value={script.id} />
                <SubmitButton className="btn sm" pendingText="Cutting…" title="Write a 30–60 second vertical Short from this script, as its own script and a storyboard ready to render">Cut a Short</SubmitButton>
              </form>
            )}
            {script.body && (
              <Link href={`/scripts/${script.id}/publish`} className="btn sm flex items-center gap-1.5" title="Export, teleprompter, promo assets">
                Publish →
              </Link>
            )}
            {/* promote into a tracked Content Project */}
            {editor && (
              <form action={promoteScriptAction}>
                <input type="hidden" name="scriptId" value={script.id} />
                <button type="submit" className="btn sm" title="Track this script in the production pipeline">Track in production →</button>
              </form>
            )}
            {/* Start Over with warning */}
            {editor && <StartOverButton scriptId={script.id} hasBody={!!script.body} />}
          </div>

          {(shorts.length > 0 || cutFrom) && (
            <p className="text-2xs text-[var(--mute)] m-0" data-shorts="">
              {cutFrom && <>A Short cut from <Link href={`/scripts/${cutFrom.id}`} className="underline">{cutFrom.title}</Link>. </>}
              {shorts.length > 0 && <>Shorts cut from this: {shorts.map((s, i) => {
                const board = shortBoards.find((b) => b.scriptId === s.id);
                return (
                  <span key={s.id}>
                    {i > 0 && " · "}
                    <Link href={`/scripts/${s.id}`} className="underline">{s.title}</Link>
                    {board && <> (<Link href={`/videos/${board.id}`} className="underline">storyboard</Link>)</>}
                  </span>
                );
              })}</>}
            </p>
          )}

          {/* Title + model + template. For an editor they fold to one line, so the tabs and the
              editor sit higher. The title is edited inside the fold, so the summary carries it —
              it is the page's heading — beside the saved model, template and voice. */}
          {!editor ? (
            <h1 className="font-mono font-bold text-lg m-0">{script.title}</h1>
          ) : (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              <h1 className="inline font-mono font-bold text-lg m-0">{script.title}</h1>{" "}
              <span className="ml-2 text-xs font-normal text-[var(--mute)]">
                Title and settings: model {settingsModel} · template {settingsTemplate} · voice {settingsVoice}
              </span>
            </summary>
            <form action={updateScriptSettingsAction} className="flex flex-wrap items-center gap-2 mt-2">
              <input type="hidden" name="scriptId" value={script.id} />
              <input type="hidden" name="tab" value={activeTab} />
              <Type className="w-4 h-4 text-[var(--mute)]" />
              <input name="title" defaultValue={script.title} className="font-mono font-bold text-lg border-0 border-b border-transparent hover:border-[var(--line-2)] focus:border-[var(--accent)] focus:outline-none flex-1 min-w-[200px] bg-transparent" />
              <label className="flex items-center gap-1 text-micro font-mono uppercase tracking-wider text-[var(--mute)]">
                Model
                {/* Keyed on the saved value: React 19 resets a form after its action, and an
                    unkeyed select snapped back to its first value — "the voice doesn't save" (tracker #9). */}
                <select key={`model-${script.model ?? ""}`} name="model" defaultValue={script.model ?? ""} className="border border-[var(--line-2)] rounded-md p-1 text-xs font-mono">
                  <option value="">Channel default ({inherited})</option>
                  <ModelOptions choices={choices} current={script.model} />
                </select>
              </label>
              <label className="flex items-center gap-1 text-micro font-mono uppercase tracking-wider text-[var(--mute)]">
                Template
                <select key={`tpl-${script.templateId ?? ""}`} name="templateId" defaultValue={script.templateId ?? ""} className="border border-[var(--line-2)] rounded-md p-1 text-xs font-mono">
                  <option value="">None</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-1 text-micro font-mono uppercase tracking-wider text-[var(--mute)]">
                Voice
                <select key={`voice-${script.voiceProfileId ?? ""}`} name="voiceProfileId" defaultValue={script.voiceProfileId ?? ""} className="border border-[var(--line-2)] rounded-md p-1 text-xs font-mono">
                  <option value="">Channel default</option>
                  {voiceProfiles.map((v) => (
                    <option key={v.id} value={v.id}>{v.label}{v.isDefault ? " (default)" : ""}</option>
                  ))}
                </select>
              </label>
              <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
              {/* Templates are viewed and edited on the channel (tracker #3 — they were hard to find). */}
              <Link href={`/channels/${script.channelId}/templates`} className="text-2xs underline text-[var(--mute)]">Edit templates</Link>
            </form>
          </details>
          )}

          {/* Tabs */}
          <div className="flex items-center gap-1 mt-1">
            <TabLink href={`/scripts/${script.id}?tab=plan`} active={activeTab === "plan"} icon={<ListTree className="w-3.5 h-3.5" />}>Plan</TabLink>
            <TabLink href={`/scripts/${script.id}?tab=script`} active={activeTab === "script"} icon={<FileText className="w-3.5 h-3.5" />}>Script</TabLink>
            <TabLink href={`/scripts/${script.id}?tab=shots`} active={activeTab === "shots"} icon={<Clapperboard className="w-3.5 h-3.5" />}>Shots</TabLink>
            <span className="flex-1" />
            {script.body && (
              <span className="text-2xs font-mono text-[var(--mute)]">
                {script.wordCount.toLocaleString()} words · {formatDuration(script.durationSeconds)}
              </span>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-5">
          {script.agentRuns[0] && (
            <AgentPanel
              scriptId={script.id}
              runId={script.agentRuns[0].id}
              initialStatus={script.agentRuns[0].status}
            />
          )}
          {/* Who last wrote this tab's block (E-VID-13); nothing for text written before stamps existed. */}
          {activeTab !== "shots" && (activeTab === "plan" ? script.outlineBy : script.bodyBy) && (
            <div className="mb-2 flex justify-end" data-provenance-row>
              <ProvenanceChip stamp={activeTab === "plan" ? script.outlineBy : script.bodyBy} what={activeTab === "plan" ? "outline" : "script"} timeZone={tz} />
            </div>
          )}
          {activeTab === "shots" ? (
            <ShotList workspaceId={workspace.id} scriptId={script.id} body={script.body ?? ""} editor={editor} />
          ) : activeTab === "plan" ? (
            <PlanTab script={{ id: script.id, outline }} hasBody={!!script.body} editor={editor} />
          ) : (
            <ScriptTab scriptId={script.id} body={script.body ?? ""} version={script.updatedAt.getTime()} hasOutline={!!outline.markdown} editor={editor} />
          )}
        </div>

        {/* Versions footer ( partial) */}
        {script.versions.length > 0 && (
          <details className="border-t border-[var(--line)] px-5 py-2">
            <summary className="text-xs font-mono text-[var(--mute)] cursor-pointer flex items-center gap-1.5"><History className="w-3.5 h-3.5" /> Version snapshots ({script.versions.length})</summary>
            <p className="text-2xs m-0 mt-2"><Link href={`/scripts/${script.id}/versions`} className="underline" data-compare-versions>Compare any two versions, or one with the current text →</Link></p>
            <ul className="m-0 p-0 mt-2 text-xs flex flex-col gap-1 list-none">
              {script.versions.map((v) => (
                <li key={v.id}>
                  {/* Each snapshot can be read and put back (a restore keeps
                      the current text as a snapshot first). */}
                  <details>
                    <summary className="flex items-center gap-2 text-[var(--mute)] cursor-pointer">
                      <span className="font-mono">{formatZonedMoment(new Date(v.createdAt), tz)}</span>
                      <span>·</span>
                      <span className="truncate">{v.label}</span>
                      <span className="text-micro">({v.body ? `${v.wordCount} w` : "outline"})</span>
                    </summary>
                    <div className="mt-1 mb-2 ml-4">
                      <pre className="whitespace-pre-wrap text-xs max-h-64 overflow-auto p-2 rounded-lg bg-[var(--zebra)] m-0">{(v.body ?? v.outline ?? "").slice(0, 6000) || "(empty)"}</pre>
                      {editor && (
                        <form action={restoreScriptVersionAction} className="mt-1">
                          <input type="hidden" name="scriptId" value={script.id} />
                          <input type="hidden" name="versionId" value={v.id} />
                          <SubmitButton className="btn sm" pendingText="Restoring…">Restore this version</SubmitButton>
                        </form>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </details>
        )}
      </main>
    </div>
  );
}

function TabLink({ href, active, icon, children }: { href: string; active: boolean; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={"flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-mono uppercase tracking-wider transition " + (active ? "bg-[var(--accent-soft)] text-[var(--accent-on)]" : "text-[var(--mute)] hover:bg-[var(--zebra)]")}
    >
      {icon} {children}
    </Link>
  );
}

function PlanTab({ script, hasBody, editor }: { script: { id: string; outline: { questions?: Record<string, string>; markdown?: string } }; hasBody: boolean; editor: boolean }) {
  if (!editor) {
    // The plan as text for a viewer (E-VID-12): the answers and the outline, nothing to press.
    const q = script.outline.questions ?? {};
    const answers = ([["takeaway", "One main takeaway"], ["concerns", "What worries the audience?"], ["points", "Key points to cover"], ["action", "Desired viewer action"]] as const).filter(([k]) => q[k]);
    return (
      <div className="flex flex-col gap-4">
        <div className="card">
          <h3 className="font-mono font-bold text-sm mb-2 flex items-center gap-2"><ListTree className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> Planning questions</h3>
          {answers.length ? (
            <dl className="m-0 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              {answers.map(([k, label]) => <div key={k}><dt className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{label}</dt><dd className="m-0 whitespace-pre-wrap">{q[k]}</dd></div>)}
            </dl>
          ) : <p className="text-sm text-[var(--mute)] m-0">Not answered yet.</p>}
        </div>
        <div className="card">
          <h3 className="font-mono font-bold text-sm mb-2 flex items-center gap-2"><PenLine className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> Outline</h3>
          {script.outline.markdown ? <pre className="whitespace-pre-wrap text-sm font-mono leading-[1.6] m-0">{script.outline.markdown}</pre> : <p className="text-sm text-[var(--mute)] m-0">No outline yet.</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {/* Planning questions */}
      <form action={savePlanQuestionsAction} className="card">
        <h3 className="font-mono font-bold text-sm mb-3 flex items-center gap-2"><ListTree className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> Planning questions</h3>
        <input type="hidden" name="scriptId" value={script.id} />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <PlanField name="takeaway" label="One main takeaway" max={2000} defaultValue={script.outline.questions?.takeaway} />
          <PlanField name="concerns" label="What worries the audience?" max={2000} defaultValue={script.outline.questions?.concerns} />
          <PlanField name="points" label="Key points to cover" max={4000} defaultValue={script.outline.questions?.points} />
          <PlanField name="action" label="Desired viewer action" max={1000} defaultValue={script.outline.questions?.action} />
        </div>
        <div className="flex justify-end mt-3">
          <SubmitButton className="btn sm" pendingText="Saving…">Save answers</SubmitButton>
        </div>
      </form>

      {/* Generate / edit outline */}
      <div className="card">
        <div className="flex items-center mb-3">
          <h3 className="font-mono font-bold text-sm flex items-center gap-2"><PenLine className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> Outline</h3>
          <span className="flex-1" />
          <form action={generateOutlineAction}>
            <input type="hidden" name="scriptId" value={script.id} />
            <SubmitButton className="btn sm" pendingText="Writing the outline…">{script.outline.markdown ? "Regenerate" : "Generate outline"}</SubmitButton>
          </form>
          <StreamButton scriptId={script.id} stage="outline" label="Stream outline" />
        </div>

        {script.outline.markdown ? (
          <>
            <form action={saveOutlineAction} className="flex flex-col gap-2">
              <input type="hidden" name="scriptId" value={script.id} />
              <textarea
                name="markdown"
                rows={16}
                defaultValue={script.outline.markdown}
                className="border border-[var(--line-2)] rounded-lg p-3 text-sm font-mono leading-[1.6]"
              />
              <div className="flex justify-between items-center">
                <p className="text-xs text-[var(--mute)]">Edit the outline directly — saves on click.</p>
                <button type="submit" className="btn sm">Save outline</button>
              </div>
            </form>

            {/* ⚠ The label has to change once a script exists. It read "Approve
                & write" in both states, so the control that REPLACES a finished
                draft looked identical to the one that first creates it — the
                blog editor beside it already gets this right ("Regenerate
                draft"). Overwriting minutes of edited prose should announce
                itself. */}
            <form action={generateScriptAction} className="mt-3 border-t border-[var(--line)] pt-3 flex items-center gap-2">
              <input type="hidden" name="scriptId" value={script.id} />
              <p className="text-xs text-[var(--mute)] flex-1">
                {hasBody
                  ? "Rewrites the full script from the current outline. The existing draft is replaced."
                  : "Approve the outline and expand into the full script."}
              </p>
              <Link href={`/scripts/${script.id}?tab=script`} className="btn sm">View script tab</Link>
              <SubmitButton className="btn sm" pendingText="Writing…">
                {hasBody ? "Regenerate script" : "Approve & write"}
              </SubmitButton>
            </form>
            <div className="mt-2">
              <StreamButton scriptId={script.id} stage="script" label="Stream full script" />
            </div>
          </>
        ) : (
          <p className="text-sm text-[var(--mute)] text-center py-6">No outline yet. Answer the planning questions and click <b>Generate outline</b>.</p>
        )}
      </div>
    </div>
  );
}

function PlanField({ name, label, defaultValue, max }: { name: string; label: string; defaultValue?: string; max: number }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{label}</span>
      <textarea name={name} rows={2} maxLength={max} defaultValue={defaultValue ?? ""} className="border border-[var(--line-2)] rounded-md p-2 text-sm" />
    </label>
  );
}

function ScriptTab({ scriptId, body, version, hasOutline, editor }: { scriptId: string; body: string; version: number; hasOutline: boolean; editor: boolean }) {
  // A viewer reads the script (E-VID-12) — the editor autosaves, so it isn't theirs to open.
  if (!editor) {
    return body
      ? <article className="whitespace-pre-wrap text-sm leading-[1.7]" data-script-read-only>{body}</article>
      : <p className="text-sm text-[var(--mute)] text-center py-12">No script written yet.</p>;
  }
  if (!body && !hasOutline) {
    return (
      <div className="text-center py-12">
        <FileText className="w-10 h-10 mx-auto mb-3 text-[var(--mute)]" strokeWidth={1.5} />
        <p className="text-sm text-[var(--mute)] mb-3">No outline yet. Head to the <b>Plan</b> tab first.</p>
        <Link href={`/scripts/${scriptId}?tab=plan`} className="btn primary sm">Open Plan</Link>
      </div>
    );
  }
  if (!body) {
    return (
      <div className="text-center py-12">
        <FileText className="w-10 h-10 mx-auto mb-3 text-[var(--mute)]" strokeWidth={1.5} />
        <p className="text-sm text-[var(--mute)] mb-3">Outline is ready. Generate the full script now.</p>
        <form action={generateScriptAction}>
          <input type="hidden" name="scriptId" value={scriptId} />
          <SubmitButton className="btn primary">Generate script</SubmitButton>
        </form>
      </div>
    );
  }
  // Keyed on the row's updatedAt: a server rewrite (Humanize, Improve,
  // Regenerate, a restore) remounts the editor on the new text instead of the
  // next keystroke saving the old one back over it (VID-06).
  return <ScriptEditor key={version} scriptId={scriptId} initialBody={body} serverHash={bodyHash(body)} />;
}
