import Link from "next/link";
import { Share2 } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { shareSettingsAction, stopSettingsShareAction } from "@/app/actions/settings-shares";
import { shareTargets } from "@/lib/key-shares";
import { SETTINGS_GROUPS } from "@/lib/settings-groups";
import { groupWords, settingsShares, type SettingsShareRow } from "@/lib/settings-shares";
import { formatDay } from "@/lib/zoned-dates";

// Settings → Workspace: the choices this workspace shares with another one of the same company, and those it uses from
// one (lib/settings-shares.ts has every rule; this card reads and draws).

export async function SharedSettingsCard({ workspaceId, userId, timeZone }: { workspaceId: string; userId: string; timeZone: string }) {
  const [{ given, taken }, targets, words] = await Promise.all([settingsShares(workspaceId), shareTargets(userId, workspaceId), groupWords(workspaceId)]);
  const held = new Map(taken.filter((t) => !t.otherDeleted).map((t) => [t.group, t.other]));
  const free = SETTINGS_GROUPS.filter((g) => !held.has(g.id));
  return (
    <section id="shared-settings" className="card mt-3 scroll-mt-20 text-xs flex flex-col gap-3" data-shared-settings>
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: "var(--teal-soft)", color: "var(--teal-on)" }}>
          <Share2 className="w-5 h-5" strokeWidth={2.25} aria-hidden />
        </span>
        <div>
          <h2 className="font-mono font-bold text-sm leading-tight m-0">Settings shared between workspaces</h2>
          <p className="text-[var(--mute)] m-0 mt-0.5 leading-relaxed">
            For products or subsidiaries of the same company. The other workspace uses what is set here, and a change here reaches
            it at once. Its own settings are kept and count again when the sharing stops. Social accounts are shared under{" "}
            <Link href="/admin/connections#shared-accounts" className="underline">Connections</Link>, and keys under{" "}
            <Link href="/admin/api-keys" className="underline">Keys</Link>.
          </p>
        </div>
      </div>

      {taken.length > 0 && <Shares title="Used here, set in another workspace" rows={taken} zone={timeZone} taken />}
      {given.length > 0 && <Shares title="Shared from here" rows={given} zone={timeZone} />}

      {targets.length === 0 ? (
        <p className="text-[var(--mute)] m-0">Settings can be shared only with another workspace where you are an admin too, and you aren&apos;t an admin of any other.</p>
      ) : free.length === 0 ? (
        <p className="text-[var(--mute)] m-0">Everything that can be shared comes from another workspace here, so it is shared from there.</p>
      ) : (
        <form action={shareSettingsAction} className="flex flex-col gap-2.5 pt-2 border-t border-[var(--line)]">
          <fieldset className="border-0 p-0 m-0">
            <legend className="font-semibold mb-1">Share from this workspace</legend>
            <div className="flex flex-col gap-1.5">
              {free.map((g) => (
                <label key={g.id} className="flex items-start gap-2 cursor-pointer py-1" data-settings-group={g.id}>
                  <input type="checkbox" name="group" value={g.id} className="mt-0.5" />
                  <span>
                    <b>{g.name}</b>: {g.what}.
                    <span className="block text-[var(--mute)]">Now: {words[g.id]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex items-end gap-2 flex-wrap">
            <label className="flex flex-col gap-0.5">
              <span className="text-[var(--mute)]">Share with</span>
              <select name="to" required defaultValue={targets.length === 1 ? targets[0].id : ""} className="text-sm">
                {targets.length > 1 && <option value="" disabled>Choose a workspace</option>}
                {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <SubmitButton className="btn sm" pendingText="Sharing…">Share settings</SubmitButton>
          </div>
        </form>
      )}
    </section>
  );
}

function Shares({ title, rows, zone, taken }: { title: string; rows: SettingsShareRow[]; zone: string; taken?: boolean }) {
  return (
    <div>
      <b className="block mb-1">{title}</b>
      <ul className="m-0 p-0 flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.id} className="list-none flex items-center gap-2 flex-wrap" data-settings-share={r.group}>
            <span><b>{r.name}</b> {taken ? "from" : "→"} {r.other}{r.otherDeleted ? (taken ? " (deleted, so this workspace's own count)" : " (deleted, so not using them)") : ""}</span>
            <span className="text-[var(--mute)]">since {formatDay(r.at, zone)}</span>
            <span className="flex-1" />
            <form action={stopSettingsShareAction}>
              <input type="hidden" name="share" value={r.id} />
              <SubmitButton className="btn sm" pendingText="…">{taken ? "Use our own again" : "Stop sharing"}</SubmitButton>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
