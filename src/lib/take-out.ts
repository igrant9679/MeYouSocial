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
export type Edit = { where: Field | "body"; before: string; after: string };
export type TakeOut = { at: string; edits: Edit[]; /** Why nothing could be looked at; null when the article was read. */ problem: string | null; /** Places that say it too and can't be changed by taking words away: a person rewords them. */ left?: Left[] };
export type Left = { where: string; now: string };
export type Article = { body: string } & Partial<Record<Field, string | null>>;
export type Part = { where: Field | "body"; tag: string; open: string; inner: string; close: string; whole: string; /** Its tags hold more than its words (an item with a list in it): they stay when the words go. */ keep?: boolean };

export const MAX_EDITS = 8;
const BLOCK = "p|li|h[1-6]|td|th|blockquote|figcaption|dt|dd|div";
const HOLDS = "ul|ol|dl|table|thead|tbody|tr|section|figure";
const strip = (html: string) => html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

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
  ].sort((x, y) => x.at - y.at).map((x): Part => x.part);
  return [...fields, ...blocks.filter((b) => strip(b.inner))];
}

/** What is left of a part whose words go. */
export const emptied = (p: Part) => (p.keep ? p.open + p.close : "");

export const TAKE_OUT_SYSTEM =
  "An article says something that nobody at the company can back up, and it has to go. You are given the article in numbered parts and what can't be backed. " +
  "Find every part that states it, repeats it or leans on it (its figure, the study, the client story), and give that part as it should read without it: " +
  "take the sentence out, or, where the sentence still says something true without it, take out only the words that can't be backed. " +
  "Keep every other sentence and all other HTML in the part exactly as it is. Add nothing: no new fact, figure, name, link or hedge such as \"many\" or \"studies show\" in its place. " +
  'Give "" for a part that says nothing else. Leave out every part that doesn\'t depend on it; general advice that stands by itself stays. ' +
  'Reply ONLY with JSON: {"changes":[{"part":3,"text":"the part without it"}]} and {"changes":[]} when the article states nothing of the kind. ';

const linksIn = (html: string) => [...html.matchAll(/href\s*=\s*["']([^"']*)/gi)].map((m) => m[1]);

/** The changes that only take away, one per part. Null when the reply can't be read. `left` collects the parts it named and that can't be changed so. */
export function editsFrom(raw: string, parts: Part[], clean: (html: string) => string, left: Part[] = []): Edit[] | null {
  const list = jsonList(raw, "changes");
  if (!list) return null;
  const out = new Map<number, Edit>(), refused = new Set<number>();
  for (const c of list as Array<{ part?: unknown; text?: unknown }>) {
    const n = Number(c?.part) - 1;
    const part = parts[n];
    if (!part || out.has(n) || typeof c.text !== "string") continue;
    const given = c.text.trim().replace(new RegExp(`^<(${BLOCK})(?:\\s[^>]*)?>([\\s\\S]*)</\\1>$`, "i"), "$2");
    const text = part.where === "body" ? clean(given).trim() : strip(given);
    const was = strip(part.inner), now = strip(text);
    if (now === was) continue;
    refused.add(n);
    if (now.length > was.length) continue;
    // A heading, a cell or a title can be reworded, never left empty: its section, row or page needs it.
    if (!now && (part.where === "body" ? /^(h[1-6]|td|th)$/.test(part.tag) : part.where !== "metaDescription" && part.where !== "ogDescription")) continue;
    const had = new Set(figuresIn(was)), links = linksIn(part.inner);
    if (figuresIn(now).some((f) => !had.has(f)) || linksIn(text).some((l) => !links.includes(l)) || countMarkers(now) > countMarkers(was)) continue;
    // Mostly the same words: a rewrite is not a taking out.
    const words = new Set(plain(was).match(/[\p{L}\p{N}]+/gu) ?? []);
    const kept = plain(now).match(/[\p{L}\p{N}]+/gu) ?? [];
    if (kept.filter((w) => !words.has(w)).length > Math.max(2, kept.length * 0.15)) continue;
    out.set(n, { where: part.where, before: part.whole, after: !now ? emptied(part) : part.where === "body" ? `${part.open}${text}${part.close}` : text });
  }
  const use = [...out].sort((a, b) => a[0] - b[0]).slice(0, MAX_EDITS);
  left.push(...[...refused].filter((n) => !use.some(([u]) => u === n)).sort((a, b) => a - b).map((n) => parts[n]));
  return use.map(([, e]) => e);
}

/** An item whose only paragraph went, then a list whose last item went, leave an empty shell behind. */
export const tidyShells = (html: string) => html.replace(/<(li|blockquote)(?:\s[^>]*)?>\s*<\/\1>\s*/gi, "").replace(/<(ul|ol|dl)(?:\s[^>]*)?>\s*<\/\1>/gi, "").replace(/\n{3,}/g, "\n\n");

/** The article with the changes made. Null when it no longer says exactly what the person was shown. */
export function applyEdits(a: Article, edits: Edit[]): Article | null {
  const next: Article = { ...a };
  for (const e of edits) {
    if (e.where !== "body") {
      if ((next[e.where] ?? "") !== e.before) return null;
      next[e.where] = e.after || null;
      continue;
    }
    if (!next.body.includes(e.before)) return null;
    next.body = next.body.split(e.before).join(e.after);
  }
  next.body = tidyShells(next.body);
  return next;
}

export function readTakeOut(raw: string | null | undefined): TakeOut | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<TakeOut> | null;
    if (!v || typeof v.at !== "string" || !Array.isArray(v.edits)) return null;
    const left = (Array.isArray(v.left) ? v.left : []).filter((l): l is Left => !!l && typeof l.where === "string" && typeof l.now === "string");
    return {
      ...(left.length ? { left } : {}),
      at: v.at, problem: typeof v.problem === "string" ? v.problem : null,
      edits: v.edits.filter((e): e is Edit => !!e && (e.where === "body" || e.where in FIELDS) && typeof e.before === "string" && typeof e.after === "string"),
    };
  } catch { return null; }
}

/** The places a person has to reword, as they read them. */
export const leftOver = (parts: Part[]): Left[] => parts.slice(0, MAX_EDITS).map((p) => ({ where: p.where !== "body" ? FIELDS[p.where] : /^h\d$/.test(p.tag) ? "Heading" : /^t[dh]$/.test(p.tag) ? "In a table" : "In the text", now: strip(p.inner).slice(0, 300) }));

/** One change as a person reads it: where, what it says now, what it would say. */
export const shown = (e: Edit): { where: string; now: string; then: string } => ({ where: e.where === "body" ? "In the text" : FIELDS[e.where], now: strip(e.before), then: strip(e.after) });
