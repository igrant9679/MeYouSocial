import { db } from "@/lib/db";
import { PICKABLE } from "@/lib/social/account-shares";
import { getSetting } from "@/lib/settings";
import { isGloballyPaused, writeAudit } from "@/lib/governance";
import { notify } from "@/lib/notify";
import { nearFor } from "@/lib/social/next-door";
import { postsNextDoor } from "@/lib/social/next-door-data";
import { claimFree, formatInZone, getQueue, type FreeSlot } from "@/lib/social/slots";
import { evergreenState, parseVariants, recycleText } from "@/lib/social/evergreen-rules";

/**
 * Evergreen recycling — refill free queue slots with content that has already
 * proven it can go out.
 *
 * Model: an evergreen SOURCE is a normal post the author flagged. Once it has
 * actually been posted, and its cooldown (`recycleEveryDays`) has elapsed, the
 * sweep CLONES it into a free posting slot. Clones are ordinary scheduled
 * posts — visible in the queue, editable, cancellable — carrying
 * `recycledFromId` so the UI can say where they came from.
 *
 * Why clones rather than re-sending the same row: a SocialPost's targets are
 * its history ("this went out at X to Y"). Re-opening them would overwrite
 * postedAt/platformPostUrl and make the record lie. A clone gives every send
 * its own honest per-leg accounting, and the idempotency request-id derives
 * from the post id, so a clone can never be deduped against its source.
 *
 * Guard rails, each deliberate:
 *   - OPT-IN per workspace (`social:evergreen_fill` = "true", default off) —
 *     automatic posting is the kind of behavior nobody should discover by
 *     surprise. Mock-flag rule applied in reverse: default to NOT acting.
 *   - Only fills slots within the next `FILL_HORIZON_DAYS` — a month of free
 *     slots should not be flooded the moment one post becomes eligible.
 *   - A source with an unsent clone is skipped — one recycle in flight at a
 *     time, so a full queue can't stack duplicates.
 *   - Targets are re-filtered against currently-connected accounts, so a
 *     recycled post doesn't keep hammering a network whose token died.
 *   - Slot categories are honored via the same `pickFreeSlot` rule the queue
 *     uses everywhere else.
 *
 * Runs inside the social sweep's distributed lock — never call it elsewhere.
 */

const FILL_HORIZON_DAYS = 7;
const MAX_CLONES_PER_WORKSPACE_PER_SWEEP = 5;
const DAY_MS = 86_400_000;

