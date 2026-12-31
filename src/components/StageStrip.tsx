"use client";

import { PRODUCTION_TAB_TIPS } from "@/lib/help-tips";
import { useCallback, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { Sparkles } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { STAGES, currentTab, stageEntries, stageFor, type StageEntry } from "@/lib/stages";
import type { StripCounts } from "@/lib/stage-counts";
import { noShellSnapshot, shellSnapshot, subscribeShell } from "@/lib/shell-live";
import type { Role } from "@prisma/client";
import { canFollow } from "@/lib/role-links";
import { navSnapshot, noNavSnapshot, pendingOn, startNav, subscribeNav } from "@/lib/nav-pending";
import { editorTab } from "@/lib/social/list-back";
import { newsHere, type NewsByPage } from "@/lib/whats-new-pages";
import { NewHere } from "@/components/NewHere";

/** Each stage's Help section, for the strip's "?" (E-SHL-11). */
const HELP_FOR: Record<string, string> = {
  "/research": "intel", "/ideas": "blog", "/publish": "writing", "/distribute": "social",
  "/studio": "videos", "/measure": "insights", "/brand": "brand", "/setup": "team-admin",
};

/** Entries shown inline at tablet widths before the rest fold into More (E-SHL-13). */
const INLINE = 6;

/**
 * The persistent stage strip — mounted once in the app shell, so every page a
 * stage owns shows the same bar: the stage's Overview, then its tabs, with the
 * current one lit. It is what makes "click a tab, keep the tabs" true; before,
 * the tabs lived on the overview page only and each module page brought its
 * own unrelated bar (the owner: "I'm either lost with no way back or taken to
 * a completely different navigation").
 *
 * ONE ROW WHERE IT CAN BE (2026-12-05, the owner's "I love the new design.
 * Roll it out throughout the app"): Social posts lists its daily pages by
 * their own names and keeps the rest under More (`StageTab.more`), at every
 * width above a phone. Settings and Measure still have groups:
 *
 * TWO ROWS since 2026-11-17 (the owner's "Yes, regroup tabs"). The first row
 * is the stage's entries (lib/stages.ts `stageEntries`): a page that stands
 * alone, or a GROUP of pages under one name — Settings went from sixteen tabs
 * to five groups. The second row appears only inside a group and lists that
 * group's pages; a group's own link opens its first page. Pages kept their
 * names and URLs, so "Settings → Keys" is still Keys, under "AI & keys".
 *
 * Count badges (lib/stage-counts.ts) sit after a page's label when there is
 * something to count — red when a person has to act, muted when it is news.
 * ⚠ A group's own badge counts only what a person must act on: its pages
 * count different things (posts scheduled, drafts), and their sum would be a
 * number of nothing in particular. The news stays on the page's own tab.
 *
 * Renders nothing outside a stage (Inbox, Assistant, Setup, Help). Client-side
 * purely for usePathname; the stage data itself is plain and shared.
 */
// What a second-row tab is for, as a native `title` (the row scrolls on a phone, and a CSS bubble would be clipped).
// Production's came with its pages from their own tab bar (ProductionSubNav, gone 2026-12-10).
const SUB_TIPS: Record<string, string | undefined> = { ...PRODUCTION_TAB_TIPS };

export function StageStrip({
  activeChannelId,
  studio,
  counts: serverCounts,
  admin,
  operator,
  role,
  news,
}: {
  activeChannelId: string | null;
  studio: boolean;
  counts: StripCounts;
  /** Both decided on the SERVER (app/(app)/layout.tsx) so the client never
   *  guesses at a role. Cosmetic only — every admin page keeps its own gate. */
  admin: boolean;
  operator: boolean;
  /** Tabs this role can't open (Compose, Calendar, Engage… for a viewer) are left out (SHL-07). */
  role: Role;
  /** Changes to the app this person hasn't put away, by the page they are about. */
  news: NewsByPage;
}) {
  const pathname = usePathname() ?? "";
  // A post's editor carries the list it was opened from (`back`), and lights that tab (2026-12-18).
  const backParam = useSearchParams()?.get("back") ?? null;
  // Badges follow the shell poll (E-SHL-01) — they were the layout's, frozen until it re-rendered.
  const live = useSyncExternalStore(subscribeShell, shellSnapshot, noShellSnapshot);
  // The tab just clicked lights AT ONCE (tracker #12): the path only changes
  // when the next page arrives, and a heavy one (Engage) left the old tab lit
  // for seconds, as if the click hadn't landed. Kept only while the path is
  // the one it was clicked from, so it can never outlive the navigation. ⚠ The press is the shared one
  // (lib/nav-pending.ts), forgotten on arrival: a press kept in this strip's own state outlived it — Back to the page
  // it was made on lit the tab pressed there again (found 2026-12-18 in the local look: the editor lit Sent).
  const pressed = useSyncExternalStore(subscribeNav, navSnapshot, noNavSnapshot);
  const counts = live?.counts ?? serverCounts;
  // The strip's height, for whatever sticks under it (the `under-strip` utility in globals.css): one row is 44 px, a
  // group's second row adds to it, and a hard-coded offset was wrong the day the tabs grew (2026-12-10).
  const measure = useCallback((el: HTMLElement | null) => {
    const root = document.documentElement;
    if (!el) { root.style.removeProperty("--strip-h"); return; }
    const set = () => root.style.setProperty("--strip-h", `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => { ro.disconnect(); root.style.removeProperty("--strip-h"); };
  }, []);
  // Open on the page it was opened on, so moving on closes it.
  const [newsAt, setNewsAt] = useState<string | null>(null);
  const newsMark = useRef<HTMLButtonElement>(null);
  const closeNews = useCallback((backToMark?: boolean) => { setNewsAt(null); if (backToMark) newsMark.current?.focus(); }, []);
  const key = stageFor(pathname);
  if (!key) return null;
  const stage = STAGES[key];
  const tabs = stage.tabs({ channelId: activeChannelId, studio, admin, operator }).filter((t) => canFollow(t.href, role));
  const entries = stageEntries(tabs, stage.href);
  // The stage's own page may sit in a group (Measure's Overview); it is matched by path, never as a tab.
  const pages = tabs.filter((t) => t.href !== stage.href);
  const home = entries.find((e) => e.home) ?? null;
  // A tab on this same path (the one you're on, or a ?query variant) is never "pending".
  const pendingHref = pendingOn(pressed, pathname)?.href ?? null;
  // A page no tab owns (an idea's or a post's own page) lights Overview, so the
  // strip always says where you are (tracker #2) — it used to light nothing.
  // A post's editor is that list's screen, not the Overview's (the owner's "the editing stays within the Overview").
  const fromTab = editorTab(pathname, backParam);
  const matched = pendingHref || pathname === stage.href ? null : (fromTab ? pages.find((t) => t.href === fromTab) ?? null : null) ?? currentTab(pathname, pages);
  const onOverview = pendingHref ? pendingHref === stage.href : pathname === stage.href || !matched;
  const current = pendingHref ? pages.find((t) => t.href === pendingHref) ?? null : matched;
  const pendingMark = pendingHref ? "" : undefined;
  // The entry you are in: the group or page holding the current tab, or the one holding the Overview.
  const openEntry = onOverview ? home : entries.find((e) => e.tabs.some((t) => t.href === current?.href)) ?? null;
  const isOn = (e: StageEntry) => e === openEntry;
  const fresh = pendingHref ? [] : newsHere(news, pathname, matched?.href ?? null);
  // A plain left click only — a new tab or window leaves this page where it is.
  const press = (href: string) => (e: MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    startNav(href, pathname);
  };

  const pill = (n: number, urgent: boolean, title: string) => (
    <span
      className="font-mono text-micro font-bold px-1.5 py-px rounded-full leading-4 tabular-nums"
      style={urgent ? { background: "var(--rose-soft)", color: "var(--rose-on)" } : { background: "var(--zebra)", color: "var(--mute)" }}
      title={title}
    >
      {n}
    </span>
  );
  const badge = (href: string) => {
    const c = counts[href.split("?")[0]];
    if (!c || c.n <= 0) return null;
    return pill(c.n, !!c.urgent, c.urgent ? `${c.n} waiting on a person` : `${c.n}`);
  };
  /** What waits on a person anywhere under a group. */
  const urgentIn = (e: StageEntry) => e.tabs.reduce((n, t) => { const c = counts[t.href.split("?")[0]]; return n + (c?.urgent ? c.n : 0); }, 0);
  const entryBadge = (e: StageEntry) => {
    if (!e.group) return badge(e.tabs[0].href);
    const n = urgentIn(e);
    return n > 0 ? pill(n, true, `${n} waiting on a person`) : null;
  };

  // Two ways into More:
  //  · a `more` page (Social posts' Captions, Evergreen, RSS) at every width above a phone — the one you're on too:
  //    More then wears its name, lit ("Evergreen ▾"). Shown as a tab of its own it cost the row ~100 px, and at
  //    1,180 px (the owner's window) More dropped to a line of its own (found on production 2026-12-11);
  //  · past INLINE, an entry of the row between phone and laptop widths (E-SHL-13), never the one you're in.
  // The rail is 76 px at every width since 2026-12-05, so the row has its room from `lg` up (it was `xl`).
  const row = entries.filter((e) => !e.more);
  const overflow = row.length > INLINE + 1;
  const foldsAlways = (e: StageEntry) => !!e.more;
  const moreOn = entries.find((e) => e.more && isOn(e)) ?? null;
  const foldsMid = (e: StageEntry) => !e.more && overflow && row.indexOf(e) >= INLINE && !isOn(e);
  const alwaysFolded = entries.filter(foldsAlways);
  const midFolded = entries.filter(foldsMid);
  // ⚠ More's badge counts only what waits on a person, as a group's does: the
  // pages under it count different things, and their sum would be a number of nothing.
  const urgentOf = (list: StageEntry[]) => list.reduce((n, e) => n + urgentIn(e), 0);
  const alwaysUrgent = urgentOf(alwaysFolded);
  const midUrgent = urgentOf(midFolded);

  // 14 px, the page's own text size, on a 44 px row (2026-12-10, the owner's "the menus at the top of the pages look a
  // little squished and smaller font than the rest of the page"): the tabs were 11 px on 36 px, smaller than the words under them.
  const linkClass = "text-sm font-semibold px-3.5 h-11 border-b-2 -mb-px transition-colors inline-flex items-center gap-1.5 whitespace-nowrap";
  const lit = { borderColor: "var(--accent)", color: "var(--accent-on)" };
  const dim = { borderColor: "transparent", color: "var(--mute)" };
  const subClass = "text-sm font-semibold px-3 py-1.5 rounded-full transition-colors inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[var(--ink)]";
  const subLit = { background: "var(--accent-soft)", color: "var(--accent-on)" };
  const subDim = { color: "var(--mute)" };

  // The second row: the pages of the group you are in.
  const sub = openEntry?.group ? openEntry : null;
  const subOn = (href: string) => (href === stage.href ? onOverview : current?.href === href);

  // ⚠ `-top-6`, not `top-0`: a sticky box stops at its scroll container's PADDING edge, and <main> has `p-6`. At top-0 the
  // strip sat 24 px below <main>'s top whether or not the page had scrolled (the `-mt-6` that should have put it flush
  // was undone), so the page showed through a 24 px band above it while it scrolled, and its foot sat 4 px over the
  // page's first line (the `pt-1`s that made room are gone). Found on production 2026-12-08. A sticky box under the
  // strip uses `under-strip` (globals.css): top = the strip's measured height less <main>'s 24 px of padding.
  return (
    <nav
      ref={measure}
      aria-label={`${stage.label} pages`}
      className="sticky -top-6 z-30 -mx-6 -mt-6 mb-5 border-b border-[var(--line)] bg-[var(--panel)]"
      data-stage-strip={key}
    >
      <div className="px-6 flex items-center gap-1 flex-wrap max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:whitespace-nowrap">
        {/* Between a phone and 1,280 px the rail's lit entry already names the stage, and the row needs the ~110 px. */}
        <span className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--mute)] pr-2 sm:max-xl:hidden">{stage.label}</span>
        {!home && (
          <Link href={stage.href} aria-current={pathname === stage.href && !pendingHref ? "page" : undefined} className={linkClass} style={onOverview ? lit : dim} onClick={press(stage.href)} data-pending={onOverview ? pendingMark : undefined}>
            Overview{badge(stage.href)}
          </Link>
        )}
        {entries.map((e) => {
          const on = isOn(e);
          const fold = foldsAlways(e) ? " sm:hidden" : foldsMid(e) ? " sm:hidden lg:inline-flex" : "";
          return (
            <Link
              key={e.key}
              href={e.href}
              // A page standing alone IS the current page when lit; inside a group the second row says which page.
              aria-current={on && !pendingHref ? (e.group ? "true" : "page") : undefined}
              className={`${linkClass} hover:text-[var(--ink)]${fold}`}
              style={on ? lit : dim}
              onClick={press(e.href)}
              data-pending={on ? pendingMark : undefined}
              data-strip-group={e.group ? e.label : undefined}
              // What is inside a group, on hover — "Settings → Keys" is found without opening each one.
              title={e.group ? e.tabs.map((t) => t.label).join(" · ") : undefined}
            >
              {e.label}{e.home && !e.group ? badge(stage.href) : entryBadge(e)}
            </Link>
          );
        })}
        {(alwaysFolded.length > 0 || midFolded.length > 0) && (
          // Keyed on the clicked tab too, so picking one from More closes the menu at once.
          <details key={`${pathname}|${pendingHref ?? ""}`} className={"relative hidden sm:block" + (alwaysFolded.length ? "" : " lg:hidden")} data-strip-more>
            <summary
              className={`${linkClass} cursor-pointer list-none hover:text-[var(--ink)]`}
              style={moreOn ? lit : dim}
              data-pending={moreOn ? pendingMark : undefined}
              title={alwaysFolded.length ? `Under More: ${alwaysFolded.map((e) => e.label).join(" · ")}` : undefined}
            >
              {moreOn ? moreOn.label : "More"} ▾
              {alwaysUrgent + midUrgent > 0 && <span className="lg:hidden">{pill(alwaysUrgent + midUrgent, true, `${alwaysUrgent + midUrgent} waiting on a person`)}</span>}
              {alwaysUrgent > 0 && <span className="hidden lg:inline">{pill(alwaysUrgent, true, `${alwaysUrgent} waiting on a person`)}</span>}
            </summary>
            <div className="absolute right-0 top-full mt-1 z-40 min-w-52 rounded-lg border border-[var(--line)] bg-[var(--panel)] shadow-lg py-1 flex flex-col">
              {midFolded.map((e) => (
                <Link key={e.key} href={e.href} onClick={press(e.href)} className="text-sm px-3 py-2 hover:bg-[var(--zebra)] flex items-center justify-between gap-2 lg:hidden">
                  {e.label}{entryBadge(e)}
                </Link>
              ))}
              {alwaysFolded.map((e) => (
                <Link
                  key={e.key}
                  href={e.href}
                  onClick={press(e.href)}
                  aria-current={isOn(e) && !pendingHref ? "page" : undefined}
                  className={`text-sm px-3 py-2 hover:bg-[var(--zebra)] flex items-center justify-between gap-2${isOn(e) ? " font-semibold" : ""}`}
                  style={isOn(e) ? { color: "var(--accent-on)" } : undefined}
                  data-strip-more-page
                >
                  {e.label}{entryBadge(e)}
                </Link>
              ))}
            </div>
          </details>
        )}
        {fresh.length > 0 && (
          // First on a phone, where the row's end is off the screen.
          <button
            ref={newsMark}
            type="button"
            onClick={() => setNewsAt(newsAt === pathname ? null : pathname)}
            aria-expanded={newsAt === pathname}
            aria-controls="new-here"
            aria-label={fresh.length === 1 ? "One change on this page" : `${fresh.length} changes on this page`}
            title="What changed on this page"
            className="sm:ml-auto max-sm:order-first shrink-0 h-7 px-2 inline-flex items-center gap-1 rounded-full text-xs font-bold tabular-nums"
            style={{ background: "var(--violet-soft)", color: "var(--violet-on)" }}
            data-new-mark={fresh.length}
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden />{fresh.length}<span className="sm:max-xl:hidden">new</span>
          </button>
        )}
        {HELP_FOR[key] && (
          <Link href={`/help?cat=${HELP_FOR[key]}`} className={(fresh.length ? "" : "ml-auto ") + "text-xs font-mono font-bold w-7 h-7 grid place-items-center rounded-full border border-[var(--line)] text-[var(--mute)] hover:text-[var(--ink)] shrink-0"} title={`Help with ${stage.label}`} aria-label={`Help with ${stage.label}`} data-strip-help>
            ?
          </Link>
        )}
      </div>
      {sub && (
        <div
          role="group"
          aria-label={`${sub.label} pages`}
          className="px-6 py-1.5 flex items-center gap-1 flex-wrap max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:whitespace-nowrap border-t border-[var(--line)]"
          data-strip-sub={sub.label}
        >
          {sub.tabs.map((t) => {
            const on = subOn(t.href);
            return (
              <Link key={t.href} href={t.href} title={SUB_TIPS[t.href]} aria-current={on && !pendingHref ? "page" : undefined} className={subClass} style={on ? subLit : subDim} onClick={press(t.href)} data-pending={on ? pendingMark : undefined}>
                {t.label}{badge(t.href)}
              </Link>
            );
          })}
        </div>
      )}
      {fresh.length > 0 && newsAt === pathname && <NewHere ids={fresh} everywhere={[...new Set(Object.values(news).flat())]} pathname={pathname} close={closeNews} />}
    </nav>
  );
}
