import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { DELETABLE_POST_STATUSES, NATURAL_SORT, PAGE_SIZE, SOURCES, TYPES, sourceOf, type ListFilter, type ListTab } from "@/lib/social/post-list-view";

/**
 * Queue · Sent · Drafts — Socialmonials' three list tabs (2026-10-17). One
 * query builder for all three so a filter means the same thing on each.
 *
 *   queue  — scheduled to go out (status scheduled | publishing), soonest first
 *   sent   — out, or tried and failed (posted | partial | failed), newest first
 *   drafts — not going anywhere until someone acts (status draft), including
 *            posts held for approval, newest first
 *
 * Filters: free-text search, category, type, social profile (a connected
 * account), source. "Type" is per tab — on the queue it separates a post
 * scheduled at a chosen time from one that took a posting slot (the slot
 * grid is wall clock, so "queued" = scheduledAt lands on a slot instant).
 */

// The constants moved to the pure lib/social/post-list-view.ts on 2026-12-08; re-exported so every import still works.
export { DELETABLE_POST_STATUSES, NATURAL_SORT, PAGE_SIZE, SOURCES, TYPES, sourceOf };
export type { ListFilter, ListTab };
export type { SourceValue } from "@/lib/social/post-list-view";

export const listInclude = {
  targets: { select: { id: true, provider: true, accountId: true, accountName: true, status: true, error: true, platformPostUrl: true, postedAt: true, subFormat: true, options: true } },
  campaign: { select: { id: true, name: true, color: true } },
  topic: { select: { name: true } },
} satisfies Prisma.SocialPostInclude;

export type ListRow = Prisma.SocialPostGetPayload<{ include: typeof listInclude }>;

/** Each tab's statuses. */
const TAB_STATUS: Record<ListTab, Prisma.SocialPostWhereInput["status"]> = {
  queue: { in: ["scheduled", "publishing"] },
  sent: { in: ["posted", "partial", "failed"] },
  drafts: "draft",
};

/** A Drafts type as a filter — `draft` is everything not waiting on approval (explicit nulls: NOT IN drops NULL rows). */
function draftType(type: string): Prisma.SocialPostWhereInput | null {
  if (type === "pending") return { approval: "pending" };
  if (type === "changes") return { approval: "changes" };
  if (type === "draft") return { OR: [{ approval: null }, { approval: { notIn: ["pending", "changes"] } }] };
  return null;
}