export async function recycleEvergreenPosts(): Promise<number> {
  // Only workspaces that actually have evergreen sources are worth the
  // settings read; most installs never touch the feature.
  const wsRows = await db.socialPost.groupBy({
    by: ["workspaceId"],
    where: { evergreen: true, status: { in: ["posted", "partial"] } },
  });
  let cloned = 0;

  for (const { workspaceId } of wsRows) {
    const enabled = (await getSetting("social:evergreen_fill", workspaceId).catch(() => "")) === "true";
    if (!enabled) continue;
    // A paused social queue (E-SOC-06) takes no new posts either.
    const { socialQueuePause } = await import("@/lib/social/queue-pause");
    if (await socialQueuePause(workspaceId)) continue;
    // The pause stops the recycler too: it writes posts that then send.
    if (await isGloballyPaused(workspaceId)) continue;

    const now = Date.now();
    const queue = await getQueue(workspaceId, { limit: 2000 });
    let free: FreeSlot[] = queue.free.filter((s) => s.at.getTime() <= now + FILL_HORIZON_DAYS * DAY_MS);
    if (free.length === 0) continue;

    const connected = new Set(
      (await db.zernioAccount.findMany({
        where: { workspaceId, status: "connected", ...PICKABLE },
        select: { accountId: true },
      })).map((a) => a.accountId),
    );
    if (connected.size === 0) continue;

    const sources = await db.socialPost.findMany({
      where: {
        workspaceId,
        evergreen: true,
        status: { in: ["posted", "partial"] },
        OR: [{ approval: null }, { approval: "approved" }],
      },
      include: { targets: true },
    });

    // Eligibility that can't be expressed in one WHERE: per-row cooldown, the
    // optional end date, and "no unsent clone already in flight".
    const inFlight = new Set(
      (await db.socialPost.findMany({
        where: {
          workspaceId,
          recycledFromId: { in: sources.map((s) => s.id) },
          status: { in: ["draft", "scheduled", "publishing"] },
        },
        select: { recycledFromId: true },
      })).map((c) => c.recycledFromId!),
    );

    // The cap, the end date, the copy in flight and the cooldown are one rule,
    // shared with the Evergreen library (lib/social/evergreen-rules.ts).
    const eligible = sources
      .filter((s) => evergreenState(s, inFlight.has(s.id), now).kind === "due")
      .map((s) => ({ s, lastOut: (s.lastRecycledAt ?? s.publishedAt ?? s.createdAt).getTime() }))
      // Least-recently-out first — the fairest rotation through the library.
      .sort((a, b) => a.lastOut - b.lastOut)
      .map(({ s }) => s);

    const beside = eligible.length ? await postsNextDoor(workspaceId) : [];
    let clonedHere = 0;
    for (const source of eligible) {
      if (clonedHere >= MAX_CLONES_PER_WORKSPACE_PER_SWEEP) break;
      const targets = source.targets.filter((t) => connected.has(t.accountId));
      if (targets.length === 0) continue; // every original account is gone
      // Reserved, like every other claim — the queue may be filling too (SOC-16).
      const slot = await claimFree(workspaceId, free, source.category, nearFor(beside, targets.map((t) => t.accountId)));
      if (!slot) break; // nothing this or any fallback category can take
      // The original and its variants take turns (E-SOC-15). A variant replaces
      // the text everywhere, so per-network wording of the original is dropped.
      const turn = recycleText(source.text, parseVariants(source.recycleVariants), source.timesRecycled);

      const clone = await db.socialPost.create({
        data: {
          workspaceId,
          createdById: source.createdById,
          topicId: source.topicId,
          campaignId: source.campaignId,
          category: source.category,
          text: turn.text,
          mediaKeys: source.mediaKeys,
          // Same content, same delivery: first comment, link handling, logo.
          firstComment: source.firstComment,
          linkToFirstComment: source.linkToFirstComment,
          watermark: source.watermark,
          source: "evergreen",
          scheduledAt: slot.at,
          status: "scheduled",
          evergreen: false, // clones never re-recycle — cadence stays on the source
          recycledFromId: source.id,
          // The source was approved (or predates the workflow); its content is
          // unchanged, so the clone inherits that standing.
          approval: source.approval,
          // …and what the brand check said of it. Another wording, or new rules, is read again.
          brandCheck: source.brandCheck,
          targets: {
            create: targets.map((t) => ({
              provider: t.provider,
              accountId: t.accountId,
              accountName: t.accountName,
              text: turn.variant == null ? t.text : null,
              mediaKeys: t.mediaKeys,
              // A clone republishes the SAME content, so it must go out in the
              // same shape — a source Story that recycled as a feed post would
              // be a different post wearing its name.
              subFormat: t.subFormat,
              firstComment: t.firstComment,
              options: t.options,
            })),
          },
        },
      });
      await db.socialPost.update({
        where: { id: source.id },
        data: { lastRecycledAt: new Date(), timesRecycled: { increment: 1 } },
      });
      // A clone of a pre-auto-image source has no media; give it the same
      // default-to-image treatment as a composed post.
      if (source.mediaKeys === "[]") {
        const { jobs } = await import("@/lib/jobs");
        await jobs.enqueue("social.autoimage", { postId: clone.id }, { refId: clone.id, workspaceId });
      }
      await writeAudit({
        workspaceId,
        action: "social.recycled",
        entityType: "social_post",
        entityId: clone.id,
        meta: { sourceId: source.id, scheduledAt: slot.at.toISOString(), variant: turn.variant },
      });
      await notify({
        workspaceId,
        kind: "scheduled",
        title: `Evergreen post recycled into ${formatInZone(slot.at, queue.timeZone)}`,
        body: source.text.slice(0, 140),
        path: "/social",
        entityType: "social_post",
        entityId: clone.id,
      });

      // Claim the slot locally so this sweep can't double-book it.
      free = free.filter((f) => f.at.getTime() !== slot.at.getTime());
      clonedHere++;
      cloned++;
    }
  }
  return cloned;
}
