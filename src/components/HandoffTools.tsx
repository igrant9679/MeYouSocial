"use client";

import { Check, Copy } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { openedLinkAction } from "@/app/actions/ask-expert";
import { reportLiveAction } from "@/app/actions/web-handoff";

/** The controls of an article's hand-off page (app/w/[token]) for whoever runs the website: no account. */

/** One of the site's boxes: what goes in it, with its Copy. */
export function CopyField({ label, hint, value }: { label: string; hint?: string; value: string }) {
  const [state, setState] = useState<"" | "ok" | "no">("");
  return (
    <div className="flex items-start gap-2 py-2.5" data-handoff-field={label}>
      <div className="min-w-0 flex-1">
        <div className="text-xs text-[var(--mute)]">{label}{hint ? ` · ${hint}` : ""}</div>
        <div className="text-sm break-words select-all">{value}</div>
      </div>
      <button type="button" className="btn sm shrink-0" aria-label={`Copy the ${label.toLowerCase()}`}
        onClick={() => navigator.clipboard.writeText(value).then(() => setState("ok"), () => setState("no")).then(() => window.setTimeout(() => setState(""), 2_000))}>
        {state === "ok" ? <><Check className="w-3.5 h-3.5" /> Copied</> : state === "no" ? "Select it instead" : <><Copy className="w-3.5 h-3.5" /> Copy</>}
      </button>
    </div>
  );
}

/** The words alone, a line per block: what an editor without formatting gets. */
const plain = (html: string) => {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  body.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,tr,blockquote,figcaption,br").forEach((el) => el.after("\n"));
  return (body.textContent ?? "").replace(/[ \t]*\n\s*/g, "\n").trim();
};

/** The article's text: formatted, for a normal editor, or as code, for an HTML box. */
export function CopyArticle({ src }: { src: string }) {
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const copy = async (code: boolean) => {
    setBusy(true);
    setSaid(null);
    let closed = false, offline = false;
    try {
      // ⚠ The clipboard is opened in the press itself, with the text still on its way: Safari refuses a copy that starts later.
      const html = fetch(src).then((r) => { if (!r.ok) { closed = true; throw new Error("closed"); } return r.text(); }, (e) => { offline = true; throw e; });
      const blob = (type: string, make: (t: string) => string) => html.then((t) => new Blob([make(t)], { type }));
      await navigator.clipboard.write([new ClipboardItem(code ? { "text/plain": blob("text/plain", (t) => t) } : { "text/html": blob("text/html", (t) => t), "text/plain": blob("text/plain", plain) })]);
      setSaid({ ok: true, text: code ? "Copied as HTML code. Paste it into an HTML or code box." : "Copied. Paste it into the page's editor: headings, links and lists come along." });
    } catch {
      setSaid({ ok: false, text: closed ? "The team is changing the article right now, so there is nothing to copy. Reload this page."
        : offline ? "The text didn't arrive. Check your connection and press it again."
        : "Your browser didn't allow the copy. Use Download the file, open it, and copy the text from there." });
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn primary" disabled={busy} onClick={() => copy(false)} data-handoff-copy="text"><Copy className="w-4 h-4" /> {busy ? "Copying…" : "Copy the article"}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => copy(true)} data-handoff-copy="code">Copy as HTML code</button>
      </div>
      {said && <p role="status" className="text-xs m-0" style={{ color: said.ok ? "var(--green-on)" : "var(--rose-on)" }} data-handoff-copied={said.ok ? "ok" : "no"}>{said.text}</p>}
    </div>
  );
}

/** "Where is it live?": one address, sent once. */
export function LiveAt({ token, start, count = true }: { token: string; start: string; /** Opened from the link's own list: not another opening. */ count?: boolean }) {
  const [state, action, pending] = useActionState(reportLiveAction, null);
  // Counts as opened only in a real browser: a chat that fetches the link for a preview runs no script.
  useEffect(() => { if (count) openedLinkAction(token).catch(() => {}); }, [token, count]);
  return (
    <form action={action} className="flex flex-col gap-2" data-handoff-live>
      <input type="hidden" name="token" value={token} />
      <label className="text-sm flex flex-col gap-1.5">
        <span>The page&apos;s address</span>
        <input key={state?.url ?? ""} name="url" type="url" inputMode="url" required maxLength={2000} defaultValue={state?.url ?? start} placeholder="https://…" className="w-full text-base" />
      </label>
      {state?.error && <p role="alert" className="text-sm m-0" style={{ color: "var(--rose-on)" }} data-handoff-error>{state.error}</p>}
      <button type="submit" disabled={pending} className="btn primary w-full !text-base !py-3">{pending ? "Sending…" : "Tell the team it's live"}</button>
    </form>
  );
}
