import { durationSeconds } from "@/lib/canvas/duration";
import { articleOfScript } from "@/lib/article-script";
import { spokenWords } from "@/lib/script-outline";
import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ArrowLeft, PenLine, FileText, ListTree, Bot, Clapperboard, ChevronDown, MessageCircle, History } from "lucide-react";
import { ShotList } from "@/components/ShotList";
import { requireMembership, canEdit } from "@/lib/acl";
import { elsewhereOr404 } from "@/lib/record-elsewhere";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { inheritedModelNote, modelChoices, resolveUsableModel } from "@/lib/llm";
import { modelLabel } from "@/lib/llm/models";
import { ModelOptions } from "@/components/ModelOptions";
import { MarkdownMessage } from "@/components/MarkdownMessage";
import { ScriptEditor } from "./ScriptEditor";
import { ScriptOutline } from "./ScriptOutline";
import { bodyHash } from "@/lib/blog-gates";
import { StartOverButton } from "./StartOverButton";
import { AgentPanel } from "./AgentPanel";
import { StreamButton } from "./StreamButton";
import { ScriptClaims } from "@/components/ScriptClaims";
import { scriptSays } from "@/lib/script-claims-run";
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
import { chatSummary, foldFromAddress, headButtons, settingsLine, versionsSummary, viewFromAddress, viewHref, wordsLine, workflowName, type View } from "@/lib/video-view";

// MU-04 — Script Canvas. Since 2026-12-09 (the "Script" mock-up, the owner's "Build Video") ONE page: the words first,
// in a card whose toolbar picks the part (Plan · Script · Shots); beside them the outline, the chat and the versions,
// folded one under another. The head line holds the agent, ONE filled button (Publish once there are words, else the
// agent) and More (Cut a Short, Track in production, Builder mode, Start over). Title and settings fold under the head.
// A script with words opens on them, one without on its plan; old `?tab=` addresses still open what they named
// (`viewFromAddress`, `foldFromAddress`). Every control is the old page's, under its old condition (`headButtons`).

