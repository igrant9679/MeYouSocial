"use client";

import { Eraser } from "lucide-react";
import { startOverAction } from "@/app/actions/canvas";

// confirmation before destructive Start Over. Since 2026-12-09 it is an entry of the script's More menu (`className`
// gives it the menu's look); the confirmation and the action are as before.
export function StartOverButton({ scriptId, hasBody, className }: { scriptId: string; hasBody: boolean; className?: string }) {
  return (
    <form
      action={startOverAction}
      role={className ? "none" : undefined}
      onSubmit={(e) => {
        if (hasBody && !confirm("Wipe outline + body and start over? Your current version will be snapshotted to history.")) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="scriptId" value={scriptId} />
      {className ? (
        <button type="submit" role="menuitem" className={className} data-more-entry="startOver">
          <span className="font-semibold" style={{ color: "var(--rose-on)" }}>Start over…</span>
          <span className="text-2xs text-[var(--mute)] font-normal">Clears the plan and the words; what is there now is kept as a version</span>
        </button>
      ) : (
        <button type="submit" className="btn sm flex items-center gap-1.5">
          <Eraser className="w-3.5 h-3.5" /> Start over
        </button>
      )}
    </form>
  );
}
