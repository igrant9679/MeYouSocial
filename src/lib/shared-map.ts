/**
 * A map the whole server shares, by name. ⚠ A page, the action a person presses, an address under /api and the background worker are separate
 * bundles, each with its own copy of a module's variables: a cache kept in one is not emptied by a save in another. Somebody saved a setting,
 * pressed the button that reads it, and was answered with the old one for half a minute. A cache a save must empty lives here.
 */
export function sharedMap<V>(name: string): Map<string, V> {
  const g = globalThis as unknown as { __sharedMaps?: Map<string, Map<string, unknown>> };
  const all = (g.__sharedMaps ??= new Map());
  if (!all.has(name)) all.set(name, new Map());
  return all.get(name) as Map<string, V>;
}
