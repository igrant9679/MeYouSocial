// The public topic form's address rules (E-SET-08). Pure: the channel page (2026-12-07) checks a slug as it is
// typed, and the server checks it again with the same function before saving.

/**
 * Why a slug can't be used, or null. Lowercase letters, digits and dashes,
 * 3–40 long; never shaped like a record id, or it could shadow another
 * channel's /submit/<id> address.
 */
export function slugProblem(slug: string): string | null {
  if (!/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(slug)) return "Use 3–40 lowercase letters, digits and dashes (not starting or ending with a dash).";
  if (/^c[a-z0-9]{20,}$/.test(slug)) return "That looks like a record id — pick a name.";
  return null;
}

/** The form's public path: the slug when it has one. */
export const submitPath = (c: { id: string; submitSlug: string | null }) => `/submit/${c.submitSlug ?? c.id}`;
