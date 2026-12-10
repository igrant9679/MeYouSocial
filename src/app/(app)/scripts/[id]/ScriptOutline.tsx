"use client";

import { useState } from "react";
import Link from "next/link";
import { ListTree } from "lucide-react";
import { mmss, retentionMarkers, scriptSections } from "@/lib/script-outline";

// The script's outline (E-VID-10): sections with their spoken length and retention markers, worked out from the
// words. Since 2026-12-09 (the "Video" mock-up) it is a card beside the script, and find and replace sits in the
// editor's toolbar. Beside the editor a section or marker jumps to its place (`onJump`); beside the plan or the shots
// it links to the words (`jumpHref`); for a viewer, who reads the words as text, it is a list.

const EVERY = [30, 45, 60] as const;

export function ScriptOutline({ body, onJump, jumpHref }: {
  body: string;
  onJump?: (offset: number, length: number) => void;
  jumpHref?: string;
}) {
  const [every, setEvery] = useState<(typeof EVERY)[number]>(45);
  const sections = scriptSections(body);
  const markers = retentionMarkers(body, every);
  const total = sections.reduce((s, x) => s + x.seconds, 0);

  const row = (key: string, offset: number, cls: string, data: Record<string, string | number>, children: React.ReactNode) =>
    onJump ? (
      <button key={key} type="button" onClick={() => onJump(offset, 0)} className={"w-full text-left " + cls + " rounded hover:bg-[var(--zebra)]"} {...data}>{children}</button>
    ) : jumpHref ? (
      <Link key={key} href={jumpHref} className={cls + " rounded hover:bg-[var(--zebra)] no-underline text-[var(--ink)]"} {...data}>{children}</Link>
    ) : (
      <div key={key} className={cls} {...data}>{children}</div>
    );

  return (
    <section className="card !p-3 text-xs flex flex-col gap-2" data-script-outline>
      <h2 className="font-mono font-bold text-sm m-0 flex items-center gap-1.5">
        <ListTree className="w-3.5 h-3.5" aria-hidden /> Outline
        {body.trim() && <span className="font-normal text-[var(--mute)]">· {mmss(total)} spoken</span>}
      </h2>

      {!body.trim() ? (
        <p className="m-0 text-[var(--mute)]" data-outline-empty>The script&apos;s sections and their times show here once it has words. The plan&apos;s outline is under Plan.</p>
      ) : (
        <>
          <ol className="m-0 p-0 list-none flex flex-col" data-outline-sections>
            {sections.map((s, i) => (
              <li key={`${s.offset}-${i}`}>
                {row(`${s.offset}-${i}`, s.offset, "flex items-baseline gap-2 py-1 px-1", { "data-outline-section": s.offset }, <>
                  <span className="font-mono text-micro text-[var(--mute)] w-9 shrink-0">{mmss(s.startsAt)}</span>
                  <span className="flex-1 truncate">{s.title}</span>
                  <span className="font-mono text-micro text-[var(--mute)]" title={`${s.words} spoken words`}>{mmss(s.seconds)}</span>
                </>)}
              </li>
            ))}
          </ol>

          <div className="border-t border-[var(--line)] pt-2">
            <div className="flex items-center gap-2 mb-1">
              <span className="font-semibold">Retention markers</span>
              <select value={every} onChange={(e) => setEvery(Number(e.target.value) as (typeof EVERY)[number])} className="border border-[var(--line-2)] rounded-md px-1 py-0.5 text-2xs" aria-label="Marker interval" data-marker-every>
                {EVERY.map((n) => <option key={n} value={n}>every {n}s</option>)}
              </select>
            </div>
            <p className="m-0 mb-1 text-micro text-[var(--mute)]">Where a viewer is likely to drift — a place to re-hook them.</p>
            {markers.length === 0 ? (
              <p className="m-0 text-[var(--mute)]">The read is shorter than {every} seconds.</p>
            ) : (
              <ol className="m-0 p-0 list-none flex flex-col" data-outline-markers>
                {markers.map((m) => (
                  <li key={m.at}>
                    {row(String(m.at), m.offset, "flex items-baseline gap-2 py-0.5 px-1", { "data-outline-marker": m.at }, <>
                      <span className="font-mono text-micro w-9 shrink-0" style={{ color: "var(--amber-on)" }}>{mmss(m.at)}</span>
                      <span className="flex-1 truncate text-[var(--mute)]">{m.snippet}</span>
                    </>)}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </>
      )}
    </section>
  );
}
