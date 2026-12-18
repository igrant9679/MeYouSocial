/**
 * A section was pressed and its page is on the way (2026-12-18, the owner's "It also turns white for a moment before
 * loading the section you clicked"). The blank loading placeholders are gone, so the page you're on stays until the
 * next one is ready; the stage strip and the rail say at once where you're going (they light what was pressed), and
 * NavPendingVeil fades the page a little meanwhile. One small store, so both share it.
 *
 * `from` is the path the press was made on: the press is pending only while that is still the path, so it can never
 * outlive the navigation (the veil also clears it once the path changes, and after 15 s whatever happens).
 */
export type NavPress = { href: string; from: string };

let pressed: NavPress | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** A plain press on a section's link: pending until the path changes. A press on the page you're on is nothing. */
export function startNav(href: string, from: string): void {
  if (href.split("?")[0] === from) return;
  pressed = { href, from };
  emit();
}

export function clearNav(): void {
  if (!pressed) return;
  pressed = null;
  emit();
}

export function subscribeNav(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

export const navSnapshot = (): NavPress | null => pressed;
/** The server knows of no press. */
export const noNavSnapshot = (): NavPress | null => null;

/** The press still waiting on this path, or null. */
export function pendingOn(p: NavPress | null, pathname: string): NavPress | null {
  return p && p.from === pathname && p.href.split("?")[0] !== pathname ? p : null;
}
