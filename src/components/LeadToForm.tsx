"use client";

import { startTransition, useActionState, useState } from "react";
import { saveLeadToAction } from "@/app/actions/lead-to";
import type { LeadOffer } from "@/lib/social/lead-to-data";

type Row = { id: string; name: string; url: string; gone: boolean };

const FIELD = "flex-1 basis-64 min-w-0 text-xs";

/** Settings → Automation → Where posts lead. Every box is state, so a refused save and a suggestion never lose what was typed. */
export function LeadToForm({ on, x, page, pageGone, topics, xAccount, prices, reach }: {
  on: boolean; x: boolean; page: string; pageGone: boolean; topics: Row[];
  /** An X account is connected. */
  xAccount: boolean; prices: { plain: string; link: string };
  /** Which accounts carry it, without the X box ticked and with it. */
  reach: { plain: { text: string; none: boolean }; withX: { text: string; none: boolean } };
}) {
  const [refused, save, saving] = useActionState(saveLeadToAction, null);
  const [isOn, setOn] = useState(on);
  const [onX, setOnX] = useState(x);
  const [rest, setRest] = useState(page);
  const [urls, setUrls] = useState<Record<string, string>>(() => Object.fromEntries(topics.map((t) => [t.id, t.url])));
  const [pages, setPages] = useState<LeadOffer["pages"]>([]);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const [guessed, setGuessed] = useState<Set<string>>(new Set());

  const suggest = async () => {
    setBusy(true);
    setLine(null);
    try {
      const r = (await (await fetch("/api/social/lead-pages", { method: "POST" })).json()) as LeadOffer | null;
      if (!r) setLine("Your website couldn't be read just now. Try again in a few minutes.");
      else if (!r.home) setLine("No website is known yet. Type the addresses here, or add Your website on Brand, under Company.");
      else {
        setPages(r.pages);
        // ⚠ Only empty boxes: what somebody typed is never replaced by a guess.
        const fill = topics.filter((t) => !urls[t.id]?.trim() && r.topics[t.id]);
        setUrls((u) => ({ ...u, ...Object.fromEntries(fill.filter((t) => !u[t.id]?.trim()).map((t) => [t.id, r.topics[t.id]])) }));
        setRest((v) => (v.trim() ? v : r.home!));
        setGuessed(new Set(fill.map((t) => t.id)));
        if (r.pages.length < 2) return setLine(`Only the home page of ${r.site} could be read, so there is nothing to suggest for the Topics. Type their pages here.`);
        setLine(`${r.pages.length} ${r.pages.length === 1 ? "page" : "pages"} found on ${r.site}. ${fill.length ? `${fill.length === 1 ? "One Topic" : `${fill.length} Topics`} got a page that seems to fit: check ${fill.length === 1 ? "it" : "each one"}, then save.` : "None seems made for a Topic without one: pick or type theirs, or leave them empty."}`);
      }
    } catch {
      setLine("Your website couldn't be read just now. Try again in a few minutes.");
    } finally {
      setBusy(false);
    }
  };

  const carries = onX ? reach.withX : reach.plain;
  const set = Object.values(urls).filter((u) => u.trim()).length;
  return (
    // Not `action={save}`: React resets a form after its action, and a refused save must leave every box and tick as it was.
    <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => save(fd)); }} className="flex flex-col gap-3" data-lead-to-form>
      <label className="inline-flex items-start gap-2 text-sm cursor-pointer">
        <input type="checkbox" name="on" checked={isOn} onChange={(e) => setOn(e.target.checked)} className="mt-1" />
        <span>Put a link to our website on the posts the engine writes</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn sm" onClick={suggest} disabled={busy} data-suggest-pages>{busy ? "Reading your website…" : "Suggest pages from our website"}</button>
        <span className="flex-1 basis-60 text-xs text-[var(--mute)]" role="status">{busy ? "This can take half a minute." : line ?? "Fills the empty boxes below. Nothing is kept until you save."}</span>
      </div>
      <datalist id="lead-pages">{pages.map((p) => <option key={p.url} value={p.url}>{p.name ?? undefined}</option>)}</datalist>
      <div className="flex flex-col gap-2">
        {topics.map((t) => (
          <div key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-lead-topic>
            <label htmlFor={`lead-${t.id}`} className="basis-52 min-w-0 text-sm break-words">{t.name}</label>
            <input id={`lead-${t.id}`} name={`topic:${t.id}`} list="lead-pages" inputMode="url" autoComplete="off" value={urls[t.id] ?? ""} maxLength={500}
              onChange={(e) => { const v = e.target.value; setUrls((u) => ({ ...u, [t.id]: v })); setGuessed((g) => { const n = new Set(g); n.delete(t.id); return n; }); }}
              placeholder="The page for every other post" className={FIELD} />
            {guessed.has(t.id) && urls[t.id] ? <span className="text-2xs" style={{ color: "var(--amber-on)" }}>Suggested, check it</span> : t.gone && urls[t.id] === t.url ? <Gone /> : null}
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <label htmlFor="lead-rest" className="basis-52 min-w-0 text-sm"><b>Every other post</b></label>
          <input id="lead-rest" name="page" list="lead-pages" inputMode="url" autoComplete="off" value={rest} maxLength={500} onChange={(e) => setRest(e.target.value)} placeholder="No link" className={FIELD} />
          {pageGone && rest === page ? <Gone /> : null}
        </div>
      </div>
      <label className="inline-flex items-start gap-2 text-xs cursor-pointer">
        <input type="checkbox" name="x" checked={onX} onChange={(e) => setOnX(e.target.checked)} className="mt-0.5" />
        <span><b>On X too.</b> {`X charges more for a post with a link: ${prices.link} each instead of ${prices.plain}, taken from your Zernio balance.${xAccount ? "" : " No X account is connected here."}`}</span>
      </label>
      <p className="text-xs m-0" style={{ color: carries.none ? "var(--amber-on)" : "var(--mute)" }} data-lead-reach>{carries.text}</p>
      {refused && <p className="text-xs m-0" style={{ color: "var(--rose-on)" }} role="alert" data-lead-refused>{refused}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn sm" disabled={saving} aria-busy={saving}>{saving ? "Opening the pages…" : "Save"}</button>
        <span className="text-xs text-[var(--mute)]" data-lead-count>{topics.length ? `${set} of ${topics.length} ${topics.length === 1 ? "Topic has" : "Topics have"} a page of ${topics.length === 1 ? "its" : "their"} own.` : "No active Topics yet, so every post gets the same page."}</span>
      </div>
    </form>
  );
}

const Gone = () => <span className="text-2xs" style={{ color: "var(--rose-on)" }}>This page is gone. Name another.</span>;
