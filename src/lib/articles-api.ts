/**
 * Articles over the API (roadmap step 5, 2026-12-26): what /api/v1/articles gives, takes and says. Pure; the routes
 * read and write. A program can list articles, read one and start a draft — it never approves or publishes one.
 * ⚠ Other people's programs read these shapes: add fields, never rename one.
 */

export const ARTICLE_STATUSES = ["drafting", "draft_review", "final_approval", "publishing", "published"] as const;
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number];

export const LIST_DEFAULT = 50;
export const LIST_MAX = 100;

export type ArticleRow = {
  id: string; title: string; status: string; focusKeyword: string | null; slug: string | null;
  publishedUrl: string | null; publishedAt: Date | null; scheduledAt: Date | null; createdAt: Date; updatedAt: Date;
  retiredAt: Date | null; topic: { name: string } | null;
};

export type ArticleItem = {
  id: string; title: string; status: string; keyword: string | null; slug: string | null; topic: string | null;
  /** Its public address, once it is live. */
  url: string | null;
  publishedAt: string | null; scheduledAt: string | null; createdAt: string; updatedAt: string;
  /** Taken down or merged: its address points elsewhere now. */
  retired: boolean;
  /** Where a person opens it in Publisher. */
  link: string;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function articleItem(a: ArticleRow, base: string): ArticleItem {
  return {
    id: a.id, title: a.title, status: a.status, keyword: a.focusKeyword, slug: a.slug, topic: a.topic?.name ?? null,
    url: a.publishedUrl, publishedAt: iso(a.publishedAt), scheduledAt: iso(a.scheduledAt),
    createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString(),
    retired: a.retiredAt != null, link: `${base}/blog/${encodeURIComponent(a.id)}`,
  };
}

export type ListQuery = { status: ArticleStatus | null; q: string | null; limit: number; after: string | null };

/** The address's filters, or what is wrong with them: a misspelt status must not read as "every article". */
export function readListQuery(p: URLSearchParams): { ok: true; query: ListQuery } | { ok: false; error: string } {
  const status = p.get("status")?.trim() || null;
  if (status && !(ARTICLE_STATUSES as readonly string[]).includes(status)) return { ok: false, error: `status is one of ${ARTICLE_STATUSES.join(", ")}.` };
  const rawLimit = p.get("limit")?.trim();
  const limit = rawLimit ? Number(rawLimit) : LIST_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1) return { ok: false, error: `limit is a whole number from 1 to ${LIST_MAX}.` };
  return { ok: true, query: { status: status as ArticleStatus | null, q: p.get("q")?.trim().slice(0, 200) || null, limit: Math.min(limit, LIST_MAX), after: p.get("after")?.trim().slice(0, 60) || null } };
}

export type StartInput = { ideaId: string | null; title: string | null; keyword: string | null; audience: string | null; angle: string | null };

/** What a program sent to start a draft, or why it can't be one. */
export function readStart(body: unknown): { ok: true; input: StartInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send JSON: {\"title\": \"…\"} or {\"ideaId\": \"…\"}." };
  const b = body as Record<string, unknown>;
  const text = (k: string, max: number): string | null | undefined => {
    if (b[k] == null) return null;
    return typeof b[k] === "string" ? (b[k] as string).replace(/\s+/g, " ").trim().slice(0, max) || null : undefined;
  };
  const input = { ideaId: text("ideaId", 60), title: text("title", 200), keyword: text("keyword", 100), audience: text("audience", 200), angle: text("angle", 500) };
  const wrong = Object.entries(input).find(([, v]) => v === undefined)?.[0];
  if (wrong) return { ok: false, error: `${wrong} must be text.` };
  if (!input.ideaId && !input.title) return { ok: false, error: "Send a title for a new article, or the ideaId of an article idea on the board." };
  return { ok: true, input: input as StartInput };
}

export type DraftState = "writing" | "ready" | "failed" | "waiting" | "rejected";

/**
 * Where a draft someone asked for stands. `ready` means the text is there and it waits for a person; its pictures and
 * search fields may still be finishing. Only a stored article is ever `ready`.
 */
export function draftState(i: {
  ideaStatus: string; hasText: boolean;
  job: { state: string; error: string | null; lastLog: string | null } | null;
}): { state: DraftState; why: string | null } {
  if (i.hasText) return { state: "ready", why: null };
  if (i.job && (i.job.state === "queued" || i.job.state === "running")) return { state: "writing", why: i.job.error };
  if (i.ideaStatus === "rejected") return { state: "rejected", why: null };
  // Claimed: the engine or a person is writing it now.
  if (i.ideaStatus === "drafted") return { state: "writing", why: null };
  if (i.job) return { state: "failed", why: i.job.error ?? i.job.lastLog };
  return { state: "waiting", why: null };
}
