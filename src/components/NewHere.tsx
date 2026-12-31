"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import type { WhatsNewEntry } from "@/lib/whats-new";
import { leadsAway } from "@/lib/whats-new-pages";
import { dismissWhatsNewAction } from "@/app/actions/whats-new";
import { SubmitButton } from "@/components/SubmitButton";

type Loaded = { list: WhatsNewEntry[]; day: (e: Pick<WhatsNewEntry, "date">) => string };

/**
 * What changed on the page you are on (2026-12-31), opened from the strip's "new" mark. The texts are fetched when it
 * opens, never with the page. "Got it" is the Inbox card's: the same changes are put away there too.
 */
export function NewHere({ ids, everywhere, pathname, close }: { ids: string[]; everywhere: string[]; pathname: string; close: (backToMark?: boolean) => void }) {
  const [loaded, setLoaded] = useState<Loaded | "failed" | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let on = true;
    import("@/lib/whats-new").then((m) => { if (on) setLoaded({ list: m.WHATS_NEW, day: m.whatsNewDay }); }, () => { if (on) setLoaded("failed"); });
    return () => { on = false; };
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(true); };
    const press = (e: PointerEvent) => {
      const t = e.target as Element | null;
      // The mark itself toggles; closing here as well would open it again.
      if (t && !box.current?.contains(t) && !t.closest("[data-new-mark]")) close();
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", press);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", press); };
  }, [close]);

  const entries = loaded && loaded !== "failed" ? ids.flatMap((id) => loaded.list.find((e) => e.id === id) ?? []) : [];
  return (
    <div
      ref={box}
      id="new-here"
      role="region"
      aria-label="New on this page"
      className="absolute right-6 max-sm:inset-x-3 top-full mt-1 z-40 sm:w-[26rem] sm:max-w-[calc(100%-3rem)] max-h-[60vh] overflow-y-auto rounded-lg border border-[var(--line)] bg-[var(--panel)] shadow-lg p-4"
      data-new-here={ids.length}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <h2 className="m-0 font-mono text-sm font-bold">New on this page</h2>
        <button type="button" onClick={() => close(true)} aria-label="Close" className="w-7 h-7 grid place-items-center rounded-full text-[var(--mute)] hover:text-[var(--ink)]"><X className="w-4 h-4" aria-hidden /></button>
      </div>
      {!loaded && <p className="m-0 text-xs text-[var(--mute)]" role="status">One moment…</p>}
      {loaded === "failed" && (
        <p className="m-0 text-xs text-[var(--mute)]">The list couldn&apos;t be loaded. Every change is under <Link href="/help?cat=whats-new" className="underline">Help → What&apos;s new</Link>.</p>
      )}
      {loaded && loaded !== "failed" && (
        <>
          <ul className="m-0 p-0 list-none flex flex-col gap-3">
            {entries.map((e) => (
              <li key={e.id} data-new-here-entry={e.id}>
                <div className="text-sm font-semibold">{e.title}</div>
                <p className="m-0 text-xs text-[var(--mute)]">
                  {e.body}
                  {leadsAway(e.href, pathname) && <>{" "}<Link href={e.href!} onClick={() => close()} className="underline whitespace-nowrap">{e.cta ?? "Open it"} →</Link></>}
                </p>
                <div className="text-2xs font-mono text-[var(--mute)]">{loaded.day(e)}</div>
              </li>
            ))}
          </ul>
          <div className="sticky -bottom-4 -mx-4 -mb-4 mt-3 px-4 py-3 bg-[var(--panel)] border-t border-[var(--line)] flex items-center gap-2 flex-wrap">
          <form action={dismissWhatsNewAction}>
            {ids.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
            <SubmitButton className="btn sm" pendingText="Hiding…">{ids.length === 1 ? "Got it" : `Got it, hide these ${ids.length}`}</SubmitButton>
          </form>
          {everywhere.length > ids.length && (
            // Somebody long away has a mark on nearly every page.
            <form action={dismissWhatsNewAction}>
              {everywhere.map((id) => <input key={id} type="hidden" name="id" value={id} />)}
              <SubmitButton className="btn sm" pendingText="Hiding…">Hide the marks on every page</SubmitButton>
            </form>
          )}
          </div>
        </>
      )}
    </div>
  );
}
