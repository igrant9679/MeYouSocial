/**
 * What somebody typed and hasn't saved stays (2026-12-31, the owner's "What's the next enhancement? Choose it yourself
 * and build it"). Every page of the app but Compose, Engage and an article's text dropped it when a link was pressed:
 * a Brand page with nine changes, an answer to an article's question, a wiki page. Now it stands in this browser tab
 * until it is saved. Pure: the decisions; components/TypedKeeper.tsx (a form that says `data-keep`) and
 * lib/use-kept-draft.ts (Brand, a channel) read and write sessionStorage. `npm run eval:typed-keep`.
 *
 * ⚠ Two rules hold everywhere. Words that were saved never come back: they would be saved, or posted, twice. And older
 * words never go over text somebody saved since: they are shown beside it, to copy.
 */
export const TYPED_PREFIX = "mys:typed:";
export const DRAFT_PREFIX = "mys:draft:";
/** Everything typed that this browser tab holds. Another person signing in here gets none of it. */
export const ALL_PREFIXES = [TYPED_PREFIX, DRAFT_PREFIX, "mys:reply:"] as const;
export const WHO_KEY = "mys:typed-who";

/** One box: the words, what was stored when they were typed, and whether they were sent off without an answer yet. */
export type Typed = { v: string; base: string; sent?: boolean };

/** `scope`: the workspace. A form may say only "wiki-new", and one company's words never stand in another's box. */
export const typedKey = (scope: string, form: string, name: string) => `${TYPED_PREFIX}${scope}|${form}|${name}`;
export function readKey(key: string, scope: string): { form: string; name: string } | null {
  const start = `${TYPED_PREFIX}${scope}|`;
  if (!key.startsWith(start)) return null;
  const rest = key.slice(start.length), at = rest.lastIndexOf("|");
  return at > 0 && at < rest.length - 1 ? { form: rest.slice(0, at), name: rest.slice(at + 1) } : null;
}

/**
 * A box gives its text with one kind of line end; the same text is stored with the other (a form sends CRLF). Compared
 * as they are, a text of two lines never equals itself.
 */
export const oneEnding = (s: string) => s.replace(/\r\n?/g, "\n");

export function readTyped(raw: string | null): Typed | null {
  try {
    const e = raw ? (JSON.parse(raw) as Partial<Typed> | null) : null;
    return e && typeof e.v === "string" && typeof e.base === "string" ? { v: oneEnding(e.v), base: oneEnding(e.base), ...(e.sent === true ? { sent: true } : {}) } : null;
  } catch {
    return null;
  }
}

/**
 * What to do with kept words when their box is on the page.
 *   wait  — somebody is typing in it, or the press hasn't been answered: leave both alone.
 *   over  — saved, or sent off and nobody refused it: forget them.
 *   back  — the box holds what it held when they were typed: put them back.
 *   clash — something else was saved since: never over it, but shown.
 * `offered` (a box that says `data-keep-offer`): what stands in the box is only waiting there, a colleague's answer or
 * words found for it, and nobody saved it. The typed words go back, and the box shows what waits beside them.
 */
export function judge(e: Typed, box: { base: string; value: string; offered?: boolean }, refused: boolean): "wait" | "over" | "back" | "clash" {
  if (box.value !== box.base) return "wait";
  if (e.v === box.base || (e.sent && !refused)) return "over";
  return e.base === box.base || box.offered ? "back" : "clash";
}

/** The `detail` of the input event that puts kept words back, so a box can tell it from typing (AnswerBox). */
export const CAME_BACK = "mys:came-back";

const REFUSALS = ["err", "flashErr", "error", "failed"] as const;
/** An action that saved the words and has bad news about something else says so with this beside its `flashErr`. */
export const WENT = "went";
/** The page came back with a refusal: the parameters the app's actions say one with. */
export function saysRefused(search: string): boolean {
  const q = new URLSearchParams(search);
  return !q.has(WENT) && REFUSALS.some((k) => !!q.get(k));
}

/**
 * The address without its refusal, for the moment a form is sent again. ⚠ Many actions answer by redrawing the page and
 * leave the address alone: an old refusal still in it would call the new press refused, and saved words would come back.
 */
export function withoutRefusal(search: string): string {
  const q = new URLSearchParams(search);
  for (const k of [...REFUSALS, WENT]) q.delete(k);
  return q.toString();
}

/** A page with one draft and one Save (Brand, a channel): what was stored when it was changed, and the change. */
export type KeptDraft<T> = { base: T; draft: T; sent?: boolean };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const isGroup = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * The kept changes put onto the page as it is stored NOW, field by field, a group's own fields one by one ("sections.pain").
 * A field somebody saved since keeps what they saved (`left`); one that already holds the change needs nothing.
 */
export function mergeKept<T extends object>(kept: KeptDraft<T>, now: T): { draft: T; back: string[]; left: string[] } {
  const back: string[] = [], left: string[] = [];
  const over = (base: Record<string, unknown>, mine: Record<string, unknown>, at: Record<string, unknown>, path: string) => {
    const out = { ...at };
    for (const k of Object.keys(at)) {
      if (!(k in mine) || !(k in base) || same(mine[k], base[k]) || same(mine[k], at[k])) continue;
      const [b, m, n] = [base[k], mine[k], at[k]];
      if (same(b, n)) { out[k] = m; back.push(path + k); }
      else if (isGroup(b) && isGroup(m) && isGroup(n)) out[k] = over(b, m, n, `${path}${k}.`);
      else left.push(path + k);
    }
    return out;
  };
  type R = Record<string, unknown>;
  return { draft: over(kept.base as R, kept.draft as R, now as R, "") as T, back, left };
}

/** The words of a field that was left, to copy. A list or a switch has none to show, and a text's HTML twin is skipped. */
export function wordsLeft(draft: object, left: string[]): string[] {
  return left.filter((p) => !p.endsWith("Html"))
    .map((p) => p.split(".").reduce<unknown>((o, k) => (isGroup(o) ? o[k] : undefined), draft))
    .filter((v): v is string => typeof v === "string" && !!v.trim());
}

export function readDraft<T extends object>(raw: string | null): KeptDraft<T> | null {
  try {
    const e = raw ? (JSON.parse(raw) as Partial<KeptDraft<T>> | null) : null;
    const obj = (x: unknown) => !!x && typeof x === "object" && !Array.isArray(x);
    return e && obj(e.base) && obj(e.draft) ? { base: e.base as T, draft: e.draft as T, ...(e.sent === true ? { sent: true } : {}) } : null;
  } catch {
    return null;
  }
}

/** “Meta description”, “Audience” and 2 more: in quotes, since a box is often named by a question. */
export function namesLine(names: string[], most = 3): string {
  const n = [...new Set(names.filter(Boolean))].map((x) => `“${x}”`);
  if (n.length <= 1) return n[0] ?? "";
  const shown = n.slice(0, most), more = n.length - shown.length;
  return more ? `${shown.join(", ")} and ${more} more` : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}
