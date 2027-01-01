"use client";

import Link from "next/link";
import { startTransition, useActionState, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlignLeft, Eye, Link2, Loader2, Sparkles, Users } from "lucide-react";
import { savePostChoicesAction } from "@/app/actions/post-choices";
import { KeptNotice } from "@/components/KeptNotice";
import { PostPreviewPane } from "@/components/PostPreview";
import type { Example, ExampleFrom, ExampleIdea } from "@/lib/social/example-post";
import type { LeadOffer } from "@/lib/social/lead-to-data";
import type { ChoicesForm } from "@/lib/social/post-choices";
import { useKeptDraft } from "@/lib/use-kept-draft";

type Topic = { id: string; name: string; url: string; gone: boolean };
type Props = {
  /** ⚠ `choices` is handed over: lib/social/about-us.ts reaches server code. */
  about: { choices: { every: number; label: string }[]; every: number; also: string[]; given: string[]; seen: { name: string; posts: number }[]; share: string | null; compare: string | null };
  lead: { on: boolean; x: boolean; page: string; pageGone: boolean; topics: Topic[]; /** An X account is connected. */ xAccount: boolean; prices: { plain: string; link: string }; reach: { plain: Reach; withX: Reach } };
  fuller: { on: string[]; networks: { id: string; name: string; connected: boolean }[] };
  ideas: ExampleIdea[]; from: ExampleFrom; brandName: string; avatarUrl: string | null;
  notes: { about: ReactNode; lead: ReactNode; fuller: ReactNode };
  /** Whose unsaved choices these are, and whether the page came back from a save (lib/use-kept-draft.ts). */
  keepAs: string; justSaved: boolean;
};
/** What the page holds, for keeping it: in one order, so the same choices read the same. */
type Draft = { every: number; also: string[]; on: boolean; x: boolean; rest: string; urls: Record<string, string>; long: string[] };
const draftOf = (every: number, also: string[], on: boolean, x: boolean, rest: string, urls: Record<string, string>, long: string[]): Draft =>
  ({ every, also: [...new Set(also)].sort(), on, x, rest, urls, long: [...long].sort() });
type Reach = { text: string; none: boolean };

const FIELD = "flex-1 basis-64 min-w-0 text-xs";
const split = (s: string) => s.split(",").map((n) => n.trim()).filter(Boolean);
const FROM: Record<ExampleFrom, string> = {
  line: "The one the engine would take next", waiting: "The one that fits best of those waiting for your yes", posted: "The one behind your latest post",
  resting: "One that gave no usable post before", none: "",
};

/**
 * Settings → Automation → Automatic posts: the three choices, an example written with them before they are saved, one Save.
 * Everything is state, so a refused save, a suggestion and an example never lose what was chosen.
 */
