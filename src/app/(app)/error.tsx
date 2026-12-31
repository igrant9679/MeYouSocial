"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, KeyRound, PauseCircle } from "lucide-react";
import { TYPED_FAILED } from "@/components/TypedKeeper";
import { OWN_KEY_SENTENCE, PAUSED_DIGEST, ownKeyKindOf } from "@/lib/own-key-words";

/**
 * A page or a button that failed inside the app keeps the app around it
 * (tracker #16). With no boundary here, any throw replaced the whole window
 * with Next's bare "This page couldn't load", rail and all, and the person
 * had nowhere to go but Reload.
 *
 * Says what's known and no more: production hides the message, so only the
 * digest (the id in the server's log) is shown, for support.
 *
 * One refusal is known by its digest: a paying member's workspace with no AI
 * key of its own (lib/own-key.ts), and so is AI asked for while the workspace is
 * paused. Nothing broke, so it says what to do.
 */
export default function AppError({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  const needsKey = ownKeyKindOf(error.digest);
  // What was typed in the form that ended here is not saved as far as anyone knows: it comes back with the page.
  useEffect(() => { window.dispatchEvent(new Event(TYPED_FAILED)); }, []);
  if (needsKey) {
    return (
      <div className="p-6 w-full max-w-2xl">
        <div className="card flex flex-col gap-3" style={{ borderColor: "var(--amber)" }} role="alert" data-own-key-needed>
          <h1 className="font-mono text-lg font-bold m-0 flex items-center gap-2">
            <KeyRound className="w-5 h-5" style={{ color: "var(--amber-on)" }} aria-hidden />
            Add an AI key first
          </h1>
          <p className="text-sm m-0">{OWN_KEY_SENTENCE[needsKey]} Nothing was made, and what you already have is untouched.</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/api-keys" className="btn primary">Open Keys</Link>
            <button type="button" className="btn" onClick={() => unstable_retry()}>Back to the page</button>
          </div>
        </div>
      </div>
    );
  }
  if (error.digest === PAUSED_DIGEST) {
    return (
      <div className="p-6 w-full max-w-2xl">
        <div className="card flex flex-col gap-3" style={{ borderColor: "var(--amber)" }} role="alert" data-ai-paused>
          <h1 className="font-mono text-lg font-bold m-0 flex items-center gap-2">
            <PauseCircle className="w-5 h-5" style={{ color: "var(--amber-on)" }} aria-hidden />
            This workspace is paused
          </h1>
          <p className="text-sm m-0">What you pressed asks the AI, and no AI runs while the workspace is paused. What you already have is untouched. An admin resumes it under Settings → Automation, or the line at the top of the page says what it waits for.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn primary" onClick={() => unstable_retry()}>Back to the page</button>
            <Link href="/setup/automation" className="btn">Open Automation</Link>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="p-6 w-full max-w-2xl">
      <div className="card flex flex-col gap-3" style={{ borderColor: "var(--rose)" }} role="alert">
        <h1 className="font-mono text-lg font-bold m-0 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5" style={{ color: "var(--rose-on)" }} aria-hidden />
          Something went wrong on our side
        </h1>
        <p className="text-sm m-0">
          This page, or the button you pressed, failed before it could finish. Nothing you saw as done was undone — but
          if you were sending or saving, check it went through before trying again.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn primary" onClick={() => unstable_retry()}>Try again</button>
          <Link href="/inbox" className="btn">Go to the Inbox</Link>
        </div>
        {error.digest && (
          <p className="text-2xs text-[var(--mute)] m-0">
            If it keeps happening, tell the platform operator this reference: <span className="font-code">{error.digest}</span>
          </p>
        )}
      </div>
    </div>
  );
}
