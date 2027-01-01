"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

/**
 * State for an answer that takes a while: it stays when the part of the page that asked is folded up or drawn anew (a save does both), until the page
 * is loaded again. ⚠ `key` names the workspace, so that another one never sees it. Without a key it is ordinary state.
 */
const held = new Map<string, unknown>();
const watchers = new Set<() => void>();
const watch = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };

export type SetHeld<T> = (next: T | ((was: T) => T)) => void;

/** `empty` must be a constant of the module that calls this. */
export function useHeld<T extends object>(key: string | undefined, empty: T): [T, SetHeld<T>] {
  const [own, setOwn] = useState<T>(empty);
  const kept = useSyncExternalStore(watch, () => (key ? (held.get(key) as T | undefined) ?? empty : empty), () => empty);
  const set = useCallback<SetHeld<T>>((next) => {
    if (!key) return setOwn(next);
    held.set(key, typeof next === "function" ? next((held.get(key) as T | undefined) ?? empty) : next);
    for (const w of watchers) w();
  }, [key, empty]);
  return [key ? kept : own, set];
}
