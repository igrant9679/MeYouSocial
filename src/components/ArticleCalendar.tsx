"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { calendarControls, KIND_LABEL, trayLine, whenLine } from "@/lib/articles-tabs-view";
import { rescheduleArticleAction } from "@/app/actions/article-calendar";

/**
 * The articles' publishing calendar (E-ART-07). The month is laid out on the
 * SERVER in the posting timezone — each cell's `key` is that zone's day — so a
 * drop sends a day and the server keeps the article's time of day there; the
 * browser does no zone maths. Only admins move anything (the same rule as the
 * editor's Schedule).
 *
 * One screen since 2026-12-10 (the "Articles' tabs" mock-ups): a chip is its
 * time and title, and pressing it opens the article BESIDE the month — when it
 * goes out, what would stop it, Move to (the date box every chip used to
 * carry), Take it off the calendar (the chip's ✕) and Open the article. The
 * articles waiting with no time are one line above the month. Drag is still
 * an enhancement on both. `calendarControls` = the old chip's conditions
 * (`npm run eval:articles-tabs`).
 */

export type CalendarCell = { key: string; day: number; past: boolean; today: boolean; publishDay: boolean };
export type CalendarArticle = {
  id: string;
  title: string;
  /** YYYY-MM-DD in the posting zone; null = waiting at final approval with no time. */
  day: string | null;
  time: string | null;
  kind: "published" | "scheduled" | "ready";
  /** Why it won't publish when it falls due — failing checks, no website. */
  problems: string[];
  /** A person puts it on the site: nothing publishes on its day. */
  hand?: boolean;
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HUE = { published: "green", scheduled: "blue", ready: "amber" } as const;

export function ArticleCalendar({ cells, blanks, articles: initial, canSchedule, initialOpen = null }: {
  cells: CalendarCell[]; blanks: number; articles: CalendarArticle[]; canSchedule: boolean; initialOpen?: string | null;
}) {
  const [articles, setArticles] = useState(initial);
  const [openId, setOpenId] = useState<string | null>(initialOpen && initial.some((a) => a.id === initialOpen) ? initialOpen : null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // On a narrow screen the panel sits under the month: a press brings it into view (never the first render, so a
  // `?open=` link leaves the page at its top). Side by side, it is already on screen and the page stays put.
  const panelRef = useRef<HTMLElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || !openId) return;
    pressed.current = false;
    const el = panelRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight * 0.7 && r.bottom > 96) return;
    el.scrollIntoView({ block: "start" });
  }, [openId]);
  const [, startTransition] = useTransition();

  const move = (id: string, day: string | null) => {
    const before = articles.find((a) => a.id === id);
    if (!before || !calendarControls(canSchedule, before.kind).move) return;
    setArticles((list) => list.map((a) => (a.id === id ? { ...a, day, kind: day ? "scheduled" : "ready", time: day ? a.time ?? "09:00" : null } : a)));
    startTransition(() => {
      void rescheduleArticleAction(id, day).then((res) => {
        setMsg({ ok: res.ok, text: res.message });
        if (!res.ok) setArticles((list) => list.map((a) => (a.id === id ? before : a)));
      }).catch(() => {
        setMsg({ ok: false, text: "The server couldn't be reached — nothing moved." });
        setArticles((list) => list.map((a) => (a.id === id ? before : a)));
      });
    });
  };
  const tray = articles.filter((a) => a.day === null);
  const open = articles.find((a) => a.id === openId) ?? null;

  const chip = (a: CalendarArticle, inTray = false) => {
    const movable = calendarControls(canSchedule, a.kind).move;
    const on = a.id === openId;
    const edge = on ? "var(--accent)" : "var(--line)";
    return (
      <button
        key={a.id}
        type="button"
        draggable={movable}
        onDragStart={movable ? () => setDragId(a.id) : undefined}
        onDragEnd={() => setDragId(null)}
        onClick={() => { pressed.current = !on; setOpenId(on ? null : a.id); }}
        aria-pressed={on}
        title={a.title}
        data-article-chip={a.kind}
        className={`text-left rounded-md border ${inTray ? "inline-flex items-center gap-1.5 min-h-9 px-2.5 max-w-80 text-xs font-semibold" : "w-full flex flex-col gap-0.5 px-1.5 py-1"} ${movable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"}`}
        style={{
          background: on ? "var(--accent-soft)" : "var(--card)",
          // Longhands only: a shorthand (`borderLeft`, `borderColor`) beside a longhand makes React warn, and a press that
          // re-renders the chip can leave the wrong colour on its left edge.
          borderTopColor: edge,
          borderRightColor: edge,
          borderBottomColor: edge,
          borderLeftColor: inTray ? edge : `var(--${a.problems.length ? "rose" : HUE[a.kind]})`,
          borderLeftWidth: inTray ? undefined : 4,
        }}
      >
        {inTray ? (
          <>
            <span aria-hidden className="w-2 h-2 rounded-full shrink-0" style={{ background: `var(--${a.problems.length ? "rose" : "amber"})` }} />
            <span className="truncate">{a.title}</span>
          </>
        ) : (
          <>
            <span className="flex flex-wrap items-center gap-x-1 text-micro font-bold" style={{ color: `var(--${HUE[a.kind]}-on)` }}>
              {a.time && <span>{a.time}</span>}
              <span>· {KIND_LABEL[a.kind]}</span>
              {a.problems.length > 0 && <span className="ml-auto" style={{ color: "var(--rose-on)" }}>won&apos;t publish</span>}
              {a.hand && !a.problems.length && a.kind === "scheduled" && <span className="ml-auto text-[var(--mute)]">by hand</span>}
            </span>
            <span className="text-2xs font-semibold leading-snug line-clamp-2">{a.title}</span>
          </>
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className="text-xs m-0 px-2.5 py-1.5 rounded-lg" style={{ background: msg.ok ? "var(--green-soft)" : "var(--rose-soft)", color: msg.ok ? "var(--green-on)" : "var(--rose-on)" }}>{msg.text}</p>
      )}

      <div
        className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-[var(--line-2)]"
        onDragOver={(e) => { if (dragId && articles.find((a) => a.id === dragId)?.kind === "scheduled") e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); if (dragId) move(dragId, null); setDragId(null); }}
        data-calendar-tray
      >
        <b className="text-sm">{trayLine(tray.length)}</b>
        {tray.map((a) => chip(a, true))}
        <span className="flex-1" />
        <span className="text-xs text-[var(--mute)]">
          {canSchedule
            ? tray.length ? "Drag one onto a day (09:00 unless it had a time), or press it to pick a day. Drop a scheduled one here to take it off." : "Drop a scheduled article here to take it off the calendar."
            : "An admin schedules these."}
        </span>
      </div>

      <div className="flex flex-wrap items-start gap-4">
        <div className="card !p-2 overflow-x-auto flex-[2.2_1_44rem] min-w-0">
          <div style={{ minWidth: "44rem" }}>
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEKDAYS.map((d) => <div key={d} className="text-micro font-mono uppercase tracking-wider text-[var(--mute)] text-center py-1">{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: blanks }).map((_, i) => <div key={`b${i}`} />)}
              {cells.map((c) => {
                const here = articles.filter((a) => a.day === c.key);
                const isOver = over === c.key;
                return (
                  <div
                    key={c.key}
                    data-day={c.key}
                    onDragOver={(e) => { if (!c.past && dragId) { e.preventDefault(); setOver(c.key); } }}
                    onDragLeave={() => setOver((k) => (k === c.key ? null : k))}
                    onDrop={(e) => { e.preventDefault(); setOver(null); if (dragId && !c.past) move(dragId, c.key); setDragId(null); }}
                    className="min-h-24 rounded-lg border p-1 flex flex-col gap-1"
                    style={{
                      borderColor: isOver ? "var(--accent)" : c.today ? "var(--blue)" : "var(--line)",
                      background: isOver ? "var(--accent-soft)" : c.past ? "var(--zebra)" : "transparent",
                    }}
                  >
                    <div className="flex items-center gap-1">
                      <span className={`font-mono text-micro ${c.today ? "font-bold" : "text-[var(--mute)]"}`}>{c.day}</span>
                      {c.publishDay && <span className="font-mono text-micro uppercase tracking-wider px-1 rounded" style={{ background: "var(--cyan-soft)", color: "var(--cyan-on)" }} title="The workspace's publish day — the autopilot publishes gate-passing articles on it">publish day</span>}
                    </div>
                    {here.map((a) => chip(a))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <aside ref={panelRef} aria-label="The article" className="card flex-[1_1_18rem] max-w-sm min-w-0 flex flex-col gap-3 scroll-mt-14" data-calendar-panel={open ? open.id : ""}>
          {open ? <Panel a={open} canSchedule={canSchedule} onMove={(day) => move(open.id, day)} /> : (
            <p className="text-sm text-[var(--mute)] m-0">Press an article on the calendar to see when it goes out and what could stop it.</p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Panel({ a, canSchedule, onMove }: { a: CalendarArticle; canSchedule: boolean; onMove: (day: string | null) => void }) {
  const c = calendarControls(canSchedule, a.kind);
  const hue = HUE[a.kind];
  return (
    <>
      <span className="tag self-start" style={{ background: `var(--${hue}-soft)`, color: `var(--${hue}-on)` }}>{KIND_LABEL[a.kind]}</span>
      <h2 className="text-base font-bold leading-snug m-0 break-words">{a.title}</h2>
      <p className="text-sm m-0">{whenLine(a)}</p>
      {a.problems.map((p) => (
        <p key={p} className="text-sm font-semibold m-0 px-2.5 py-2 rounded-lg" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>{a.hand ? `A check holds it: ${p}` : `Won't publish: ${p}`}</p>
      ))}
      {c.move && (
        <label className="text-sm flex flex-col gap-1">
          <span className="text-xs font-semibold">{a.kind === "scheduled" ? "Move to" : "Give it a day"}</span>
          <input
            type="date"
            value={a.day ?? ""}
            onChange={(e) => e.target.value && onMove(e.target.value)}
            aria-label={`Schedule “${a.title.slice(0, 40)}” for a day`}
            className="w-full font-mono"
          />
          <span className="text-xs text-[var(--mute)]">At {a.time ?? "09:00"}.{a.hand ? "" : " The checks run again when it falls due."}</span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Link href={`/blog/${a.id}`} className="btn primary">Open the article</Link>
        {c.unschedule && (
          <button type="button" onClick={() => onMove(null)} className="btn" aria-label={`Take “${a.title.slice(0, 40)}” off the calendar`}>Take it off the calendar</button>
        )}
      </div>
    </>
  );
}
