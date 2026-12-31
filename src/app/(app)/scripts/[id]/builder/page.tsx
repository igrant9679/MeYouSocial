import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";
import { ArrowLeft, ArrowRight, Search, Layers, Type, Image as ImageIcon, Zap, Target, FileText, Edit3, Download, Send, ListChecks, Check, RefreshCw } from "lucide-react";
import { requireMembership } from "@/lib/acl";
import { elsewhereOr404 } from "@/lib/record-elsewhere";
import { db } from "@/lib/db";
import { readJson } from "@/lib/db/json";
import { CopyButton } from "@/components/CopyButton";
import {
  setBuilderStepAction,
  setBuilderResearchDepthAction,
  addBuilderResearchItemAction,
  setBuilderFrameAction,
  suggestBuilderTitlesAction,
  pickBuilderTitleAction,
  suggestBuilderHooksAction,
  pickBuilderHookAction,
  setBuilderPayoffsAction,
  generateBuilderDraftAction,
  regenerateBuilderSectionAction,
  generateBuilderPublishAction,
} from "@/app/actions/builder";
import { RESEARCH_DEPTHS } from "@/lib/canvas/builder-const";
import { builderNeighbours, builderPrimary, builderSentence, builderStep, completedThrough as doneThrough } from "@/lib/video-tabs-view";

// MU-05 — Script Builder Classic. 10-step alternative to Canvas (..12).
// Since 2026-12-10 (the "Video's tabs" mock-ups): the ten steps run across the top, the step on screen below them, and
// ONE filled button — the step's own until the step is done, then Next (`builderPrimary`). Every step's form and action
// is the one it had; the decisions are pure in lib/video-tabs-view.ts.

const STEPS = [
  { n: 1,  label: "Research",  icon: Search },
  { n: 2,  label: "Frame",     icon: Layers },
  { n: 3,  label: "Title",     icon: Type },
  { n: 4,  label: "Thumbnail", icon: ImageIcon },
  { n: 5,  label: "Hook",      icon: Zap },
  { n: 6,  label: "Payoffs",   icon: Target },
  { n: 7,  label: "Draft",     icon: FileText },
  { n: 8,  label: "Edit",      icon: Edit3 },
  { n: 9,  label: "Export",    icon: Download },
  { n: 10, label: "Publish",   icon: Send },
];

type BuilderState = {
  step: number;
  research: { depth: keyof typeof RESEARCH_DEPTHS; items: { kind: string; ref: string; words: number; title?: string }[] };
  frame: { framework?: string; angle?: string; learningGoal?: string; emotionalGoal?: string };
  title: string;
  titleVariants: string[];
  thumbnailId?: string;
  hook: string;
  hookVariants: string[];
  payoffs: string[];
  sections: { title: string; content: string }[];
  publish?: { description?: string; tags?: string; metadata?: string };
};