export function EnginePostsForm({ about, lead, fuller, ideas, from, brandName, avatarUrl, notes, keepAs, justSaved }: Props) {
  const [refused, save, saving] = useActionState(savePostChoicesAction, null);
  const [every, setEvery] = useState(about.every);
  const [also, setAlso] = useState<Set<string>>(() => new Set(about.also));
  const [more, setMore] = useState("");
  const [on, setOn] = useState(lead.on);
  const [x, setX] = useState(lead.x);
  const [rest, setRest] = useState(lead.page);
  const [urls, setUrls] = useState<Record<string, string>>(() => Object.fromEntries(lead.topics.map((t) => [t.id, t.url])));
  const [pages, setPages] = useState<LeadOffer["pages"]>([]);
  /** The page we suggested for a Topic, as long as it stands there unchanged. */
  const [guessed, setGuessed] = useState<Record<string, string>>({});
  const [long, setLong] = useState<Set<string>>(() => new Set(fuller.on));
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [ideaId, setIdeaId] = useState("");
  const [writing, setWriting] = useState(false);
  const [example, setExample] = useState<{ with: string; r: Example } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const call = useRef<AbortController | null>(null);
  useEffect(() => () => call.current?.abort(), []);

  // What stands in the boxes now: reading the website takes a while, and somebody may type meanwhile.
  const here = useRef({ rest, urls });
  useEffect(() => { here.current = { rest, urls }; }, [rest, urls]);

  const choices: ChoicesForm = { every, also: [...also, ...split(more)], lead: { on, x, page: rest, topics: urls }, fuller: [...long] };
  const now = JSON.stringify({ choices, ideaId });
  const toggle = (set: (f: (s: Set<string>) => Set<string>) => void) => (v: string, yes: boolean) => set((s) => { const n = new Set(s); if (yes) n.add(v); else n.delete(v); return n; });
  const tickName = toggle(setAlso), tickNetwork = toggle(setLong);

  /** Our suggestions, only where nothing is chosen yet: a choice somebody made is never replaced by a guess. */
  const suggest = async () => {
    setBusy(true);
    setSaid(null);
    const did: string[] = [];
    if (!every) { setEvery(2); did.push("about every other post is about you"); }
    const names = about.seen.filter((s) => !also.has(s.name)).map((s) => s.name);
    if (names.length) { setAlso((s) => new Set([...s, ...names])); did.push(`${new Intl.ListFormat("en").format(names)} ${names.length === 1 ? "counts" : "count"} as you (untick what isn't yours)`); }
    const room = fuller.networks.filter((n) => n.connected && n.id !== "instagram");
    if (!long.size && room.length) { setLong(new Set(room.map((n) => n.id))); did.push(`a longer text for ${new Intl.ListFormat("en").format(room.map((n) => n.name))}`); }
    let site = "";
    try {
      const r = (await (await fetch("/api/social/lead-pages", { method: "POST" })).json()) as LeadOffer | null;
      if (!r) site = "Your website couldn't be read just now, so no pages are filled in.";
      else if (!r.home) site = "No website is known yet, so no pages are filled in. Type them here, or add Your website on Brand, under Company.";
      else {
        setPages(r.pages);
        const typed = here.current, home = !typed.rest.trim();
        const fill = Object.fromEntries(lead.topics.filter((t) => !typed.urls[t.id]?.trim() && r.topics[t.id]).map((t) => [t.id, r.topics[t.id]]));
        const n = Object.keys(fill).length;
        if (n) { setUrls((u) => ({ ...u, ...fill })); setGuessed((g) => ({ ...g, ...fill })); }
        if (home) setRest(r.home);
        if (n || home) {
          const pages = n ? `, with a page for ${n === 1 ? "one Topic" : `${n} Topics`}` : "";
          // None of the accounts can carry a link: the pages are there for later, and the switch stays off.
          if (lead.reach.plain.none) did.push(`the pages on ${r.site}${pages}, but the link stays off, since no account of yours can carry it`);
          else { setOn(true); did.push(`posts lead to ${r.site}${pages}`); }
        }
      }
    } catch {
      site = "Your website couldn't be read just now, so no pages are filled in.";
    } finally {
      setBusy(false);
    }
    setSaid([did.length ? `Filled in: ${did.join("; ")}. Check each one. Nothing is saved yet.` : site ? "" : "Everything is chosen already, so nothing was filled in.", site].filter(Boolean).join(" "));
  };

  // Choices made and not saved stay in this browser tab, so a look at Brand doesn't cost them.
  const [back, setBack] = useState<string[]>([]);
  const saved = useMemo<Draft>(() => draftOf(about.every, about.also, lead.on, lead.x, lead.page, Object.fromEntries(lead.topics.map((t) => [t.id, t.url])), fuller.on), [about, lead, fuller]);
  const draft = draftOf(every, choices.also, on, x, rest, urls, [...long]);
  const put = (d: Draft) => { setEvery(d.every); setAlso(new Set(d.also)); setBack(d.also); setMore(""); setOn(d.on); setX(d.x); setRest(d.rest); setUrls(d.urls); setLong(new Set(d.long)); };
  const { kept, hide } = useKeptDraft({ slot: `posts:${keepAs}`, saved, draft, dirty: JSON.stringify(draft) !== JSON.stringify(saved), pending: saving, ok: justSaved, restore: put });

  const write = async () => {
    call.current?.abort();
    const c = (call.current = new AbortController());
    setWriting(true);
    // Beside the choices on a wide screen; under them on a narrow one, where the press has to bring it up.
    if (!window.matchMedia("(min-width: 80rem)").matches) box.current?.scrollIntoView({ block: "start" });
    let r: Example;
    try {
      const res = await fetch("/api/social/example-post", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ choices, ideaId }), signal: c.signal });
      r = (await res.json()) as Example;
    } catch {
      r = { ok: false, message: "No example came back. Check your connection and try again." };
    }
    if (c.signal.aborted) return;
    setExample({ with: now, r });
    setWriting(false);
  };

  const carries = x ? lead.reach.withX : lead.reach.plain;
  const set = Object.values(urls).filter((u) => u.trim()).length;
  const names = [...new Set([...about.also, ...about.seen.map((s) => s.name), ...back])];
  const posts = new Map(about.seen.map((s) => [s.name, s.posts]));
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)] gap-4 items-start">
      {/* Not `action={save}`: React resets a form after its action, and a refused save must leave every box and tick as it was. */}
      <form onSubmit={(e) => { e.preventDefault(); const fd = new FormData(); fd.set("choices", JSON.stringify(choices)); startTransition(() => save(fd)); }} className="flex flex-col gap-4 min-w-0" data-engine-posts-form>
        {kept && <KeptNotice {...kept} onHide={hide} onDiscard={() => { put(saved); hide(); }} />}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn sm" onClick={suggest} disabled={busy} data-suggest-choices><Sparkles className="w-3.5 h-3.5" /> {busy ? "Reading your website…" : "Fill in suggestions"}</button>
          <span className="flex-1 basis-60 text-xs text-[var(--mute)]" role="status" data-suggested>{busy ? "This can take half a minute." : said ?? "Fills in what you haven't chosen yet. Nothing is kept until you save."}</span>
        </div>

        <section id="about-you" className="card scroll-mt-28" data-about-us={every}>
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><Users className="w-4 h-4" style={{ color: "var(--teal-on)" }} /> How often posts are about you</h2>
          <p className="text-xs text-[var(--mute)] mb-3 max-w-prose">The posts between are for the reader: something to use, without your company or a product in it. Posts you write are counted too, and never changed or held back.</p>
          {about.share && <p className="text-sm mb-1" data-about-share>{about.share}</p>}
          {about.compare && <p className="text-xs text-[var(--mute)] mb-1">{about.compare}</p>}
          <fieldset className="flex flex-wrap gap-x-5 gap-y-2 mt-2">
            <legend className="sr-only">How often posts are about you</legend>
            {about.choices.map((c) => (
              <label key={c.every} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input type="radio" name="every" value={c.every} checked={every === c.every} onChange={() => setEvery(c.every)} /> <span>{c.label}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex flex-col gap-2 mt-3">
            <legend className="text-xs mb-1"><b>Names that count as you.</b> {about.given.join(", ")} {about.given.length === 1 ? "does" : "do"} already; a product listed on <Link href="/brand#products" className="underline">Brand</Link> does too.</legend>
            {names.length > 0 && (
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {names.map((n) => (
                  <label key={n} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={also.has(n)} onChange={(e) => tickName(n, e.target.checked)} />
                    <span>{n}{posts.has(n) && <span className="text-xs text-[var(--mute)]"> in {posts.get(n)} posts of the last 90 days: tick it if it&apos;s yours</span>}</span>
                  </label>
                ))}
              </div>
            )}
            <label className="text-xs flex flex-col gap-1 max-w-sm">Another product or name of yours <input value={more} onChange={(e) => setMore(e.target.value)} maxLength={200} placeholder="Separate several with commas" /></label>
          </fieldset>
          {notes.about}
        </section>

        <section id="posts-lead-to" className="card scroll-mt-28" data-lead-to={on ? "on" : "off"}>
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><Link2 className="w-4 h-4" style={{ color: "var(--blue-on)" }} /> Where posts lead</h2>
          <p className="text-xs text-[var(--mute)] mb-3 max-w-prose">Without a link, a reader who likes a post has nowhere to go. It stands in the first comment on LinkedIn and Facebook, at the end of the text on Threads and Bluesky, and on the pin on Pinterest. Instagram has no links to tap. A post that shares an article or a feed item keeps its own link.</p>
          <label className="inline-flex items-start gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-1" data-lead-on /> <span>Put a link to our website on the posts the engine writes</span>
          </label>
          <datalist id="lead-pages">{pages.map((p) => <option key={p.url} value={p.url}>{p.name ?? undefined}</option>)}</datalist>
          <div className="flex flex-col gap-2 mt-3">
            {lead.topics.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1" data-lead-topic>
                <label htmlFor={`lead-${t.id}`} className="basis-52 min-w-0 text-sm break-words">{t.name}</label>
                <input id={`lead-${t.id}`} list="lead-pages" inputMode="url" autoComplete="off" value={urls[t.id] ?? ""} maxLength={500} placeholder="The page for every other post" className={FIELD}
                  onChange={(e) => { const v = e.target.value; setUrls((u) => ({ ...u, [t.id]: v })); }} />
                {urls[t.id] && guessed[t.id] === urls[t.id] ? <span className="text-2xs" style={{ color: "var(--amber-on)" }}>Suggested, check it</span> : t.gone && urls[t.id] === t.url ? <Gone /> : null}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label htmlFor="lead-rest" className="basis-52 min-w-0 text-sm"><b>Every other post</b></label>
              <input id="lead-rest" list="lead-pages" inputMode="url" autoComplete="off" value={rest} maxLength={500} onChange={(e) => setRest(e.target.value)} placeholder="No link" className={FIELD} />
              {lead.pageGone && rest === lead.page ? <Gone /> : null}
            </div>
          </div>
          <label className="inline-flex items-start gap-2 text-xs cursor-pointer mt-3">
            <input type="checkbox" checked={x} onChange={(e) => setX(e.target.checked)} className="mt-0.5" />
            <span><b>On X too.</b> {`X charges more for a post with a link: ${lead.prices.link} each instead of ${lead.prices.plain}, taken from your Zernio balance.${lead.xAccount ? "" : " No X account is connected here."}`}</span>
          </label>
          <p className="text-xs m-0 mt-2" style={{ color: carries.none ? "var(--amber-on)" : "var(--mute)" }} data-lead-reach>{carries.text} {lead.topics.length ? `${set} of ${lead.topics.length} ${lead.topics.length === 1 ? "Topic has" : "Topics have"} a page of ${lead.topics.length === 1 ? "its" : "their"} own.` : "No active Topics yet, so every post gets the same page."}</p>
          {notes.lead}
        </section>

        <section id="longer-posts" className="card scroll-mt-28" data-longer-posts={[...long].join(",")}>
          <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><AlignLeft className="w-4 h-4" style={{ color: "var(--violet-on)" }} /> Longer posts</h2>
          <p className="text-xs text-[var(--mute)] mb-3 max-w-prose">The engine writes one short text that fits X, and sends it everywhere. A network you tick gets its own text of 600 to 1,100 characters instead: the same point carried further, with the same checks. Each takes one or two more AI calls.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {fuller.networks.map((n) => (
              <label key={n.id} className="inline-flex items-center gap-2 text-sm cursor-pointer">
                <input type="checkbox" checked={long.has(n.id)} onChange={(e) => tickNetwork(n.id, e.target.checked)} /> <span>{n.name}{n.connected ? null : <span className="text-xs text-[var(--mute)]"> (no account connected)</span>}</span>
              </label>
            ))}
          </div>
          {notes.fuller}
        </section>

        {refused && refused.of === JSON.stringify(choices) && <p className="text-sm m-0" style={{ color: "var(--rose-on)" }} role="alert" data-choices-refused>{refused.message}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn primary" disabled={saving} aria-busy={saving}>{saving ? "Saving…" : "Save"}</button>
          {from !== "none" && <button type="button" className="btn xl:!hidden" onClick={write} disabled={writing} data-example-first>See an example first</button>}
          <span className="text-xs text-[var(--mute)]">It counts from the next post the engine writes. Posts already written stay as they are.</span>
        </div>
      </form>

      <section ref={box} className="card min-w-0 scroll-mt-28 xl:sticky xl:under-strip xl:max-h-[calc(100vh/var(--ui-zoom,1)-11rem)] xl:overflow-y-auto" aria-live="polite" data-example>
        <h2 className="text-sm font-semibold mb-1 flex items-center gap-2"><Eye className="w-4 h-4" style={{ color: "var(--accent-on)" }} /> How a post would look</h2>
        <p className="text-xs text-[var(--mute)] mb-3">Written by your AI with what is chosen on this page, saved or not. It isn&apos;t sent or kept, and the idea stays where it is. Uses a little AI credit.</p>
        {from === "none" ? (
          <p className="text-sm m-0">There is no idea for a post yet to write one from. <Link href="/ideas?format=social" className="underline">Open Ideas</Link></p>
        ) : (
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex-1 basis-56 min-w-0 flex flex-col gap-1 text-xs">Written from this idea
              <select value={ideaId} onChange={(e) => setIdeaId(e.target.value)} className="w-full min-w-0" data-example-idea>
                <option value="">{FROM[from]}</option>
                {ideas.map((i) => <option key={i.id} value={i.id}>{i.title}</option>)}
              </select>
            </label>
            <button type="button" className="btn" onClick={write} disabled={writing} aria-busy={writing} data-write-example>{writing ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing…</> : example?.r.ok ? "Write another" : "Write an example"}</button>
          </div>
        )}
        {writing && <p className="text-xs text-[var(--mute)] m-0 mt-3">This can take up to a minute: it goes through the same checks as a real post.</p>}
        {!writing && example && !example.r.ok && <p className="text-sm m-0 mt-3" style={{ color: "var(--rose-on)" }} role="alert" data-example-refused>{example.r.message}</p>}
        {!writing && example?.r.ok && (
          <div className="mt-4" data-example-post>
            {example.with !== now && <p className="text-xs m-0 mb-2" style={{ color: "var(--amber-on)" }} data-example-old>You have changed something since. Write another to see it.</p>}
            <p className="text-sm m-0"><b>{example.r.turn}</b></p>
            <p className="text-xs text-[var(--mute)] m-0 mt-0.5 mb-3">From the idea “{example.r.idea}”. Its picture, if it gets one, is made when a real post is written.</p>
            {example.r.notes.map((n) => <p key={n} className="text-xs m-0 mb-2" style={{ color: "var(--amber-on)" }}>{n}</p>)}
            <PostPreviewPane key={example.with} posts={example.r.posts} avatarUrl={avatarUrl} brandName={brandName} inline />
          </div>
        )}
      </section>
    </div>
  );
}

const Gone = () => <span className="text-2xs" style={{ color: "var(--rose-on)" }}>This page is gone. Name another.</span>;
