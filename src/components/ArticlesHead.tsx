import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { NotesBox } from "@/components/NotesBox";
import { SubmitButton } from "@/components/SubmitButton";
import { NOTES_HINT } from "@/lib/article-notes-text";
import { createBlogPostAction } from "@/app/actions/blog";

/**
 * The head line of the Articles overview and of All articles (2026-12-09, the "Articles" mock-ups): the icon tile,
 * the page's name and one sentence, the page's own controls, and ONE primary button, New article, which unfolds a
 * title box under the line (`new=1` in the address, so it survives a reload and closes with a link). Creating opens
 * the new article on its text — `createBlogPostAction`, the same action the old Create box posted to.
 */
export function ArticlesHead({
  title, blurb, children, editor, newOpen, openHref, closeHref, under,
}: {
  title: string;
  blurb: string;
  children?: React.ReactNode;
  editor: boolean;
  newOpen: boolean;
  openHref: string;
  closeHref: string;
  /** A line under the head (the overview's next publish day). */
  under?: React.ReactNode;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-3" data-page-head>
        <span className="w-9 h-9 rounded-xl grid place-items-center flex-shrink-0" style={{ background: "var(--rose-soft)", color: "var(--rose-on)" }}>
          <FileText className="w-5 h-5" strokeWidth={2.25} aria-hidden />
        </span>
        <div className="flex-[1_1_20rem] min-w-0">
          <div className="flex items-baseline gap-x-3 flex-wrap">
            <h1 className="font-mono font-bold text-xl leading-tight m-0">{title}</h1>
            <p className="text-xs text-[var(--mute)] m-0">{blurb}</p>
          </div>
          {under}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {children}
          {editor && (
            <Link href={newOpen ? closeHref : openHref} scroll={false} className="btn primary" aria-expanded={newOpen} data-new-article>
              <Plus className="w-4 h-4" aria-hidden /> New article
            </Link>
          )}
        </div>
      </div>
      {editor && newOpen && (
        <form action={createBlogPostAction} data-keep="article:new" className="card mb-3 flex flex-wrap items-end gap-3" data-new-article-box>
          <label className="flex-[1_1_22rem] flex flex-col gap-1 text-xs font-semibold">
            Title of the new article
            <input name="title" required maxLength={300} autoFocus className="border border-[var(--line-2)] rounded-lg px-2 py-1.5 text-sm font-normal w-full" />
          </label>
          <div className="basis-full">
            <NotesBox rows={5} label="What you already have for it, if anything: a recording or transcript of a call, a document, or a few notes" hint={NOTES_HINT} />
          </div>
          <SubmitButton name="do" value="open" className="btn primary" pendingText="Working…">Create and open it</SubmitButton>
          <SubmitButton name="do" value="write" className="btn" pendingText="Working… a draft takes up to three minutes">Create it and write the draft</SubmitButton>
          <Link href={closeHref} scroll={false} className="btn">Cancel</Link>
          <p className="basis-full text-2xs text-[var(--mute)] m-0">It opens on its text either way, and nothing is published. The draft is written in your voice, for your audience, and from what you put in the box.</p>
        </form>
      )}
    </>
  );
}