export default async function BuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { workspace } = await requireMembership();
  const script = await db.script.findFirst({
    where: { id, channel: { workspaceId: workspace.id } },
    include: { channel: true, template: true, thumbnails: { take: 4, orderBy: { createdAt: "desc" } } },
  });
  if (!script) return elsewhereOr404(`/scripts/${id}/builder`);

  const state: BuilderState = readJson<BuilderState>(script.builderSteps ?? null, {
    step: 1,
    research: { depth: "intermediate", items: [] },
    frame: {},
    title: script.title,
    titleVariants: [],
    hook: "",
    hookVariants: [],
    payoffs: [],
    sections: [],
  });

  const completedThrough = doneThrough({
    researchItems: state.research.items.length,
    framed: !!(state.frame.framework || state.frame.angle),
    title: !!state.title,
    thumbnail: !!state.thumbnailId || script.thumbnails.length > 0,
    hook: !!state.hook,
    payoffs: state.payoffs.length,
    sections: state.sections.length,
    body: !!script.body,
  });
  const step = builderStep(state.step);
  const primary = builderPrimary(step, completedThrough);
  // The step's own main button is filled only while it is the page's one primary.
  const main = primary === "step" ? "btn primary" : "btn";
  const { prev, next } = builderNeighbours(step);

  return (
    <div className="flex flex-col gap-4" data-builder>
      <div className="flex flex-wrap items-center gap-3" data-page-head>
        <Link href={`/scripts/${id}`} className="btn sm flex items-center gap-1.5"><ArrowLeft className="w-3.5 h-3.5" aria-hidden /> Back to the script</Link>
        <h1 className="font-mono font-bold text-xl leading-tight m-0 line-clamp-1">{state.title || script.title}</h1>
        <span className="font-mono text-micro font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--zebra)] text-[var(--slate)]">Builder</span>
        <p className="text-sm text-[var(--mute)] m-0 flex-[1_1_18rem]" data-builder-sentence>{builderSentence(step, completedThrough)}</p>
      </div>

      {/* The ten steps, across the top. Each is the form it was in the old sidebar. */}
      <nav aria-label="Steps" className="card !p-2 grid grid-cols-2 sm:grid-cols-5 min-[1720px]:grid-cols-10 gap-1" data-builder-steps>
        {STEPS.map((s) => {
          const Icon = s.icon;
          const isActive = step === s.n;
          const isDone = completedThrough >= s.n;
          return (
            <form key={s.n} action={setBuilderStepAction}>
              <input type="hidden" name="scriptId" value={id} />
              <input type="hidden" name="step" value={s.n} />
              <button
                type="submit"
                aria-current={isActive ? "step" : undefined}
                className={"w-full flex items-center gap-2 px-2.5 min-h-11 rounded-lg text-sm font-semibold whitespace-nowrap transition " + (isActive ? "bg-[var(--ink)] text-[var(--bg)]" : "text-[var(--slate)] hover:bg-[var(--zebra)]")}
                data-builder-step={s.n}
              >
                <span className="w-6 h-6 rounded-full grid place-items-center shrink-0" style={{ background: isDone ? "var(--green-soft)" : isActive ? "var(--bg)" : "var(--zebra)", color: isDone ? "var(--green-on)" : "var(--ink)" }}>
                  {isDone ? <Check className="w-3.5 h-3.5" aria-label="done" /> : <Icon className="w-3.5 h-3.5" aria-hidden />}
                </span>
                <span className="text-left flex-1 truncate">{s.n}. {s.label}</span>
              </button>
            </form>
          );
        })}
      </nav>

      {/* The step on screen */}
      <section aria-label={STEPS[step - 1].label} className="card flex flex-col gap-4" data-builder-on={step}>
        <h2 className="font-mono font-bold text-lg m-0">{step}. {STEPS[step - 1].label}</h2>
        {step === 1  && <StepResearch scriptId={id} state={state} main={main} />}
        {step === 2  && <StepFrame scriptId={id} state={state} main={main} />}
        {step === 3  && <StepTitle scriptId={id} state={state} fallback={script.title} main={main} />}
        {step === 4  && <StepThumbnail scriptId={id} thumbnails={script.thumbnails} main={main} />}
        {step === 5  && <StepHook scriptId={id} state={state} main={main} />}
        {step === 6  && <StepPayoffs scriptId={id} state={state} main={main} />}
        {step === 7  && <StepDraft scriptId={id} state={state} main={main} />}
        {step === 8  && <StepEdit scriptId={id} main={main} />}
        {step === 9  && <StepExport scriptId={id} body={script.body ?? ""} />}
        {step === 10 && <StepPublish scriptId={id} state={state} main={main} />}

        {/* The step before and the step after, by name (the old Continue went forward only). */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--line)]">
          {prev && (
            <form action={setBuilderStepAction}>
              <input type="hidden" name="scriptId" value={id} />
              <input type="hidden" name="step" value={prev.n} />
              <SubmitButton className="btn flex items-center gap-1.5"><ArrowLeft className="w-3.5 h-3.5" aria-hidden /> {prev.label}</SubmitButton>
            </form>
          )}
          <span className="flex-1" />
          {next && (
            <form action={setBuilderStepAction}>
              <input type="hidden" name="scriptId" value={id} />
              <input type="hidden" name="step" value={next.n} />
              <SubmitButton className={(primary === "next" ? "btn primary" : "btn") + " flex items-center gap-1.5"} data-builder-next>{next.label} <ArrowRight className="w-3.5 h-3.5" aria-hidden /></SubmitButton>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}

// ── Step 1 — Research ───────────────────────────────────────────────────
function StepResearch({ scriptId, state, main }: { scriptId: string; state: BuilderState; main: string }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-[var(--mute)]">Attach research and pick a depth. Research depth caps how much external context the AI consults during the draft.</p>

      <form action={setBuilderResearchDepthAction} className="card">
        <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)] mb-2">Research depth</h3>
        <input type="hidden" name="scriptId" value={scriptId} />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {Object.entries(RESEARCH_DEPTHS).map(([k, v]) => (
            <label key={k} className={"border rounded-lg p-2.5 cursor-pointer text-center " + (state.research.depth === k ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--line)]")}>
              <input type="radio" name="depth" value={k} defaultChecked={state.research.depth === k} className="hidden" />
              <div className="text-sm font-semibold">{v.label}</div>
              <div className="text-micro font-mono text-[var(--mute)]">{v.words.toLocaleString()} word budget</div>
            </label>
          ))}
        </div>
        <div className="flex justify-end mt-2">
          <button type="submit" className="btn sm">Save depth</button>
        </div>
      </form>

      <form data-keep={`builder-source:${scriptId}`} action={addBuilderResearchItemAction} className="card">
        <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)] mb-2">Add a research item</h3>
        <input type="hidden" name="scriptId" value={scriptId} />
        <div className="flex flex-wrap gap-2 items-end">
          <select name="kind" className="border border-[var(--line-2)] rounded-lg p-2 text-sm">
            <option value="youtube">YouTube</option>
            <option value="web">Web URL</option>
            <option value="text">Pasted text</option>
            <option value="pdf">PDF (uploaded)</option>
          </select>
          <input name="title" placeholder="Title (optional)" aria-label="Title of the source" className="border border-[var(--line-2)] rounded-lg p-2 text-sm flex-1 min-w-[180px]" />
          <input name="ref" aria-label="Source link or text" required placeholder="URL or paste" className="border border-[var(--line-2)] rounded-lg p-2 text-sm flex-1 min-w-[200px] font-mono" />
          <SubmitButton className={main}>Add</SubmitButton>
        </div>
      </form>

      <ul className="m-0 p-0">
        {state.research.items.map((r, i) => (
          <li key={i} className="border-t border-[var(--line)] py-2 text-sm flex items-center gap-2">
            <span className="font-mono text-micro uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: "var(--accent-soft)", color: "var(--accent-on)" }}>{r.kind}</span>
            <span className="flex-1 truncate">{r.title ?? r.ref}</span>
            <span className="text-2xs text-[var(--mute)]">{r.words}w</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── Step 2 — Frame ──────────────────────────────────────────────────────
function StepFrame({ scriptId, state, main }: { scriptId: string; state: BuilderState; main: string }) {
  return (
    <form data-keep={`builder-frame:${scriptId}`} action={setBuilderFrameAction} className="flex flex-col gap-3 max-w-2xl">
      <input type="hidden" name="scriptId" value={scriptId} />
      <p className="text-sm text-[var(--mute)]">Choose a narrative framework, define your specific angle, and set goals.</p>
      <FormField name="framework" label="Narrative framework" defaultValue={state.frame.framework} placeholder="e.g. WHY-WHAT-HOW, 3-act, P-A-S, listicle" />
      <FormField name="angle" label="Specific angle" defaultValue={state.frame.angle} placeholder="What's the single most counter-intuitive take?" />
      <FormField name="learningGoal" label="Learning goal" defaultValue={state.frame.learningGoal} placeholder="By the end the viewer should understand…" />
      <FormField name="emotionalGoal" label="Emotional goal" defaultValue={state.frame.emotionalGoal} placeholder="The viewer should feel…" />
      <div><SubmitButton className={main}>Save the frame</SubmitButton></div>
    </form>
  );
}
function FormField({ name, label, defaultValue, placeholder }: { name: string; label: string; defaultValue?: string; placeholder?: string }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">{label}</span>
      <input name={name} defaultValue={defaultValue ?? ""} placeholder={placeholder} className="border border-[var(--line-2)] rounded-lg p-2 text-sm" />
    </label>
  );
}

// ── Step 3 — Title ──────────────────────────────────────────────────────
function StepTitle({ scriptId, state, fallback, main }: { scriptId: string; state: BuilderState; fallback: string; main: string }) {
  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <p className="text-sm text-[var(--mute)]">Pick a title. Generate variants or write your own.</p>

      <form data-keep={`builder-title:${scriptId}`} action={pickBuilderTitleAction} className="card flex flex-col gap-2">
        <input type="hidden" name="scriptId" value={scriptId} />
        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Working title</span>
          <input name="title" defaultValue={state.title || fallback} className="border border-[var(--line-2)] rounded-lg p-2 text-sm font-semibold" required />
        </label>
        <div><SubmitButton className={main}>Save the title</SubmitButton></div>
      </form>

      <form action={suggestBuilderTitlesAction} className="flex justify-between items-center">
        <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)]">AI suggestions</h3>
        <input type="hidden" name="scriptId" value={scriptId} />
        <SubmitButton className="btn sm" pendingText="Suggesting…">Suggest titles</SubmitButton>
      </form>

      {state.titleVariants.length > 0 && (
        <ul className="m-0 p-0">
          {state.titleVariants.map((t, i) => (
            <li key={i} className="border-t border-[var(--line)] py-2 flex items-center gap-2 text-sm">
              <span className="flex-1">{t}</span>
              <form action={pickBuilderTitleAction}>
                <input type="hidden" name="scriptId" value={scriptId} />
                <input type="hidden" name="title" value={t} />
                <button type="submit" className="btn sm">Use</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Step 4 — Thumbnail ──────────────────────────────────────────────────
function StepThumbnail({ scriptId: _, thumbnails, main }: { scriptId: string; thumbnails: { id: string; title: string | null; renderUrl: string | null; concepts: string }[]; main: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-[var(--mute)]">Make a thumbnail under Thumbnails, then come back: the newest four show here.</p>
      <Link href="/thumbnails" className={main + " w-fit"}>Open Thumbnails</Link>
      {thumbnails.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mt-3">
          {thumbnails.map((t) => {
            const concepts = readJson<{ url: string }[]>(t.concepts, []);
            const url = t.renderUrl ?? concepts[0]?.url;
            return (
              <div key={t.id} className="border border-[var(--line)] rounded-lg overflow-hidden">
                {url && (/* eslint-disable-line @next/next/no-img-element */ <img src={url} alt={t.title ?? ""} className="w-full aspect-video object-cover" />)}
                <div className="p-2 text-xs">{t.title ?? "Untitled"}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Step 5 — Hook ───────────────────────────────────────────────────────
function StepHook({ scriptId, state, main }: { scriptId: string; state: BuilderState; main: string }) {
  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <p className="text-sm text-[var(--mute)]">Pick an opening hook that delivers on the title.</p>

      <form data-keep={`builder-hook:${scriptId}`} action={pickBuilderHookAction} className="card flex flex-col gap-2">
        <input type="hidden" name="scriptId" value={scriptId} />
        <label className="flex flex-col gap-1">
          <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Selected hook</span>
          <textarea name="hook" defaultValue={state.hook} rows={3} className="border border-[var(--line-2)] rounded-lg p-2 text-sm" required />
        </label>
        <div><SubmitButton className={main}>Save the hook</SubmitButton></div>
      </form>

      <form action={suggestBuilderHooksAction} className="flex justify-between items-center">
        <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)]">AI suggestions</h3>
        <input type="hidden" name="scriptId" value={scriptId} />
        <SubmitButton className="btn sm" pendingText="Suggesting…">Suggest hooks</SubmitButton>
      </form>

      {state.hookVariants.length > 0 && (
        <ul className="m-0 p-0 flex flex-col gap-2">
          {state.hookVariants.map((h, i) => (
            <li key={i} className="border border-[var(--line)] rounded-lg p-3 flex items-start gap-2 text-sm">
              <span className="flex-1 whitespace-pre-wrap">{h}</span>
              <form action={pickBuilderHookAction}>
                <input type="hidden" name="scriptId" value={scriptId} />
                <input type="hidden" name="hook" value={h} />
                <button type="submit" className="btn sm">Use</button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Step 6 — Payoffs ────────────────────────────────────────────────────
function StepPayoffs({ scriptId, state, main }: { scriptId: string; state: BuilderState; main: string }) {
  return (
    <form data-keep={`builder-payoffs:${scriptId}`} action={setBuilderPayoffsAction} className="flex flex-col gap-3 max-w-2xl">
      <input type="hidden" name="scriptId" value={scriptId} />
      <p className="text-sm text-[var(--mute)]">List the 3-8 key information payoffs your video will deliver, in order.</p>
      <textarea name="payoffs" aria-label="Payoffs" rows={10} defaultValue={state.payoffs.join("\n")} placeholder="One payoff per line, e.g.\nWhy this approach typically fails\nThe 80/20 of what works\nA simple test you can run today" className="border border-[var(--line-2)] rounded-lg p-2 text-sm font-mono" />
      <div><SubmitButton className={main}>Save the payoffs</SubmitButton></div>
    </form>
  );
}

// ── Step 7 — Draft ──────────────────────────────────────────────────────
function StepDraft({ scriptId, state, main }: { scriptId: string; state: BuilderState; main: string }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-[var(--mute)]">Generate the full script section-by-section. Regenerate any section without affecting the others.</p>
      <form action={generateBuilderDraftAction}>
        <input type="hidden" name="scriptId" value={scriptId} />
        <SubmitButton className={main}>{state.sections.length > 0 ? "Regenerate full draft" : "Generate full draft"}</SubmitButton>
      </form>

      {state.sections.map((s, i) => (
        <section key={i} className="card">
          <div className="flex items-center mb-2">
            <h3 className="font-mono font-bold text-sm">{s.title}</h3>
            <span className="flex-1" />
            <form action={regenerateBuilderSectionAction}>
              <input type="hidden" name="scriptId" value={scriptId} />
              <input type="hidden" name="index" value={i} />
              <SubmitButton className="btn sm flex items-center gap-1.5" pendingText="Rewriting…"><RefreshCw className="w-3.5 h-3.5" /> Regenerate</SubmitButton>
            </form>
          </div>
          <pre className="text-sm whitespace-pre-wrap font-sans leading-[1.6]">{s.content}</pre>
        </section>
      ))}
    </div>
  );
}

// ── Step 8 — Edit ───────────────────────────────────────────────────────
function StepEdit({ scriptId, main }: { scriptId: string; main: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-[var(--mute)]">Polish the words in the script&apos;s own editor: Improve, Humanize, find and replace, autosave.</p>
      <Link href={`/scripts/${scriptId}?tab=script`} className={main + " w-fit"}>Open the script&apos;s editor</Link>
    </div>
  );
}

// ── Step 9 — Export ─────────────────────────────────────────────────────
function StepExport({ scriptId, body }: { scriptId: string; body: string }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-[var(--mute)]">Export the finished script.</p>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={body} label="Copy to clipboard" />
        <a href={`/api/scripts/${scriptId}/export?format=docx`} className="btn">Download .docx</a>
        <a href={`/api/scripts/${scriptId}/export?format=pdf`}  className="btn">Download .pdf</a>
        <Link href={`/teleprompter/${scriptId}`} className="btn">Teleprompter</Link>
      </div>
    </div>
  );
}

// ── Step 10 — Publish ───────────────────────────────────────────────────
function StepPublish({ scriptId, state, main }: { scriptId: string; state: BuilderState; main: string }) {
  return (
    <div className="flex flex-col gap-3 max-w-2xl">
      <p className="text-sm text-[var(--mute)]">Generate YouTube tags, description, and metadata.</p>
      <form action={generateBuilderPublishAction}>
        <input type="hidden" name="scriptId" value={scriptId} />
        <SubmitButton className={main}>{state.publish?.description ? "Regenerate" : "Generate description, tags & metadata"}</SubmitButton>
      </form>
      {state.publish?.description && (
        <>
          <div className="card">
            <h3 className="font-mono text-xs uppercase tracking-wider text-[var(--mute)] mb-2 flex items-center gap-2"><ListChecks className="w-3.5 h-3.5" /> Generated metadata</h3>
            <pre className="text-xs font-mono whitespace-pre-wrap leading-[1.5]">{state.publish.description}</pre>
            <div className="flex justify-end mt-2"><CopyButton text={state.publish.description} /></div>
          </div>
          <Link href={`/scripts/${scriptId}/publish`} className="btn">Full publish dashboard →</Link>
        </>
      )}
    </div>
  );
}
