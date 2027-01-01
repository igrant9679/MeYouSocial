import { db } from "@/lib/db";

/**
 * What the autopilot sweep picks, in one place (E-ENG-05): the cycle in
 * blog-autopilot.ts acts on these, and the Automation page's "Next sweep will…"
 * card reads the same answers without acting. A preview with its own copy of
 * the queries would drift from what the engine does — the whole reason it
 * exists is to say exactly that.
 *
 * Every function here only reads. Imports that reach back into the autopilot
 * are dynamic, as in the cycle.
 */

/** Drafting's per-sweep cap, before the weekly dial. */
export const DRAFTS_PER_SWEEP = 2;
/** Publishing's per-sweep cap. */
export const PUBLISHES_PER_SWEEP = 2;
/** Full autonomy queues at most this many drafts a sweep. */
export const QUEUES_PER_SWEEP = 10;
/** Intel's competitor channels are re-read when older than this (E-IDE-09)… */
export const INTEL_REFRESH_DAYS = 7;
/** …a few per sweep — about three YouTube units each, from a pool other workspaces may share. */
export const INTEL_REFRESH_PER_SWEEP = 3;

/** The competitor channels the next sweep re-reads: the longest-unread first, none read in the last week. */
export async function intelToRefresh(workspaceId: string, now = new Date()) {
  const cutoff = new Date(now.getTime() - INTEL_REFRESH_DAYS * 86_400_000);
  const { db } = await import("@/lib/db");
  return db.intelChannel.findMany({
    where: { workspaceId, OR: [{ lastIndexedAt: { lt: cutoff } }, { lastIndexedAt: null }] },
    orderBy: { lastIndexedAt: { sort: "asc", nulls: "first" } },
    take: INTEL_REFRESH_PER_SWEEP,
    select: { id: true, youtubeId: true, name: true, handle: true, lastIndexedAt: true },
  });
}

/**
 * The approved ideas the drafting step takes next: highest priority, then the
 * longest-waiting (DRAFT_ORDER), skipping what can't be written as it stands
 * (`ideaStops`: a change on the live site, a refresh of a protected article or
 * of one in review) — those wait for a person, or for their article.
 * `autopilot:weekly_articles` caps a rolling 7 days.
 */
