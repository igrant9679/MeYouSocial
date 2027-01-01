"use client";

import { pressWaiting, watchPresses } from "@/lib/press-pending";
import { WENT } from "@/lib/typed-keep";
import { useEffect, useRef, useState } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { CheckCircle2, AlertTriangle, X } from "lucide-react";

/**
 * App-wide flash message, rendered once in (app)/layout.tsx.
 *
 * WHY ITS OWN PARAMS, not the `ok`/`err` the pages already use: those are a
 * different convention. `/admin/api-keys` redirects with `ok=anthropic` and
 * renders "Saved anthropic key" around it — the value is a TOKEN, not a
 * sentence. A global banner keyed on `ok` would print a bare "anthropic" on
 * every such redirect, and would double up wherever a page already renders its
 * own. `flash` / `flashErr` carry a complete, ready-to-display sentence and
 * belong to nothing else.
 *
 * This exists because a refused delete used to be SILENT: the last-admin guard
 * returned its reason in the query string and no page displayed it, so a
 * deliberately blocked destructive action looked like a dead button.
 *
 * ⚠ It stands at the top of the page. A press that comes back to an anchor further down (`/blog/x#video-script`) left it
 * out of sight until 2027-01-01, so a refused press looked like a dead button; it floats while its place is out of view.
 *
 * Errors persist until dismissed; successes clear themselves after a few
 * seconds. Both strip the param from the URL on dismissal, so a refresh or a
 * back-navigation doesn't resurrect a stale message.
 */
export function FlashBanner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const ok = params.get("flash");
  const err = params.get("flashErr");
  const message = err ?? ok;
  const isError = Boolean(err);

  // Dismissal is stored AS the message it applies to, not as a boolean.
  // A boolean needs an effect to reset it when a new message arrives, and
  // setting state synchronously inside an effect causes a cascading re-render
  // (react-hooks/purity rejects it). Deriving it costs nothing and means a
  // fresh message can never inherit the previous one's dismissed state.
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const dismissed = message !== null && dismissedFor === message;
  // Out of the address, it is over: the next press may well say the same words, and has to be heard.
  if (message === null && dismissedFor !== null) setDismissedFor(null);

  useEffect(() => watchPresses(), []);

  // A press far down a page comes back to where it was pressed, and the message at the top is out of sight: it is then
  // shown at the foot of the window as well, until the top is scrolled into view.
  const place = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const shown = !!message && !dismissed;
  useEffect(() => {
    const el = place.current;
    if (!shown || !el) return;
    // ⚠ Measured, not left to an IntersectionObserver: that one stayed silent when the page was drawn and scrolled to its
    // anchor in one go, and the message was never seen. Hence also the looks a moment later, when the page has settled.
    const box = el.closest("main");
    const look = () => {
      const r = el.getBoundingClientRect(), m = box?.getBoundingClientRect();
      setAway(r.bottom <= (m?.top ?? 0) + 8 || r.top >= (m?.bottom ?? window.innerHeight) - 8);
    };
    const later = [0, 150, 500, 1200, 2500].map((ms) => setTimeout(look, ms));
    (box ?? window).addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    return () => { later.forEach(clearTimeout); (box ?? window).removeEventListener("scroll", look); window.removeEventListener("resize", look); };
  }, [shown, message]);

  useEffect(() => {
    if (!message || isError) return;
    const t = setTimeout(() => setDismissedFor(message), Math.max(6000, message.length * 70)); // long enough to read
    return () => clearTimeout(t);
  }, [message, isError]);

  // Strip the param once dismissed. `replace` so it doesn't add a history
  // entry, `scroll: false` so the page doesn't jump under the user.
  // ⚠ Not while a press waits for its answer, which Next would throw away.
  useEffect(() => {
    if (!dismissed || !message) return;
    const next = new URLSearchParams(params.toString());
    next.delete("flash");
    next.delete("flashErr");
    next.delete(WENT);
    const qs = next.toString();
    const tidy = () => {
      if (pressWaiting()) return false;
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      return true;
    };
    if (tidy()) return;
    const t = setInterval(() => { if (tidy()) clearInterval(t); }, 500);
    return () => clearInterval(t);
  }, [dismissed, message, params, pathname, router]);

  if (!message || dismissed) return null;

  const box = (floats: boolean) => (
    <div
      role={floats === away ? (isError ? "alert" : "status") : undefined}
      aria-hidden={floats === away ? undefined : true}
      className={floats ? "card flex items-start gap-2 !fixed z-50 bottom-24 left-4 right-4 md:bottom-6 md:left-auto md:right-6 md:w-96 shadow-lg" : "card mb-4 flex items-start gap-2"}
      data-flash-floats={floats || undefined}
      style={{
        background: isError ? "var(--rose-soft)" : "var(--green-soft)",
        borderColor: isError ? "var(--rose)" : "var(--green)",
        color: isError ? "var(--rose-on)" : "var(--green-on)",
      }}
    >
      {isError ? (
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
      ) : (
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
      )}
      <span className="text-sm flex-1 leading-relaxed">{message}</span>
      <button
        type="button"
        onClick={() => setDismissedFor(message)}
        aria-label="Dismiss message"
        className="shrink-0 p-0.5 rounded hover:opacity-70"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
  return (
    <>
      <div ref={place}>{box(false)}</div>
      {away && box(true)}
    </>
  );
}
