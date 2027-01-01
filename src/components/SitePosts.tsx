"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Loader2, Sparkles } from "lucide-react";
import { useKeptDraft } from "@/lib/use-kept-draft";
import type { Offer, SitePage } from "@/lib/site-posts";
import type { Added, SitePages, Suggested } from "@/lib/site-posts-run";

type Mine = Offer & { on: boolean };
type Held = { offers: Mine[]; line: string };
const NONE: Held = { offers: [], line: "" };
const SHOWN = 12;
const FAILED = "That didn't work just now. Try again in a minute.";

const ask = async <T,>(path: string, body?: unknown): Promise<T | null> => {
  try {
    const r = await fetch(path, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch { return null; }
};

// ⚠ The lists come as types only: lib/site-posts.ts reaches the database, so its numbers arrive as `limits`.
/** Tick pages of the website, see the posts they could give, approve the good ones (lib/site-posts.ts). */
export function SitePosts({ keepAs, limits, topics, pace, reach, admin }: { keepAs: string; limits: { pages: number; hook: number }; topics: { id: string; name: string }[]; pace: string; reach: string; admin: boolean }) {
  const [list, setList] = useState<SitePages | { problem: string } | null>(null);
  const [ticks, setTicks] = useState<string[]>([]);
  const [find, setFind] = useState("");
  const [all, setAll] = useState(false);
  const [held, setHeld] = useState<Held>(NONE);
  const [busy, setBusy] = useState<"" | "suggest" | "add">("");
  const [says, setSays] = useState<{ ok: boolean; line: string; board?: boolean } | null>(null);
  const result = useRef<HTMLDivElement>(null);
  // A paid answer survives a reload of this tab.
  useKeptDraft<Held>({ slot: `site-posts:${keepAs}`, saved: NONE, draft: held, dirty: held.offers.length > 0, pending: false, ok: false, restore: setHeld });

  useEffect(() => {
    let here = true;
    void ask<SitePages | { problem: string }>("/api/ideas/website").then((r) => {
      if (!here) return;
      setList(r ?? { problem: "Your website couldn't be read just now. Reload the page in a minute." });
      if (r && "pages" in r) setTicks(r.ticked);
    });
    return () => { here = false; };
  }, []);

  const pages = list && "pages" in list ? list.pages : [];
  const words = find.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = pages.filter((p) => words.every((w) => `${p.name} ${p.label}`.toLowerCase().includes(w)));
  const rows = all || words.length ? hits : hits.slice(0, SHOWN);
  const hidden = ticks.filter((t) => !rows.some((p) => p.url === t)).length;
  const full = ticks.length >= limits.pages;
  const chosen = held.offers.filter((o) => o.on);
  const change = (i: number, part: Partial<Mine>) => setHeld((h) => ({ ...h, offers: h.offers.map((o, n) => (n === i ? { ...o, ...part } : o)) }));
  const show = () => requestAnimationFrame(() => result.current?.scrollIntoView({ block: "start", behavior: "smooth" }));

  const suggest = async () => {
    setBusy("suggest"); setSays(null);
    const r = await ask<Suggested>("/api/ideas/website", { urls: ticks });
    setBusy("");
    if (r?.ok) setHeld((h) => ({ line: r.line, offers: [...r.offers.filter((o) => !h.offers.some((x) => x.hook === o.hook)).map((o) => ({ ...o, on: false })), ...h.offers] }));
    setSays(r ? { ok: r.ok, line: r.line } : { ok: false, line: FAILED });
    show();
  };
  const add = async () => {
    setBusy("add"); setSays(null);
    const sent = chosen;
    const r = await ask<Added>("/api/ideas/website/add", { ideas: sent.map(({ url, hook, passage, topicId }) => ({ url, hook, passage, topicId })) });
    setBusy("");
    if (r?.ok) {
      setHeld((h) => ({ line: "", offers: h.offers.filter((o) => !sent.includes(o)) }));
      setList((l) => (l && "pages" in l ? { ...l, pages: l.pages.map((p) => ({ ...p, made: p.made + sent.filter((s) => s.url === p.url).length })) } : l));
    }
    setSays(r ? { ok: r.ok, line: r.line, board: r.ok } : { ok: false, line: FAILED });
    show();
  };

  return (
    <div className="flex flex-col gap-3">
      <section className="card flex flex-col gap-3" aria-label="Pages of your website" data-site-pages={pages.length}>
        <p className="m-0 text-sm max-w-3xl">Tick up to {limits.pages} pages. Publisher reads them and suggests posts, each with the sentence of the page it rests on. You approve the ones you want; the post then leads people to its page.</p>
        {!list ? (
          <p className="m-0 text-sm text-[var(--mute)] flex items-center gap-2" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Looking up the pages of your website…</p>
        ) : "problem" in list ? (
          <p className="m-0 text-sm" role="alert" style={{ color: "var(--amber-on)" }}>{list.problem}</p>
        ) : !list.site ? (
          <p className="m-0 text-sm" data-site-none>
            Publisher doesn&apos;t know your website yet. {admin ? <><Link href="/brand#company" className="underline">Type its address on Brand, under Company</Link>, then come back.</> : "Ask an admin to type its address on Brand, under Company."}
          </p>
        ) : !pages.length ? (
          <p className="m-0 text-sm">No page could be found on {list.site}. Try again later.</p>
        ) : (
          <>
            {pages.length > SHOWN && (
              <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={`Find a page of ${list.site}`} aria-label="Find a page" className="w-full max-w-md text-sm" />
            )}
            <ul className="list-none m-0 p-0 grid gap-x-4 lg:grid-cols-2">
              {rows.map((p) => <PageRow key={p.url} p={p} on={ticks.includes(p.url)} max={limits.pages} full={full} topic={topics.find((t) => t.id === p.topicId)?.name} toggle={(on) => setTicks((t) => (on ? [...t.filter((x) => x !== p.url), p.url] : t.filter((x) => x !== p.url)))} />)}
            </ul>
            {!rows.length && <p className="m-0 text-sm text-[var(--mute)]">No page has those words in its name or address.</p>}
            {!words.length && pages.length > SHOWN && (
              <button type="button" className="btn sm self-start" onClick={() => setAll((a) => !a)} data-site-all>{all ? "Show fewer" : `Show all ${pages.length} pages`}</button>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={held.offers.length ? "btn" : "btn primary"} disabled={!ticks.length || busy !== ""} onClick={suggest} data-site-suggest>
                {busy === "suggest" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {busy === "suggest" ? "Reading them… this can take a minute" : `Suggest posts from ${ticks.length === 1 ? "this page" : ticks.length ? `these ${ticks.length} pages` : "pages"}`}
              </button>
              <span className="text-xs text-[var(--mute)]" data-site-ticked>{ticks.length} of {limits.pages} ticked{hidden ? `, ${hidden} not shown here` : ""}{ticks.length ? "" : ". Tick a page first"}</span>
              {ticks.length > 0 && <button type="button" className="text-xs underline" onClick={() => setTicks([])}>Untick all</button>}
            </div>
          </>
        )}
      </section>

      <div ref={result} aria-live="polite" style={{ scrollMarginTop: "var(--strip-h, 3rem)" }}>
        {says && (
          <p className="m-0 rounded-xl border px-4 py-2.5 text-sm font-semibold" style={{ background: `var(--${says.ok ? "green" : "amber"}-soft)`, color: `var(--${says.ok ? "green" : "amber"}-on)`, borderColor: "currentColor" }} data-site-says={says.ok ? "ok" : "no"}>
            {says.line}{says.board && <> <Link href="/ideas?format=social" className="underline">See them on the board</Link></>}
          </p>
        )}
      </div>

      {held.offers.length > 0 && (
        <section className="card flex flex-col gap-2" aria-label="Suggested posts" data-site-offers={held.offers.length}>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono font-bold text-base m-0 flex-1">Suggested posts <span className="tabular-nums">({held.offers.length})</span></h2>
            <button type="button" className="btn sm" onClick={() => setHeld((h) => ({ ...h, offers: h.offers.map((o) => ({ ...o, on: chosen.length < h.offers.length })) }))}>{chosen.length < held.offers.length ? "Tick all" : "Untick all"}</button>
            <button type="button" className="btn sm" onClick={() => { setHeld(NONE); setSays(null); }} title="These suggestions go; nothing was saved">Clear the list</button>
          </div>
          <p className="m-0 text-xs text-[var(--mute)]">Each is the idea; the post itself is written from it, in your voice. Change the words first if you like. {pace}{reach ? ` ${reach}` : ""}</p>
          <ul className="list-none m-0 p-0 flex flex-col">
            {held.offers.map((o, i) => (
              <li key={`${o.url}:${o.passage}`} className="py-3 border-t border-[var(--line)] flex gap-3" data-site-offer>
                <input type="checkbox" className="mt-2 w-5 h-5 shrink-0" checked={o.on} onChange={(e) => change(i, { on: e.target.checked })} aria-label={`Approve: ${o.hook}`} />
                <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                  <textarea value={o.hook} rows={2} maxLength={limits.hook} onChange={(e) => change(i, { hook: e.target.value })} aria-label="The post's idea" className="w-full text-sm font-semibold leading-snug resize-y field-sizing-content min-h-14" />
                  <blockquote className="m-0 pl-3 border-l-2 border-[var(--line-2)] text-xs">“{o.passage}”</blockquote>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--mute)]">
                    <a href={o.url} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-1 min-w-0 break-words">{o.page} <ExternalLink className="w-3 h-3 shrink-0" /></a>
                    {topics.length > 0 && (
                      <label className="inline-flex items-center gap-1.5">Topic
                        <select value={topics.some((t) => t.id === o.topicId) ? o.topicId! : ""} onChange={(e) => change(i, { topicId: e.target.value || null })} className="text-xs max-w-56">
                          <option value="">none</option>
                          {topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </label>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="sticky -bottom-6 max-md:-bottom-10 z-10 -mx-1 px-1 py-3 bg-[var(--bg)] border-t border-[var(--line)] flex flex-wrap items-center gap-3">
            <button type="button" className="btn primary" disabled={!chosen.length || busy !== "" || chosen.some((o) => !o.hook.trim())} onClick={add} data-site-add>
              {busy === "add" && <Loader2 className="w-4 h-4 animate-spin" />}
              {busy === "add" ? "Approving…" : chosen.length ? `Approve ${chosen.length === 1 ? "this one" : `these ${chosen.length}`}` : "Approve"}
            </button>
            <span className="text-xs text-[var(--mute)]">{chosen.length ? "They join the line of posts to be written." : "Tick the ones you want."}</span>
          </div>
        </section>
      )}
    </div>
  );
}

function PageRow({ p, on, max, full, topic, toggle }: { p: SitePage; on: boolean; max: number; full: boolean; topic?: string; toggle: (on: boolean) => void }) {
  return (
    <li className="border-t border-[var(--line)] min-w-0">
      <label className={`flex items-start gap-2.5 py-2 ${!on && full ? "opacity-60" : "cursor-pointer"}`} title={!on && full ? `${max} are ticked already. Untick one first.` : undefined} data-site-page={p.url}>
        <input type="checkbox" className="mt-0.5 w-5 h-5 shrink-0" checked={on} disabled={!on && full} onChange={(e) => toggle(e.target.checked)} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold break-words">{p.name}</span>
          <span className="block text-xs text-[var(--mute)] break-all">{p.label}</span>
          {(topic || p.made > 0 || p.post) && (
            <span className="block text-xs text-[var(--mute)]">{[p.post ? "An article or news item" : "", topic ? `Fits ${topic}` : "", p.made ? `${p.made} ${p.made === 1 ? "idea" : "ideas"} made from it` : ""].filter(Boolean).join(" · ")}</span>
          )}
        </span>
      </label>
    </li>
  );
}
