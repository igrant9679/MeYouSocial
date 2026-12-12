import type { ToolAnswer } from "@/lib/mcp/protocol";

/**
 * Work that takes longer than an AI app waits (2026-12-12). Drafting an article takes a minute or more, and many apps
 * give up on a call after 60 seconds and make it again, which would draft it twice. So a call is answered in time
 * either way: with what came of it, or with "still working". The same call made again joins the work already going and
 * gets its answer; it never starts a second one.
 *
 * Kept in this process, like the rest of a running request: a deploy in the middle ends the work, as it does for Elsie.
 */

/** Well under the 60 seconds most apps wait. */
export const PATIENCE_MS = 40_000;
/** An answer nobody came back for is dropped after this. */
const KEEP_MS = 15 * 60_000;

export type Work = { promise: Promise<ToolAnswer>; startedAt: number; endedAt: number | null };

const shared = globalThis as unknown as { __mcpWork?: Map<string, Work> };
export const running: Map<string, Work> = (shared.__mcpWork ??= new Map());

/** One key per token, tool and arguments, in whatever order the arguments came. */
export function workKey(tokenId: string, name: string, args: Record<string, unknown>): string {
  return JSON.stringify([tokenId, name, Object.entries(args).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))]);
}

export async function inTime(
  key: string,
  start: () => Promise<ToolAnswer>,
  o: { ms?: number; store?: Map<string, Work>; now?: () => number } = {},
): Promise<ToolAnswer | null> {
  const store = o.store ?? running;
  const now = o.now ?? Date.now;
  for (const [k, w] of store) if (w.endedAt !== null && now() - w.endedAt > KEEP_MS) store.delete(k);
  let work = store.get(key);
  if (!work) {
    const fresh: Work = { startedAt: now(), endedAt: null, promise: start().catch((e): ToolAnswer => ({ text: `error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), isError: true })) };
    void fresh.promise.then(() => { fresh.endedAt = now(); });
    store.set(key, fresh);
    work = fresh;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), o.ms ?? PATIENCE_MS); });
  const got = await Promise.race([work.promise, late]);
  clearTimeout(timer);
  // Told once: the next call like it is a new one.
  if (got && store.get(key) === work) store.delete(key);
  return got;
}
