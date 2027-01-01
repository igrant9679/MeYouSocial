"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { FileText, GripVertical, ListPlus, Pencil, Users } from "lucide-react";
import { rescheduleSocialPostAction } from "@/app/actions/social";
import { queueAllDraftsAction } from "@/app/actions/social-slots";
import { networkFor } from "@/lib/social/networks";
import { closeTo, type NextDoor } from "@/lib/social/next-door";
import { pruneTicks, useTicks, withTick } from "@/lib/social/ticked-posts";
import { approvalsHref, heldTitle } from "@/lib/social/approvals-view";
import {
  agendaDays, calendarHref, canTick, chipNote, draftLine, filterFields, filtersOn, hiddenLine, matchesFilter, moveTargets,
  pickOpenPost, tickedLine, typeLabel,
  type CalendarFilter, type CalendarState, type CalendarView, type ChipKind, type PanelContext,
} from "@/lib/social/calendar-view";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import { CalendarToolbar } from "@/components/CalendarToolbar";
import { CalendarPanel, type PanelFacts } from "@/components/CalendarPanel";

/**
 * The Calendar (2026-12-08, the owner's "Build Calendar" after the Social posts mock-up): ONE line of controls, the
 * drafts with no time in one line above the grid, and a post pressed on the grid or the agenda opens beside it with
 * Move to, Edit and Post now (components/CalendarPanel.tsx). The decisions are pure in lib/social/calendar-view.ts
 * (`npm run eval:calendar`); the view is the address (view, at, open and the filters, written without a round trip).
 *
 * **Month** answers "what does my coverage look like"; **week** answers "what goes out when", so it is a TIME GRID
 * (day columns × hour rows): dropping into a cell sets the time, snapped to the half hour. **Agenda** lists what is
 * scheduled by day, in the posting time zone, as it always did.
 *
 * All the grid's date maths happens HERE, in the browser, from ISO strings. The server runs in UTC and the user very
 * likely doesn't, so a server-rendered grid would put posts on the wrong day for anyone west of Greenwich at night.
 *
 * Drag-and-drop is an ENHANCEMENT, never the only path: pressing a post (or Enter on it) opens the panel, whose Move to
 * takes a day and a time — the date box every chip carried until 2026-12-08.
 *
 * Free QUEUE SLOTS are dashed ghost chips. Their instants are computed on the server (only it knows the posting time
 * zone) and arrive as ISO strings, bucketed here by LOCAL day like posts. Dropping onto one takes that exact time; the
 * other path to the same result is Queue in a post's panel.
 */

export type CalendarPost = {
  id: string;
  text: string;
  scheduledAt: string | null; // ISO; null = a draft with no time (the line above the grid)
  providers: string[];
  /** Where it goes, by account: to see another workspace's post on the same one. */
  accountIds: string[];
  status: string;
  /** lib/social/calendar-view.ts `chipKind`: scheduled, proposed (a draft with a time), held (on review), draft. */
  kind: ChipKind;
  held?: "pending" | "changes";
  category: string | null;
  campaign: { id: string; name: string; color: string | null } | null;
} & PanelFacts;

/**
 * An article on the posts' grid (2026-11-18): the instant it went out, or the instant it is scheduled for. Bucketed by
 * the viewer's local day and hour like a post, and READ-ONLY here — setting an article's time is its approval to
 * publish, an admin's act that lives on the publishing month (Show: Articles).
 */
export type CalendarArticleMark = { id: string; title: string; at: string; kind: "published" | "scheduled" };

/** An article due from now on, for the agenda's "Articles due": its time already read in the posting time zone. */
export type ArticleAhead = { id: string; title: string; when: string };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Local YYYY-MM-DD — the key everything is bucketed by. */
function dayKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local midnight on a YYYY-MM-DD day. */
function fromDayKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Monday-first offset for a month's first cell. */
function leadingBlanks(first: Date): number {
  return (first.getDay() + 6) % 7;
}

/** Bucket key for one day+hour cell of the week grid. */
function cellKey(d: Date): string {
  return `${dayKey(d)}#${d.getHours()}`;
}

/** Local midnight on the Monday of `d`'s week. */
function startOfWeek(d: Date): Date {
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return s;
}

