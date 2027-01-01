import { figuresIn, plain } from "@/lib/find-source";
import { countMarkers } from "@/lib/citations-extract";
import { jsonList } from "@/lib/find-answers";

/**
 * Take out what nobody can back (2026-12-31): a question asks for the source of a figure, or for the client behind a story,
 * and there is none. Dismissing it, or dropping the claim, left the sentence for readers. This finds the sentences that say
 * it, shows each as it would read without it, and changes the article only when a person says so. Pure decisions; the
 * reading and the change are `lib/take-out-run.ts`. `npm run eval:take-out`.
 *
 * ⚠ It only takes away. A change that brings a figure or a link the sentence didn't have, or grows it, is dropped.
 * ⚠ Nothing is changed until a person presses Take it out, and then only where the article still says exactly what they saw.
 */

export const FIELDS = { title: "Title", metaTitle: "Search title", metaDescription: "Search description", ogTitle: "Title when shared", ogDescription: "Description when shared" } as const;
export type Field = keyof typeof FIELDS;
/** `before` and `after` are what the field or the block holds: a block's inner HTML with its tags around it. "" = it goes whole. */
export type Edit = { where: Field | "body"; before: string; after: string; only?: Only } & Shared;
/** Only on what one look for several questions found (lib/take-out-all.ts): which part, and the questions that rest on it. */
export type Shared = { i?: number; by?: string[] };
/** ⚠ A cell that says "40%" stands in a table more than once, and only one of them was shown: which one, of how many. */
export type Only = { nth: number; of: number };
export type TakeOut = { at: string; edits: Edit[]; /** Why nothing could be looked at; null when the article was read. */ problem: string | null; /** Places that say it too and can't be changed by taking words away: a person rewords them. */ left?: Left[]; /** Found in one look for all the article's questions (lib/take-out-all.ts). */ all?: boolean; /** Something that rests on it couldn't be shown, so it can't close. */ stays?: boolean };
export type Left = {
  where: string; now: string;
  /** New words the AI offers for it; missing when it offered none that can be used. */
  then?: string;
  /** What a person's own words replace: a field, or a heading or cell with its tags. Missing on a place that needs the editor (a paragraph, with its links). */
  put?: { where: Field | "body"; before: string; open: string; close: string; only?: Only };
} & Shared;
export type Article = { body: string } & Partial<Record<Field, string | null>>;
export type Part = { where: Field | "body"; tag: string; open: string; inner: string; close: string; whole: string; /** Its tags hold more than its words (an item with a list in it): they stay when the words go. */ keep?: boolean; only?: Only; /** What its row is about. */ row?: string };

export const MAX_EDITS = 8;
/** A heading or a title somebody writes anew. */
export const WORDS_MAX = 200;
const BLOCK = "p|li|h[1-6]|td|th|blockquote|figcaption|dt|dd|div";
const HOLDS = "ul|ol|dl|table|thead|tbody|tr|section|figure";
const strip = (html: string) => html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const SHORT = /^(t[dh]|li|d[dt])$/;
/** Where exactly these words stand in the text. */
const placesOf = (body: string, words: string): number[] => {
  const out: number[] = [];
  for (let i = body.indexOf(words); words && i >= 0; i = body.indexOf(words, i + words.length)) out.push(i);
  return out;
};

/** Every place the article says something: its titles and descriptions, then its innermost blocks in order. */
export function partsOf(a: Article): Part[] {
  const fields = (Object.keys(FIELDS) as Field[]).flatMap((where): Part[] => { const t = a[where]?.trim() ? a[where]! : ""; return t ? [{ where, tag: "", open: "", inner: t, close: "", whole: t }] : []; });
  const words = `((?:(?!</?(?:${BLOCK}|${HOLDS})\\b)[\\s\\S])*)`;
  const found = (re: string, keep: boolean) => [...a.body.matchAll(new RegExp(re, "gi"))]
    .map((m) => ({ at: m.index, part: { where: "body", tag: m[2].toLowerCase(), open: m[1], inner: m[3], close: m[4], whole: m[0], ...(keep ? { keep } : {}) } satisfies Part }));
  const blocks = [
    ...found(`(<(${BLOCK})(?:\\s[^>]*)?>)${words}(</\\2>)`, false),
    // The words of an item before the list inside it. ⚠ It ends at the list's tag, which is no part's own.
    ...found(`(<(li|td|th|dd|blockquote|div)(?:\\s[^>]*)?>)${words}(<(?:ul|ol|dl|table)\\b[^>]*>)`, true),
  ].sort((x, y) => x.at - y.at).map((x): Part => {
    const all = SHORT.test(x.part.tag) && strip(x.part.inner).length < 40 ? placesOf(a.body, x.part.whole) : [];
    const tr = /^t[dh]$/.test(x.part.tag) ? a.body.slice(a.body.toLowerCase().lastIndexOf("<tr", x.at), x.at) : "";
    const row = strip(tr.match(/<t([dh])\b[^>]*>([\s\S]*?)<\/t\1>/i)?.[2] ?? "").slice(0, 60);
    return { ...x.part, ...(all.length > 1 && all.includes(x.at) ? { only: { nth: all.indexOf(x.at), of: all.length } } : {}), ...(row ? { row } : {}) };
  });
  return [...fields, ...blocks.filter((b) => strip(b.inner))];
}

