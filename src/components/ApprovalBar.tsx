"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { bulkReviewSocialAction } from "@/app/actions/social-workflow";
import { SubmitButton } from "@/components/SubmitButton";
import { RememberTicks } from "@/components/RememberTicks";

/**
 * Approvals' bulk bar (E-SOC-02). Each waiting post's row carries
 * `<input name="sel" form={formId}>`, so ticking rows fills this one form; a
 * "Select all" box anywhere on the page (`data-select-all={formId}`, the list's
 * head since 2026-12-08) ticks every one of them. Approve runs each post
 * through its own Approve path; Request changes sends the same note to every
 * author. The ticks are remembered while the person looks at other tabs
 * (RememberTicks, 2026-12-04); an approved post leaves the list and its tick.
 *
 * Since 2026-12-08 (the owner's "Build Approvals") the bar is drawn only once
 * something is ticked, as on Queue, Sent and Drafts; the form itself is always
 * there, empty, so the row boxes have a form to join.
 */
export function ApprovalBar({ formId, workspaceId, ids }: { formId: string; workspaceId: string; ids: string[] }) {
  const [count, setCount] = useState(0);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>(`input[name="sel"][form="${formId}"]`)];
    // "Select all" is left uncontrolled: React would restore a controlled box
    // before this document listener reads it.
    const recount = () => {
      const all = boxes();
      const n = all.filter((b) => b.checked).length;
      for (const toggle of document.querySelectorAll<HTMLInputElement>(`input[data-select-all="${formId}"]`)) toggle.checked = all.length > 0 && n === all.length;
      setCount(n);
      // Nothing ticked any more: the note box closes with the bar.
      if (n === 0) setAsking(false);
    };
    const onChange = (e: Event) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement) || t.type !== "checkbox") return;
      if (t.dataset.selectAll === formId) for (const b of boxes()) b.checked = t.checked;
      else if (t.getAttribute("form") !== formId) return;
      recount();
    };
    recount();
    document.addEventListener("change", onChange);
    return () => document.removeEventListener("change", onChange);
  }, [formId]);

  return (
    <form id={formId} action={bulkReviewSocialAction} className={count ? "card sticky bottom-3 z-20 mt-3 lg:w-[20rem] flex items-center gap-2 flex-wrap text-xs shadow-lg !border-[var(--line-2)]" : "contents"} aria-label="Review ticked posts" data-approval-bar={count ? "on" : "off"}>
      <RememberTicks workspaceId={workspaceId} list="approvals" formId={formId} name="sel" inList={ids} onPage={ids} label={false} />
      {count > 0 && (
        <>
          <b>{count} ticked</b>
          <SubmitButton name="op" value="approve" className="btn sm primary" pendingText="Approving…" formNoValidate><Check className="w-3.5 h-3.5" /> Approve</SubmitButton>
          {asking ? (
            <>
              <input name="note" maxLength={500} required placeholder="What needs to change? Each author gets this note." aria-label="What needs to change" className="text-xs w-full" autoFocus />
              <SubmitButton name="op" value="changes" className="btn sm" pendingText="Sending back…"><X className="w-3.5 h-3.5" /> Send back</SubmitButton>
              <button type="button" className="btn sm" onClick={() => setAsking(false)}>Cancel</button>
            </>
          ) : (
            <button type="button" className="btn sm" onClick={() => setAsking(true)}><X className="w-3.5 h-3.5" /> Request changes</button>
          )}
        </>
      )}
    </form>
  );
}
