/**
 * Is a pressed form still waiting for its answer?
 *
 * ⚠ Next drops the answer of a running server action the moment the address changes (`router.replace`, and
 * `history.replaceState`, which it patches: app-router-instance.js, "discarded"). The work is done, but the redirect
 * that says so, or says why not, never arrives. Anything that tidies the address by itself waits until this is false.
 *
 * A form is waiting from its submit until React empties it (the `reset` event, sent once the answer is on the page) or
 * it leaves the page (one pressed while another was running counts a little longer). A press that never answers stops counting after `LONGEST`.
 */
const LONGEST = 3 * 60_000;
/** Presses are answered one after the other, and the first one's answer draws the page anew: the second form is gone then, and still waiting. */
const BEHIND = 20_000;
const waiting = new Map<HTMLFormElement, { at: number; behind: boolean }>();

/** Only a form with a server action: from the server it comes as a POST, drawn in the browser its address isn't one. */
const isPress = (f: EventTarget | null): f is HTMLFormElement =>
  f instanceof HTMLFormElement && (f.method === "post" || (f.getAttribute("action") ?? "").startsWith("javascript:"));

export function watchPresses(): () => void {
  const onSubmit = (ev: Event) => {
    const form = ev.target;
    if (isPress(form)) waiting.set(form, { behind: pressWaiting(), at: Date.now() });
  };
  const onReset = (ev: Event) => { if (ev.target instanceof HTMLFormElement) waiting.delete(ev.target); };
  document.addEventListener("submit", onSubmit, true);
  document.addEventListener("reset", onReset, true);
  return () => {
    document.removeEventListener("submit", onSubmit, true);
    document.removeEventListener("reset", onReset, true);
    waiting.clear();
  };
}

export function pressWaiting(now = Date.now()): boolean {
  for (const [form, p] of waiting) if (now - p.at > (form.isConnected ? LONGEST : p.behind ? BEHIND : -1)) waiting.delete(form);
  return waiting.size > 0;
}
