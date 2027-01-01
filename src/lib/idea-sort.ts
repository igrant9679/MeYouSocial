import { jsonList } from "@/lib/find-answers";
import { REJECT_REASONS, ideas, isRejectReason, type RejectReason } from "@/lib/idea-words";

/**
 * All the waiting ideas in one look (2027-01-01). 33 ideas had waited since September, and each needed its own look and its
 * own press. This asks the AI once what it would do with every one of them, and why; a person changes what they see
 * differently and decides them all with one press. Pure; the reading and the presses are `lib/idea-sort-run.ts`.
 * `npm run eval:idea-sort`.
 *
 * ⚠ It only suggests. Nothing is approved, rejected or hidden before a person presses, and an idea that reads oddly is "your
 * call" rather than a no: only a plain ground makes a no.
 */

export type Say = "yes" | "no" | "ask";
export type Because = RejectReason | "past";
export const BECAUSE: Record<Because, string> = { ...REJECT_REASONS, past: "Out of date" };
const isBecause = (v: unknown): v is Because => v === "past" || isRejectReason(v);

/** One idea as the AI is shown it. */
export type Waiting = {
  /** "<format>:<id>" */
  key: string; title: string; why: string | null; kind: string; topic: string | null; audience: string | null;
  /** Other waiting ideas with nearly the same words. */
  like: string[];
  /** It updates or shares an article that exists: covering the same ground is its point. */
  builds: boolean;
  /** Why nobody should say yes to it as it stands: a blank in it, or a claim without a source. */
  flaw: string | null;
};
export type Entry = {
  /** The title that was read: an idea worded anew is read again. */
  title: string; say: Say; why: string; because?: Because;
  /** What it is the same as. */
  of?: string;
  /** A person looked at the suggestion and left the idea waiting. */
  left?: true;
};
export type Pressed = { at: string; by: string; yes: string[]; no: string[]; /** Marked as left by this press. */ left?: string[] };
export type Sorted = { at: string; items: Record<string, Entry>; last?: Pressed };

/** Ideas read in one go. */
export const SORT_MAX = 60;
/** With fewer waiting, one at a time is as quick. */
export const SORT_FROM = 4;
const WHY_MAX = 300;

export const CLAIM_WHY = "It states something nobody has a source for. Settle that first.";

export const BUILDS_WHY = "It builds on an article you have, so it is no copy. Is it worth doing now?";

export const SORT_SYSTEM =
  "A company's content team has a list of ideas for articles, social posts and videos waiting for a yes or a no. For each numbered idea, suggest one. " +
  "You are told what the company does, its topics, and what it has already written or approved.\n" +
  '"yes": it is about what this company does or one of its topics, it is for the people it serves, and one can tell what it would say.\n' +
  '"no": only when one of these is plainly so, named in "because":\n' +
  '- "duplicate": it would say the same as another idea in the list or something that exists. Name that one in "of" by its number (12, or E4). Of two alike, keep the better one. An update of an article or a post that shares one is never a duplicate of that article.\n' +
  '- "off_brand": it has nothing to do with what the company does.\n' +
  '- "wrong_audience": it is written for people the company does not serve.\n' +
  '- "too_broad": one can\'t tell what it would say.\n' +
  '- "past": it is tied to a date or an event that is over.\n' +
  '"ask": everything else. Above all when it rests on something only the company knows, such as whether it really has that product, offer, customer or integration.\n' +
  '"why" is one short plain sentence a busy person understands at once, saying what in this idea decides it. No praise, no general remarks, nothing you were not told. ' +
  'Write it in English. Answer for every idea. Reply ONLY with JSON: {"ideas":[{"n":1,"say":"yes","why":"…"},{"n":2,"say":"no","because":"duplicate","of":"E4","why":"…"}]}';

const line = (w: Waiting, i: number) =>
  `${i + 1}. (${w.kind}${w.topic ? `; topic: ${w.topic}` : ""}${w.audience ? `; for: ${w.audience.slice(0, 160)}` : ""}) ${w.title}${w.why ? `\n   ${w.why.replace(/\s+/g, " ").slice(0, 320)}` : ""}`;
export const listIdeas = (ideas: Waiting[]): string => ideas.map(line).join("\n");
export const listExisting = (titles: string[]): string => titles.map((t, i) => `E${i + 1}. ${t}`).join("\n");

const plain = (v: unknown): string => {
  const s = typeof v === "string" ? v.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
  return s.length <= WHY_MAX ? s : `${s.slice(0, WHY_MAX).replace(/\s+\S*$/, "")}…`;
};

/**
 * What the reply means for each idea. Null when it can't be read. An idea it says nothing about isn't in the result.
 * ⚠ A no without a plain ground, or a "same as" that names nothing, is a person's call.
 */
