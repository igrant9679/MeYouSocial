/**
 * A button that asks before its key presses it (2026-12-06, the owner's "Yes, add it"): in the
 * Inbox, A approves a post, and an approval has no undo there, so on a post the first A only
 * asks and a second A answers. Pure, so the rule is checked without a browser
 * (scripts/inbox-queue-eval.mts); `components/InboxKeys.tsx` holds the state and the timer.
 *
 * A click on the button is not asked about: the click is the deliberate act.
 */

/** How long a question waits for its second press. */
export const ASK_MS = 6000;
/** A second press sooner than this is not an answer: it is a word typed at the page, or a bounce. */
export const ASK_MIN_MS = 400;

/** The question that is open: which item it is about, and when it was asked. */
export type Asked = { item: string; at: number } | null;

/**
 * What a press of the asking key does. `press` is whether to press the button now; `asked` is the
 * question left open after it (the same one, when the second press came too soon).
 */
export function secondPress(asked: Asked, item: string, now: number): { press: boolean; asked: Asked } {
  if (asked && asked.item === item) {
    const waited = now - asked.at;
    if (waited >= ASK_MIN_MS && waited <= ASK_MS) return { press: true, asked: null };
    if (waited >= 0 && waited < ASK_MIN_MS) return { press: false, asked };
  }
  // No question, another item's, or one that has run out (or a clock that went back): ask anew.
  return { press: false, asked: { item, at: now } };
}