function addDays(d: Date, n: number): Date {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

/**
 * A clock reading in the VIEWER's locale — 12- or 24-hour as they prefer. Everything in the grid goes through this:
 * the hour gutter, chips, ghost slots, the drop hint and the panel. Hard-coding 24h here put "15:00" in the gutter next
 * to a "03:00 PM" chip in the same cell.
 */
function timeLabel(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** The gutter reading for an hour row, on an arbitrary (DST-free) day. */
function hourLabel(hour: number, minute = 0): string {
  return timeLabel(new Date(2000, 0, 1, hour, minute));
}

/**
 * "20 Jul – 26 Jul 2026". The month is repeated on both sides on purpose: dropping it when the week doesn't span a
 * month boundary reads fine in day-first locales but produces "20 – Jul 26, 2026" in month-first ones.
 */
function weekRangeLabel(start: Date): string {
  const end = addDays(start, 6);
  return `${start.toLocaleDateString(undefined, { day: "numeric", month: "short" })} – ` +
    `${end.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** One step forward or back, in whichever unit the current view is measured in. */
function stepCursor(cursor: Date, view: CalendarView, delta: number): Date {
  return view === "week"
    ? addDays(cursor, 7 * delta)
    : new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
}

/** Bucket a sorted ISO list by whatever key the caller derives from its date. */
function groupIso(isos: string[], keyOf: (d: Date) => string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const iso of isos) {
    const k = keyOf(new Date(iso));
    map.set(k, [...(map.get(k) ?? []), iso]);
  }
  return map;
}

/** The panel's head: "Tue 08 Dec, 08:00" in the viewer's clock, as the grid shows it. */
function whenLabel(scheduledAt: string | null): string {
  if (!scheduledAt) return "No time yet";
  const d = new Date(scheduledAt);
  return `${d.toLocaleDateString(undefined, { weekday: "short", day: "2-digit", month: "short" })}, ${timeLabel(d)}`;
}

/** Hours the week grid opens on before content widens it. */
const DEFAULT_FIRST_HOUR = 7;
const DEFAULT_LAST_HOUR = 20;

/** Time gutter + seven day columns. The gutter fits a 12-hour "12:00 AM". */
const WEEK_COLUMNS = "4.5rem repeat(7, minmax(0, 1fr))";

/** How many drafts with no time the line shows before "N more". */
const LINE_DRAFTS = 6;

/**
 * An empty queue slot. Drop a post on it to take that EXACT time — the day cell underneath would only give the post's
 * existing time (or 09:00 for a draft).
 *
 * Declared at module scope, not inside SocialCalendar: it holds hook state, and a component defined in the parent's
 * body is a fresh type on every parent render, so React would unmount it and drop that state mid-drag.
 */
function GhostSlot({ iso, onTake }: { iso: string; onTake: (at: Date) => void }) {
  const [over, setOver] = useState(false);
  const at = new Date(iso);
  const time = timeLabel(at);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        // Stop the day cell handling this too and overwriting the exact time.
        e.stopPropagation();
        setOver(false);
        onTake(at);
      }}
      className="rounded-md px-1.5 py-0.5 text-micro font-mono border border-dashed flex items-center gap-1"
      style={{
        borderColor: over ? "var(--accent)" : "var(--line-2)",
        background: over ? "var(--accent-soft)" : "transparent",
        color: "var(--mute)",
      }}
      title={`Free queue slot — drop a post here to take ${time}`}
    >
      <span className="w-1.5 h-1.5 rounded-full border border-dashed shrink-0" style={{ borderColor: "var(--mute)" }} />
      {time}
    </div>
  );
}

/** Another workspace's post on an account this one shares with it: where it goes and whose it is, nothing to press. Its words only when the page was given them. */
function NextDoorMark({ p }: { p: NextDoor }) {
  const time = timeLabel(new Date(p.at));
  return (
    <div
      data-calendar-next-door
      className="rounded-md px-1.5 py-1 text-micro leading-tight border border-dashed"
      style={{ background: "var(--violet-soft)", borderColor: "var(--violet)", color: "var(--violet-on)" }}
      title={`${time}: ${p.who} posts to ${p.where}. It is changed in that workspace.${p.text ? ` It says: ${p.text}` : ""}`}
    >
      <span className="flex items-center gap-1 font-mono whitespace-nowrap overflow-hidden">
        <Users className="w-2.5 h-2.5 shrink-0" />
        {time}
        <span className="ml-auto pl-1 truncate">{p.providers.map((n) => networkFor(n)?.label ?? n).join(", ")}</span>
      </span>
      <span className="block truncate">{p.who}</span>
    </div>
  );
}

/**
 * Module scope for the same reason as GhostSlot. A link, not a chip: it can't be dragged (`draggable={false}` — a
 * browser drags any link by default, and a drop of one onto a day would look like it did something) and carries no
 * tick-box.
 */
function ArticleMark({ a }: { a: CalendarArticleMark }) {
  const at = new Date(a.at);
  const done = a.kind === "published";
  const hue = done ? "green" : "blue";
  return (
    <Link
      href={`/blog/${a.id}`}
      draggable={false}
      data-calendar-article={a.kind}
      className="rounded-md px-1.5 py-1 text-micro leading-tight border block hover:underline"
      style={{ background: `var(--${hue}-soft)`, borderColor: `var(--${hue})`, color: `var(--${hue}-on)` }}
      title={`${done ? "Article published" : "Article scheduled for"} ${timeLabel(at)} — ${a.title}${done ? "" : ". An admin moves it under Show → Articles."}`}
    >
      {/* One line, clipped rather than wrapped: a month cell is narrow, and the title above says it in full. */}
      <span className="flex items-center gap-1 font-mono whitespace-nowrap overflow-hidden">
        <FileText className="w-2.5 h-2.5 shrink-0" />
        {timeLabel(at)}
        <span className="ml-auto pl-1">{done ? "out" : "due"}</span>
      </span>
      <span className="block truncate">{a.title}</span>
    </Link>
  );
}

/** Which half-hour of a week cell the pointer is over. */
type CellTarget = { key: string; half: 0 | 30 };

const SEL = "border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-xs bg-[var(--bg)] min-w-44";

export function SocialCalendar({
  workspaceId, posts, freeSlots = [], articles = NO_ARTICLES, articlesAhead = [], nextDoor = NO_NEXT_DOOR, initial, ctx, queueable, heldDrafts, timeZone, flash, notes,
}: {
  /** Keys the remembered ticks — one set per workspace and list (lib/social/ticked-posts.ts). */
  workspaceId: string;
  posts: CalendarPost[];
  freeSlots?: string[];
  /** Articles to mark on the grid — empty when the page shows posts alone. */
  articles?: CalendarArticleMark[];
  /** The agenda's "Articles due" — empty when the page shows posts alone. */
  articlesAhead?: ArticleAhead[];
  /** Other workspaces' posts on accounts shared with them (lib/social/next-door.ts). */
  nextDoor?: NextDoor[];
  /** The address, read on the server (lib/social/calendar-view.ts `readState`). */
  initial: CalendarState;
  /** Who is looking and what the workspace allows: the panel's actions follow it. */
  ctx: PanelContext;
  /** Drafts Queue all would take (not held), and how many are held. */
  queueable: number;
  heldDrafts: number;
  /** The posting time zone: the agenda reads its days and times in it. */
  timeZone: string;
  /** What the last action said (`ok` / `err` in the address). */
  flash: { kind: "ok" | "err"; text: string } | null;
  /** The page's own lines under the controls (no posting schedule; articles with no date). */
  notes?: React.ReactNode;
}) {
  // ⚠ This grid cannot be server-rendered honestly, and pretending otherwise was a React #418 on every load of
  // /social/calendar (audit A2): WHICH CELL a post lands in runs through local-time getters, and "local" is UTC on the
  // server and the reader's zone in the browser — a 23:30 post is on a different DAY in the two renders. So it renders
  // nothing until it is mounted (PRF-04: the flag without setting state in an effect). The same queue is listed,
  // server-rendered, on the Queue tab.
  const mounted = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const now = useMinuteClock();

  // The address's state. A new address from the server (a link, an action coming back) replaces it; changes made
  // here are written into the address without a round trip (the effect below).
  const initialHref = calendarHref(initial);
  const [seenHref, setSeenHref] = useState(initialHref);
  const [view, setView] = useState<CalendarView>(initial.view);
  const [at, setAt] = useState<string | null>(initial.at);
  const [open, setOpen] = useState<string | null>(initial.open);
  const [filter, setFilter] = useState<CalendarFilter>(initial.filter);
  if (initialHref !== seenHref) {
    setSeenHref(initialHref);
    setView(initial.view);
    setAt(initial.at);
    setOpen(initial.open);
    setFilter(initial.filter);
  }
  const state: CalendarState = { view, show: initial.show, at, open, filter };
  const here = calendarHref(state);
  const closedHere = calendarHref(state, { open: null });

  // The server's posts replace the optimistic copy whenever they arrive (a move confirmed, an action's answer).
  const [items, setItems] = useState(posts);
  const [seenPosts, setSeenPosts] = useState(posts);
  if (posts !== seenPosts) {
    setSeenPosts(posts);
    setItems(posts);
  }

  // What the last action said, until dismissed; a move refused here says so in the same place. Compared by identity:
  // every answer from the server is a new object, so the same words twice (two posts queued into one slot time) are
  // said twice, while this component's own renders keep the one it has.
  const [seenFlash, setSeenFlash] = useState(flash);
  const [notice, setNotice] = useState(flash);
  if (flash !== seenFlash) {
    setSeenFlash(flash);
    setNotice(flash);
  }

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [allDrafts, setAllDrafts] = useState(false);
  const [allHours, setAllHours] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  const [overCell, setOverCell] = useState<CellTarget | null>(null);
  const [, startTransition] = useTransition();
  const panelRef = useRef<HTMLElement>(null);
  // Ticked chips move together: drag one, or Move one from the panel, and the rest follow (E-SOC-12). Remembered for
  // this browser tab (2026-12-04); a post no longer on the calendar drops out.
  const [selected, saveSelected] = useTicks(workspaceId, "calendar");

  // The address follows the view. `ok` / `err` are dropped (the notice keeps saying it), so a reload doesn't repeat
  // them; the layout's own `flash` / `flashErr` are kept for its banner to clear. `flash` is a dependency because an
  // action comes back to the SAME view with `ok` added — `here` doesn't change then, and the answer must still go.
  useEffect(() => {
    const cur = new URLSearchParams(window.location.search);
    const keep = (["flash", "flashErr"] as const).filter((k) => cur.get(k)).map((k) => `${k}=${encodeURIComponent(cur.get(k)!)}`);
    const href = keep.length ? `${here}${here.includes("?") ? "&" : "?"}${keep.join("&")}` : here;
    if (`${window.location.pathname}${window.location.search}` !== href) window.history.replaceState(null, "", href);
  }, [here, flash]);

  const toggleSelected = (id: string) => saveSelected(withTick(selected, id, !selected.has(id)));
  // Only a post with a time that isn't held has a tick box, so a post that lost its time or was held keeps no
  // invisible tick.
  useEffect(() => {
    const kept = pruneTicks(selected, items.filter((p) => canTick(p)).map((p) => p.id));
    if (kept !== selected) saveSelected(kept);
  }, [selected, items, saveSelected]);

  const shown = useMemo(() => items.filter((p) => matchesFilter({ ...p, campaignId: p.campaign?.id ?? null }, filter)), [items, filter]);
  const hiddenByFilter = items.length - shown.length;
  const networks = [...new Set(items.flatMap((p) => p.providers))].sort();
  const categories = [...new Set(items.map((p) => p.category).filter((c): c is string => !!c))].sort();
  const campaigns = [...new Map(items.filter((p) => p.campaign).map((p) => [p.campaign!.id, p.campaign!])).values()];
  const fields = filterFields({ networks: networks.length, categories: categories.length, campaigns: campaigns.length });
  const ticked = items.filter((p) => selected.has(p.id) && canTick(p));

  const scheduled = useMemo(() => shown.filter((p) => p.scheduledAt), [shown]);
  const drafts = useMemo(() => shown.filter((p) => !p.scheduledAt), [shown]);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarPost[]>();
    for (const p of scheduled) {
      const k = dayKey(new Date(p.scheduledAt!));
      map.set(k, [...(map.get(k) ?? []), p]);
    }
    for (const list of map.values()) list.sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());
    return map;
  }, [scheduled]);

  /** Posts bucketed by day+hour — the week grid's cells. */
  const byCell = useMemo(() => {
    const map = new Map<string, CalendarPost[]>();
    for (const p of scheduled) {
      const k = cellKey(new Date(p.scheduledAt!));
      map.set(k, [...(map.get(k) ?? []), p]);
    }
    for (const list of map.values()) list.sort((a, b) => new Date(a.scheduledAt!).getTime() - new Date(b.scheduledAt!).getTime());
    return map;
  }, [scheduled]);

  /**
   * Free slots still worth offering. A slot something has since been moved into (optimistically, this session) drops
   * out — otherwise the grid would show a free slot and an occupying post in the same minute.
   */
  const freeAvailable = useMemo(() => {
    const claimed = new Set(items.filter((p) => p.scheduledAt).map((p) => Math.floor(new Date(p.scheduledAt!).getTime() / 60_000)));
    return freeSlots.filter((iso) => !claimed.has(Math.floor(new Date(iso).getTime() / 60_000))).sort();
  }, [freeSlots, items]);

  const freeByDay = useMemo(() => groupIso(freeAvailable, (d) => dayKey(d)), [freeAvailable]);
  const freeByCell = useMemo(() => groupIso(freeAvailable, (d) => cellKey(d)), [freeAvailable]);

  // Articles, by the same two keys as posts. Not filtered by network, category or campaign — an article has none.
  const [articlesByDay, articlesByCell] = useMemo(() => {
    const byDayMap = new Map<string, CalendarArticleMark[]>();
    const byCellMap = new Map<string, CalendarArticleMark[]>();
    for (const a of [...articles].sort((x, y) => x.at.localeCompare(y.at))) {
      const d = new Date(a.at);
      byDayMap.set(dayKey(d), [...(byDayMap.get(dayKey(d)) ?? []), a]);
      byCellMap.set(cellKey(d), [...(byCellMap.get(cellKey(d)) ?? []), a]);
    }
    return [byDayMap, byCellMap];
  }, [articles]);

  // Other workspaces' posts on a shared account, by the same keys; the network filter counts for them too.
  const beside = useMemo(() => nextDoor.filter((p) => !filter.net || p.providers.includes(filter.net)), [nextDoor, filter.net]);
  const [besideByDay, besideByCell] = useMemo(() => {
    const days = new Map<string, NextDoor[]>(), cells = new Map<string, NextDoor[]>();
    for (const p of beside) {
      const d = new Date(p.at);
      days.set(dayKey(d), [...(days.get(dayKey(d)) ?? []), p]);
      cells.set(cellKey(d), [...(cells.get(cellKey(d)) ?? []), p]);
    }
    return [days, cells];
  }, [beside]);

  // `cursor` is the anchor day: month view reads its month, week view the Monday-start week holding it. Today when the
  // address names no day.
  const cursor = useMemo(() => (at ? fromDayKey(at) : new Date(now)), [at, now]);
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const blanks = leadingBlanks(new Date(year, month, 1));
  const todayKey = dayKey(new Date(now));
  const weekStart = useMemo(() => startOfWeek(cursor), [cursor]);
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);

  /**
   * The hours the week grid shows. Opens on a working day and WIDENS to fit whatever is actually scheduled — an 06:00
   * post must never be hidden by the default window. "All 24h" overrides it for scheduling into the quiet hours.
   */
  const [firstHour, lastHour] = useMemo(() => {
    if (allHours) return [0, 23];
    let lo = DEFAULT_FIRST_HOUR;
    let hi = DEFAULT_LAST_HOUR;
    const weekEnd = addDays(weekStart, 7).getTime();
    const widen = (d: Date) => {
      if (d.getTime() < weekStart.getTime() || d.getTime() >= weekEnd) return;
      lo = Math.min(lo, d.getHours());
      hi = Math.max(hi, d.getHours());
    };
    for (const p of scheduled) widen(new Date(p.scheduledAt!));
    for (const iso of freeAvailable) widen(new Date(iso));
    // An article that went out at 05:00 must not be hidden by the default window either.
    for (const a of articles) widen(new Date(a.at));
    for (const p of beside) widen(new Date(p.at));
    return [lo, hi];
  }, [allHours, weekStart, scheduled, freeAvailable, articles, beside]);

  /**
   * Commit posts to exact instants, optimistically, each confirmed by the server. One that would land in the past
   * stays put; one the server refuses goes back where it was rather than leave a lie on screen.
   */
  const commitMany = (moves: { id: string; target: Date }[], said?: string) => {
    const before = new Map(items.map((p) => [p.id, p]));
    const live = moves.filter((m) => before.has(m.id) && !hasPassed(m.target));
    if (!live.length) {
      setNotice({ kind: "err", text: "That time has already passed — pick a future one." });
      return;
    }
    const past = moves.length - live.length;
    setNotice(past ? { kind: "err", text: `${past} of them would have landed in the past and stayed put.` } : null);
    const to = new Map(live.map((m) => [m.id, m.target.toISOString()]));
    setItems((list) => list.map((p) => (to.has(p.id) ? { ...p, scheduledAt: to.get(p.id)!, status: "scheduled", kind: "scheduled" } : p)));
    startTransition(() => {
      void Promise.all(live.map((m) =>
        rescheduleSocialPostAction(m.id, to.get(m.id)!)
          .then((res) => ({ id: m.id, res }))
          .catch(() => ({ id: m.id, res: { ok: false, message: "The server couldn't be reached." } })),
      )).then((results) => {
        const failed = results.filter((r) => r.res && !r.res.ok);
        if (!failed.length) {
          if (said && !past) setNotice({ kind: "ok", text: said });
          return;
        }
        setNotice({ kind: "err", text: failed.length === 1 ? failed[0].res.message : `${failed.length} couldn't move: ${failed[0].res.message}` });
        const back = new Set(failed.map((f) => f.id));
        setItems((list) => list.map((p) => {
          const old = back.has(p.id) ? before.get(p.id) : undefined;
          return old ? { ...p, scheduledAt: old.scheduledAt, status: old.status, kind: old.kind } : p;
        }));
      });
    });
  };
  const commit = (id: string, target: Date) => commitMany([{ id, target }]);

  /** Drop on an exact instant. A ticked chip brings the other ticked ones, keeping their spacing. */
  const dropAt = (id: string, target: Date) => {
    const post = items.find((p) => p.id === id);
    if (!post?.scheduledAt || !selected.has(id) || ticked.length < 2) return commit(id, target);
    const delta = target.getTime() - new Date(post.scheduledAt).getTime();
    commitMany(ticked.map((p) => ({ id: p.id, target: new Date(new Date(p.scheduledAt!).getTime() + delta) })));
  };

  /** Move a post to `key` (YYYY-MM-DD), preserving its time of day. */
  const moveTo = (id: string, key: string) => {
    const post = items.find((p) => p.id === id);
    if (!post) return;
    const [y, m, d] = key.split("-").map(Number);
    const existing = post.scheduledAt ? new Date(post.scheduledAt) : null;
    // A draft has no time yet — 09:00 local is a sane, obvious default.
    const target = new Date(y, m - 1, d, existing ? existing.getHours() : 9, existing ? existing.getMinutes() : 0, 0, 0);
    if (!existing || !selected.has(id) || ticked.length < 2) return commit(id, target);
    // The ticked posts come too, by the same number of days, each at its own time of day (rounded, so a clock-change
    // day still counts as one).
    const days = Math.round((new Date(y, m - 1, d).getTime() - new Date(existing.getFullYear(), existing.getMonth(), existing.getDate()).getTime()) / 86_400_000);
    commitMany(ticked.map((p) => {
      const t = new Date(p.scheduledAt!);
      return { id: p.id, target: new Date(t.getFullYear(), t.getMonth(), t.getDate() + days, t.getHours(), t.getMinutes(), 0, 0) };
    }));
  };

  /** The panel's Move to: a day and a time, the ticked posts along when this one is ticked with them. */
  const moveFromPanel = (post: CalendarPost, day: string, time: string) => {
    const moves = moveTargets(post, ticked.map((t) => ({ id: t.id, scheduledAt: t.scheduledAt! })), day, time);
    if (!moves) {
      setNotice({ kind: "err", text: "Pick a day and a time to move it to." });
      return;
    }
    const target = moves.find((m) => m.id === post.id)!.target;
    commitMany(moves, `Moved to ${whenLabel(target.toISOString())}${moves.length > 1 ? `, with the ${moves.length - 1} other ticked post${moves.length === 2 ? "" : "s"}` : ""}.`);
  };

  /**
   * Which half hour of a week cell the pointer sits in. Snapping to :00/:30 matches how calendars behave and keeps a
   * drop predictable; the exact-minute paths are a ghost slot, and the panel's Move to.
   */
  const halfFor = (e: React.DragEvent<HTMLElement>): 0 | 30 => {
    const r = e.currentTarget.getBoundingClientRect();
    return r.height > 0 && (e.clientY - r.top) / r.height >= 0.5 ? 30 : 0;
  };

  /** Open a post in the panel. Below the two-column width the panel sits under the grid, so it is scrolled to. */
  const openPost = (id: string) => {
    setOpen(id);
    requestAnimationFrame(() => {
      if (window.matchMedia("(max-width: 1023.98px)").matches) panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  /**
   * A post on the grid or in the drafts line. Rendered by a CALL, not as a component: a component declared in this
   * body would be a new type on every render, and React would remount the chip being dragged under the pointer.
   * A held post can't be dragged and opens on Approvals (its review is its path); any other opens in the panel.
   */
  const chip = (p: CalendarPost, where: "grid" | "line") => {
    const held = p.kind === "held";
    const ghost = held || p.kind === "proposed";
    const on = open === p.id;
    const dragging = dragId === p.id || (dragId !== null && selected.has(dragId) && selected.has(p.id));
    const time = p.scheduledAt ? timeLabel(new Date(p.scheduledAt)) : null;
    const title = heldTitle(p.text);
    const note = chipNote(p.kind, p.held);
    const label = `${time ? `${time}, ` : ""}${title} · ${typeLabel(p.kind, p.held, p.onSlot)}${held ? " · opens on Approvals" : ""}`;
    const body = where === "line" ? (
      <span className="flex items-center gap-1 min-w-0">
        <GripVertical className="w-3 h-3 shrink-0 text-[var(--mute)]" aria-hidden />
        <span className="truncate">{title}</span>
      </span>
    ) : (
      <>
        <span className="flex items-center gap-1">
          {p.providers.map((prov) => (
            <span key={prov} className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: networkFor(prov)?.color ?? "var(--mute)" }} />
          ))}
          {time && <span className="font-mono text-micro font-bold text-[var(--slate)]">{time}</span>}
        </span>
        <span className="line-clamp-2 leading-snug">{title}</span>
        {note && <span className="font-mono text-micro" style={{ color: held ? "var(--amber-on)" : "var(--mute)" }}>{note}</span>}
      </>
    );
    return (
      <div
        key={p.id}
        draggable={!held}
        onDragStart={held ? undefined : () => setDragId(p.id)}
        onDragEnd={() => setDragId(null)}
        className={`rounded-md border flex items-start gap-1 text-micro ${where === "line" ? "px-2 py-1 max-w-[16rem]" : "px-1.5 py-1"} ${held ? "cursor-default" : "cursor-grab active:cursor-grabbing"}`}
        style={{
          background: on ? "var(--accent-soft)" : ghost ? "transparent" : "var(--panel)",
          borderStyle: ghost ? "dashed" : "solid",
          borderColor: on || dragging || selected.has(p.id) ? "var(--accent)" : held ? "var(--amber)" : "var(--line)",
          opacity: dragging ? 0.5 : ghost ? 0.85 : 1,
        }}
        title={p.text || "(image only)"}
        data-calendar-chip={p.kind}
      >
        {canTick(p) && (
          <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleSelected(p.id)}
            aria-label={`Tick "${title.slice(0, 40)}" to move it with the others`} className="w-3 h-3 m-0 mt-0.5 shrink-0" />
        )}
        {held ? (
          <Link href={approvalsHref(p.id)} draggable={false} aria-label={label} className="flex-1 min-w-0 flex flex-col gap-0.5 text-[var(--ink)] no-underline">
            {body}
          </Link>
        ) : (
          <div
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={label}
            onClick={() => openPost(p.id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPost(p.id); } }}
            className="flex-1 min-w-0 flex flex-col gap-0.5 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-sm"
          >
            {body}
          </div>
        )}
      </div>
    );
  };

  const line = draftLine({ undated: drafts.length, queueable, heldDrafts, hasSlots: ctx.canQueue, view, filtered: !!(filter.net || filter.cat || filter.camp) });
  const cur = pickOpenPost(items, open);
  const days = agendaDays(shown, timeZone);
  const scheduledShown = shown.filter((p) => p.status === "scheduled").length;
  const scheduledAll = items.filter((p) => p.status === "scheduled").length;
  const tickLine = tickedLine(ticked.length);
  const hidden = hiddenLine(hiddenByFilter);
  const nOn = filtersOn(filter);

  const toolbar = (
    <CalendarToolbar
      prev={view === "agenda" ? null : { label: "Previous", aria: view === "week" ? "Previous week" : "Previous month", onClick: () => setAt(dayKey(stepCursor(cursor, view, -1))) }}
      today={view === "agenda" ? null : { label: "Today", onClick: () => setAt(null) }}
      next={view === "agenda" ? null : { label: "Next", aria: view === "week" ? "Next week" : "Next month", onClick: () => setAt(dayKey(stepCursor(cursor, view, 1))) }}
      period={view === "agenda" ? "Everything scheduled" : view === "week" ? weekRangeLabel(weekStart) : cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
      layout={(["month", "week", "agenda"] as const).map((v) => ({ label: v === "month" ? "Month" : v === "week" ? "Week" : "Agenda", on: view === v, onClick: () => setView(v) }))}
      show={[
        { label: "All", href: calendarHref(state, { show: "all" }), on: initial.show === "all" },
        { label: "Posts", href: calendarHref(state, { show: "posts" }), on: initial.show === "posts" },
        { label: "Articles", href: calendarHref(state, { show: "articles" }), on: false },
      ]}
      filters={{ label: nOn ? `Filters · ${nOn}` : "Filters", open: filtersOpen, onClick: () => setFiltersOpen((o) => !o) }}
      legend={articles.length > 0 && view !== "agenda"}
    />
  );

  // Same height as the grid, so the page doesn't jump when it arrives.
  if (!mounted) {
    return (
      <div className="mb-6" data-elsie="social-calendar">
        {notes}
        <div className="shimmer h-[30rem] w-full rounded-xl" aria-busy="true" aria-label="Loading the calendar" />
      </div>
    );
  }

  return (
    <div className="mb-6" data-elsie="social-calendar">
      {toolbar}

      {/* Filters (E-SOC-12): network, category, campaign, and whether proposed and held posts show as ghosts. */}
      {filtersOpen && (
        <div className="card !p-3 mb-3 flex flex-wrap items-end gap-3" data-filters-panel>
          {fields.net && (
            <label className="flex flex-col gap-1 text-2xs font-semibold">
              Network
              <select value={filter.net} onChange={(e) => setFilter({ ...filter, net: e.target.value })} className={SEL}>
                <option value="">Every network</option>
                {networks.map((n) => <option key={n} value={n}>{networkFor(n)?.label ?? n}</option>)}
              </select>
            </label>
          )}
          {fields.cat && (
            <label className="flex flex-col gap-1 text-2xs font-semibold">
              Category
              <select value={filter.cat} onChange={(e) => setFilter({ ...filter, cat: e.target.value })} className={SEL}>
                <option value="">Every category</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                <option value="__none__">No category</option>
              </select>
            </label>
          )}
          {fields.camp && (
            <label className="flex flex-col gap-1 text-2xs font-semibold">
              Campaign
              <select value={filter.camp} onChange={(e) => setFilter({ ...filter, camp: e.target.value })} className={SEL}>
                <option value="">Every campaign</option>
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 text-xs min-h-9 cursor-pointer">
            <input type="checkbox" checked={filter.ghosts} onChange={(e) => setFilter({ ...filter, ghosts: e.target.checked })} />
            Show proposed and held posts
          </label>
          {hidden && <span className="text-xs font-semibold" style={{ color: "var(--amber-on)" }} data-calendar-hidden>{hidden}</span>}
          <span className="flex-1 min-w-48 text-2xs text-[var(--mute)]">Post filters never hide articles. The address keeps every filter, so a filtered calendar is a link.</span>
        </div>
      )}

      {notes}

      {notice && (
        <div role="status" className="flex flex-wrap items-center gap-2 mb-3 px-3 py-2 rounded-lg text-xs font-semibold"
          style={{ background: notice.kind === "ok" ? "var(--green-soft)" : "var(--rose-soft)", color: notice.kind === "ok" ? "var(--green-on)" : "var(--rose-on)" }}
          data-calendar-notice={notice.kind}>
          <span className="flex-1 min-w-48">{notice.text}</span>
          <button type="button" className="btn sm" onClick={() => setNotice(null)}>Dismiss</button>
        </div>
      )}

      {/* The drafts with no time: one line above the grid (was a tray under it, and a list under that). */}
      {line && (
        <div className="flex flex-wrap items-center gap-2 mb-3 px-3 py-2 rounded-lg border border-dashed border-[var(--line-2)] bg-[var(--bg)] text-xs" data-calendar-drafts={drafts.length}>
          <strong>{line.head}</strong>
          {(allDrafts ? drafts : drafts.slice(0, LINE_DRAFTS)).map((p) => chip(p, "line"))}
          {drafts.length > LINE_DRAFTS && (
            <button type="button" className="text-2xs underline" onClick={() => setAllDrafts((a) => !a)}>
              {allDrafts ? "Fewer" : `${drafts.length - LINE_DRAFTS} more`}
            </button>
          )}
          {line.hint && <span className="text-2xs text-[var(--mute)] flex-1 min-w-48">{line.hint}{line.queue ? ", or" : "."}</span>}
          {!line.hint && <span className="flex-1" />}
          {line.queue && (
            <form action={queueAllDraftsAction}>
              <input type="hidden" name="back" value={closedHere} />
              <SubmitButton className="btn sm" pendingText="Queueing…" title={line.queue.title} data-queue-all>
                <ListPlus className="w-3.5 h-3.5" /> {line.queue.label}
              </SubmitButton>
            </form>
          )}
          <Link href="/social/drafts" className="text-2xs underline">Open Drafts</Link>
        </div>
      )}

      <div className="grid gap-3.5 items-start lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {view === "month" && (
            <>
              <div className="card !p-2" role="grid" aria-label={cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}>
                <div className="grid grid-cols-7 gap-1 mb-1" role="row">
                  {WEEKDAYS.map((d) => (
                    <div key={d} role="columnheader" className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] text-center py-1">{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {Array.from({ length: blanks }).map((_, i) => <div key={`b${i}`} />)}
                  {Array.from({ length: daysInMonth }).map((_, i) => {
                    const day = i + 1;
                    const key = dayKey(new Date(year, month, day));
                    const dayPosts = byDay.get(key) ?? [];
                    const isToday = key === todayKey;
                    const isOver = overDay === key;
                    const isPast = new Date(year, month, day, 23, 59, 59).getTime() < now;
                    return (
                      <div
                        key={key}
                        role="gridcell"
                        onDragOver={(e) => { e.preventDefault(); setOverDay(key); }}
                        onDragLeave={() => setOverDay((k) => (k === key ? null : k))}
                        onDrop={(e) => { e.preventDefault(); setOverDay(null); if (dragId) moveTo(dragId, key); setDragId(null); }}
                        className="min-h-24 rounded-lg border p-1 flex flex-col gap-1 min-w-0"
                        style={{
                          borderColor: isOver ? "var(--accent)" : isToday ? "var(--blue)" : "var(--line)",
                          background: isOver ? "var(--accent-soft)" : isPast ? "var(--zebra)" : "transparent",
                        }}
                      >
                        <span className={`font-mono text-micro ${isToday ? "font-bold" : "text-[var(--mute)]"}`}>{day}</span>
                        {(articlesByDay.get(key) ?? []).map((a) => <ArticleMark key={a.id} a={a} />)}
                        {(besideByDay.get(key) ?? []).map((p) => <NextDoorMark key={p.id} p={p} />)}
                        {dayPosts.map((p) => chip(p, "grid"))}
                        {(freeByDay.get(key) ?? []).map((iso) => (
                          <GhostSlot key={iso} iso={iso} onTake={(t) => { setOverDay(null); if (dragId) dropAt(dragId, t); setDragId(null); }} />
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
              <p className="text-2xs text-[var(--mute)] mt-1.5 mb-0">
                Drag a post to another day to move it (it keeps its time), or onto a free slot for that time; a refused move snaps back with the reason. Tick several and they move together. A held post can’t be dragged and opens on Approvals.
              </p>
            </>
          )}

          {view === "week" && (
            // Seven columns plus a time gutter won't compress onto a phone, so the grid keeps its width and scrolls
            // horizontally. The page body must never scroll sideways.
            <div className="card !p-2">
              <div className="flex items-center gap-1.5 mb-2 text-2xs" role="group" aria-label="Hours">
                <span className="text-[var(--mute)]">Hours:</span>
                <button type="button" className={`btn sm ${allHours ? "!border-[var(--accent)]" : ""}`} aria-pressed={allHours} onClick={() => setAllHours(true)}>All 24h</button>
                <button type="button" className={`btn sm ${allHours ? "" : "!border-[var(--accent)]"}`} aria-pressed={!allHours} onClick={() => setAllHours(false)}>Busy hours</button>
              </div>
              <div className="overflow-x-auto">
                <div style={{ minWidth: "62rem" }}>
                  <div className="grid gap-1 mb-1" style={{ gridTemplateColumns: WEEK_COLUMNS }}>
                    <div />
                    {weekDays.map((d) => {
                      const isToday = dayKey(d) === todayKey;
                      return (
                        <div key={dayKey(d)} className="text-center py-1 rounded-md" style={{ background: isToday ? "var(--blue-soft)" : "transparent" }}>
                          <div className="text-micro font-mono uppercase tracking-wider" style={{ color: isToday ? "var(--blue-on)" : "var(--mute)" }}>
                            {WEEKDAYS[(d.getDay() + 6) % 7]}
                          </div>
                          <div className={`font-mono text-2xs ${isToday ? "font-bold" : "text-[var(--mute)]"}`}>{d.getDate()}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid gap-1" style={{ gridTemplateColumns: WEEK_COLUMNS }}>
                    {Array.from({ length: lastHour - firstHour + 1 }, (_, i) => firstHour + i).flatMap((hour) => [
                      <div key={`h${hour}`} className="font-mono text-micro text-[var(--mute)] text-right pr-1 pt-0.5">{hourLabel(hour)}</div>,
                      ...weekDays.map((d) => {
                        const key = `${dayKey(d)}#${hour}`;
                        const cellPosts = byCell.get(key) ?? [];
                        const cellFree = freeByCell.get(key) ?? [];
                        const over = overCell?.key === key ? overCell : null;
                        // The whole hour is gone, so a drop here could only be a mistake.
                        const isPast = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour + 1).getTime() <= now;
                        return (
                          <div
                            key={key}
                            onDragOver={(e) => { e.preventDefault(); if (!isPast) setOverCell({ key, half: halfFor(e) }); }}
                            onDragLeave={() => setOverCell((c) => (c?.key === key ? null : c))}
                            onDrop={(e) => {
                              e.preventDefault();
                              const half = halfFor(e);
                              setOverCell(null);
                              if (dragId) dropAt(dragId, new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, half));
                              setDragId(null);
                            }}
                            className="min-h-11 rounded-md border p-0.5 flex flex-col gap-0.5 min-w-0"
                            style={{
                              borderColor: over ? "var(--accent)" : "var(--line)",
                              background: over ? "var(--accent-soft)" : isPast ? "var(--zebra)" : "transparent",
                            }}
                          >
                            {/* Say where the drop will actually land, since it snaps. */}
                            {over && <span className="font-mono text-micro self-end" style={{ color: "var(--accent-on)" }}>{hourLabel(hour, over.half)}</span>}
                            {(articlesByCell.get(key) ?? []).map((a) => <ArticleMark key={a.id} a={a} />)}
                            {(besideByCell.get(key) ?? []).map((p) => <NextDoorMark key={p.id} p={p} />)}
                            {cellPosts.map((p) => chip(p, "grid"))}
                            {cellFree.map((iso) => (
                              <GhostSlot key={iso} iso={iso} onTake={(t) => { setOverCell(null); if (dragId) dropAt(dragId, t); setDragId(null); }} />
                            ))}
                          </div>
                        );
                      }),
                    ])}
                  </div>
                </div>
              </div>
              <p className="text-2xs text-[var(--mute)] mt-1.5 mb-0">
                A drop snaps to the half hour; a free slot gives its exact time.
                {!allHours && (firstHour > 0 || lastHour < 23) && <> Showing {hourLabel(firstHour)}–{hourLabel(lastHour)}: nothing is hidden, the hours widen to fit whatever is scheduled. Use <b>All 24h</b> to schedule outside them.</>}
              </p>
            </div>
          )}

          {view === "agenda" && (
            <div className="flex flex-col gap-3">
              {articlesAhead.length > 0 && (
                <section className="card !p-0" data-agenda-articles>
                  <h3 className="m-0 px-4 py-2.5 font-mono font-bold text-sm">Articles due <span className="font-normal text-[var(--mute)]">{articlesAhead.length}</span></h3>
                  <ul className="m-0 p-0 list-none">
                    {articlesAhead.map((a) => (
                      <li key={a.id} className="flex items-baseline gap-3 flex-wrap px-4 py-2 border-t border-[var(--line)] text-xs">
                        <span className="font-mono text-2xs text-[var(--mute)] w-40 shrink-0">{a.when}</span>
                        <Link href={`/blog/${a.id}`} className="underline">{a.title}</Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {beside.length > 0 && (
                <section className="card !p-0" data-agenda-next-door>
                  <h3 className="m-0 px-4 py-2.5 font-mono font-bold text-sm">Other workspaces, on accounts you share <span className="font-normal text-[var(--mute)]">{beside.length}</span></h3>
                  <ul className="m-0 p-0 list-none">
                    {beside.map((p) => (
                      <li key={p.id} className="flex items-baseline gap-3 flex-wrap px-4 py-2 border-t border-[var(--line)] text-xs">
                        <span className="font-mono text-2xs text-[var(--mute)] w-40 shrink-0">{whenLabel(p.at)}</span>
                        <span className="min-w-0 flex-1">{p.who} · {p.where}{p.text ? <span className="text-[var(--mute)]"> · {p.text}</span> : null}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section className="card !p-0" data-agenda-scheduled={scheduledShown}>
                <h3 className="m-0 px-4 py-2.5 font-mono font-bold text-sm">Scheduled <span className="font-normal text-[var(--mute)]">{scheduledShown}</span></h3>
                {days.length === 0 ? (
                  <div className="px-4 pb-3">
                    {scheduledAll === 0
                      ? <EmptyState line="Nothing is scheduled." note="Compose a post and pick Schedule, or queue an approved draft into the next free slot." action={{ label: "Compose a post", href: "/social/compose" }} />
                      : <EmptyState line="Nothing scheduled matches these filters." note="Post filters are under Filters; the address keeps them." action={null} />}
                  </div>
                ) : days.map((d) => (
                  <div key={d.key} className="flex flex-wrap gap-x-4 gap-y-1 px-4 py-2.5 border-t border-[var(--line)]">
                    <span className="w-40 shrink-0 text-xs font-semibold">{d.label}</span>
                    <div className="flex-1 min-w-64 flex flex-col gap-1">
                      {d.posts.map(({ post, time }) => (
                        <div key={post.id} className="flex items-center gap-2">
                          <button type="button" aria-pressed={open === post.id} onClick={() => openPost(post.id)}
                            className={`flex-1 min-w-0 text-left flex items-baseline gap-2 rounded-md px-1.5 py-1 text-xs hover:bg-[var(--zebra)] ${open === post.id ? "bg-[var(--accent-soft)]" : ""}`}>
                            <b className="font-mono tabular-nums">{time}</b>
                            <span className="min-w-0">
                              {heldTitle(post.text)}{" "}
                              <span className="text-2xs text-[var(--mute)]">· {post.providers.map((n) => networkFor(n)?.label ?? n).join(" · ")} · {typeLabel(post.kind, post.held, post.onSlot)}</span>
                            </span>
                          </button>
                          <Link href={`/social/${post.id}/edit?back=${encodeURIComponent(calendarHref(state, { open: post.id }))}`} className="btn sm shrink-0" aria-label={`Edit ${heldTitle(post.text).slice(0, 40)}`}>
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </Link>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            </div>
          )}
        </div>

        <aside ref={panelRef} aria-label="The picked post" className={`lg:sticky lg:top-8 scroll-mt-16 ${cur ? "" : "max-lg:hidden"}`}>
          {cur ? (
            <CalendarPanel
              key={`${cur.id}|${cur.scheduledAt ?? ""}`}
              post={cur}
              when={whenLabel(cur.scheduledAt)}
              close={cur.scheduledAt && !cur.held ? closeTo(new Date(cur.scheduledAt), cur.accountIds, nextDoor) : null}
              ctx={ctx}
              back={here}
              closedBack={closedHere}
              tickedCount={selected.has(cur.id) && ticked.length > 1 ? ticked.length : 0}
              onMove={(day, time) => moveFromPanel(cur, day, time)}
              onClose={() => setOpen(null)}
            />
          ) : (
            <div className="card !p-3.5 text-xs text-[var(--mute)]" data-calendar-panel-empty>
              Press a post to see it here, with Move to, Edit and Post now.
            </div>
          )}
        </aside>
      </div>

      {/* Ticked posts: a bar at the foot of the window, so ticking never shifts the grid under the pointer. */}
      {tickLine && (
        <div role="status" className="card sticky bottom-3 z-20 mt-3 !py-2 flex flex-wrap items-center gap-2 text-xs shadow-lg !border-[var(--line-2)]" data-calendar-ticked={ticked.length}>
          <span className="flex-1 min-w-48 font-semibold">{tickLine}</span>
          <button type="button" className="btn sm" onClick={() => saveSelected(new Set())}>Clear</button>
        </div>
      )}
    </div>
  );
}

const subscribeNothing = () => () => {};
/** One array for "no articles", so the default prop doesn't change identity on every render and re-run the memos. */
const NO_ARTICLES: CalendarArticleMark[] = [];
const NO_NEXT_DOOR: NextDoor[] = [];

/**
 * The time, re-read each minute, so "past" and "today" move on while the calendar stays open. Kept in state rather
 * than read during render (PRF-04).
 */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** At the moment of the drop — a minute's grace for a slow hand. */
function hasPassed(target: Date): boolean {
  return target.getTime() < Date.now() - 60_000;
}
