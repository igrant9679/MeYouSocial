"use client";

import { useActionState, useEffect, useRef } from "react";
import { answerByLinkAction, openedLinkAction } from "@/app/actions/ask-expert";
import { SayAnswers } from "@/components/SayAnswers";
import { ANSWER_MAX } from "@/lib/ask-expert";

/**
 * The boxes a colleague fills in (app/q/[token]). What they type is kept in their own browser until it is sent, so a
 * phone that drops the page, a Send that is refused, or a new link for the same questions, loses nothing.
 */
export function AnswerByLink({ token, postId, questions, ears, count = true }: {
  token: string; postId: string; /** Opened from the link's own list: not another opening. */ count?: boolean; questions: { name: string; at: string; ask: string }[]; /** Whether a recording can be listened to here. */ ears: boolean;
}) {
  const [state, action, pending] = useActionState(answerByLinkAction, null);
  const form = useRef<HTMLFormElement>(null);
  const key = `mys:answers:${postId}`;

  const boxes = () => [...(form.current?.querySelectorAll("textarea") ?? [])];
  const keep = () => {
    try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(boxes().map((b) => [b.name, b.value])))); } catch { /* private browsing */ }
  };
  // On opening, and after a refusal (React empties a form once its action returns).
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
      for (const b of form.current?.querySelectorAll("textarea") ?? []) if (!b.value && typeof kept[b.name] === "string") b.value = kept[b.name] as string;
    } catch { /* nothing kept */ }
  }, [key, state]);

  useEffect(() => { if (count) openedLinkAction(token).catch(() => {}); }, [token, count]);

  return (
    <form ref={form} action={action} onChange={keep} className="flex flex-col gap-3" data-answer-form>
      <input type="hidden" name="token" value={token} />
      {ears && <SayAnswers token={token} press="Send your answers" />}
      {questions.map((q, i) => (
        <label key={q.name} data-answer-for={q.at} className="card text-base flex flex-col gap-2 min-w-0">
          <span>{questions.length > 1 && <b>{i + 1}. </b>}{q.ask}</span>
          <textarea name={q.name} rows={4} maxLength={ANSWER_MAX} className="w-full text-base" />
        </label>
      ))}
      {state?.error && <p role="alert" className="card text-sm m-0" style={{ borderColor: "var(--rose)", color: "var(--rose-on)" }} data-answer-error>{state.error}</p>}
      <button type="submit" disabled={pending} className="btn primary w-full !text-base !py-3">{pending ? "Sending…" : "Send your answers"}</button>
    </form>
  );
}

/** Once sent, the browser's copy goes. */
export function ForgetAnswers({ postId }: { postId: string }) {
  useEffect(() => { try { localStorage.removeItem(`mys:answers:${postId}`); } catch { /* private browsing */ } }, [postId]);
  return null;
}
