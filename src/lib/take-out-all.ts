import { jsonList } from "@/lib/find-answers";
import { figuresIn } from "@/lib/find-source";
import { changesFrom, leftOver, readTakeOut, reworded, TAKE_OUT_RULES, type Edit, type Left, type Part, type TakeOut } from "@/lib/take-out";

/**
 * One look for all of an article's open questions (2027-01-01). Five finished articles carried 42 questions nobody at the
 * company could answer, and each had its own look, its own list and its own press. This reads the article once, shows
 * everything that rests on any of them, and a second press takes out what is ticked and closes the questions it settled.
 * Pure; the reading and the change are `lib/take-out-run.ts`. `npm run eval:take-out-all`.
 *
 * What was found is kept on each question (`BlogFinding.takeOut`, `all`), so a question answered meanwhile drops out by itself.
 */

/** A question beside one other is worth one look for both. */
export const ALL_FROM = 2;
export const ALL_PLACES = 24;

export const TAKE_OUT_ALL_SYSTEM =
  TAKE_OUT_RULES +
  "What can't be backed is given as a numbered list of questions nobody at the company could answer. Settle them all in one go: at most one change for a part, and that change leaves the part without anything that any of the questions asks the source or the proof of. " +
  "A question that only asks for something to be added (an example, a name, a credential, more detail), where the article itself states nothing that needs it, has no change. " +
  'Reply ONLY with JSON: {"changes":[{"part":3,"for":[1,2],"text":"the part without it"}]}, where "for" holds the numbers of the questions that part rests on, and {"changes":[]} when the article states nothing of the kind. ';

/** `head`: its title and its reason. `about`: with what it asks. */
export type Question = { id: string; head: string; about: string };
export const askAll = (qs: Question[]): string => `What can't be backed:\n${qs.map((q, i) => `(${i + 1}) ${q.about}`).join("\n\n")}`;

/**
 * What the reply means for each question, in the order they were asked. Null when it can't be read.
 * ⚠ A question whose place was named and can't be shown (one too many, a part named twice) `stays`: closing it would say it is settled.
 * ⚠ So does one about a figure the article states while the model named no place for it: "nothing rests on it" is then wrong on its face.
 */
export function shareOut(raw: string, parts: Part[], clean: (html: string) => string, qs: Question[], at: string): TakeOut[] | null {
  const ids = qs.map((q) => q.id);
  const got = changesFrom(raw, parts, clean);
  if (!got) return null;
  const by = new Map<number, Set<string>>(), stays = new Set<string>();
  for (const c of jsonList(raw, "changes") as Array<{ part?: unknown; for?: unknown }>) {
    const i = Number(c?.part) - 1;
    const named = (Array.isArray(c?.for) ? c.for : [c?.for]).flatMap((n) => ids[Number(n) - 1] ?? []);
    // No number, and only one question: it can't be for another.
    const whose = named.length ? named : ids.length === 1 ? ids : [];
    if (!got.out.has(i) && !got.refused.has(i)) continue;
    if (by.has(i)) whose.forEach((w) => stays.add(w)); else by.set(i, new Set(whose));
  }
  const edits: Edit[] = [], left: Left[] = [];
  for (const i of [...by.keys()].sort((a, b) => a - b)) {
    const whose = [...by.get(i)!];
    if (!whose.length) continue;
    const e = got.out.get(i);
    // The same sentence in two places is changed together, so it is one place to tick.
    const twin = e && !e.only && edits.find((x) => x.before === e.before && x.where === e.where);
    if (twin) { twin.by = [...new Set([...twin.by!, ...whose])]; continue; }
    if (edits.length + left.length >= ALL_PLACES) { whose.forEach((w) => stays.add(w)); continue; }
    const shared = { i, by: whose };
    if (e) edits.push({ ...e, ...shared });
    else left.push(...leftOver([{ ...parts[i], ...(got.refused.get(i) ? { then: got.refused.get(i) } : {}) }], qs.map((q) => q.about).join("\n")).map((l) => ({ ...l, ...shared })));
  }
  const stated = new Set(figuresIn(parts.map((p) => p.inner.replace(/<[^>]+>/g, " ")).join("\n")));
  return qs.map(({ id, head }) => {
    const l = left.filter((x) => x.by!.includes(id));
    if (!l.length && !edits.some((x) => x.by!.includes(id)) && figuresIn(head).some((f) => stated.has(f))) stays.add(id);
    return { at, problem: null, all: true, edits: edits.filter((x) => x.by!.includes(id)), ...(l.length ? { left: l } : {}), ...(stays.has(id) ? { stays: true } : {}) };
  });
}