export async function ideasToDraft(workspaceId: string, opts: { write?: boolean } = {}) {
  const { getSetting } = await import("@/lib/settings");
  const weeklyRaw = parseInt(await getSetting("autopilot:weekly_articles", workspaceId).catch(() => ""), 10);
  const weekly = Number.isFinite(weeklyRaw) && weeklyRaw > 0 ? weeklyRaw : null;
  let allowance = DRAFTS_PER_SWEEP;
  let draftedThisWeek = 0;
  if (weekly) {
    draftedThisWeek = await db.auditLog.count({
      where: { workspaceId, action: "blog.draft_generated", createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
    });
    allowance = Math.min(DRAFTS_PER_SWEEP, Math.max(0, weekly - draftedThisWeek));
  }
  const { ideaStops, linkRefreshTargets, DRAFT_ORDER } = await import("@/lib/idea-drafting");
  const pool = allowance > 0
    ? await linkRefreshTargets(workspaceId, await db.blogIdea.findMany({ where: { workspaceId, status: "approved" }, orderBy: DRAFT_ORDER, take: 200 }), opts)
    : [];
  const stops = await ideaStops(workspaceId, pool);
  const draftable = pool.filter((i) => !stops.has(i.id));
  // One whose draft failed rests first (lib/idea-tries.ts), so it can't keep the ones behind it waiting.
  const ready = await (await import("@/lib/idea-tries-run")).notResting(workspaceId, draftable, (i) => ({ id: i.id, title: i.title, why: i.angle }));
  return { weekly, draftedThisWeek, allowance, ideas: ready.slice(0, allowance), resting: draftable.length - ready.length, waitingForPerson: [...stops.values()].filter((s) => !s.waits).length };
}

/**
 * The articles the publishing step looks at, oldest first: at final approval,
 * not live yet (or a refresh of a live one), and — in auto mode on the publish
 * day, inside the publishing hours — unscheduled or due; otherwise only a due
 * time a person set. Nothing at all without a connected site, and never an
 * article whose client link is open. The checks run after this, per article.
 */
export async function publishCandidates(workspaceId: string, mode: string, now = new Date()) {
  let autoToday = mode === "auto";
  let publishDay: number | null = null;
  let hours: import("@/lib/publish-hours").Hours | null = null;
  let window: import("@/lib/publish-hours").Window | null = null;
  if (autoToday) {
    // `autopilot:publish_day` (Date#getDay 0–6) and `autopilot:publish_hours` (roadmap step 3a) — read in the
    // posting timezone, never the server's. Outside them only an article with a time a person set goes out.
    const { getSetting } = await import("@/lib/settings");
    const [{ getPostingTimeZone, zonedParts, zonedTimeToUtc }, { PUBLISH_HOURS_KEY, publishHours, publishWindow }] = await Promise.all([
      import("@/lib/social/slots"), import("@/lib/publish-hours"),
    ]);
    const [dayRaw, hoursRaw, tz] = await Promise.all([
      getSetting("autopilot:publish_day", workspaceId).catch(() => ""),
      getSetting(PUBLISH_HOURS_KEY, workspaceId).catch(() => ""),
      getPostingTimeZone(workspaceId),
    ]);
    const day = parseInt(dayRaw, 10);
    if (Number.isInteger(day) && day >= 0 && day <= 6) publishDay = day;
    hours = publishHours(hoursRaw, publishDay !== null);
    window = publishWindow(now, tz, publishDay, hours, zonedParts, zonedTimeToUtc);
    autoToday = window.open;
  }
  // Not on WordPress yet — or a refresh, whose publish updates its own post in place.
  const notLive = { OR: [{ wpPostId: null, refreshStartedAt: null }, { wpPostId: { not: null }, refreshStartedAt: { not: null } }] };
  const hasSite = (await db.wordPressConnection.count({ where: { workspaceId } })) > 0;
  // An article a client is asked about waits for the answer (roadmap step 2a): never the engine's while the link is open.
  const { waitingForClient } = await import("@/lib/client-article");
  const waiting = hasSite ? await waitingForClient(workspaceId, now) : [];
  const notWaiting = waiting.length ? { id: { notIn: waiting } } : {};
  const candidates = !hasSite || (mode !== "auto" && mode !== "assisted") ? [] : await db.blogPost.findMany({
    where: autoToday
      ? { workspaceId, status: "final_approval", ...notWaiting, AND: [notLive, { OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] }] }
      : { workspaceId, status: "final_approval", ...notLive, ...notWaiting, scheduledAt: { lte: now } },
    orderBy: { updatedAt: "asc" },
    take: 20,
  });
  return { autoToday, publishDay, hours, window, hasSite, candidates, waitingForClient: waiting.length };
}

/**
 * Unscheduled drafts full autonomy gives a slot, oldest first. Approval-held
 * posts are never among them. ⚠ OR [null, "approved"], NEVER `notIn` — SQL NOT
 * IN drops NULL rows, and ordinary posts have approval NULL. Reads past the ten
 * it may queue: drafts a network would reject are skipped, and ten of them at
 * the front must not stall the rest.
 */
export async function queueableDrafts(workspaceId: string) {
  return db.socialPost.findMany({
    // ⚠ heldAt: null — a draft a person parked is never given a slot (SOC-04).
    where: { workspaceId, status: "draft", scheduledAt: null, heldAt: null, OR: [{ approval: null }, { approval: "approved" }] },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true, category: true, text: true, targets: { select: { accountId: true } } },
  });
}

export type SweepPreview = Awaited<ReturnType<typeof previewNextSweep>>;

/** What the next sweep does about social posts: the one it writes, or why it writes none. The same line as on the Ideas board. */
async function socialNext(workspaceId: string, now: Date) {
  const [{ draftingBlockers }, { ideaLines }, { SOCIAL_LINE }] = await Promise.all([import("@/lib/idea-blockers"), import("@/lib/idea-turns-run"), import("@/lib/social/idea-order")]);
  const blockers = await draftingBlockers(workspaceId);
  const [{ social: line }, approved, source] = await Promise.all([
    ideaLines(workspaceId, blockers, now), db.socialIdea.count({ where: { workspaceId, ...SOCIAL_LINE } }),
    import("@/lib/settings").then((s) => s.getSetting("social:source", workspaceId)).catch(() => ""),
  ]);
  const first = [...line.turns].find(([, t]) => t.place === 1);
  const idea = first ? await db.socialIdea.findFirst({ where: { id: first[0], workspaceId }, select: { id: true, hook: true } }) : null;
  return {
    /** Posts come from the Topics in turn here, so no idea is next. */
    rotation: source.trim() === "rotation",
    why: blockers.social?.text ?? null,
    /** Only this week's number, or today's AI runs: the engine goes on by itself. */
    pace: Boolean(blockers.social?.pace),
    next: idea ? { id: idea.id, hook: idea.hook, at: first![1].at } : null,
    resting: approved - line.turns.size,
  };
}

