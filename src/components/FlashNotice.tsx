"use client";

import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { pressWaiting } from "@/lib/press-pending";

/**
 * A server action's answer (`ok=` / `err=` in the address), shown with Dismiss.
 *
 * The address loses it as soon as it is shown (`replaceState`, which Next's router follows without fetching), so a
 * reload doesn't say it again. A new answer is a new object from the server, so it shows even when its words are the
 * same as the last one's — compared by identity, as the Calendar's notice is; comparing the text would leave a second
 * "Marked as read." dismissed.
 */
export function FlashNotice({ flash }: { flash: { kind: "ok" | "err"; text: string } | null }) {
  const [seen, setSeen] = useState(flash);
  const [shown, setShown] = useState(flash);
  if (flash !== seen) {
    setSeen(flash);
    setShown(flash);
  }
  useEffect(() => {
    if (!flash) return;
    // ⚠ Not while a second press is still running: its answer would be thrown away with the address (lib/press-pending.ts).
    const tidy = () => {
      if (pressWaiting()) return false;
      const u = new URL(window.location.href);
      if (u.searchParams.has("ok") || u.searchParams.has("err")) {
        for (const k of ["ok", "err", "re"]) u.searchParams.delete(k);
        window.history.replaceState(null, "", `${u.pathname}${u.search}${u.hash}`);
      }
      return true;
    };
    if (tidy()) return;
    const t = setInterval(() => { if (tidy()) clearInterval(t); }, 500);
    return () => clearInterval(t);
  }, [flash]);

  if (!shown) return null;
  const ok = shown.kind === "ok";
  return (
    <div
      role={ok ? "status" : "alert"}
      className="rounded-lg px-3 py-2 mb-3 flex flex-wrap items-center gap-2 text-xs font-semibold"
      style={{ background: ok ? "var(--green-soft)" : "var(--rose-soft)", color: ok ? "var(--green-on)" : "var(--rose-on)" }}
      data-flash={shown.kind}
    >
      {ok ? <Check className="w-4 h-4 shrink-0" aria-hidden /> : <X className="w-4 h-4 shrink-0" aria-hidden />}
      <span className="flex-1 min-w-48">{shown.text}</span>
      <button type="button" className="btn sm" onClick={() => setShown(null)}>Dismiss</button>
    </div>
  );
}
