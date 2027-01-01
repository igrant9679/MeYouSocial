import { db } from "@/lib/db";
import { postLength } from "@/lib/social/text-length";
import { getSetting } from "@/lib/settings";
import { getQueue, formatInZone } from "@/lib/social/slots";
import { networkFor } from "@/lib/social/networks";
import { zernioConfigured } from "@/lib/zernio";
import { readJson } from "@/lib/db/json";

/**
 * The Social command centre's data.
 *
 * Two jobs, deliberately separated:
 *
 *   - HEALTH answers "is this thing actually wired up and about to do
 *     something", which is the question every one of this project's outages
 *     turned out to be. Connected accounts, the next send, whether slots exist
 *     at all, whether Zernio has a key for THIS workspace.
 *   - ATTENTION answers "what is waiting on a human". Only things a person can
 *     act on go in it. A panel that lists conditions nobody can fix trains
 *     people to ignore the panel.
 *
 * ⚠ Every count here is measured, never estimated. Where a number can't be
 * known — engagement before the first sync, for instance — the caller renders
 * a dash and the reason, per the truthfulness spine. Nothing in this module
 * invents a figure to fill a card.
 */

export type AttentionSeverity = "warn" | "info";

export type AttentionItem = {
  /** Stable slug — used as the React key and for future dismissal. */
  kind: string;
  severity: AttentionSeverity;
  title: string;
  detail: string;
  href: string;
  cta: string;
};

export type AccountHealth = {
  id: string;
  platform: string;
  label: string;
  name: string;
  color: string;
  status: string;
  /** Posts already scheduled against this account in the next 7 days. */
  scheduledAhead: number;
  /** Null when the account is fine. */
  trouble: { severity: AttentionSeverity; reason: string } | null;
  tokenExpiresAt: Date | null;
  healthCheckedAt: Date | null;
};

/**
 * Is this account in trouble, and is it OUR problem or just news?
 *
 * ⚠ The one rule that matters here: **imminent token expiry is not trouble.**
 * X and YouTube issue short-lived access tokens that Zernio refreshes on our
 * behalf — probed 2026-08-08, four accounts across both tenants sat 15 to 70
 * minutes from `tokenExpiresAt` while reporting `needsReconnection: false` and
 * `platformStatus: "active"`. A "token expires soon" warning would have fired
 * on all four, every hour, forever. An alert that is usually wrong is worse
 * than no alert: people learn to close it, and then miss the real one.
 *
 * The signals that DO mean something are Zernio's own verdict
 * (`needsReconnection`), the network's reported status, and our mirrored
 * connection state. Expiry only earns a mention once it has actually passed
 * AND something else already says the account is broken.
 */
export function troubleWith(a: {
  status: string;
  needsReconnection: boolean;
  platformStatus: string | null;
  platformStatusReason: string | null;
  intentionalDisconnectAt: Date | null;
  tokenExpiresAt: Date | null;
}): { severity: AttentionSeverity; reason: string } | null {
  if (a.needsReconnection) {
    return { severity: "warn", reason: "the network revoked access — it needs reconnecting before it can post" };
  }
  if (a.status !== "connected") {
    return a.intentionalDisconnectAt
      ? { severity: "info", reason: "disconnected deliberately" }
      : { severity: "warn", reason: "not connected" };
  }
  if (a.platformStatus && a.platformStatus.toLowerCase() !== "active") {
    return {
      severity: "warn",
      reason: a.platformStatusReason
        ? `${a.platformStatus} — ${a.platformStatusReason}`
        : `the network reports it as "${a.platformStatus}"`,
    };
  }
  // Past expiry with no other complaint means the refresh simply hasn't run
  // yet — and for X, whose short-lived tokens Zernio refreshes LAZILY, that is
  // the normal state for much of the day. Probed 2026-08-25 after the owner
  // read this note as a breakage: both tenants' X sat past expiry while
  // Zernio's own health endpoint said tokenValid: true, canPost: true,
  // needsReconnect: false, "auto-refresh pending" — and that morning's X legs
  // had posted fine. A note that fires on a routine condition trains people to
  // ignore it, so expiry only earns a mention once the refresh has had a full
  // day to run and hasn't — that is a stuck refresh, not a lazy one.
  if (a.tokenExpiresAt && a.tokenExpiresAt.getTime() < Date.now() - 24 * 3_600_000) {
    return { severity: "info", reason: "its access token expired over a day ago and hasn't been refreshed — worth checking in Zernio" };
  }
  return null;
}

