"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { stageFor } from "@/lib/stages";

/**
 * What sits above a channel's pages (2026-12-07, the owner's "Build Channels"). Channels' pages are ONE row of
 * tabs — All channels · the channel — in place of the eleven tabs the channel had: its page holds what its scripts
 * draw on in seven groups with one Save, and the tools opened now and then (voice profiles, the audience photo and
 * versions, templates, the suggestions queue) are opened from their group, with the channel's tab still lit.
 *
 * A channel page that a stage owns (Scripts, Competitors, Deep research, an idea's detail) shows that stage's strip
 * instead, and here only the channel's name and switcher, as before: two tab bars stacked is what the owner called
 * being lost.
 */
export function ChannelChrome({
  base,
  name,
  line,
  accent,
  switcher,
}: {
  /** "/channels/<id>" */
  base: string;
  name: string;
  /** Its YouTube handle or style, under the name on a stage's page. */
  line: string;
  accent: string;
  /** The channel switcher (a server form), or null with one channel. */
  switcher: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  if (stageFor(pathname)) {
    return (
      <div className="flex items-center gap-3 mb-4 flex-wrap" data-channel-head>
        <span className="w-10 h-10 rounded-xl text-white grid place-items-center font-mono font-bold" style={{ background: accent }} aria-hidden>
          {name.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <Link href={base} className="font-mono font-bold text-lg leading-tight text-[var(--ink)] no-underline hover:underline">{name}</Link>
          <div className="text-xs text-[var(--mute)]">{line}</div>
        </div>
        {switcher && <div className="ml-auto">{switcher}</div>}
      </div>
    );
  }
  const onPage = pathname === base;
  return (
    <nav aria-label="Channels" className="flex flex-wrap items-stretch gap-0.5 border-b border-[var(--line-2)] mb-3.5" data-channel-tabs>
      <Link href="/channels" className="inline-flex items-center min-h-11 px-3.5 border-b-[3px] border-transparent font-semibold text-sm text-[var(--ink)] no-underline hover:border-[var(--line-2)]">
        All channels
      </Link>
      <Link href={base} aria-current={onPage ? "page" : "true"} className="inline-flex items-center min-h-11 px-3.5 border-b-[3px] font-bold text-sm text-[var(--ink)] no-underline min-w-0" style={{ borderColor: accent }}>
        <span className="truncate max-w-[16rem]">{name}</span>
      </Link>
      <span className="flex-1" />
      {switcher && <div className="flex items-center pb-1">{switcher}</div>}
    </nav>
  );
}
