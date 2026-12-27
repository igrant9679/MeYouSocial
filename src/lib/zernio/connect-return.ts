/**
 * What Zernio's answer to a sign-in says, read from the address it sends the person back to. Version 1 comes back to the
 * address as it was given; version 2 adds `connected` and the account to it, or `error` and `error_message` (2026-12-26)
 * — onto an address that already says `connected=1`, so an error has to be looked for first. Pure (`eval:zernio-v2`).
 */
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

/** Why the sign-in came to nothing, or null. The words are Zernio's: shown as text, cut to a line. */
export function connectError(p: Params): string | null {
  const code = one(p.error).trim();
  const said = one(p.error_message).replace(/\s+/g, " ").trim().slice(0, 240);
  if (!code && !said) return null;
  if (/^(access_denied|user_cancelled|cancelled|user_denied)$/i.test(code)) return "The sign-in was cancelled, so nothing was connected.";
  return `The account wasn't connected. Zernio says: ${said || code.replace(/_/g, " ").slice(0, 120)}`;
}
