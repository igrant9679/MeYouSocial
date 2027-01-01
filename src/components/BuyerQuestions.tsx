"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { saveQuestionsAction } from "@/app/actions/ai-answers";

/** Measure → AI answers: the questions, one a line. Suggestions are added under what stands there, never in its place. */
export function BuyerQuestions({ questions, also, weekly, admin, company, max, first }: {
  questions: string[]; also: string[]; weekly: boolean; admin: boolean; company: string; max: number;
  /** No questions yet: saving them is the page's one thing to do. */
  first: boolean;
}) {
  const [refused, save, saving] = useActionState(saveQuestionsAction, null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<string | null>(null);

  const suggest = async () => {
    setBusy(true);
    setLine(null);
    try {
      const r = (await (await fetch("/api/measure/buyer-questions", { method: "POST" })).json()) as { questions?: string[]; problem?: string };
      const el = box.current;
      if (!r.questions || !el) return setLine(r.problem ?? "No questions were suggested. Try again in a few minutes.");
      const has = el.value.split("\n").map((l) => l.trim()).filter(Boolean);
      const fit = r.questions.filter((q) => !has.some((h) => h.toLowerCase() === q.toLowerCase())).slice(0, Math.max(0, max - has.length));
      if (!fit.length) return setLine(has.length >= max ? `There are ${has.length} questions already, and ${max} is the most. Take one out first.` : "Nothing new was suggested.");
      el.value = [...has, ...fit].join("\n");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      setLine(`${fit.length} added. Take out what your buyers wouldn't ask, then save.`);
    } catch {
      setLine("No questions were suggested. Try again in a few minutes.");
    } finally {
      setBusy(false);
    }
  };

  return (
    // Not `action={save}`: React resets a form after its action, and a refused save must leave the boxes as they were.
    <form data-keep="ai-answers:questions" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); startTransition(() => save(fd)); }} className="flex flex-col gap-3" data-buyer-questions>
      <div className="flex flex-col gap-1">
        <label htmlFor="buyer-questions" className="text-sm font-semibold">Questions your buyers would ask, one a line</label>
        <textarea ref={box} id="buyer-questions" name="questions" rows={Math.max(6, questions.length + 1)} defaultValue={questions.join("\n")} maxLength={10_000} className="w-full text-sm"
          placeholder={"Which caterers do office lunches for fifty people?\nWhat's the best bookkeeping service for a small restaurant?"} />
        <p className="text-xs text-[var(--mute)] m-0">{`Ask them the way somebody would who has never heard of you, so leave your own name out. Up to ${max}.`}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn sm" onClick={suggest} disabled={busy} data-suggest-questions>{busy ? "Thinking of questions…" : "Suggest questions"}</button>
        <span className="flex-1 basis-60 text-xs text-[var(--mute)]" role="status">{line ?? "From what Brand, your Topics and your keywords say. Nothing is kept until you save."}</span>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="buyer-also" className="text-sm font-semibold">Your products and other names</label>
        <input id="buyer-also" name="also" defaultValue={also.join(", ")} maxLength={400} autoComplete="off" className="w-full text-sm" placeholder="Separate them with commas" />
        <p className="text-xs text-[var(--mute)] m-0">{`An answer that names one of these counts as naming you, like “${company}” and your website's address.`}</p>
      </div>
      {admin && (
        <label className="inline-flex items-start gap-2 text-sm cursor-pointer">
          <input type="checkbox" name="weekly" defaultChecked={weekly} className="mt-1" />
          <span><b>Ask them again every week</b><span className="block text-xs text-[var(--mute)]">Each time costs the same as pressing Ask now.</span></span>
        </label>
      )}
      {refused && <p className="text-sm m-0" style={{ color: "var(--rose-on)" }} role="alert" data-questions-refused>{refused}</p>}
      <div><button type="submit" className={`btn sm${first ? " primary" : ""}`} disabled={saving} aria-busy={saving}>{saving ? "Saving…" : first ? "Save the questions" : "Save"}</button></div>
    </form>
  );
}
