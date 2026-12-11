// Brand → Tone & motifs (`/blog/brand`), one screen since 2026-12-11 (the owner's "3. Smaller leftovers"): one section
// at a time by chip, so each section's Save is the only filled button on the screen. Pure, so
// `npm run eval:production-tabs` holds it with Production's pages.

/** A motif key's shape (lowercase letters). Only a real motif's card can open, so a made-up key opens nothing. lib/motifs
 * is not imported: it pulls in the database, and this file stays pure. */
const isMotifKey = (k: string): boolean => /^[a-z]{3,20}$/.test(k);

export const TONE_PATH = "/blog/brand";
export const TONE_SECTIONS = [
  ["motifs", "The 7 Motifs"],
  ["defaults", "Motif defaults"],
  ["networks", "Per network"],
  ["kit", "Brand kit"],
  ["headings", "Article headings"],
] as const;
export type ToneSection = (typeof TONE_SECTIONS)[number][0];
const KEYS = TONE_SECTIONS.map(([k]) => k) as string[];

const one = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? String(v[0] ?? "") : "");

/** The section shown (The 7 Motifs unless another is asked for) and the motif opened (a key's shape, else nothing). */
export function readToneState(sp: { show?: string; open?: string }): { show: ToneSection; open: string | null } {
  const show = one(sp.show);
  const open = one(sp.open);
  return { show: (KEYS.includes(show) ? show : "motifs") as ToneSection, open: isMotifKey(open) ? open : null };
}

/** The page's address for a section (and a motif opened in The 7 Motifs); The 7 Motifs is the bare page. */
export function toneHref(v: { show?: ToneSection; open?: string | null }): string {
  const q: string[] = [];
  if (v.show && v.show !== "motifs") q.push(`show=${v.show}`);
  if (v.open && isMotifKey(v.open) && (!v.show || v.show === "motifs")) q.push(`open=${v.open}`);
  return q.length ? `${TONE_PATH}?${q.join("&")}` : TONE_PATH;
}

/**
 * Where an action of this page lands: the section it belongs to (decided by the ACTION, never read from the form, so
 * nothing can be forged), with what it did as `ok` / `err`, which the page shows as before.
 */
export function toneDone(section: ToneSection, kind: "ok" | "err", msg: string, open?: string | null): string {
  const at = toneHref({ show: section, open });
  return `${at}${at.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`;
}
