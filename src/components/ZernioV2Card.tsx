import { AlertTriangle, CheckCircle2, GitCompare, Webhook } from "lucide-react";
import { SubmitButton } from "@/components/SubmitButton";
import { compareZernioVersionsAction, setUpZernioNoticesAction, setZernioStageAction } from "@/app/actions/connections";
import { STAGE_COPY } from "@/lib/zernio/v2-card";
import { ZERNIO_STAGES, stageOn, type StageScopes } from "@/lib/zernio/version";
import type { LastNotice } from "@/lib/zernio/notices-apply";

export type NoticeState = { tier: "platform" | "workspace"; set: boolean; last: LastNotice | null };

/** Which version of Zernio's API each part of Publisher uses — the platform operator's four switches (lib/zernio/version.ts). */
export function ZernioV2Card({ workspace, scopes, notices, ready, when, said }: {
  workspace: { id: string; name: string };
  scopes: StageScopes;
  notices: NoticeState[];
  ready: boolean;
  when: (iso: string) => string;
  said: { ok: boolean; text: string } | null;
}) {
  return (
    <section id="zernio-v2" className="mb-6 scroll-mt-32" data-zernio-v2>
      <div className="flex items-center gap-2 mb-2 mt-8 pt-4 border-t border-[var(--line)]">
        <GitCompare className="w-4 h-4" style={{ color: "var(--purple-on)" }} />
        <h2 className="font-mono font-bold text-sm">Zernio version 2 (platform)</h2>
      </div>
      <div className="card mb-3 text-xs text-[var(--mute)] leading-relaxed">
        Zernio adds new features to version 2 of its service only, and fixes version 1 until 7 March 2027. Turn these on one
        at a time, from the top, for {workspace.name} first. Each can go back to version 1 at any time, and takes effect
        within a minute. A post whose send got no answer is always finished on the version it was sent on.
      </div>

      {said && (
        <div className="card mb-3 flex items-start gap-2 text-sm" role="status" data-said={said.ok ? "ok" : "err"} style={{ background: said.ok ? "var(--green-soft)" : "var(--rose-soft)" }}>
          {said.ok
            ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--green-on)" }} />
            : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "var(--rose-on)" }} />}
          <span className="min-w-0 break-words">{said.text}</span>
        </div>
      )}

      <div className="card mb-3 p-0">
        {ZERNIO_STAGES.map((stage, i) => {
          const scope = scopes[stage];
          const here = stageOn(scopes, stage, workspace.id);
          const elsewhere = Array.isArray(scope) ? scope.filter((id) => id !== workspace.id).length : 0;
          const now = scope === "all" ? "Version 2 for every workspace"
            : here ? `Version 2 for ${workspace.name}${elsewhere ? ` and ${elsewhere} more` : ""}`
            : elsewhere ? `Version 1 here; version 2 for ${elsewhere} other workspace${elsewhere === 1 ? "" : "s"}` : "Version 1";
          return (
            <form key={stage} action={setZernioStageAction} data-stage={stage} className={`flex flex-wrap items-center gap-x-3 gap-y-2 p-3 ${i ? "border-t border-[var(--line)]" : ""}`}>
              <input type="hidden" name="stage" value={stage} />
              <div className="flex-1 min-w-56">
                <div className="text-sm font-bold">{STAGE_COPY[stage].name}</div>
                <div className="text-xs text-[var(--mute)]">{STAGE_COPY[stage].what}</div>
                <div className="text-xs mt-0.5" style={{ color: here ? "var(--green-on)" : "var(--mute)" }}>Now: {now}</div>
              </div>
              <select key={now} name="choice" defaultValue={scope === "all" ? "all" : here ? "here" : "v1"} aria-label={`Version for ${STAGE_COPY[stage].name}`} className="text-sm">
                <option value="v1">Version 1 for every workspace</option>
                <option value="here">Version 2 for {workspace.name}</option>
                <option value="all">Version 2 for every workspace</option>
              </select>
              <SubmitButton className="btn sm" pendingText="Saving…">Save</SubmitButton>
            </form>
          );
        })}
      </div>

      <div className="card mb-3 flex flex-col gap-3 text-xs">
        {notices.map((n) => (
          <form key={n.tier} action={setUpZernioNoticesAction} data-notices={n.tier} className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <input type="hidden" name="tier" value={n.tier} />
            <span className="flex-1 min-w-56 inline-flex items-start gap-1.5">
              {n.last
                ? <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: "var(--green-on)" }} />
                : <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: "var(--amber-on)" }} />}
              <span>
                <b>{n.tier === "platform" ? "The platform's version 2 webhook" : `${workspace.name}'s own version 2 webhook`}</b>
                {": "}
                {n.last ? `last heard from ${when(n.last.at)}${n.last.test ? " (a test)" : ""}.` : n.set ? "set up, but nothing has arrived yet." : "not set up."}
              </span>
            </span>
            <SubmitButton className="btn sm" pendingText="Asking Zernio…" disabled={!ready} title="Creates the webhook in the Zernio account this key belongs to, unless it is there already, and asks Zernio to send it a test">
              <Webhook className="w-3.5 h-3.5" /> {n.set ? "Test it again" : "Set it up in Zernio"}
            </SubmitButton>
          </form>
        ))}
      </div>

      <form action={compareZernioVersionsAction} className="flex flex-wrap items-center gap-2">
        <SubmitButton className="btn sm" pendingText="Comparing…" disabled={!ready}><GitCompare className="w-3.5 h-3.5" /> Compare both versions</SubmitButton>
        <span className="text-xs text-[var(--mute)]">Reads {workspace.name}&apos;s accounts, posts and results from both and says what differs. Changes nothing.</span>
      </form>
    </section>
  );
}
