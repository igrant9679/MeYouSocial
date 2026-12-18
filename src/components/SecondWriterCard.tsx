import { PenLine } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { ModelOptions } from "@/components/ModelOptions";
import { DialNote } from "@/components/DialNote";
import { secondWriterChoices } from "@/lib/llm";
import { PROVIDER_LABEL, modelLabel } from "@/lib/llm/models";
import { SECOND_WRITER_KEY, SECOND_WRITER_PROVIDERS, lastCover, readSecondWriter } from "@/lib/llm/second-writer";
import { lastSettingChanges, type DialChange } from "@/lib/setting-history";
import { formatZonedMoment } from "@/lib/zoned-dates";
import { saveSecondWriterAction } from "@/app/actions/model-tiers";

// Settings → Workspace: the second writer (roadmap step 3b, lib/llm/second-writer.ts). Every rule is in that file and
// in the router; this card reads and draws.

export async function SecondWriterCard({ workspaceId, timeZone }: { workspaceId: string; timeZone: string }) {
  const [current, choices, changes, covers] = await Promise.all([
    readSecondWriter(workspaceId),
    secondWriterChoices(workspaceId),
    lastSettingChanges(workspaceId, [SECOND_WRITER_KEY]).catch(() => new Map<string, DialChange>()),
    Promise.all(["anthropic", "google", "deepseek", "openrouter"].map(async (p) => ({ provider: p, cover: await lastCover(workspaceId, p).catch(() => null) }))),
  ]);
  const anyOwn = choices.some((m) => m.keyed);
  const lastWrote = covers.filter((c) => c.cover).sort((a, b) => Date.parse(b.cover!.at) - Date.parse(a.cover!.at))[0];
  const select = "border border-[var(--line-2)] rounded-lg p-2 text-sm w-full min-w-0 md:max-w-md";

  return (
    <form id="second-writer" action={saveSecondWriterAction} className="card flex flex-col gap-3 mt-3 scroll-mt-20" data-second-writer={current || "none"}>
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--blue-soft)", color: "var(--blue-on)" }}>
          <PenLine className="w-5 h-5" strokeWidth={2.25} />
        </span>
        <div>
          <h2 className="font-mono font-bold text-sm leading-tight m-0">A second writer</h2>
          <p className="text-xs text-[var(--mute)] m-0 mt-0.5">
            When a model is refused — out of credits, over its quota, a rejected key, or a model its provider no longer offers — the same request goes to
            this one instead of waiting. The Inbox still says which was refused and why. It runs only on this workspace&apos;s own keys (or one shared with it), never the platform&apos;s.
          </p>
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-micro font-mono uppercase tracking-wider text-[var(--mute)]">Second writer</span>
        <select key={`second:${current}`} name="secondModel" defaultValue={current} className={select}>
          <option value="">None — a refused model&apos;s work waits</option>
          <ModelOptions choices={choices} current={current} />
        </select>
        {!anyOwn && (
          <span className="text-2xs" style={{ color: "var(--amber-on)" }}>
            This workspace has no {SECOND_WRITER_PROVIDERS.map((p) => PROVIDER_LABEL[p] ?? p).join(", ").replace(/, ([^,]*)$/, " or $1")} key of its own yet — add one under Settings → Keys to pick a second writer.
          </span>
        )}
        <span className="text-2xs text-[var(--mute)]">
          Picking one makes one short test call on this workspace&apos;s key. Best from another provider than your main model: a provider out of credits refuses all its models alike.
        </span>
        <DialNote change={changes.get(SECOND_WRITER_KEY)} timeZone={timeZone} fmt={(v) => (v ? modelLabel(v) : "none")} />
        {lastWrote?.cover && (
          <span className="text-2xs text-[var(--mute)]" data-second-writer-last>
            Last wrote in {PROVIDER_LABEL[lastWrote.provider] ?? lastWrote.provider}&apos;s place: {formatZonedMoment(new Date(lastWrote.cover.at), timeZone)} ({modelLabel(lastWrote.cover.model)}).
          </span>
        )}
      </label>

      <div className="flex justify-end"><SubmitButton className="btn">Save second writer</SubmitButton></div>
    </form>
  );
}