/** The next sweep: the last check-in plus the interval — "due" once that has passed (the worker runs late, never early). */
export function nextSweepFrom(lastCheckIn: Date, intervalMin: number, now: number): { at: Date; due: boolean } {
  const at = new Date(lastCheckIn.getTime() + intervalMin * 60_000);
  return { at, due: at.getTime() <= now };
}

/**
 * "Next sweep will…" (E-ENG-05): which ideas draft, which articles publish (and
 * which are held, by what), which drafts get which slot — read, never done. The
 * slots are picked the way the sweep picks them but not reserved, so a person
 * queueing in between can take one.
 */
export async function previewNextSweep(workspaceId: string, now = new Date()) {
  const [{ getModes, isGloballyPaused }, { isFullyAutonomous }, { generationsToday, DAILY_AI_BUDGET }] = await Promise.all([
    import("@/lib/governance"), import("@/lib/autonomy"), import("@/lib/blog-autopilot"),
  ]);
  const { ownKeyMissing } = await import("@/lib/own-key");
  const [paused, modes, used, autonomous, needsKey] = await Promise.all([
    isGloballyPaused(workspaceId), getModes(workspaceId), generationsToday(workspaceId), isFullyAutonomous(workspaceId), ownKeyMissing(workspaceId),
  ]);
  const overBudget = used >= DAILY_AI_BUDGET;
  const draftingOn = modes.blog_drafting === "assisted" || modes.blog_drafting === "auto";

  const drafting = draftingOn && !overBudget && !needsKey ? await ideasToDraft(workspaceId, { write: false }) : null;

  const pub = await publishCandidates(workspaceId, modes.publishing, now);
  const { blockingChecks } = await import("@/lib/blog-gates");
  const ready: Array<{ id: string; title: string; scheduledAt: Date | null }> = [];
  const held: Array<{ id: string; title: string; failing: string[] }> = [];
  for (const p of pub.candidates) {
    if (ready.length >= PUBLISHES_PER_SWEEP) break;
    const failing = await blockingChecks(workspaceId, p.id);
    if (!failing) continue;
    if (failing.length === 0) ready.push({ id: p.id, title: p.title, scheduledAt: p.scheduledAt });
    else held.push({ id: p.id, title: p.title, failing });
  }

  const queue: { picks: Array<{ id: string; text: string; at: Date }>; refused: number; full: boolean; considered: number } = { picks: [], refused: 0, full: false, considered: 0 };
  if (autonomous) {
    const drafts = await queueableDrafts(workspaceId);
    queue.considered = drafts.length;
    if (drafts.length) {
      const [{ getQueue, pickFreeSlot }, { scheduleRefusal }, { clearSlot, nearFor }, { postsNextDoor }] = await Promise.all([import("@/lib/social/slots"), import("@/lib/social/validate"), import("@/lib/social/next-door"), import("@/lib/social/next-door-data")]);
      const beside = await postsNextDoor(workspaceId);
      let remaining = (await getQueue(workspaceId, { limit: 2000 })).free;
      for (const d of drafts) {
        if (await scheduleRefusal(d.id)) { queue.refused++; continue; }
        const slot = clearSlot(remaining, (f) => pickFreeSlot(f, d.category), nearFor(beside, d.targets.map((t) => t.accountId)));
        if (!slot) { queue.full = true; break; }
        queue.picks.push({ id: d.id, text: d.text, at: slot.at });
        remaining = remaining.filter((f) => f.at.getTime() !== slot.at.getTime());
        if (queue.picks.length >= QUEUES_PER_SWEEP) break;
      }
    }
  }

  // E-IDE-09: competitor channels due a re-read — only when a real YouTube key is there.
  const { youtubeConfigured } = await import("@/lib/youtube");
  const youtube = await youtubeConfigured(workspaceId);
  const intel = { youtube, picks: youtube ? await intelToRefresh(workspaceId, now) : [] };

  const social = await socialNext(workspaceId, now);

  return {
    paused,
    overBudget,
    social,
    needsKey,
    intel,
    modes: { drafting: modes.blog_drafting, publishing: modes.publishing },
    autonomous,
    drafting,
    publishing: { ...pub, candidates: undefined, ready, held },
    queue,
  };
}
