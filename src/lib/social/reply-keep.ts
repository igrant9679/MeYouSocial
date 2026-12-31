/**
 * The reply box in Engage keeps what is typed in it (2026-12-31). Every action there answers by opening the page again,
 * which makes the box anew: a reply the network refused was gone with the refusal, and so were words half typed when
 * someone gave the thread to a colleague or marked it as read. They stand in this browser tab now, one entry per person
 * answered, until they are sent. Pure; components/InboxReply.tsx reads and writes sessionStorage. `npm run eval:engage`.
 */
export const REPLY_PREFIX = "mys:reply:";

/** `sent`: a button of the form was pressed on these words, and the page hasn't said yet how that went. */
export type KeptReply = { text: string; sent?: boolean };

export function readKept(raw: string | null): KeptReply | null {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<KeptReply> | null) : null;
    return v && typeof v.text === "string" && v.text ? { text: v.text.slice(0, 20_000), sent: v.sent === true } : null;
  } catch {
    return null;
  }
}

/** What a press answered with, and the box it was pressed in (null: another button on the page). */
export type Answer = { how: "ok" | "err"; box: string | null } | null;

/** How it went for this box. ⚠ Another button's answer says nothing of it: "Marked as read." once emptied a box whose words were refused. */
export const answerFor = (a: Answer, box: string) => (a && a.box === box ? a.how : null);

/**
 * The entry that is over after a press that went through. ⚠ Not always the open box's: words submitted for approval stand
 * under the box as it was before, and came back once an admin had posted them.
 */
export const overAfter = (a: Answer): string | null => (a?.how === "ok" && a.box ? REPLY_PREFIX + a.box : null);

/**
 * What goes back into the box as it opens. ⚠ Words that went out never do: Send would be one press away from sending
 * them twice. `unsure`: Send was pressed and the page never said what came of it.
 */
export function comesBack(kept: KeptReply | null, outcome: "ok" | "err" | null): { text: string; unsure: boolean } | null {
  if (!kept || (kept.sent && outcome === "ok")) return null;
  return { text: kept.text, unsure: !!kept.sent && outcome === null };
}