/** What is left of a part whose words go. */
export const emptied = (p: Part) => (p.keep ? p.open + p.close : "");

export const TAKE_OUT_RULES =
  "An article says something that nobody at the company can back up, and it has to go. You are given the article in numbered parts and what can't be backed. " +
  "Find every part that states it, repeats it or leans on it (its figure, the study, the client story), and give that part as it should read without it: " +
  "take the sentence out, or, where the sentence still says something true without it, take out only the words that can't be backed. " +
  "A sentence that only makes sense after one that goes (\"It never happened again\") goes with it. " +
  "Keep every other sentence and all other HTML in the part exactly as it is. Add nothing: no new fact, figure, name, link or hedge such as \"many\" or \"studies show\" in its place. " +
  "Only a heading, a title or a description may get new words, when taking words away leaves nothing that reads well: say plainly what the section or the article is about, no longer than it was, with no figure and without the claim in vaguer words (\"most\", \"many\", \"a large share\"). " +
  'Give "" for a part that says nothing else. Leave out every part that doesn\'t depend on it; general advice that stands by itself stays. ';
export const TAKE_OUT_SYSTEM =
  TAKE_OUT_RULES +
  'Reply ONLY with JSON: {"changes":[{"part":3,"text":"the part without it"}]} and {"changes":[]} when the article states nothing of the kind. ';

