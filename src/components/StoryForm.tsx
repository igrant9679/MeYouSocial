"use client";

import { useActionState, useEffect, useRef } from "react";
import { sendStoryAction } from "@/app/actions/customer-stories";
import { openedLinkAction } from "@/app/actions/ask-expert";
import { STORY_MAX } from "@/lib/customer-stories";

/**
 * What a customer fills in (app/s/[token]). What they type is kept in their own browser until it is sent, so a phone that
 * drops the page, or a Send that is refused, loses nothing. The tick that lets it be published is never kept: it is given when they send.
 */
export function StoryForm({ token, storyId, company, questions, agree, start }: {
  token: string; storyId: string; company: string; questions: string[]; agree: string; start: { name: string; role: string; company: string };
}) {
  const [state, action, pending] = useActionState(sendStoryAction, null);
  const form = useRef<HTMLFormElement>(null);
  const key = `mys:story:${storyId}`;

  const keep = () => {
    if (!form.current) return;
    const all = Object.fromEntries([...new FormData(form.current)].filter(([k, v]) => k !== "token" && k !== "agreed" && !k.startsWith("$") && typeof v === "string"));
    try { localStorage.setItem(key, JSON.stringify(all)); } catch { /* private browsing */ }
  };
  // On opening, and after a refusal (React empties a form once its action returns).
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
      for (const b of form.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea") ?? []) {
        const v = kept[b.name];
        if (typeof v !== "string") continue;
        if (b.type === "radio") (b as HTMLInputElement).checked = b.value === v;
        else if (b.type !== "hidden" && b.type !== "checkbox") b.value = v;
      }
    } catch { /* nothing kept */ }
  }, [key, state]);

  useEffect(() => { openedLinkAction(token).catch(() => {}); }, [token]);

  return (
    <form ref={form} action={action} onChange={keep} className="flex flex-col gap-3" data-story-form>
      <input type="hidden" name="token" value={token} />
      {questions.map((q, i) => (
        <label key={i} className="card !mb-0 text-base flex flex-col gap-2 min-w-0">
          <span><b>{i + 1}. </b>{q}</span>
          <textarea name={`a_${i}`} rows={4} maxLength={STORY_MAX.answer} className="w-full text-base" />
        </label>
      ))}
      <fieldset className="card !mb-0 min-w-0 m-0 flex flex-col gap-2.5">
        <legend className="sr-only">Your name</legend>
        <p className="text-base font-semibold m-0">May {company} say who you are?</p>
        <label className="flex gap-2.5 items-start text-base"><input type="radio" name="naming" value="named" className="mt-1.5 shrink-0" /> <span>Yes, use my name, and my role and organisation if I give them</span></label>
        <label className="flex gap-2.5 items-start text-base"><input type="radio" name="naming" value="unnamed" className="mt-1.5 shrink-0" /> <span>No, use my words without naming me or my organisation</span></label>
        <label className="text-sm flex flex-col gap-1">Your name<input name="name" defaultValue={start.name} maxLength={STORY_MAX.name} autoComplete="name" className="w-full text-base" /></label>
        <label className="text-sm flex flex-col gap-1">Your role (if you like)<input name="role" defaultValue={start.role} maxLength={STORY_MAX.role} autoComplete="organization-title" className="w-full text-base" /></label>
        <label className="text-sm flex flex-col gap-1">Your organisation (if you like)<input name="company" defaultValue={start.company} maxLength={STORY_MAX.company} autoComplete="organization" className="w-full text-base" /></label>
      </fieldset>
      <label className="card !mb-0 flex gap-2.5 items-start text-base"><input type="checkbox" name="agreed" value="1" className="mt-1.5 shrink-0" /> <span>{agree}</span></label>
      {state?.error && <p role="alert" className="card !mb-0 text-sm m-0" style={{ borderColor: "var(--rose)", color: "var(--rose-on)" }} data-story-error>{state.error}</p>}
      <button type="submit" disabled={pending} className="btn primary w-full !text-base !py-3">{pending ? "Sending…" : "Send"}</button>
    </form>
  );
}

/** Once sent, the browser's copy goes. */
export function ForgetStory({ storyId }: { storyId: string }) {
  useEffect(() => { try { localStorage.removeItem(`mys:story:${storyId}`); } catch { /* private browsing */ } }, [storyId]);
  return null;
}