export async function loadPostList(workspaceId: string, tab: ListTab, f: ListFilter) {
  // `base` is the tab and every filter except the type: what the type buttons' counts are counted in.
  const and: Prisma.SocialPostWhereInput[] = [];
  const q = (f.q ?? "").trim();
  if (q) and.push({ text: { contains: q, mode: "insensitive" } });
  if (f.category === "__none__") and.push({ category: null });
  else if (f.category) and.push({ category: f.category });
  if (f.profile) and.push({ targets: { some: { accountId: f.profile } } });
  // Source: a stamped value, OR an unstamped row whose derivation matches.
  // ⚠ Spelled out with explicit nulls — Prisma's NOT drops NULL rows.
  if (f.source) {
    const legacy: Prisma.SocialPostWhereInput =
      f.source === "evergreen" ? { source: null, recycledFromId: { not: null } }
      : f.source === "engine" ? { source: null, recycledFromId: null, createdById: null }
      : f.source === "manual" ? { source: null, recycledFromId: null, createdById: { not: null } }
      : { id: "__never__" };
    and.push({ OR: [{ source: f.source }, legacy] });
  }
  const base: Prisma.SocialPostWhereInput = { workspaceId, status: TAB_STATUS[tab], ...(and.length ? { AND: and } : {}) };
  const withAnd = (extra: Prisma.SocialPostWhereInput): Prisma.SocialPostWhereInput => ({ ...base, AND: [...and, extra] });

  // Sent's top performers: the best-engaged tenth of the last 90 days (E-SOC-14), for the filter, its count and the rows' stars.
  const top = tab === "sent" ? await (await import("@/lib/social/post-results")).topPerformers(workspaceId) : { ids: new Set<string>() };

  let where = base;
  if (tab === "sent" && f.type === "top") where = withAnd({ id: { in: [...top.ids] } });
  else if (tab === "sent" && f.type && TYPES.sent.some((t) => t.value === f.type)) where = withAnd({ status: f.type });
  else if (tab === "drafts" && f.type && draftType(f.type)) where = withAnd(draftType(f.type)!);

  const dir = f.sort ?? NATURAL_SORT[tab];
  const orderBy: Prisma.SocialPostOrderByWithRelationInput[] =
    tab === "queue" ? [{ scheduledAt: dir }] : tab === "sent" ? [{ publishedAt: dir }, { updatedAt: dir }] : [{ updatedAt: dir }];

  const page = Math.max(1, f.page ?? 1);
  // Queue "type" needs the slot grid, so it is filtered after the read; the
  // queue is small (a few weeks of slots), so read it whole in that case.
  const queueTyped = tab === "queue" && (f.type === "queued" || f.type === "scheduled");
  const [rowsRaw, total, all] = await Promise.all([
    db.socialPost.findMany({
      where,
      orderBy,
      include: listInclude,
      skip: queueTyped ? 0 : (page - 1) * PAGE_SIZE,
      take: queueTyped ? 500 : PAGE_SIZE,
    }),
    db.socialPost.count({ where }),
    db.socialPost.count({ where: base }),
  ]);

  let rows = rowsRaw;
  let slotMinutes = new Set<number>();
  const byType: Record<string, number> = {};
  const onSlotAt = (at: Date | null) => (at ? slotMinutes.has(Math.floor(at.getTime() / 60_000)) : false);
  if (tab === "queue") {
    const { getQueue } = await import("@/lib/social/slots");
    // Every slot instant ahead, taken or free — a queued post sits on one.
    const view = await getQueue(workspaceId, { limit: 400 });
    slotMinutes = new Set(view.upcoming.map((s) => Math.floor(s.at.getTime() / 60_000)));
    if (queueTyped) rows = rowsRaw.filter((r) => (f.type === "queued" ? onSlotAt(r.scheduledAt) : !onSlotAt(r.scheduledAt)));
    // The type buttons' counts: the queue is small, so its times are read whole (as for a typed view).
    const times = await db.socialPost.findMany({ where: base, select: { scheduledAt: true }, take: 2000 });
    byType.queued = times.filter((t) => onSlotAt(t.scheduledAt)).length;
    byType.scheduled = times.length - byType.queued;
  } else if (tab === "sent") {
    const [posted, partial, failed, topCount] = await Promise.all([
      db.socialPost.count({ where: withAnd({ status: "posted" }) }),
      db.socialPost.count({ where: withAnd({ status: "partial" }) }),
      db.socialPost.count({ where: withAnd({ status: "failed" }) }),
      top.ids.size ? db.socialPost.count({ where: withAnd({ id: { in: [...top.ids] } }) }) : Promise.resolve(0),
    ]);
    Object.assign(byType, { posted, partial, failed, top: topCount });
  } else {
    const [draft, pending, changes] = await Promise.all(["draft", "pending", "changes"].map((t) => db.socialPost.count({ where: withAnd(draftType(t)!) })));
    Object.assign(byType, { draft, pending, changes });
  }
  const filteredTotal = queueTyped ? rows.length : total;
  if (queueTyped) rows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const creatorIds = [...new Set(rows.map((r) => r.createdById).filter((v): v is string => Boolean(v)))];
  const creators = creatorIds.length
    ? await db.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true, email: true } })
    : [];
  const creatorName = new Map(creators.map((u) => [u.id, u.name ?? u.email]));

  return {
    rows: rows.map((r) => ({
      row: r,
      source: sourceOf(r),
      addedBy: r.createdById ? creatorName.get(r.createdById) ?? "a former member" : null,
      onSlot: onSlotAt(r.scheduledAt),
    })),
    total: filteredTotal,
    page,
    pages: Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE)),
    /** The type buttons' counts, under every other filter. */
    counts: { all, byType },
    top,
  };
}

/** Per-tab counts for the strip and the tab headers. */
export async function listCounts(workspaceId: string) {
  const [queue, sent, drafts] = await Promise.all([
    db.socialPost.count({ where: { workspaceId, status: { in: ["scheduled", "publishing"] } } }),
    db.socialPost.count({ where: { workspaceId, status: { in: ["posted", "partial", "failed"] } } }),
    db.socialPost.count({ where: { workspaceId, status: "draft" } }),
  ]);
  return { queue, sent, drafts };
}

/** The most ids `listIds` returns — a list longer than this keeps ticks only on its first 2,000. */
export const TICKABLE_IDS_MAX = 2000;

/**
 * Every post in a tickable list, ignoring filters and pages — what the
 * remembered ticks (lib/social/ticked-posts.ts) are checked against, so a tick
 * on a post that has left the list is dropped rather than sent with a bulk action.
 */
export async function listIds(workspaceId: string, tab: Exclude<ListTab, "sent">): Promise<string[]> {
  const rows = await db.socialPost.findMany({
    where: { workspaceId, status: tab === "queue" ? { in: ["scheduled", "publishing"] } : "draft" },
    orderBy: { createdAt: "desc" },
    take: TICKABLE_IDS_MAX,
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