const linksIn = (html: string) => [...html.matchAll(/href\s*=\s*["']([^"']*)/gi)].map((m) => m[1]);

/** A part that can't be changed by taking away, with the new words offered for it. */
export type LeftPart = Part & { then?: string };
const HEADING = /^h\d$/, CELL = /^t[dh]$/;
/** Whole in one line of words: a heading, a title or a search text. Its new words are only ever offered. */
const oneLine = (p: Part) => p.where !== "body" || HEADING.test(p.tag);

/** What a reply changes, by part: the changes that only take away, and the parts it named that can't be changed so, with the words offered. Null when it can't be read. */
export function changesFrom(raw: string, parts: Part[], clean: (html: string) => string): { out: Map<number, Edit>; refused: Map<number, string | undefined> } | null {
  const list = jsonList(raw, "changes");
  if (!list) return null;
  const out = new Map<number, Edit>(), refused = new Map<number, string | undefined>();
  for (const c of list as Array<{ part?: unknown; text?: unknown }>) {
    const n = Number(c?.part) - 1;
    const part = parts[n];
    if (!part || out.has(n) || typeof c.text !== "string") continue;
    const given = c.text.trim().replace(new RegExp(`^<(${BLOCK})(?:\\s[^>]*)?>([\\s\\S]*)</\\1>$`, "i"), "$2");
    const text = part.where === "body" ? clean(given).trim() : strip(given);
    const was = strip(part.inner), now = strip(text);
    if (now === was) continue;
    const had = new Set(figuresIn(was)), links = linksIn(part.inner);
    const adds = figuresIn(now).some((f) => !had.has(f)) || linksIn(text).some((l) => !links.includes(l)) || countMarkers(now) > countMarkers(was);
    refused.set(n, oneLine(part) && now && !adds && countMarkers(now) === 0 && now.length <= Math.max(70, was.length + 10) ? now : undefined);
    if (now.length > was.length) continue;
    // A heading, a cell or a title can be reworded, never left empty: its section, row or page needs it.
    if (!now && (part.where === "body" ? /^(h[1-6]|td|th)$/.test(part.tag) : part.where !== "metaDescription" && part.where !== "ogDescription")) continue;
    if (adds) continue;
    // Mostly the same words: a rewrite is not a taking out.
    const words = new Set(plain(was).match(/[\p{L}\p{N}]+/gu) ?? []);
    const kept = plain(now).match(/[\p{L}\p{N}]+/gu) ?? [];
    if (kept.filter((w) => !words.has(w)).length > Math.max(2, kept.length * 0.15)) continue;
    out.set(n, { where: part.where, before: part.whole, ...(part.only ? { only: part.only } : {}), after: !now ? emptied(part) : part.where === "body" ? `${part.open}${text}${part.close}` : text });
  }
  return { out, refused };
}

/** The changes that only take away, one per part. Null when the reply can't be read. `left` collects the parts it named and that can't be changed so. */
export function editsFrom(raw: string, parts: Part[], clean: (html: string) => string, left: LeftPart[] = []): Edit[] | null {
  const got = changesFrom(raw, parts, clean);
  if (!got) return null;
  const { out, refused } = got;
  const use = [...out].sort((a, b) => a[0] - b[0]).slice(0, MAX_EDITS);
  left.push(...[...refused].filter(([n]) => !use.some(([u]) => u === n)).sort((a, b) => a[0] - b[0]).map(([n, then]) => ({ ...parts[n], ...(then ? { then } : {}) })));
  return use.map(([, e]) => e);
}

/** An item whose only paragraph went, then a list whose last item went, leave an empty shell behind. */
export const tidyShells = (html: string) => html.replace(/<(li|blockquote)(?:\s[^>]*)?>\s*<\/\1>\s*/gi, "").replace(/<(ul|ol|dl)(?:\s[^>]*)?>\s*<\/\1>/gi, "").replace(/\n{3,}/g, "\n\n");

/** The article with the changes made. Null when it no longer says exactly what the person was shown. */
export function applyEdits(a: Article, edits: Edit[]): Article | null {
  const next: Article = { ...a };
  const made = new Map<number, Edit>();
  for (const e of edits) {
    if (e.where !== "body") {
      if ((next[e.where] ?? "") !== e.before) return null;
      next[e.where] = e.after || null;
      continue;
    }
    const at = placesOf(a.body, e.before);
    if (!at.length || (e.only && at.length !== e.only.of)) return null;
    // The same sentence in two places is changed together, the first time; one of several equal cells by itself.
    for (const i of e.only ? [at[e.only.nth]] : at) if (!made.has(i)) made.set(i, e);
  }
  for (const [i, e] of [...made].sort((x, y) => y[0] - x[0])) next.body = next.body.slice(0, i) + e.after + next.body.slice(i + e.before.length);
  next.body = tidyShells(next.body);
  return next;
}

export function readTakeOut(raw: string | null | undefined): TakeOut | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<TakeOut> | null;
    if (!v || typeof v.at !== "string" || !Array.isArray(v.edits)) return null;
    const left = (Array.isArray(v.left) ? v.left : []).filter((l): l is Left => !!l && typeof l.where === "string" && typeof l.now === "string"
      && (!l.put || ((l.put.where === "body" || l.put.where in FIELDS) && [l.put.before, l.put.open, l.put.close].every((x) => typeof x === "string"))));
    return {
      ...(left.length ? { left } : {}), ...(v.all === true ? { all: true } : {}), ...(v.stays === true ? { stays: true } : {}),
      at: v.at, problem: typeof v.problem === "string" ? v.problem : null,
      edits: v.edits.filter((e): e is Edit => !!e && (e.where === "body" || e.where in FIELDS) && typeof e.before === "string" && typeof e.after === "string" && (!e.only || (Number.isInteger(e.only.nth) && Number.isInteger(e.only.of)))),
    };
  } catch { return null; }
}

/** The places a person has to reword, as they read them. `about`'s own figures in the offered words would only say it again. */
export const leftOver = (parts: LeftPart[], about = ""): Left[] => {
  const said = new Set(figuresIn(about));
  return parts.slice(0, MAX_EDITS).map((p) => ({
    where: p.where !== "body" ? FIELDS[p.where] : HEADING.test(p.tag) ? "Heading" : CELL.test(p.tag) ? (p.row ? `In a table, beside “${p.row}”` : "In a table") : "In the text",
    now: strip(p.inner).slice(0, 300),
    ...(p.then && !figuresIn(p.then).some((f) => said.has(f)) ? { then: p.then } : {}),
    ...((oneLine(p) || CELL.test(p.tag)) && !p.keep ? { put: { where: p.where, before: p.whole, open: p.open, close: p.close, ...(p.only ? { only: p.only } : {}) } } : {}),
  }));
};

const escaped = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** The words somebody wrote for the places left, in their order. An empty box, or the words as they were, changes nothing. */
export const reworded = (left: Left[], words: string[]): Edit[] => left.flatMap((l, i): Edit[] => {
  const w = (words[i] ?? "").replace(/\s+/g, " ").trim().slice(0, WORDS_MAX);
  if (!l.put || !w || w === l.now) return [];
  return [{ where: l.put.where, before: l.put.before, ...(l.put.only ? { only: l.put.only } : {}), after: l.put.where === "body" ? `${l.put.open}${escaped(w)}${l.put.close}` : w }];
});

/** One change as a person reads it: where, what it says now, what it would say. */
export const shown = (e: Edit): { where: string; now: string; then: string } => ({ where: e.where === "body" ? "In the text" : FIELDS[e.where], now: strip(e.before), then: strip(e.after) });