export function readSort(raw: string, asked: Waiting[], existing: string[]): Map<string, Entry> | null {
  const list = jsonList(raw, "ideas");
  if (!list) return null;
  const out = new Map<string, Entry>();
  const sameAs = new Map<string, string>();
  for (const item of list as Array<{ n?: unknown; say?: unknown; why?: unknown; because?: unknown; of?: unknown }>) {
    const w = asked[Number(item?.n) - 1];
    const why = plain(item?.why);
    if (!w || out.has(w.key) || !why || !(item.say === "yes" || item.say === "no" || item.say === "ask")) continue;
    let e: Entry = { title: w.title, say: item.say, why };
    if (item.say === "no") {
      const named = String(item.of ?? "").trim().match(/^(E?)(\d+)$/i);
      const other = named && !named[1] ? asked[Number(named[2]) - 1] : undefined;
      const of = named?.[1] ? existing[Number(named[2]) - 1] : other && other.key !== w.key ? other.title : undefined;
      if (item.because === "duplicate" && named?.[1] && w.builds) e = { ...e, say: "ask", why: BUILDS_WHY };
      else if (!isBecause(item.because) || (item.because === "duplicate" && !of)) e = { ...e, say: "ask" };
      else {
        e.because = item.because;
        if (item.because === "duplicate") { e.of = of; if (other) sameAs.set(w.key, other.key); }
      }
    }
    if (e.say === "yes" && w.flaw) e = { ...e, say: "ask", why: w.flaw };
    out.set(w.key, e);
  }
  // Two alike: both out would lose the thought, both in would write it twice.
  for (const [key, other] of sameAs) {
    if (out.get(other)?.say !== "no") continue;
    const { because: _, ...e } = out.get(key)!;
    out.set(key, { ...e, say: "ask", why: "Much the same as another idea here. Keep one of the two." });
  }
  const wanted = new Set<string>();
  for (const w of asked) {
    const e = out.get(w.key);
    if (e?.say !== "yes") continue;
    const twin = w.like.find((k) => wanted.has(k));
    if (twin) out.set(w.key, { title: e.title, say: "ask", why: "Nearly the same words as an idea suggested above. Keep one of the two.", of: out.get(twin)!.title });
    else wanted.add(w.key);
  }
  return out;
}

/** What is stored, if it can still be read. */
export function readSorted(raw: string | null | undefined): Sorted {
  const none: Sorted = { at: "", items: {} };
  try {
    const v = JSON.parse(raw || "null") as Sorted | null;
    return v && typeof v.at === "string" && v.items && typeof v.items === "object" ? v : none;
  } catch { return none; }
}

/**
 * What is kept after a reading. ⚠ An idea a person left stays left, also when it is read again. With `again`, the ones beyond the
 * SORT_MAX just read count as unread: their old suggestion may rest on what has changed.
 */
export function keptAfter(was: Sorted["items"], got: Map<string, Entry>, waiting: Iterable<string>, again: boolean): Sorted["items"] {
  const out: Sorted["items"] = {};
  for (const k of waiting) {
    const old = was[k], e = got.get(k);
    if (e) out[k] = old?.left && (old.title === e.title || !old.title) ? { ...e, left: true } : e;
    else if (old) out[k] = again ? { ...old, title: "" } : old;
  }
  return out;
}

/** The waiting ideas by what is suggested, in the board's order. `unread`: new since, or worded anew. */
export function lineUp<T extends { key: string; title: string }>(waiting: T[], s: Sorted): { yes: (T & { e: Entry })[]; no: (T & { e: Entry })[]; ask: (T & { e: Entry })[]; unread: T[] } {
  const out = { yes: [], no: [], ask: [], unread: [] } as { yes: (T & { e: Entry })[]; no: (T & { e: Entry })[]; ask: (T & { e: Entry })[]; unread: T[] };
  for (const w of waiting) {
    const e = s.items[w.key];
    if (!e || e.title !== w.title) out.unread.push(w); else out[e.say].push({ ...w, e });
  }
  return out;
}

export type Choice = "approve" | "reject" | "leave";
/** What stands chosen when the page opens. ⚠ An idea a person left waiting stays left, whatever was suggested. */
export const startsAs = (e: Entry | undefined): Choice => (!e || e.left || e.say === "ask" ? "leave" : e.say === "yes" ? "approve" : "reject");

/** The form's answers: fields "d:<format>:<id>". Anything else is ignored. */
export function choices(fields: Iterable<[string, unknown]>): Map<string, Choice> {
  const out = new Map<string, Choice>();
  for (const [k, v] of fields) {
    if (/^d:(article|video|social):[A-Za-z0-9_-]{1,64}$/.test(k) && (v === "approve" || v === "reject" || v === "leave")) out.set(k.slice(2), v);
  }
  return out;
}

/** What a press did. `missed`: decided by someone else, or already being made. */
export function decidedSays(yes: number, no: number, left: number, missed: number): string {
  const did = [yes ? `${ideas(yes)} approved` : "", no ? `${yes ? no : ideas(no)} rejected` : ""].filter(Boolean).join(", ");
  return [did ? `${did}.` : "Nothing was decided.", left ? `${ideas(left)} ${left === 1 ? "stays" : "stay"} waiting.` : "", missed ? `${ideas(missed)} had been decided already.` : ""].filter(Boolean).join(" ");
}
/** How long the last press can be taken back in one go. */
export const UNDO_MS = 24 * 3600_000;
export const canUndo = (s: Sorted, userId: string, now = Date.now()): boolean =>
  !!s.last && s.last.by === userId && s.last.yes.length + s.last.no.length > 0 && now - Date.parse(s.last.at) < UNDO_MS;
