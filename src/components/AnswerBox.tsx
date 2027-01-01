"use client";

import { useRef, useState } from "react";
import { ANSWER_MAX } from "@/lib/ask-expert";
import { CAME_BACK, oneEnding } from "@/lib/typed-keep";

/**
 * The box a question is answered in. Words waiting for it (a colleague's, or found in the company's own pages) fill it
 * while it is untouched (the `key`: React keeps a box's first text, so new words need a new box). Words that arrive after
 * someone started typing never replace theirs: they are offered under it. ⚠ Also when the page was drawn anew in between
 * (every press in the Inbox ends in a redirect, which does that): TypedKeeper puts the typed words back, over what only
 * waits here (`data-keep-offer`), and says so with CAME_BACK.
 */
export function AnswerBox({ name, at: place, form, label, note, waiting }: {
  name: string; /** `<findingId>:<n>`, where answers said aloud are put (lib/said-answers.ts). */ at: string; form?: string; label: string; note?: React.ReactNode; waiting: { a: string; at: string } | null;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  /** Null while untouched. `box`: what was waiting when they began to type. `seen`: what of it they have had in the box. */
  const [typed, setTyped] = useState<{ box: string; seen: string; back: boolean } | null>(null);
  const at = waiting?.at ?? "";
  const late = waiting && typed && at !== typed.seen;
  const onInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const back = (e.nativeEvent as unknown as CustomEvent).detail === CAME_BACK, same = !!waiting && e.currentTarget.value === oneEnding(waiting.a);
    setTyped((t) => ({ box: t?.box ?? at, seen: same ? at : back ? "" : t?.seen ?? at, back: back || !!t?.back }));
  };
  /** Through the box's own event, so what this tab keeps of their words goes too. */
  const use = (words: string) => {
    if (!box.current) return;
    box.current.value = words;
    box.current.dispatchEvent(new Event("input", { bubbles: true }));
  };
  return (
    <div className="text-xs flex flex-col gap-1" data-answer-box={name} data-answer-for={place}>
      <label className="flex flex-col gap-1">
        <span>{label}</span>
        <textarea key={typed?.box ?? at} data-keep-offer={waiting ? "" : undefined} ref={box} defaultValue={waiting?.a} name={name} form={form} maxLength={ANSWER_MAX} rows={waiting ? 5 : 2} className="w-full text-sm order-last"
          placeholder="In your own words — only what you can stand behind if quoted." onInput={onInput} />
      </label>
      {!late && note}
      {late && (
        <div className="flex flex-col items-start gap-1.5" role="status" data-late-words>
          <span className="max-w-full break-words whitespace-pre-wrap">{typed.back ? "Waiting for this question:" : "This came in while you were typing:"} “{waiting.a}”</span>
          {note}
          <button type="button" className="btn sm" onClick={() => use(waiting.a)}>Use it instead</button>
        </div>
      )}
    </div>
  );
}