export default async function CanvasPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; open?: string }>;
}) {
  const { id } = await params;
  const { tab, open } = await searchParams;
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
  const [templates, voiceProfiles, chatCount, versionCount] = await Promise.all([
    db.template.findMany({ where: { OR: [{ channelId: script.channelId }, { channelId: null }] }, orderBy: { name: "asc" } }),
    db.voiceProfile.findMany({ where: { channelId: script.channelId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }),
    script.chat ? db.chatMessage.count({ where: { chatId: script.chat.id } }) : Promise.resolve(0),
    db.scriptVersion.count({ where: { scriptId: script.id } }),
  ]);
  const hasBody = !!script.body;
  // E-VID-09: the Shots part lists what the script asks to be filmed.
  const activeTab: View = viewFromAddress(tab, hasBody);
  const fold = foldFromAddress(tab, open);
  const latest = script.agentRuns[0];
  const inFlight = !!latest && (latest.status === "queued" || latest.status === "running");
  const head = headButtons({ editor, hasBody, agentInFlight: inFlight, isShort: !!script.cutFromId });
  const [choices, inherited] = await Promise.all([
    modelChoices(workspace.id),
    // The channel's own model by name; with none, what the workspace's default (or each job's tier) means here.
    script.channel.defaultModel ? resolveUsableModel(script.channel.defaultModel, workspace.id).then(modelLabel) : inheritedModelNote(workspace.id),
  ]);
  // E-VID-11: Shorts cut from this script, each with its storyboard.
  const shorts = await db.script.findMany({ where: { cutFromId: script.id, channel: { workspaceId: workspace.id } }, select: { id: true, title: true }, orderBy: { createdAt: "desc" }, take: 6 });
  const shortBoards = shorts.length ? await db.videoRender.findMany({ where: { workspaceId: workspace.id, scriptId: { in: shorts.map((s) => s.id) } }, select: { id: true, scriptId: true } }) : [];
  const fromArticle = await articleOfScript(workspace.id, script.id);
  const cutFrom = script.cutFromId ? await db.script.findFirst({ where: { id: script.cutFromId, channel: { workspaceId: workspace.id } }, select: { id: true, title: true } }) : null;
  // What the folded settings line says: the saved model, template and voice, worded as their pickers word them.
  const settingsModel = script.model ? (choices.find((m) => m.id === script.model)?.label ?? modelLabel(script.model)) : `Channel default (${inherited})`;
  const settingsTemplate = script.template?.name ?? "None";
  const savedVoice = voiceProfiles.find((v) => v.id === script.voiceProfileId);
  const settingsVoice = savedVoice ? `${savedVoice.label}${savedVoice.isDefault ? " (default)" : ""}` : "Channel default";

  // The part picker: three links, the one shown pressed.
  const picker = (
    <nav role="group" aria-label="Part of the script" className="inline-flex border border-[var(--line-2)] rounded-lg overflow-hidden" data-script-parts>
      {([["plan", "Plan", ListTree], ["script", "Script", FileText], ["shots", "Shots", Clapperboard]] as const).map(([v, label, Icon]) => (
        <Link
          key={v}
          href={viewHref(script.id, v)}
          scroll={false}
          aria-current={activeTab === v ? "page" : undefined}
          className="inline-flex items-center gap-1.5 min-h-9 px-3 text-xs font-bold no-underline border-l first:border-l-0 border-[var(--line-2)]"
          style={activeTab === v ? { background: "var(--ink)", color: "var(--bg)" } : { color: "var(--slate)" }}
          data-script-part={v}
        >
          <Icon className="w-3.5 h-3.5" aria-hidden /> {label}
        </Link>
      ))}
    </nav>
  );

  // What the words state and nobody gave their writer (2026-12-31): read here, whoever wrote them; not while a run is writing them.
  // The title is read before there are words too: the agent would write the script on it.
  const all = activeTab !== "shots" && !inFlight ? await scriptSays(workspace.id, script.id) : null;
  const says = all && activeTab === "plan" ? { ...all, claims: [] } : all;

  // Over the words: the agent's progress, and who last wrote this part (E-VID-13; nothing for text written before stamps existed).
  const above = (
    <>
      {latest && <AgentPanel scriptId={script.id} runId={latest.id} initialStatus={latest.status} />}
      {says && <ScriptClaims scriptId={script.id} says={says} editor={editor} written={hasBody} />}
      {activeTab !== "shots" && (activeTab === "plan" ? script.outlineBy : script.bodyBy) && (
        <div className="flex justify-end" data-provenance-row>
          <ProvenanceChip stamp={activeTab === "plan" ? script.outlineBy : script.bodyBy} what={activeTab === "plan" ? "outline" : "script"} timeZone={tz} />
        </div>
      )}
    </>
  );

  // Under the outline: the chat and the versions, each folded.
  const folds = (
    <>
      <details className="card !p-0" open={fold === "chat"} data-script-chat>
        <summary className="cursor-pointer list-none flex flex-wrap items-center gap-2 px-3.5 py-3 min-h-12">
          <MessageCircle className="w-4 h-4 text-[var(--mute)]" aria-hidden />
          <span className="text-sm font-semibold">Chat about this script</span>
          <span className="flex-1 text-2xs text-[var(--mute)]">{chatSummary(!!script.chat, chatCount)}</span>
          <ChevronDown className="w-4 h-4 text-[var(--mute)]" aria-hidden />
        </summary>
        <div className="px-3.5 pb-3.5 flex flex-col gap-2 text-sm border-t border-[var(--line)] pt-3">
          {script.chat ? (
            <>
              {script.chat.messages.length === 0 && <p className="text-xs text-[var(--mute)] m-0">No chat yet — open the full chat to brainstorm with this script as context.</p>}
              {chatCount > script.chat.messages.length && <p className="text-2xs text-[var(--mute)] m-0">The {script.chat.messages.length} newest of {chatCount}.</p>}
              {[...script.chat.messages].reverse().map((m) => (
                <div key={m.id} className={"flex " + (m.role === "user" ? "justify-end" : "")}>
                  <div className={"rounded-2xl px-3 py-2 max-w-[90%] " + (m.role === "user" ? "bg-[var(--accent-strong)] text-white text-xs whitespace-pre-wrap" : "bg-[var(--zebra)] border border-[var(--line)] text-xs")}>
                    {/* User bubbles stay plain text — only the model's replies render as markdown. */}
                    {m.role === "user" ? m.content : <MarkdownMessage content={m.content} className="text-xs" />}
                  </div>
                </div>
              ))}
              <Link href={`/chat/${script.chat.id}`} className="text-xs font-semibold underline">Open in the full chat</Link>
            </>
          ) : (
            <p className="text-xs text-[var(--mute)] m-0">No chat thread linked to this script yet.</p>
          )}
        </div>
      </details>

      <details className="card !p-0" open={fold === "versions"} data-script-versions>
        <summary className="cursor-pointer list-none flex flex-wrap items-center gap-2 px-3.5 py-3 min-h-12">
          <History className="w-4 h-4 text-[var(--mute)]" aria-hidden />
          <span className="text-sm font-semibold">Versions</span>
          <span className="flex-1 text-2xs text-[var(--mute)]">{versionsSummary(versionCount)}</span>
          <ChevronDown className="w-4 h-4 text-[var(--mute)]" aria-hidden />
        </summary>
        <div className="px-3.5 pb-3.5 border-t border-[var(--line)] pt-3 text-xs">
          <p className="m-0">Each run of the agent and each rewrite keeps the words before it. {versionCount > 0 && <Link href={`/scripts/${script.id}/versions`} className="underline" data-compare-versions>Compare any two versions, or one with the current text</Link>}</p>
          {script.versions.length > 0 && (
            <ul className="m-0 p-0 mt-2 flex flex-col gap-1 list-none">
              {script.versions.map((v) => (
                <li key={v.id}>
                  {/* Each snapshot can be read and put back (a restore keeps the current text as a snapshot first). */}
                  <details>
                    <summary className="flex items-center gap-2 text-[var(--mute)] cursor-pointer">
                      <span className="font-mono whitespace-nowrap">{formatZonedMoment(new Date(v.createdAt), tz)}</span>
                      <span className="truncate flex-1">{v.label}</span>
                      <span className="text-micro whitespace-nowrap">({v.body ? `${v.wordCount} w` : "outline"})</span>
                    </summary>
                    <div className="mt-1 mb-2">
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
          )}
          {versionCount > script.versions.length && <p className="m-0 mt-2 text-2xs text-[var(--mute)]">The {script.versions.length} newest of {versionCount}; every one is on the compare page.</p>}
        </div>
      </details>
    </>
  );

  const editing = activeTab === "script" && editor && hasBody;

  return (
    <div className="flex flex-col gap-3" data-script-page>
      <Link href={`/channels/${script.channelId}/scripts`} className="self-start inline-flex items-center gap-1 min-h-8 text-xs font-semibold text-[var(--mute)] hover:text-[var(--accent-on)]" data-script-back>
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden /> Scripts
      </Link>

      {/* The head line: the title, what it is, the agent, ONE filled button, More. */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2" data-script-head>
        <h1 className="font-mono font-bold text-xl leading-tight m-0 min-w-0 break-words">{script.title}</h1>
        <span className="tag" data-script-kind>{workflowName(script.workflow)} · {script.channel.name}</span>
        <span className="flex-1" />
        {!editor && <span className="text-2xs text-[var(--mute)]" data-read-only>Read-only — an editor can change this script.</span>}
        {head.more.length > 0 && (
          <details className="relative" data-script-more>
            <summary className="btn cursor-pointer list-none inline-flex items-center gap-1">More <ChevronDown className="w-4 h-4" aria-hidden /></summary>
            <div role="menu" aria-label="More" className="absolute right-0 z-30 mt-1 p-1.5 card !shadow-lg flex flex-col w-72 max-w-[calc(100vw-2rem)] text-xs">
              {head.more.map((k) => {
                switch (k) {
                  case "cutShort":
                    // E-VID-11: a 30–60 s vertical version, as its own script and storyboard.
                    return (
                      <form key={k} action={cutShortAction} role="none">
                        <input type="hidden" name="scriptId" value={script.id} />
                        <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Cutting…" data-more-entry={k}>
                          <span className="font-semibold">Cut a Short</span>
                          <span className="text-2xs text-[var(--mute)] font-normal">A 30–60 second vertical script and its storyboard, ready to render</span>
                        </SubmitButton>
                      </form>
                    );
                  case "track":
                    // Promote into a tracked Content Project.
                    return (
                      <form key={k} action={promoteScriptAction} role="none">
                        <input type="hidden" name="scriptId" value={script.id} />
                        <SubmitButton role="menuitem" className={MENU_ITEM} pendingText="Opening…" data-more-entry={k}>
                          <span className="font-semibold">Track in production</span>
                          <span className="text-2xs text-[var(--mute)] font-normal">Its project on the production board</span>
                        </SubmitButton>
                      </form>
                    );
                  case "builder":
                    return (
                      <Link key={k} role="menuitem" href={`/scripts/${script.id}/builder`} className={MENU_ITEM + " no-underline text-[var(--ink)]"} data-more-entry={k}>
                        <span className="font-semibold">Builder mode</span>
                        <span className="text-2xs text-[var(--mute)] font-normal">The 10-step script builder</span>
                      </Link>
                    );
                  case "startOver":
                    return <StartOverButton key={k} scriptId={script.id} hasBody={hasBody} className={MENU_ITEM} />;
                }
              })}
            </div>
          </details>
        )}
        {/* The agent: hidden while a run is in flight. */}
        {head.run && (
          <form action={launchAgentAction}>
            <input type="hidden" name="scriptId" value={script.id} />
            <SubmitButton className={(head.primary === "run" ? "btn primary" : "btn") + " flex items-center gap-1.5"} title="Run the automated research+outline+script+QA pipeline" pendingText="Starting the Agent…" data-run-agent>
              <Bot className="w-4 h-4" aria-hidden /> {head.run}
            </SubmitButton>
          </form>
        )}
        {head.publish && (
          <Link href={`/scripts/${script.id}/publish`} className={(head.primary === "publish" ? "btn primary" : "btn") + " inline-flex items-baseline gap-1.5"} title="Export, teleprompter, promo assets" data-script-publish>
            Publish <span className="text-2xs font-semibold opacity-85">export, teleprompter</span>
          </Link>
        )}
      </div>

      {(shorts.length > 0 || cutFrom || fromArticle) && (
        <p className="text-2xs text-[var(--mute)] m-0" data-shorts="">
          {fromArticle && <>Written from the article <Link href={`/blog/${fromArticle.id}`} className="underline" data-from-article>{fromArticle.title}</Link>. </>}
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

      {/* Title and settings, folded to one line: the saved model, template and voice, worded as their pickers word them. */}
      {editor && (
        <details className="card !p-0" open={fold === "settings"} data-script-settings>
          <summary className="cursor-pointer list-none flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-3 min-h-12">
            <span className="text-sm font-semibold">Title and settings</span>
            <span className="flex-[1_1_16rem] text-2xs text-[var(--mute)]" data-settings-line>{settingsLine(settingsModel, settingsTemplate, settingsVoice)}</span>
            <ChevronDown className="w-4 h-4 text-[var(--mute)]" aria-hidden />
          </summary>
          <form action={updateScriptSettingsAction} className="flex flex-wrap items-end gap-2.5 px-3.5 pb-3.5 pt-3 border-t border-[var(--line)]">
            <input type="hidden" name="scriptId" value={script.id} />
            <input type="hidden" name="tab" value={activeTab} />
            <label className="flex-[2_1_18rem] flex flex-col gap-1 text-xs font-semibold">
              Title
              <input name="title" defaultValue={script.title} required maxLength={200} className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal w-full" />
            </label>
            <label className="flex-[1_1_11rem] flex flex-col gap-1 text-xs font-semibold">
              Model
              {/* Keyed on the saved value: React 19 resets a form after its action, and an
                  unkeyed select snapped back to its first value — "the voice doesn't save" (tracker #9). */}
              <select key={`model-${script.model ?? ""}`} name="model" defaultValue={script.model ?? ""} className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal">
                <option value="">Channel default ({inherited})</option>
                <ModelOptions choices={choices} current={script.model} />
              </select>
            </label>
            <label className="flex-[1_1_9rem] flex flex-col gap-1 text-xs font-semibold">
              Template
              <select key={`tpl-${script.templateId ?? ""}`} name="templateId" defaultValue={script.templateId ?? ""} className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal">
                <option value="">None</option>
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <label className="flex-[1_1_11rem] flex flex-col gap-1 text-xs font-semibold">
              Voice
              <select key={`voice-${script.voiceProfileId ?? ""}`} name="voiceProfileId" defaultValue={script.voiceProfileId ?? ""} className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal">
                <option value="">Channel default</option>
                {voiceProfiles.map((v) => (
                  <option key={v.id} value={v.id}>{v.label}{v.isDefault ? " (default)" : ""}</option>
                ))}
              </select>
            </label>
            <SubmitButton className="btn" pendingText="Saving…">Save</SubmitButton>
            {/* Templates are viewed and edited on the channel (tracker #3 — they were hard to find). */}
            <Link href={`/channels/${script.channelId}/templates`} className="text-xs font-semibold underline min-h-10 inline-flex items-center">Edit templates</Link>
          </form>
        </details>
      )}

      {editing ? (
        // Keyed on the row's updatedAt: a server rewrite (Humanize, Improve, Regenerate, a restore) remounts the
        // editor on the new text instead of the next keystroke saving the old one back over it (VID-06).
        <ScriptEditor key={script.updatedAt.getTime()} scriptId={script.id} initialBody={script.body ?? ""} serverHash={bodyHash(script.body ?? "")} picker={picker} above={above} aside={folds} />
      ) : (
        <div className="grid grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start" data-script-columns>
          <section aria-label="The script" className="card !p-0 min-w-0 flex flex-col" data-script-main>
            <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-[var(--line)]" data-script-toolbar>
              {picker}
              <span className="text-xs font-semibold text-[var(--slate)]" data-words-line>{wordsLine(script.wordCount, durationSeconds(spokenWords(script.body ?? "")))}</span>
            </div>
            <div className="p-4 flex flex-col gap-3">
              {above}
              {activeTab === "shots" ? (
                <ShotList workspaceId={workspace.id} scriptId={script.id} body={script.body ?? ""} editor={editor} />
              ) : activeTab === "plan" ? (
                <PlanTab script={{ id: script.id, outline }} hasBody={hasBody} editor={editor} />
              ) : (
                <ScriptTab scriptId={script.id} body={script.body ?? ""} hasOutline={!!outline.markdown} editor={editor} />
              )}
            </div>
          </section>
          <aside aria-label="Outline, chat and versions" className="min-w-0 flex flex-col gap-3" data-script-aside>
            <ScriptOutline body={script.body ?? ""} jumpHref={editor && hasBody ? viewHref(script.id, "script") : undefined} />
            {folds}
          </aside>
        </div>
      )}
    </div>
  );
}

const MENU_ITEM = "w-full text-left px-2.5 py-1.5 rounded-md hover:bg-[var(--panel)] focus:bg-[var(--panel)] outline-none flex flex-col";

function PlanTab({ script, hasBody, editor }: { script: { id: string; outline: { questions?: Record<string, string>; markdown?: string } }; hasBody: boolean; editor: boolean }) {
  if (!editor) {
    // The plan as text for a viewer (E-VID-12): the answers and the outline, nothing to press.
    const q = script.outline.questions ?? {};
    const answers = ([["takeaway", "One main takeaway"], ["concerns", "What worries the audience?"], ["points", "Key points to cover"], ["action", "Desired viewer action"]] as const).filter(([k]) => q[k]);
    return (
      <div className="flex flex-col gap-4">
        <div>
          <h3 className="font-mono font-bold text-sm mb-2 flex items-center gap-2"><ListTree className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> Planning questions</h3>
          {answers.length ? (
            <dl className="m-0 grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              {answers.map(([k, label]) => <div key={k}><dt className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{label}</dt><dd className="m-0 whitespace-pre-wrap">{q[k]}</dd></div>)}
            </dl>
          ) : <p className="text-sm text-[var(--mute)] m-0">Not answered yet.</p>}
        </div>
        <div className="border-t border-[var(--line)] pt-4">
          <h3 className="font-mono font-bold text-sm mb-2 flex items-center gap-2"><PenLine className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> Outline</h3>
          {script.outline.markdown ? <pre className="whitespace-pre-wrap text-sm font-mono leading-[1.6] m-0">{script.outline.markdown}</pre> : <p className="text-sm text-[var(--mute)] m-0">No outline yet.</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {/* Planning questions */}
      <form data-keep={`plan:${script.id}`} action={savePlanQuestionsAction}>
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
      <div className="border-t border-[var(--line)] pt-4">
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
            <form data-keep={`script-outline:${script.id}`} action={saveOutlineAction} className="flex flex-col gap-2">
              <input type="hidden" name="scriptId" value={script.id} />
              <textarea
                name="markdown" aria-label="Outline"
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
              <Link href={`/scripts/${script.id}?tab=script`} className="btn sm">View the script</Link>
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

function ScriptTab({ scriptId, body, hasOutline, editor }: { scriptId: string; body: string; hasOutline: boolean; editor: boolean }) {
  // A viewer reads the script (E-VID-12) — the editor autosaves, so it isn't theirs to open.
  if (!editor) {
    return body
      ? <article className="whitespace-pre-wrap text-sm leading-[1.7]" data-script-read-only>{body}</article>
      : <p className="text-sm text-[var(--mute)] text-center py-12">No script written yet.</p>;
  }
  // An editor with words gets ScriptEditor (the page draws it); here are the two ways a script has none yet.
  if (!hasOutline) {
    return (
      <div className="text-center py-12">
        <FileText className="w-10 h-10 mx-auto mb-3 text-[var(--mute)]" strokeWidth={1.5} />
        <p className="text-sm text-[var(--mute)] mb-3">No outline yet. Answer the planning questions under <b>Plan</b> first, or run the agent.</p>
        <Link href={`/scripts/${scriptId}?tab=plan`} className="btn sm">Open Plan</Link>
      </div>
    );
  }
  return (
    <div className="text-center py-12">
      <FileText className="w-10 h-10 mx-auto mb-3 text-[var(--mute)]" strokeWidth={1.5} />
      <p className="text-sm text-[var(--mute)] mb-3">Outline is ready. Generate the full script now.</p>
      <form action={generateScriptAction}>
        <input type="hidden" name="scriptId" value={scriptId} />
        <SubmitButton className="btn">Generate script</SubmitButton>
      </form>
    </div>
  );
}
