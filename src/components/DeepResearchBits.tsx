"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { ArrowUp, Lightbulb, Loader2 } from "lucide-react";

// The three places a channel's Deep research page needs the browser
// (2026-12-05, the "Deep research" mock-up). Everything else on that page is
// server-rendered markup; the logic lives in lib/deep-research.ts.

/**
 * The line under the question while a run is on its way. A run is one request:
 * the form is pending until the report is saved (or refused), so "pending" IS
 * "researching" — nothing here is a timer or a guess. Must sit inside the form.
 */
export function ResearchRunning({ keeps }: { keeps: boolean }) {
  const { pending } = useFormStatus();
  if (!pending) return null;
  return (
    <p role="status" className="m-0 px-3 py-2 rounded-lg text-xs font-semibold" style={{ background: "var(--green-soft)", color: "var(--green-on)" }} data-research-running>
      Researching your question. The new report opens here when it is finished{keeps ? "; the one below stays in the list of reports" : ""}.
    </p>
  );
}

/**
 * The page's ONE primary button: "Make N ideas from this report". N is how many
 * of the report's suggestions are ticked — the boxes sit further down the page
 * and belong to this button's form through their `form` attribute, so the
 * count is read from the form itself, not kept twice.
 *
 * ⚠ The server renders every offered box ticked and passes that number as
 * `initial`; the page gives this a `key` of that number, so making some ideas
 * (fewer boxes left) starts the count again instead of keeping a stale one.
 */
export function MakeIdeasButton({ formId, initial }: { formId: string; initial: number }) {
  const { pending } = useFormStatus();
  const [n, setN] = useState(initial);
  useEffect(() => {
    const count = () => setN(document.querySelectorAll(`input[name="pick"][form="${formId}"]:checked`).length);
    // ⚠ Not `t.form.id`: the form holds an input NAMED "id", and a form's named
    // controls shadow its own properties — `form.id` is that input, not a string.
    const onChange = (e: Event) => {
      const t = e.target;
      if (t instanceof HTMLInputElement && t.name === "pick" && t.getAttribute("form") === formId) count();
    };
    // React resets a form's fields when its action has run, which ticks every
    // box again — and `reset` fires BEFORE the values change, so count a tick later.
    const onReset = (e: Event) => { if (e.target instanceof HTMLFormElement && e.target.getAttribute("id") === formId) setTimeout(count, 0); };
    document.addEventListener("change", onChange);
    document.addEventListener("reset", onReset);
    // A page brought back by Back keeps its ticks; the count has to follow them.
    window.addEventListener("pageshow", count);
    return () => {
      document.removeEventListener("change", onChange);
      document.removeEventListener("reset", onReset);
      window.removeEventListener("pageshow", count);
    };
  }, [formId]);
  return (
    <button
      type="submit"
      className="btn primary"
      disabled={pending || n === 0}
      aria-busy={pending}
      title={n === 0 ? "Tick at least one of the ideas this report suggests, further down" : "Adds the ticked ideas to Ideas, under Discovered. Nothing is asked of a model: they are read from the report"}
      data-make-ideas-button
    >
      {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Lightbulb className="w-4 h-4" aria-hidden />}
      {pending ? "Making ideas…" : n === 0 ? "Make ideas from this report" : `Make ${n} idea${n === 1 ? "" : "s"} from this report`}
    </button>
  );
}

/**
 * A "[3]" in the report is a link to source 3's row in the column of sources.
 * This makes the press land well: the row is marked and a folded column opens.
 * On a wide screen the column is already beside the text, so the page does NOT
 * move and the reader keeps their place. On a narrow one the column is below
 * the report: the page goes to the row, and a "Back to the text" button
 * returns to the sentence that was being read.
 *
 * ⚠ The button is the way back, not the browser's Back: the app scrolls inside
 * <main>, and a browser restores the window's position on Back, not a box's
 * (measured 2026-12-05: Back cleared the #fragment and left the page at the
 * sources). Without JavaScript the link still works as a plain fragment and
 * the row marks itself through `:target`.
 */
export function CitationJump({ prefix }: { prefix: string }) {
  const [from, setFrom] = useState<Element | null>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest(`a[href^="#${prefix}"]`) : null;
      if (!a) return;
      const row = document.getElementById((a.getAttribute("href") ?? "").slice(1));
      if (!row) return;
      e.preventDefault();
      document.querySelectorAll("[data-cited]").forEach((x) => x.removeAttribute("data-cited"));
      row.setAttribute("data-cited", "");
      const fold = row.closest("details");
      if (fold) fold.open = true;
      if (window.matchMedia("(min-width: 1024px)").matches) {
        row.scrollIntoView({ block: "nearest" });
      } else {
        setFrom(a);
        row.scrollIntoView({ block: "center" });
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [prefix]);
  if (!from) return null;
  return (
    <button
      type="button"
      className="btn sm fixed bottom-24 right-4 z-30 shadow-lg lg:!hidden"
      onClick={() => { if (from.isConnected) from.scrollIntoView({ block: "center" }); setFrom(null); }}
      data-back-to-text
    >
      <ArrowUp className="w-3.5 h-3.5" aria-hidden /> Back to the text
    </button>
  );
}
