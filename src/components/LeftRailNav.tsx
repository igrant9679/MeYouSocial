"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore, type MouseEvent } from "react";
import { navSnapshot, noNavSnapshot, pendingOn, startNav, subscribeNav } from "@/lib/nav-pending";
import { Bot, Home, Inbox, Layers, ShieldCheck, SlidersHorizontal, Telescope, Sparkles, PenLine, MessageCircle, Image as ImageIcon, KanbanSquare, Settings, HelpCircle, FileText, Clapperboard, FileBarChart, Share2, Palette, LineChart, Globe } from "lucide-react";
import { NAV_TIPS } from "@/lib/help-tips";
import { STAGE_HREFS, stageFor } from "@/lib/stages";

// Client-side left-rail nav. Renders the rail's entries and highlights the active
// route via usePathname. Kept tiny so the rest of the app shell can stay server-rendered.
//
// ONE FORM AT EVERY WIDTH since 2026-12-05 (the owner's "I love the new design.
// Roll it out throughout the app"): a narrow rail, each entry an icon with its
// name under it. The wide rail (256 px, names beside the icons, a folding
// "Setup" group) is gone; so is the icon-only rail a narrow window got, whose
// names lived in a tooltip. The page gets the width back, and a name is always
// on screen. Every href is unchanged.
//
// A group (Setup) is a thin rule and its name above its entries. Nothing folds,
// so the old `elsie:reveal` bridge (expand a group before the tour measures an
// entry inside it) has nothing left to do: every entry is always laid out.

const ICONS = {
  Bot, Home, Inbox, Layers, ShieldCheck, SlidersHorizontal, Telescope, Sparkles, PenLine, MessageCircle, ImageIcon, KanbanSquare, Settings, HelpCircle, FileText, Clapperboard, FileBarChart, Share2, Palette, LineChart, Globe,
} as const;
type IconKey = keyof typeof ICONS;

export type LeftRailItem = {
  href: string;
  label: string;
  icon: IconKey;
  color: string;
  soft: string;
  /** Workflow-stage group. Absent = ungrouped, always visible (Home, Help). */
  group?: string;
};

// Which stage a module page belongs to lives in lib/stages.ts (shared with the
// persistent StageStrip). The rail lights the STAGE while you work inside one
// of its tabs — the module pages kept their URLs (One-Loop step 3).
export function isNavActive(href: string, pathname: string): boolean {
  // The Inbox is the landing page; the old Home URL redirects to it.
  // Notifications are the Inbox's too (tracker #2: that page lit nothing in the rail).
  if (href === "/inbox") return pathname === "/inbox" || pathname === "/dashboard" || pathname === "/" || pathname === "/notifications" || pathname.startsWith("/notifications/");
  const stage = stageFor(pathname);
  if ((STAGE_HREFS as readonly string[]).includes(href)) return stage === href;
  // A page that belongs to a stage lights only the stage — otherwise a channel's
  // scripts page would light Drafts AND Channels, and pop the Setup group open.
  if (stage) return false;
  return pathname === href || pathname.startsWith(href + "/");
}

/** Ungrouped items and groups, in first-appearance order. */
function sequence(items: LeftRailItem[]): Array<{ group: string; items: LeftRailItem[] } | { group: null; item: LeftRailItem }> {
  const out: Array<{ group: string; items: LeftRailItem[] } | { group: null; item: LeftRailItem }> = [];
  for (const it of items) {
    if (!it.group) {
      out.push({ group: null, item: it });
      continue;
    }
    const last = out[out.length - 1];
    if (last && "items" in last && last.group === it.group) last.items.push(it);
    else out.push({ group: it.group, items: [it] });
  }
  return out;
}

export function LeftRailNav({ items }: { items: LeftRailItem[] }) {
  const pathname = usePathname() ?? "";
  // The entry pressed lights at once, while its page is on the way (2026-12-18, lib/nav-pending.ts).
  const pressed = pendingOn(useSyncExternalStore(subscribeNav, navSnapshot, noNavSnapshot), pathname);
  const lightFor = pressed ? pressed.href.split("?")[0] : pathname;
  // A plain left click only — a new tab or window leaves this page where it is.
  const press = (href: string) => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    startNav(href, pathname);
  };

  const renderItem = (n: LeftRailItem) => {
    const Icon = ICONS[n.icon];
    const isActive = isNavActive(n.href, lightFor);
    const tip = NAV_TIPS[n.href];
    return (
      <Link
        key={n.href}
        href={n.href}
        onClick={press(n.href)}
        // Anchor for the Elsie guide — generic, so adding a nav item makes
        // it targetable without touching the tour engine.
        data-elsie={`nav${n.href}`}
        aria-current={isActive ? "page" : undefined}
        // What the entry is for, as the browser's own tooltip. The rail scrolls when a window is short,
        // and a scrolling box clips anything drawn outside it: the CSS bubble (WithTip, side="right")
        // sat wholly outside the rail and so never showed — from 2026-08-03, when the rail got its
        // scrolling, until this was found on 2026-12-05. A `title` belongs to the browser and can't be clipped.
        title={tip ? `${n.label} — ${tip}` : undefined}
        className={
          "group flex flex-col items-center justify-center gap-1 px-0.5 py-1.5 rounded-xl min-h-[52px] w-full text-xs font-semibold leading-tight text-center transition-colors " +
          (isActive ? "text-white" : "text-[var(--slate)] hover:bg-[var(--zebra)]")
        }
        style={isActive ? { background: n.color, boxShadow: `0 4px 12px color-mix(in srgb, ${n.color} 27%, transparent)` } : undefined}
      >
        <Icon
          className="w-5 h-5 flex-shrink-0 transition-transform duration-150 ease-out group-hover:-translate-y-0.5 group-hover:scale-110 motion-reduce:transform-none"
          strokeWidth={2.25}
          style={{ color: isActive ? "white" : n.color }}
        />
        {/* The name, always: two short lines at most ("Social posts"). It wraps at a space and never
            mid-word — "Researc / h" is what a broken word looked like with a scrollbar beside it. */}
        <span className="max-w-full">{n.label}</span>
      </Link>
    );
  };

  return (
    <nav className="flex flex-col gap-0.5">
      {sequence(items).map((entry) =>
        entry.group === null ? (
          renderItem(entry.item)
        ) : (
          <div key={entry.group} role="group" aria-label={entry.group} className="flex flex-col gap-0.5 mt-1.5 pt-1.5 border-t border-[var(--line)]">
            <span className="font-mono text-2xs font-bold uppercase tracking-wider text-[var(--mute)] text-center select-none" aria-hidden>
              {entry.group}
            </span>
            {entry.items.map((n) => renderItem(n))}
          </div>
        ),
      )}
    </nav>
  );
}