export type Together = {
  at: string;
  /** In the order they stand in the article. */
  edits: Edit[]; left: Left[];
  /** Questions the article says nothing about: they ask for more. */
  more: { id: string; title: string }[];
  /** Questions with no place to show, that may not be closed from here either. */
  unsettled: { id: string; title: string }[];
  /** Every question of the look that is still open. */
  members: { id: string; title: string; stays: boolean }[];
};

/**
 * The newest look for all, out of what the open questions hold. Null when there is none.
 * ⚠ A place that also rested on a question somebody answered or dismissed since is left out: its words may be backed now.
 */
export function together(open: { id: string; title: string; takeOut: string | null }[]): Together | null {
  const read = open.flatMap((q) => { const t = readTakeOut(q.takeOut); return t?.all ? [{ q, t }] : []; });
  const at = read.map((r) => r.t.at).sort().at(-1);
  const of = read.filter((r) => r.t.at === at);
  if (!at || !of.length) return null;
  const here = new Set(of.map((r) => r.q.id));
  const edits = new Map<number, Edit>(), left = new Map<number, Left>();
  const members = of.map(({ q, t }) => {
    let stays = !!t.stays;
    for (const [list, to] of [[t.edits, edits], [t.left ?? [], left]] as [(Edit | Left)[], Map<number, Edit | Left>][]) {
      for (const x of list) {
        if (typeof x.i !== "number" || !Array.isArray(x.by) || x.by.some((id) => !here.has(id))) stays = true;
        else to.set(x.i, x);
      }
    }
    return { id: q.id, title: q.title, stays };
  });
  const sorted = <T,>(m: Map<number, T>) => [...m].sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const places = [...edits.values(), ...left.values()];
  const bare = members.filter((m) => !places.some((p) => p.by!.includes(m.id)));
  const plain = ({ id, title }: { id: string; title: string }) => ({ id, title });
  return {
    at, members, edits: sorted(edits), left: sorted(left),
    more: bare.filter((m) => !m.stays).map(plain), unsettled: bare.filter((m) => m.stays).map(plain),
  };
}

export type Pressed = { /** Places ticked, by part. */ take: number[]; /** The words sent for a place, by part. */ words: Map<number, string>; /** Questions ticked to close because nothing rests on them. */ close: string[] };

/** What a press does: the changes, the questions it settles, and those that stay open because something they rest on stays. */
export function settle(t: Together, p: Pressed): { edits: Edit[]; worded: number; out: string[]; dismissed: string[]; open: string[] } {
  const taken = t.edits.filter((e) => p.take.includes(e.i!));
  const own = t.left.flatMap((l) => reworded([l], [p.words.get(l.i!) ?? ""]).map((e) => ({ ...e, i: l.i })));
  const done = new Set([...taken, ...own].map((e) => e.i!));
  const more = new Set(t.more.map((m) => m.id));
  const out = t.members.filter((m) => !m.stays && !more.has(m.id) && [...t.edits, ...t.left].every((x) => !x.by!.includes(m.id) || done.has(x.i!))).map((m) => m.id);
  const dismissed = t.more.filter((m) => p.close.includes(m.id)).map((m) => m.id);
  return { edits: [...taken, ...own], worded: own.length, out, dismissed, open: t.members.map((m) => m.id).filter((id) => !out.includes(id) && !dismissed.includes(id)) };
}
