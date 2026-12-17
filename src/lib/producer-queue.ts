/**
 * What is coming up in Publisher, for Producer Studio's Exports page (Producer's roadmap step 24, 2026-12-16: "the
 * made-up scheduling calendar is replaced with what is really queued in Publisher"). `GET /api/v1/social-posts/queue`
 * with a read token: the posts scheduled in the next `days` (every post, not only Producer's: it is the queue), and the
 * posts that wait for a person's approval. Only what a calendar needs: no account ids, no media, the words cut short.
 * Pure: the route (`app/api/v1/social-posts/queue/route.ts`) asks these.
 */

export const QUEUE_DAYS = { default: 14, max: 60 };
export const QUEUE_MAX = 60;
export const WAITING_MAX = 20;

export type QueueRow = {
  id: string;
  text: string;
  status: string;
  approval: string | null;
  scheduledAt: Date | null;
  source: string | null;
  externalId: string | null;
  targets: Array<{ provider: string; status: string }>;
};

export type QueueItem = {
  id: string;
  /** When it goes (ISO), or null for one that waits for approval with no time yet. */
  at: string | null;
  words: string;
  networks: string[];
  /** scheduled, or waiting (for approval), or changes (asked for). */
  state: "scheduled" | "waiting" | "changes";
  /** From Producer: its export (`producer:<exportId>`, `producer:<exportId>:pictures:<setId>`), else null. */
  fromProducer: string | null;
  url: string;
};

/** `days` read from the query: a whole number of days, 1..max, else the default. */
export function queueDays(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, QUEUE_DAYS.max) : QUEUE_DAYS.default;
}

/** The words cut at a word, at most `max` characters, on one line. */
export function shortWords(text: string, max = 140): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,.;:–—-]+$/, "")}…`;
}

export function queueItemOf(p: QueueRow, url: string): QueueItem {
  const state = p.approval === "pending" ? "waiting" : p.approval === "changes" ? "changes" : "scheduled";
  return {
    id: p.id,
    at: p.scheduledAt ? p.scheduledAt.toISOString() : null,
    words: shortWords(p.text),
    networks: [...new Set(p.targets.map((t) => t.provider.toLowerCase()))].sort(),
    state,
    fromProducer: p.source === "producer" && p.externalId?.startsWith("producer:") ? p.externalId : null,
    url,
  };
}
