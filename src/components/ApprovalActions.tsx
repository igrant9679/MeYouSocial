"use client";

import { useState } from "react";
import { Check, Clock, UserCheck, X } from "lucide-react";
import { approveSocialPostAction, requestChangesSocialPostAction } from "@/app/actions/social-workflow";
import { createPostApprovalLinkAction } from "@/app/actions/share-links";
import { SubmitButton } from "@/components/SubmitButton";
import { ClientPicker } from "@/components/ClientPicker";

type Mode = null | "time" | "back" | "client";

/**
 * The open post's decisions on Approvals (2026-12-08, the owner's "Build Approvals"): ONE primary button, Approve, and
 * three that each open their own small form under the row — For a time…, Request changes, Ask a client — one at a
 * time. Every form posts to the action that already decides it (lib/social/review.ts through social-workflow.ts, and
 * the client link in share-links.ts), with `back` naming the post to open afterwards. An admin's, on a waiting post
 * (`openActions` in lib/social/approvals-view.ts); the page decides that and draws this only then.
 */
export function ApprovalActions({
  id, approveBack, changesBack, stayBack, at, zone, approveHint, days, clients, menu,
}: {
  id: string;
  /** Where Approve and Approve for then come back to: the screen with the next post open. */
  approveBack: string;
  /** Where Send back comes back to: the next post, or this one when it was the last. */
  changesBack: string;
  /** This post open — for Make a link. */
  stayBack: string;
  /** The time asked for, as a datetime-local value in the posting zone, or "". */
  at: string;
  zone: string;
  approveHint: string;
  days: number[];
  /** This workspace's clients with a page of their own (Settings → Clients). */
  clients: { id: string; name: string }[];
  menu: React.ReactNode;
}) {
  const [mode, setMode] = useState<Mode>(null);
  const toggle = (m: Exclude<Mode, null>) => () => setMode((cur) => (cur === m ? null : m));
  const pressed = (m: Exclude<Mode, null>) => (mode === m ? { background: "var(--accent-soft)", color: "var(--accent-on)" } : undefined);

  return (
    <div data-approval-actions="">
      <div className="flex flex-wrap items-center gap-2">
        <form action={approveSocialPostAction}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={approveBack} />
          <SubmitButton className="btn primary" pendingText="Approving…" title={approveHint} data-decide="approve"><Check className="w-4 h-4" /> Approve</SubmitButton>
        </form>
        <button type="button" className="btn" aria-expanded={mode === "time"} onClick={toggle("time")} style={pressed("time")} data-decide="time"><Clock className="w-4 h-4" /> For a time…</button>
        <button type="button" className="btn" aria-expanded={mode === "back"} onClick={toggle("back")} style={pressed("back")} data-decide="changes"><X className="w-4 h-4" /> Request changes</button>
        <button type="button" className="btn" aria-expanded={mode === "client"} onClick={toggle("client")} style={pressed("client")} data-decide="client"><UserCheck className="w-4 h-4" /> Ask a client</button>
        <span className="flex-1" />
        {menu}
      </div>

      {mode === "time" && (
        <form action={approveSocialPostAction} className="mt-2 card !p-3 flex flex-wrap items-end gap-2 text-xs" data-decide-form="time">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={approveBack} />
          <label className="flex flex-col gap-0.5">
            <span className="text-[var(--mute)]">Goes out at ({zone})</span>
            <input type="datetime-local" name="at" required defaultValue={at || undefined} className="text-xs" autoFocus />
          </label>
          <SubmitButton className="btn sm primary" pendingText="Approving…">Approve for then</SubmitButton>
          <button type="button" className="btn sm" onClick={() => setMode(null)}>Cancel</button>
          <p className="basis-full m-0 text-2xs text-[var(--mute)]">Checked against each network’s rules before it’s placed.</p>
        </form>
      )}

      {mode === "back" && (
        <form data-keep={`post-changes:${id}`} action={requestChangesSocialPostAction} className="mt-2 card !p-3 flex flex-col gap-2 text-xs" data-decide-form="changes">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={changesBack} />
          <label className="flex flex-col gap-0.5">
            <span className="text-[var(--mute)]">What needs to change? The author gets this note, and it starts the post’s comments.</span>
            <textarea name="note" rows={2} maxLength={500} className="text-xs" autoFocus />
          </label>
          <div className="flex gap-2">
            <SubmitButton className="btn sm" pendingText="Sending back…"><X className="w-3.5 h-3.5" /> Send back</SubmitButton>
            <button type="button" className="btn sm" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </form>
      )}

      {mode === "client" && (
        <form action={createPostApprovalLinkAction} className="mt-2 card !p-3 flex flex-wrap items-end gap-2 text-xs" data-decide-form="client">
          <input type="hidden" name="postId" value={id} />
          <input type="hidden" name="back" value={stayBack} />
          <ClientPicker clients={clients} placeholder="e.g. Sam at Acme" autoFocus />
          <label className="flex flex-col gap-0.5">
            <span className="text-[var(--mute)]">Open for</span>
            <select name="days" defaultValue={days.includes(7) ? "7" : String(days[0])}>
              {days.map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </label>
          <SubmitButton className="btn sm primary" pendingText="Sending…">{clients.length ? "Send" : "Make a link"}</SubmitButton>
          <button type="button" className="btn sm" onClick={() => setMode(null)}>Cancel</button>
          <p className="basis-full m-0 text-2xs text-[var(--mute)]">They see this post read-only and answer once: approve or send back. Sending it again replaces the older link.</p>
        </form>
      )}
    </div>
  );
}
