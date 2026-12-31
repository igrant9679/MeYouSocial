"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Download, Loader2, Plus, X } from "lucide-react";
import { draftFromSlidesAction, restoreSlidesAction, saveSlidesAction, writeSlidesAction } from "@/app/actions/blog-slides";
import { CAPTION_MAX, figuresToCheck, HEADING_MAX, moved, SLIDES_MAX, SLIDES_MIN, TEXT_MAX, type Slide, type Slides, type SlidesText } from "@/lib/slides-text";
import type { SlidesResult } from "@/lib/slides";

const textOf = (s: Slides): SlidesText => ({ slides: s.slides, caption: s.caption });
const same = (a: SlidesText, b: SlidesText) => JSON.stringify([a.slides, a.caption]) === JSON.stringify([b.slides, b.caption]);
type Busy = "write" | "back" | "save" | "draft" | null;

/** Slides people swipe through, from the article: written on a press, edited here, made into a draft post on another. */
export function SlidesCard({ postId, stored, article, live, source, editor, made }: {
  postId: string;
  stored: Slides | null;
  article: { title: string; body: string | null };
  /** The article has an address, which goes under the words of the post. */
  live: boolean;
  /** The key of the article's text as it is now. */
  source: string;
  editor: boolean;
  /** The post already made from these slides (`now`), from them before the article was live (no `link`), or from earlier ones. */
  made: { id: string; now: boolean; link: boolean; draft: boolean } | null;
}) {
  const router = useRouter();
  const [kept, setKept] = useState(stored);
  const [text, setText] = useState<SlidesText | null>(stored && textOf(stored));
  const [busy, setBusy] = useState<Busy>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  // What is kept, for the callbacks: a save that starts while another runs goes on from its answer.
  const last = useRef(stored);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  // Only these stop the hand: leaving a box saves, and a button that went grey under the press would swallow it.
  const replacing = busy === "write" || busy === "back" || busy === "draft";
  const locked = !editor || replacing;
  const unsaved = !!(kept && text && !same(text, textOf(kept)));

  useEffect(() => {
    if (!unsaved) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [unsaved]);

  /** One at a time, and never a rejection nobody hears. */
  function run(what: Exclude<Busy, null | "draft">, act: () => Promise<SlidesResult | null>, done: string, sent?: SlidesText) {
    const next = line.current.then(async () => {
      setBusy(what); setSaid(null);
      let r: SlidesResult | null;
      try { r = await act(); } catch { r = { ok: false, message: "There was no answer. Check your connection, then try again." }; }
      setBusy(null);
      if (!r) return true;
      if (!r.ok) { setSaid({ ok: false, text: r.message }); return false; }
      last.current = r.slides; setKept(r.slides);
      // A save comes back tidied; words typed since it was sent stay.
      const back = textOf(r.slides);
      setText((cur) => (what !== "save" || (cur && sent && same(cur, sent)) ? back : cur));
      setSaid({ ok: true, text: done });
      return true;
    });
    line.current = next;
    return next;
  }
  const save = (t: SlidesText) => run("save", async () => (!last.current || same(t, textOf(last.current)) ? null : saveSlidesAction(postId, last.current.at, t)), "Saved.", t);
  /** Write again and Put back replace the words: the edits on the screen are kept first, or nothing happens. */
  async function replace(what: "write" | "back") {
    if (text && !(await save(text))) return;
    await run(what, () => (what === "write" ? writeSlidesAction(postId) : restoreSlidesAction(postId, last.current!.at)),
      what === "write" ? "Written. Read each slide before you use them." : "The ones before are back.");
  }
  async function draft() {
    if (!text || !(await save(text))) return;
    setBusy("draft"); setSaid(null);
    const r = await draftFromSlidesAction(postId, last.current!.at).catch(() => ({ ok: false as const, message: "There was no answer. Look under Social posts → Drafts before you try again." }));
    if (!r.ok) { setBusy(null); setSaid({ ok: false, text: r.message }); return; }
    router.push(`/social/${r.id}/edit?back=/social/drafts&flash=${encodeURIComponent(r.said)}`);
  }
  const put = (slides: Slide[]) => { setText((t) => t && { ...t, slides }); setSaid(null); };
  /** Moves, takes away and adds: kept at once, except a new slide, which has no words yet. */
  const change = (slides: Slide[]) => { if (!text) return; put(slides); void save({ ...text, slides }); };

  const figures = text ? figuresToCheck(text, article) : [];
  const n = text?.slides.length ?? 0;
  // The pictures are of the slides as they were kept; one added since has none yet.
  const drawn = kept?.slides.length ?? 0;
  // A new slide goes in before the last, so the last one keeps the last picture. 0 = not drawn yet.
  const pictureOf = (i: number) => (i === n - 1 ? drawn : i < drawn - 1 ? i + 1 : 0);
  return (
    <details id="slides" className="card group/s scroll-mt-24 !py-2.5" data-slides={kept ? "written" : "none"}>
      <summary className="cursor-pointer list-none flex items-center gap-2 text-sm">
        <span className="font-semibold">Slides to swipe</span>
        <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">{kept ? `${kept.slides.length} slides · “${kept.slides[0].heading}”` : "for LinkedIn, Instagram and Facebook, in your colours"}</span>
        <ChevronRight className="w-4 h-4 text-[var(--mute)] transition-transform group-open/s:rotate-90" aria-hidden />
      </summary>
      <div className="flex flex-col gap-3 mt-2.5 text-xs">
        <p className="m-0 text-[var(--mute)]">
          The article&apos;s main points, one to a slide, drawn with your logo and colours. LinkedIn gets them as a PDF people swipe through; Instagram, Facebook and Threads get pictures.
        </p>
        {kept && text && (
          <>
            {kept.source !== source && <p className="m-0" style={{ color: "var(--amber-on)" }} data-slides-changed>The article has changed since these were written. Read them again, or write new ones.</p>}
            {figures.length > 0 && <p className="m-0" style={{ color: "var(--amber-on)" }} data-slides-figures>Check these figures. They aren&apos;t in the article: {figures.join(", ")}.</p>}
            <ol className="m-0 p-0 list-none grid grid-cols-1 @3xl:grid-cols-2 gap-3">
              {text.slides.map((s, i) => (
                <li key={i} className="flex gap-3 min-w-0" data-slide={i + 1}>
                  {pictureOf(i) ? (
                    <a href={`/api/blog/${postId}/slides/${pictureOf(i)}.jpg?v=${kept.at}`} target="_blank" rel="noreferrer" title="See it full size" className="shrink-0 self-start">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/blog/${postId}/slides/${pictureOf(i)}.jpg?v=${kept.at}`} alt={`Slide ${i + 1}, full size`} loading="lazy" width={1080} height={1350} className="w-32 h-40 rounded-lg border border-[var(--line)]" />
                    </a>
                  ) : <span className="w-32 h-40 shrink-0 rounded-lg border border-dashed border-[var(--line)] grid place-items-center text-2xs text-[var(--mute)] text-center p-2">Drawn once it has a heading</span>}
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    {editor ? (
                      <>
                        <textarea dir="auto" value={s.heading} maxLength={HEADING_MAX} rows={2} readOnly={locked} aria-label={`Heading of slide ${i + 1}`} placeholder="Heading" className="w-full text-xs font-semibold field-sizing-content resize-none"
                          onChange={(e) => put(text.slides.map((x, j) => (j === i ? { ...x, heading: e.target.value.replace(/\s*\n\s*/g, " ") } : x)))} onBlur={() => !locked && text.slides.every((x) => x.heading.trim()) && save(text)} />
                        <textarea dir="auto" value={s.text} maxLength={TEXT_MAX} rows={4} readOnly={locked} aria-label={`Text of slide ${i + 1}`} placeholder="Text (can be empty)" className="w-full text-xs field-sizing-content min-h-16"
                          onChange={(e) => put(text.slides.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} onBlur={() => !locked && text.slides.every((x) => x.heading.trim()) && save(text)} />
                        <div className="flex items-center gap-1">
                          <span className="text-2xs text-[var(--mute)] flex-1">{i === 0 ? "Cover" : i === n - 1 ? "Last slide" : `Slide ${i + 1}`}</span>
                          <button type="button" className="btn sm" title="Move it earlier" aria-label={`Move slide ${i + 1} earlier`} disabled={replacing || i === 0} onClick={() => change(moved(text.slides, i, -1))}><ArrowUp className="w-3.5 h-3.5" aria-hidden /></button>
                          <button type="button" className="btn sm" title="Move it later" aria-label={`Move slide ${i + 1} later`} disabled={replacing || i === n - 1} onClick={() => change(moved(text.slides, i, 1))}><ArrowDown className="w-3.5 h-3.5" aria-hidden /></button>
                          <button type="button" className="btn sm" title={n <= SLIDES_MIN ? `At least ${SLIDES_MIN} slides` : "Take it out"} aria-label={`Take slide ${i + 1} out`} disabled={replacing || n <= SLIDES_MIN} onClick={() => change(text.slides.filter((_, j) => j !== i))}><X className="w-3.5 h-3.5" aria-hidden /></button>
                        </div>
                      </>
                    ) : <><span className="font-semibold">{s.heading}</span><span>{s.text}</span></>}
                  </div>
                </li>
              ))}
            </ol>
            {editor && n < SLIDES_MAX && (
              <button type="button" className="btn sm self-start" disabled={replacing} onClick={() => put([...text.slides.slice(0, -1), { heading: "", text: "" }, text.slides[n - 1]])} data-add-slide>
                <Plus className="w-3.5 h-3.5" aria-hidden /> Add a slide before the last
              </button>
            )}
            <label className="flex flex-col gap-1">
              <span className="text-2xs text-[var(--mute)]">Words above the slides{live ? ". The article's address goes under them, except on Instagram, where nobody can press it." : ""}</span>
              <textarea dir="auto" value={text.caption} maxLength={CAPTION_MAX} rows={4} readOnly={locked} onChange={(e) => { setText({ ...text, caption: e.target.value }); setSaid(null); }} onBlur={() => !locked && text.slides.every((x) => x.heading.trim()) && save(text)} className="w-full text-xs" />
            </label>
            {!live && <p className="m-0 text-[var(--mute)]" data-slides-no-link>The article has no address yet, so the post won&apos;t link to it. Make the draft once the article is live if you want the link.</p>}
            {made && (
              <p className="m-0" data-slides-made={made.now ? "now" : "earlier"}>
                {!made.link ? `These slides are ${made.draft ? "in a post that hasn't gone out" : "in a post already"}, without the article's address: it wasn't live yet.` : made.now ? `These slides are ${made.draft ? "in a post that hasn't gone out" : "in a post already"}.` : `A post was made from ${made.draft ? "the slides as they were before; it keeps those" : "earlier slides"}.`}{" "}
                <Link href={made.draft ? `/social/${made.id}/edit?back=/social/drafts` : `/social/${made.id}`} className="underline">Open it</Link>
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {editor && kept && !made?.now && (
            <button type="button" className="btn sm" disabled={replacing} aria-busy={busy === "draft"} onClick={draft} data-draft>
              {busy === "draft" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />} {busy === "draft" ? "Drawing…" : "Make a draft post"}
            </button>
          )}
          {kept && <a href={`/api/blog/${postId}/slides/slides.pdf`} className="btn sm" download data-pdf><Download className="w-3.5 h-3.5" aria-hidden /> Download the PDF</a>}
          {editor && (
            <button type="button" className="btn sm" disabled={replacing} aria-busy={busy === "write"} onClick={() => replace("write")} data-write>
              {busy === "write" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
              {busy === "write" ? "Writing…" : kept ? "Write new ones" : "Write the slides"}
            </button>
          )}
          {editor && kept?.before && <button type="button" className="btn sm" disabled={replacing} onClick={() => replace("back")} data-back>Put the last ones back</button>}
          <span role="status" className="text-2xs" style={{ color: said && !said.ok ? "var(--rose-on)" : "var(--mute)" }} data-slides-said>
            {busy === "write" ? "It takes up to a minute." : busy === "draft" ? "A few seconds. Nothing is sent." : busy === "save" ? "Saving…" : said?.text ?? (unsaved ? (text!.slides.every((x) => x.heading.trim()) ? "Saved when you leave the box." : "Give every slide a heading: it is saved then.") : "")}
          </span>
        </div>
      </div>
    </details>
  );
}