export type SocialOverview = {
  accounts: AccountHealth[];
  connectedCount: number;
  brokenCount: number;
  zernioReady: boolean;
  timeZone: string;
  timeZoneConfigured: boolean;
  slotsConfigured: boolean;
  freeSlotsAhead: number;
  /** The next post due out, if any. */
  nextSend: { id: string; at: Date; label: string; providers: string[] } | null;
  counts: {
    scheduled: number;
    drafts: number;
    awaitingApproval: number;
    changesRequested: number;
    postedAllTime: number;
    postedLast30: number;
  };
  attention: AttentionItem[];
};

const DAY = 24 * 60 * 60 * 1000;

export async function getSocialOverview(workspaceId: string): Promise<SocialOverview> {
  const now = new Date();
  const in7 = new Date(now.getTime() + 7 * DAY);
  const last30 = new Date(now.getTime() - 30 * DAY);

  // ⚠ The headline counts are COUNTED, not read off the 300-post sample below —
  // a workspace with more posts was undercounted in the Inbox (tracker #26).
  // Definitions match the Queue / Drafts tabs the numbers link to.
  const [nScheduled, nDrafts, nAwaiting, nChanges, nPosted, nPosted30] = await Promise.all([
    db.socialPost.count({ where: { workspaceId, status: { in: ["scheduled", "publishing"] } } }),
    db.socialPost.count({ where: { workspaceId, status: "draft", OR: [{ approval: null }, { approval: { notIn: ["pending", "changes"] } }] } }),
    db.socialPost.count({ where: { workspaceId, approval: "pending", status: { notIn: ["posted", "partial"] } } }),
    db.socialPost.count({ where: { workspaceId, approval: "changes", status: { notIn: ["posted", "partial"] } } }),
    db.socialPost.count({ where: { workspaceId, status: { in: ["posted", "partial"] } } }),
    db.socialPost.count({ where: { workspaceId, status: { in: ["posted", "partial"] }, publishedAt: { gte: last30 } } }),
  ]);
  const [accountRows, posts, queue, zernioReady, requireApproval, legsAhead] = await Promise.all([
    db.zernioAccount.findMany({
      where: { workspaceId, shareEndedAt: null },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, accountId: true, platform: true, displayName: true, username: true, status: true,
        needsReconnection: true, platformStatus: true, platformStatusReason: true,
        tokenExpiresAt: true, intentionalDisconnectAt: true, healthCheckedAt: true, sharedFrom: { select: { name: true } },
      },
    }),
    db.socialPost.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, text: true, mediaKeys: true, status: true, scheduledAt: true, publishedAt: true,
        approval: true,
        targets: { select: { id: true, provider: true, accountId: true, text: true, mediaKeys: true, status: true, error: true } },
      },
      take: 300,
    }),
    getQueue(workspaceId),
    zernioConfigured(workspaceId),
    getSetting("social:require_approval", workspaceId).catch(() => "").then((v) => v === "true"),
    // Unsent legs of posts scheduled in the next 7 days, per account — the definition the health sweep's
    // alert uses (account-health.ts). COUNTED, not read off the 300-post sample, like the headline counts.
    db.socialPostTarget.groupBy({
      by: ["accountId"],
      where: { status: { not: "posted" }, post: { workspaceId, status: "scheduled", scheduledAt: { gte: now, lte: in7 } } },
      _count: { _all: true },
    }),
  ]);

  // ── Accounts ──────────────────────────────────────────────────────────────
  // ⚠ A leg's accountId is ZERNIO's account id (ZernioAccount.accountId), never the row's own id: keyed by
  // `a.id`, every account read 0 and a broken one said "Nothing is scheduled against it yet" (found 2026-12-11).
  const perAccountAhead = new Map(legsAhead.map((g) => [g.accountId, g._count._all]));

  const accounts: AccountHealth[] = accountRows.map((a) => {
    const net = networkFor(a.platform);
    return {
      id: a.id,
      platform: a.platform,
      label: net?.label ?? a.platform,
      name: a.displayName ?? a.username ?? net?.label ?? a.platform,
      color: net?.color ?? "var(--mute)",
      status: a.status,
      scheduledAhead: perAccountAhead.get(a.accountId) ?? 0,
      // A borrowed account is reconnected in the workspace that lends it.
      trouble: ((t) => (t && a.sharedFrom ? { ...t, reason: `${t.reason}; ${a.sharedFrom.name} shares it, so it is reconnected there` } : t))(troubleWith(a)),
      tokenExpiresAt: a.tokenExpiresAt,
      healthCheckedAt: a.healthCheckedAt,
    };
  });
  const connected = accounts.filter((a) => a.status === "connected");
  const broken = accounts.filter((a) => a.trouble?.severity === "warn");
  const grumbling = accounts.filter((a) => a.trouble?.severity === "info");
  const neverChecked = accounts.filter((a) => a.healthCheckedAt === null);

  // ── Counts ────────────────────────────────────────────────────────────────
  // The headline counts are the exact ones above; the sample serves the next send only.
  const scheduled = posts.filter((p) => p.status === "scheduled");

  // ── Next send ─────────────────────────────────────────────────────────────
  const upcoming = scheduled
    .filter((p) => p.scheduledAt && p.scheduledAt >= now)
    .sort((a, b) => a.scheduledAt!.getTime() - b.scheduledAt!.getTime())[0];
  const nextSend = upcoming
    ? {
        id: upcoming.id,
        at: upcoming.scheduledAt!,
        label: formatInZone(upcoming.scheduledAt!, queue.timeZone),
        providers: [...new Set(upcoming.targets.map((t) => t.provider.toLowerCase()))],
      }
    : null;

  // ── Attention ─────────────────────────────────────────────────────────────
  const attention: AttentionItem[] = [];

  if (!zernioReady && connected.length === 0) {
    attention.push({
      kind: "zernio-missing",
      severity: "warn",
      title: "No Zernio API key for this workspace",
      detail: "Nothing can publish until this workspace has its own key — a Zernio key serves exactly one Zernio user's accounts.",
      href: "/admin/connections",
      cta: "Add the key",
    });
  }

  if (connected.length === 0) {
    attention.push({
      kind: "no-accounts",
      severity: "warn",
      title: "No social accounts connected",
      detail: "Connect accounts through this app's Connect buttons — connecting in Zernio's own dashboard leaves them owned by the wrong user.",
      href: "/admin/connections",
      cta: "Connect accounts",
    });
  }

  if (broken.length > 0) {
    // Name each one with the network's OWN reason. "LinkedIn needs
    // reconnecting" is actionable; "1 account has a problem" is not.
    const named = broken.map((a) => `${a.label} (${a.trouble!.reason})`).join("; ");
    const atRisk = broken.reduce((n, a) => n + a.scheduledAhead, 0);
    attention.push({
      kind: "accounts-broken",
      severity: "warn",
      title: `${broken.length} account${broken.length === 1 ? "" : "s"} can't publish`,
      detail: atRisk > 0
        ? `${named}. ${atRisk} scheduled post leg${atRisk === 1 ? "" : "s"} in the next 7 days will fail until this is fixed.`
        : `${named}. Nothing is scheduled against ${broken.length === 1 ? "it" : "them"} yet.`,
      href: "/admin/connections",
      cta: "Reconnect",
    });
  }

  if (grumbling.length > 0) {
    attention.push({
      kind: "accounts-grumbling",
      severity: "info",
      title: `${grumbling.length} account${grumbling.length === 1 ? "" : "s"} worth a look`,
      detail: grumbling.map((a) => `${a.label} — ${a.trouble!.reason}`).join("; ") + ".",
      href: "/admin/connections",
      cta: "Open",
    });
  }

  if (neverChecked.length > 0 && connected.length > 0) {
    // Health arrives with a reconcile. Until one has run, saying "all healthy"
    // would be asserting something never measured.
    attention.push({
      kind: "health-unknown",
      severity: "info",
      title: `Health unknown for ${neverChecked.length} account${neverChecked.length === 1 ? "" : "s"}`,
      detail: "Refresh accounts under Connections to read their current state back from Zernio.",
      href: "/admin/connections",
      cta: "Refresh",
    });
  }

  if (nAwaiting > 0) {
    attention.push({
      kind: "awaiting-approval",
      severity: "warn",
      title: `${nAwaiting} post${nAwaiting === 1 ? "" : "s"} awaiting approval`,
      detail: "Held until an admin approves. Nothing here can be sent, scheduled or queued.",
      href: "/social/approvals",
      cta: "Review",
    });
  }

  if (nChanges > 0) {
    attention.push({
      kind: "changes-requested",
      severity: "info",
      title: `${nChanges} post${nChanges === 1 ? "" : "s"} sent back for changes`,
      detail: "Editing one resubmits it for approval automatically.",
      href: "/social/approvals",
      cta: "Open",
    });
  }

  // Failed legs — per network, because "1 failed post" hides that three of its
  // four networks went out fine.
  const failedLegs = posts.flatMap((p) =>
    p.targets.filter((t) => t.status === "failed").map((t) => ({ post: p, target: t })),
  );
  if (failedLegs.length > 0) {
    const nets = [...new Set(failedLegs.map((f) => networkFor(f.target.provider)?.label ?? f.target.provider))];
    attention.push({
      kind: "failed-legs",
      severity: "warn",
      title: `${failedLegs.length} failed send${failedLegs.length === 1 ? "" : "s"}`,
      detail: `${nets.join(", ")}. Retry sends only the legs that failed — the ones that posted are left alone.`,
      href: "/social/performance",
      cta: "Retry",
    });
  }

  // Unsent posts a network will certainly reject: over its character limit, or
  // text-only where the network demands media. Both are checked at send, so
  // catching them here is the difference between fixing one now and finding out
  // at 09:00 on a morning nobody is watching.
  const unsent = posts.filter((p) => p.status === "draft" || p.status === "scheduled");
  const overLimit: { id: string; label: string; len: number; limit: number }[] = [];
  const needsImage: { id: string; label: string }[] = [];
  // A post whose picture the auto-image job is still making isn't missing one (lib/social/picture-networks.ts).
  const picturing = new Set(
    (await db.job.findMany({
      where: { name: "social.autoimage", state: { in: ["queued", "running"] }, refId: { in: unsent.map((p) => p.id) } },
      select: { refId: true },
    })).map((j) => j.refId),
  );
  for (const p of unsent) {
    const baseKeys = readJson<string[]>(p.mediaKeys, []);
    for (const t of p.targets) {
      const net = networkFor(t.provider);
      if (!net) continue;
      const text = t.text ?? p.text;
      const len = postLength(t.provider, text);
      if (net.charLimit && len > net.charLimit) {
        overLimit.push({ id: p.id, label: net.label, len, limit: net.charLimit });
      }
      const keys = t.mediaKeys ? readJson<string[]>(t.mediaKeys, []) : baseKeys;
      if (net.requiresMedia && keys.length === 0 && !picturing.has(p.id)) {
        needsImage.push({ id: p.id, label: net.label });
      }
    }
  }
  if (overLimit.length > 0) {
    const worst = overLimit.sort((a, b) => b.len - b.limit - (a.len - a.limit))[0];
    attention.push({
      kind: "over-limit",
      severity: "warn",
      title: `${overLimit.length} post leg${overLimit.length === 1 ? "" : "s"} over the character limit`,
      detail: `Worst: ${worst.len} characters against ${worst.label}'s ${worst.limit}. Tailor that network's copy or shorten the base text.`,
      href: `/social/${worst.id}/edit`,
      cta: "Fix it",
    });
  }
  if (needsImage.length > 0) {
    const nets = [...new Set(needsImage.map((n) => n.label))];
    attention.push({
      kind: "needs-image",
      severity: "warn",
      title: `${needsImage.length} post leg${needsImage.length === 1 ? "" : "s"} need an image`,
      detail: `${nets.join(", ")} cannot accept a text-only post. Attach one or deselect the network.`,
      href: `/social/${needsImage[0].id}/edit`,
      cta: "Fix it",
    });
  }

  if (!queue.slots.some((s) => s.enabled)) {
    attention.push({
      kind: "no-slots",
      severity: "info",
      title: "No posting slots set",
      detail: "Slots are the recurring times the queue sends at. Without them, every post needs a hand-picked date.",
      href: "/setup/schedule",
      cta: "Set slots",
    });
  } else if (!queue.timeZoneConfigured) {
    attention.push({
      kind: "no-timezone",
      severity: "info",
      title: "Posting timezone not set",
      detail: "Slots are running on UTC because no timezone was chosen — 09:00 may not mean 09:00 to your audience.",
      href: "/setup/schedule",
      cta: "Set timezone",
    });
  }

  if (requireApproval && nDrafts > 0 && nAwaiting === 0) {
    // Nothing broken — just worth saying, because approval-on plus untouched
    // drafts is the state where people wonder why nothing is going out.
    attention.push({
      kind: "drafts-idle",
      severity: "info",
      title: `${nDrafts} draft${nDrafts === 1 ? "" : "s"} not yet queued`,
      detail: "Approved drafts still need queueing before they'll send.",
      href: "/social/calendar",
      cta: "Queue them",
    });
  }

  const freeSlotsAhead = queue.free.filter((s) => s.at <= in7).length;

  return {
    accounts,
    connectedCount: connected.length,
    brokenCount: broken.length,
    zernioReady,
    timeZone: queue.timeZone,
    timeZoneConfigured: queue.timeZoneConfigured,
    slotsConfigured: queue.slots.some((s) => s.enabled),
    freeSlotsAhead,
    nextSend,
    counts: {
      scheduled: nScheduled,
      drafts: nDrafts,
      awaitingApproval: nAwaiting,
      changesRequested: nChanges,
      postedAllTime: nPosted,
      postedLast30: nPosted30,
    },
    attention,
  };
}
