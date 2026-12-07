"use client";

import { useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { discardDraftChannelAction } from "@/app/actions/onboarding";

/**
 * An unfinished channel's "Let it go" on the Channels list (2026-12-07): asks once, in place, then discards it —
 * only an EMPTY draft (lib/channel-drafts.ts); the server checks again.
 */
export function LetDraftGo({ id, name }: { id: string; name: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return <button type="button" onClick={() => setAsking(true)} className="btn sm min-h-11 sm:min-h-9">Let it go</button>;
  }
  return (
    <form action={discardDraftChannelAction} className="flex flex-wrap items-center gap-2" data-draft-confirm>
      <input type="hidden" name="channelId" value={id} />
      <input type="hidden" name="back" value="/channels" />
      <span className="text-xs font-semibold">Discard “{name}”? It holds nothing yet.</span>
      <SubmitButton className="btn sm min-h-11 sm:min-h-9" pendingText="Discarding…">Discard it</SubmitButton>
      <button type="button" onClick={() => setAsking(false)} className="btn sm min-h-11 sm:min-h-9">Keep it</button>
    </form>
  );
}
