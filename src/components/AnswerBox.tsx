"use client";

import { useRef, useState } from "react";
import { ANSWER_MAX } from "@/lib/ask-expert";

/**
 * The box a question is answered in. Words waiting for it (a colleague's, or found in the company's own pages) fill it
 * while it is untouched (the `key`: React keeps a box's first text, so new words need a new box). Words that arrive after someone started typing never replace theirs: they are offered under it.
 */
export function AnswerBox({ name, form, label, note, waiting }: {
  name: string; form?: string; label: string; note?: React.ReactNode; waiting: { a: string; at: string } | null;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  /** What was waiting when they began to type; null while untouched. */
  const [began, setBegan] = useState<string | null>(null);
  const at = waiting?.at ?? "";
  const late = waiting && began !== null && at !== began;
  return (
    <div className="text-xs flex flex-col gap-1" data-answer-box={name}>
      <label className="flex flex-col gap-1">
        <span>{label}</span>
        <textarea key={began ?? at} ref={box} defaultValue={waiting?.a} name={name} form={form} maxLength={ANSWER_MAX} rows={waiting ? 5 : 2} className="w-full text-sm order-last"
          placeholder="In your own words — only what you can stand behind if quoted." onInput={() => setBegan((b) => b ?? at)} />
      </label>
      {!late && note}
      {late && (
        <div className="flex flex-col items-start gap-1.5" role="status" data-late-words>
          <span className="max-w-full break-words whitespace-pre-wrap">This came in while you were typing: “{waiting.a}”</span>
          {note}
          <button type="button" className="btn sm" onClick={() => { if (box.current) box.current.value = waiting.a; setBegan(at); }}>Use it instead</button>
        </div>
      )}
    </div>
  );
}
