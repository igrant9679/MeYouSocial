"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Copy, Loader2 } from "lucide-react";
import { restoreNewsletterAction, saveNewsletterAction, writeNewsletterAction } from "@/app/actions/blog-newsletter";
import { asHtml, asText, blocksOf, BODY_MAX, BUTTON_MAX, figuresToCheck, newsletterLink, PREVIEW_MAX, SUBJECT_MAX, type Newsletter, type NewsletterText } from "@/lib/newsletter-text";
import type { NewsletterResult } from "@/lib/newsletter";

const inp = "w-full text-xs";
const textOf = (e: Newsletter): NewsletterText => ({ subject: e.subject, preview: e.preview, body: e.body, button: e.button });
const same = (a: NewsletterText, b: NewsletterText) => a.subject === b.subject && a.preview === b.preview && a.body === b.body && a.button === b.button;

/** An email about the article for the company's subscribers: written on a press, edited here, copied out. Publisher doesn't send it. */
export function NewsletterCard({ postId, stored, article, publishedUrl, noLink, revising, source, visits, editor, colors }: {
  postId: string;
  stored: Newsletter | null;
  article: { title: string; body: string | null };
  /** Null while there is nothing to link to; `noLink` says why. */
  publishedUrl: string | null;
  noLink: string;
  /** The live page still has the text from before the revision in hand. */
  revising: boolean;
  /** The key of the article's text as it is now. */
  source: string;
  /** What email brought, once GA4 has been read; null = nothing to say. */
  visits: string | null;
  editor: boolean;
  colors: { bg: string; ink: string };
}) {
  const [email, setEmail] = useState(stored);
  const [text, setText] = useState<NewsletterText | null>(stored && textOf(stored));
  const [busy, setBusy] = useState<"write" | "back" | "save" | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  // What is kept, for the callbacks: a save that starts while another runs goes on from its answer.
  const kept = useRef(stored);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const link = newsletterLink(publishedUrl);
  // Only these two stop the hand: leaving a box saves, and a button that went grey under the press would swallow it.
  const replacing = busy === "write" || busy === "back";
  const locked = !editor || replacing;
  const unsaved = !!(email && text && !same(text, textOf(email)));

  useEffect(() => {
    if (!unsaved) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [unsaved]);

  /** One at a time, and never a rejection nobody hears. */
  function run(what: "write" | "back" | "save", act: () => Promise<NewsletterResult | null>, done: string, sent?: NewsletterText) {
    const next = line.current.then(async () => {
      setBusy(what); setSaid(null);
      let r: NewsletterResult | null;
      try { r = await act(); } catch { r = { ok: false, message: "There was no answer. Check your connection, then try again." }; }
      setBusy(null);
      if (!r) return true;
      if (!r.ok) { setSaid({ ok: false, text: r.message }); return false; }
      kept.current = r.email; setEmail(r.email);
      // A save comes back tidied; words typed since it was sent stay.
      const back = textOf(r.email);
      setText((cur) => (what !== "save" || (cur && sent && same(cur, sent)) ? back : cur));
      setSaid({ ok: true, text: done });
      return true;
    });
    line.current = next;
    return next;
  }
  const save = (t: NewsletterText) => run("save", async () => (!kept.current || same(t, textOf(kept.current)) ? null : saveNewsletterAction(postId, kept.current.at, t)), "Saved.", t);
  /** Write again and Put back replace the text: the edits on the screen are kept first, or nothing happens. */
  async function replace(what: "write" | "back") {
    if (text && !(await save(text))) return;
    await run(what, () => (what === "write" ? writeNewsletterAction(postId) : restoreNewsletterAction(postId, kept.current!.at)),
      what === "write" ? "Written. Read it before you use it." : "The one before is back.");
  }
  const set = (k: keyof NewsletterText, v: string) => { setText((t) => t && { ...t, [k]: v }); setSaid(null); };

  async function copy(what: string, plain: string, html?: string) {
    try {
      if (html && typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([plain], { type: "text/plain" }) })]);
      } else await navigator.clipboard.writeText(plain);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000);
    } catch {
      setSaid({ ok: false, text: "The browser didn't allow copying. Select the text and copy it yourself." });
    }
  }
  const copyButton = (what: string, label: string, plain: string, html?: string) => (
    <button type="button" className="btn sm" disabled={!plain.trim()} onClick={() => copy(what, plain, html)} data-copy={what}>
      {copied === what ? <Check className="w-3.5 h-3.5" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />} {copied === what ? "Copied" : label}
    </button>
  );

  const figures = text ? figuresToCheck(text, article) : [];
  const summary = !email ? "a short email about it, to paste into your email tool" : `“${email.subject}”`;
  return (
    <details id="newsletter" className="card group/n scroll-mt-24 !py-2.5" data-newsletter={email ? "written" : "none"}>
      <summary className="cursor-pointer list-none flex items-center gap-2 text-sm">
        <span className="font-semibold">Email to subscribers</span>
        <span className="text-2xs text-[var(--mute)] flex-1 min-w-0 truncate">{summary}</span>
        <ChevronRight className="w-4 h-4 text-[var(--mute)] transition-transform group-open/n:rotate-90" aria-hidden />
      </summary>
      <div className="flex flex-col gap-3 mt-2.5 text-xs">
        <p className="m-0 text-[var(--mute)]">
          Publisher writes it and doesn&apos;t send it. Copy it into the tool that holds your list (Mailchimp, Constant Contact, HubSpot…), which adds the greeting and the unsubscribe line.
        </p>
        {email && text && (
          <>
            {email.source !== source && <p className="m-0" style={{ color: "var(--amber-on)" }} data-newsletter-changed>The article has changed since this was written. Read it again, or write a new one.</p>}
            {figures.length > 0 && <p className="m-0" style={{ color: "var(--amber-on)" }} data-newsletter-figures>Check these figures. They aren&apos;t in the article: {figures.join(", ")}.</p>}
            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 flex-[1_1_16rem]">
                  <span className="text-2xs text-[var(--mute)]">Subject</span>
                  <input value={text.subject} maxLength={SUBJECT_MAX} readOnly={locked} onChange={(e) => set("subject", e.target.value)} onBlur={() => !locked && save(text)} className={inp} />
                </label>
                {copyButton("subject", "Copy subject", text.subject)}
              </div>
              {editor && email.subjects.filter((s) => s !== text.subject).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" data-subjects>
                  <span className="text-2xs text-[var(--mute)]">Or use:</span>
                  {email.subjects.filter((s) => s !== text.subject).map((s) => (
                    <button key={s} type="button" className="btn sm !whitespace-normal text-left" disabled={replacing} onClick={() => { const t = { ...text, subject: s }; setText(t); void save(t); }}>{s}</button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 flex-[1_1_16rem]">
                <span className="text-2xs text-[var(--mute)]">Preview line, shown after the subject in the inbox</span>
                <input value={text.preview} maxLength={PREVIEW_MAX} readOnly={locked} onChange={(e) => set("preview", e.target.value)} onBlur={() => !locked && save(text)} className={inp} />
              </label>
              {copyButton("preview", "Copy preview line", text.preview)}
            </div>
            <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-3 items-start">
              {editor && (
                <div className="flex flex-col gap-2 min-w-0">
                  <label className="flex flex-col gap-1">
                    <span className="text-2xs text-[var(--mute)]">Email. A blank line starts a new paragraph; &quot;- &quot; starts a point.</span>
                    <textarea dir="auto" value={text.body} maxLength={BODY_MAX} rows={14} readOnly={locked} onChange={(e) => set("body", e.target.value)} onBlur={() => !locked && save(text)} className={inp} />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-2xs text-[var(--mute)]">Words on the link</span>
                    <input value={text.button} maxLength={BUTTON_MAX} readOnly={locked} onChange={(e) => set("button", e.target.value)} onBlur={() => !locked && save(text)} className={inp} />
                  </label>
                </div>
              )}
              {/* As it is pasted: white, whatever the app's theme. */}
              <div className={`min-w-0 ${editor ? "" : "@3xl:col-span-2"}`}>
                <span className="block text-2xs text-[var(--mute)] mb-1">How it looks</span>
                <div dir="auto" className="rounded-lg border border-[var(--line)] p-4 text-sm break-words" style={{ background: "white", color: "rgb(31 41 55)" }} data-newsletter-look>
                  {blocksOf(text.body).map((b, i) => b.kind === "p" ? <p key={i} className="m-0 mb-3">{b.text}</p> : (
                    <ul key={i} className="m-0 mb-3 ps-5 list-disc">{b.items.map((x, j) => <li key={j} className="mb-1">{x}</li>)}</ul>
                  ))}
                  <span className="inline-block rounded-md px-4 py-2 font-bold" style={{ background: colors.bg, color: colors.ink }}>{text.button}</span>
                </div>
              </div>
            </div>
            {link ? (
              <p className="m-0 text-2xs text-[var(--mute)] break-all" data-newsletter-link>The link goes to {link}, so Google Analytics counts these visits as email.</p>
            ) : (
              <p className="m-0" style={{ color: "var(--amber-on)" }} data-newsletter-no-link>{noLink}</p>
            )}
            {link && revising && <p className="m-0" style={{ color: "var(--amber-on)" }} data-newsletter-revising>This article is being revised, and the live page still has the earlier text. Wait until the revision is published before you send this.</p>}
          </>
        )}
        {visits && <p className="m-0" data-newsletter-visits>{visits} <Link href={`/blog/${postId}?open=results`} className="underline">Results</Link></p>}
        <div className="flex flex-wrap items-center gap-2">
          {email && text && link && copyButton("email", "Copy the email", asText(text, link), asHtml(text, link, colors))}
          {editor && (
            <button type="button" className="btn sm" disabled={replacing} aria-busy={busy === "write"} onClick={() => replace("write")} data-write>
              {busy === "write" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />}
              {busy === "write" ? "Writing…" : email ? "Write a new one" : "Write the email"}
            </button>
          )}
          {editor && email?.before && <button type="button" className="btn sm" disabled={replacing} onClick={() => replace("back")} data-back>Put the last one back</button>}
          <span role="status" className="text-2xs" style={{ color: said && !said.ok ? "var(--rose-on)" : "var(--mute)" }} data-newsletter-said>
            {busy === "write" ? "It takes up to a minute." : busy === "save" ? "Saving…" : said?.text ?? (unsaved ? "Saved when you leave the box." : "")}
          </span>
        </div>
      </div>
    </details>
  );
}
