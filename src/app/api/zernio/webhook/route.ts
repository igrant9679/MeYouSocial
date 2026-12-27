import { NextRequest, NextResponse, after } from "next/server";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { verifyZernioSignature, listZernioAccounts } from "@/lib/zernio";
import { saveZernioAccount } from "@/lib/zernio/accounts";

/**
 * Zernio webhook.
 *
 * Security model, and why it differs from the Unipile one it replaces: Zernio
 * SIGNS its deliveries (`X-Zernio-Signature`, lowercase-hex HMAC-SHA256 of the
 * raw body). So the check is a real signature verification rather than the
 * Unipile route's approach of re-fetching the account to prove it exists.
 *
 * The raw body text is what gets hashed — `req.text()`, never a re-serialised
 * object, because re-encoding JSON changes bytes and therefore the digest.
 *
 * If no secret is configured the endpoint REFUSES everything rather than
 * accepting unsigned posts: an open endpoint that writes account rows is worth
 * more to an attacker than a broken one is to us.
 *
 * Account → workspace mapping comes from `profileId`, which we own (we created
 * the profile and stored it on the workspace). That's a genuine improvement on
 * Unipile, where the mapping rode in a free-text `name` field with no way to
 * recover from a missed delivery.
 */

export const dynamic = "force-dynamic";

type ZernioEvent = {
  type?: string;
  event?: string;
  data?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  /**
   * ⚠ Inbox events put their objects at the TOP LEVEL, not inside `data`:
   * `{ id, event: "message.received", message, conversation, account, timestamp }`
   * (docs.zernio.com/webhooks/inbox). The `data`/`payload` fallbacks below stay
   * because post and account events use them — the two families genuinely
   * differ, so the reader accepts both rather than assuming one shape.
   */
  id?: string;
  /** When Zernio says the event happened (ISO) — orders post events (SOC-15). */
  timestamp?: string;
  account?: Record<string, unknown>;
  message?: Record<string, unknown>;
  comment?: Record<string, unknown>;
  conversation?: Record<string, unknown>;
  post?: Record<string, unknown>;
  review?: Record<string, unknown>;
};

export async function POST(req: NextRequest) {
  // E-SEC-10: a flood of forged deliveries is cut off before any secret is checked.
  const { hit, ipFrom, tooMany } = await import("@/lib/rate-limit");
  const limited = await hit("webhookPerIp", ipFrom(req.headers));
  if (!limited.ok) return tooMany(limited.retryAfter);
  // The platform's secret, plus each workspace's own (SOC-15): a tenant on its
  // own Zernio key points a webhook in ITS Zernio account here, and those
  // deliveries used to fail the platform signature check and go nowhere. A
  // delivery signed with a workspace's secret can only touch that workspace.
  const platformSecret = await getSetting("zernio:webhook_secret");
  const workspaceSecrets = await db.workspaceSetting.findMany({
    where: { key: "zernio:webhook_secret", value: { not: "" } },
    select: { workspaceId: true, value: true },
  });
  if (!platformSecret && workspaceSecrets.length === 0) {
    // Fail closed. Configure the secret under Settings → Connections.
    return NextResponse.json({ error: "webhook secret not configured" }, { status: 503 });
  }

  const raw = await req.text();
  const signature = req.headers.get("x-zernio-signature") ?? req.headers.get("x-late-signature") ?? "";
  let bound: string | null = null; // the workspace a tenant secret confines this delivery to
  if (!(platformSecret && verifyZernioSignature(raw, signature, platformSecret))) {
    const own = workspaceSecrets.find((s) => verifyZernioSignature(raw, signature, s.value));
    if (!own) return NextResponse.json({ error: "bad signature" }, { status: 401 });
    bound = own.workspaceId;
  }
  /** False when a tenant-signed delivery reaches for another workspace. */
  const allowed = (workspaceId: string) => !bound || bound === workspaceId;

  let event: ZernioEvent;
  try {
    event = JSON.parse(raw) as ZernioEvent;
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }

  const type = (event.type ?? event.event ?? "").toLowerCase();
  const data = event.data ?? event.payload ?? {};

  if (type === "account.connected" || type === "account.disconnected") {
    const profileId = String(data.profileId ?? "");
    const accountId = String(data.accountId ?? data.id ?? "");
    if (!profileId || !accountId) return NextResponse.json({ ok: true, ignored: "missing ids" });

    const workspace = await db.workspace.findFirst({ where: { zernioProfileId: profileId }, select: { id: true } });
    if (!workspace) return NextResponse.json({ ok: true, ignored: "unknown profile" });
    if (!allowed(workspace.id)) return NextResponse.json({ ok: true, ignored: "signed for another workspace" });

    if (type === "account.disconnected") {
      await db.zernioAccount.updateMany({
        where: { workspaceId: workspace.id, accountId },
        data: { status: "disconnected" },
      });
      return NextResponse.json({ ok: true });
    }

    // Re-read from Zernio rather than trusting the payload's own fields: the
    // signature proves the sender, but listing gives us the canonical record
    // (username, display name, active flag) in one shape. Use the workspace's
    // own key — the platform key may belong to another Zernio user now.
    const remote = await listZernioAccounts({ profileId, workspaceId: workspace.id });
    const found = remote.find((a) => a.id === accountId);
    if (!found) return NextResponse.json({ ok: true, ignored: "account not visible" });
    await saveZernioAccount(workspace.id, found);
    // A connect is the evidence "Reconnect and retry" waits for: the legs
    // waiting on this account go now — after the answer, so Zernio isn't kept
    // waiting on a send (E-SOC-07).
    const workspaceId = workspace.id;
    after(async () => {
      const { retryAfterReconnect } = await import("@/lib/social/reconnect-retry");
      await retryAfterReconnect(workspaceId, { accountIds: [found.id] }).catch((e) => console.warn("[zernio] retry after reconnect failed:", e));
    });
    return NextResponse.json({ ok: true });
  }

  // ── Inbox: a comment, a DM, or a brand-new conversation ───────────────────
  //
  // ⚠ These have been arriving all along. Both tenants' subscriptions have
  // listed comment.received / message.received / conversation.started since
  // they were created; this handler answered 200 and ignored them, so Zernio
  // saw a healthy endpoint (failureCount 0) while every event was discarded.
  //
  // Only INBOUND events are recorded. message.sent / delivered / read are our
  // own side of the conversation and would make the unread badge count our own
  // replies. reaction.received is deliberately excluded too: an emoji is not
  // something that needs answering, and a badge that cries wolf gets ignored.
  // ⚠ review.updated is ACCEPTED AND DISCARDED on purpose. It fires when a
  // reply is added — including the reply WE just posted — so recording it
  // would badge the workspace for its own action, which is the fastest way to
  // teach people the badge is noise. It also fires on reviewer edits, which
  // matter far less than the arrival of the review itself.
  if (type === "review.updated") {
    return NextResponse.json({ ok: true, ignored: "review.updated — a reply or edit, not a new review" });
  }

  if (
    type === "comment.received" ||
    type === "message.received" ||
    type === "conversation.started" ||
    type === "review.new"
  ) {
    const account = (event.account ?? data.account ?? {}) as Record<string, unknown>;
    const accountId = String(account.accountId ?? account.id ?? data.accountId ?? "");
    const profileId = String(account.profileId ?? data.profileId ?? "");

    // Resolve the tenant by profile first (that IS Zernio's tenant boundary),
    // then by the account row. Both are workspace-scoped; guessing is not.
    const workspace =
      (profileId ? await db.workspace.findFirst({ where: { zernioProfileId: profileId }, select: { id: true } }) : null) ??
      (accountId
        ? await db.zernioAccount.findFirst({ where: { accountId }, select: { workspaceId: true } })
            .then((a) => (a ? { id: a.workspaceId } : null))
        : null);
    if (!workspace) return NextResponse.json({ ok: true, ignored: "unknown account/profile" });
    if (!allowed(workspace.id)) return NextResponse.json({ ok: true, ignored: "signed for another workspace" });

    const message = (event.message ?? data.message ?? {}) as Record<string, unknown>;
    const comment = (event.comment ?? data.comment ?? {}) as Record<string, unknown>;
    const conversation = (event.conversation ?? data.conversation ?? {}) as Record<string, unknown>;
    const post = (event.post ?? data.post ?? {}) as Record<string, unknown>;
    const review = (event.review ?? data.review ?? {}) as Record<string, unknown>;
    const author = (comment.author ?? {}) as Record<string, unknown>;
    const reviewer = (review.reviewer ?? {}) as Record<string, unknown>;

    const kind =
      type === "comment.received" ? "comment"
      : type === "message.received" ? "message"
      : type === "review.new" ? "review"
      : "conversation";

    // A review's headline IS its rating — a 1-star with no words still needs
    // answering, so the stars lead and the text follows if there is any.
    const rating = typeof review.rating === "number" ? review.rating : null;
    const reviewText = String(review.text ?? "").trim();
    const text =
      kind === "review"
        ? [rating !== null ? `${"★".repeat(Math.max(0, Math.min(5, Math.round(rating))))}${"☆".repeat(Math.max(0, 5 - Math.round(rating)))} ${rating}/5` : null,
           reviewText || "(no written review)"].filter(Boolean).join(" — ")
        : String(
            comment.text ?? comment.message ?? message.text ?? message.message ?? conversation.lastMessage ?? "",
          ).trim();

    // Zernio's own event id — redelivery after a failure must not double-count.
    const eventId = String(event.id ?? data.id ?? `${type}:${message.id ?? comment.id ?? conversation.id ?? review.id ?? ""}`);
    if (!eventId) return NextResponse.json({ ok: true, ignored: "no event id" });

    await db.socialInboxEvent.upsert({
      where: { workspaceId_eventId: { workspaceId: workspace.id, eventId } },
      update: {},   // a redelivery is the SAME event; never resurrect it as unread
      create: {
        workspaceId: workspace.id,
        eventId,
        kind,
        platform: String(account.platform ?? review.platform ?? data.platform ?? message.platform ?? "").toLowerCase(),
        accountId,
        threadId: String(
          kind === "comment" ? (post.id ?? post.platformPostId ?? "")
          : kind === "review" ? (review.id ?? "")
          : (conversation.id ?? message.conversationId ?? ""),
        ) || null,
        authorName: String(
          reviewer.name ?? author.name ?? author.username ?? comment.from ?? message.senderName ?? conversation.participantName ?? "",
        ).slice(0, 120) || null,
        preview: text ? text.slice(0, 300) : null,
      },
    });
    // Engage's kept lists are behind now (SOC-26).
    const { markInboxStale } = await import("@/lib/zernio/inbox-cache");
    await markInboxStale(workspace.id);
    return NextResponse.json({ ok: true, recorded: kind });
  }

  // post.published / post.failed / post.partial — reconcile our own record so a
  // scheduled post that Zernio published later reflects reality here too.
  //
  // ⚠ SCOPE THIS TO THE LEG THE EVENT IS ABOUT. One Zernio post fans out to
  // every selected network, so a bare `where: { providerPostId }` applies one
  // platform's outcome to all of them — an Instagram failure would mark the
  // LinkedIn and Facebook legs failed too, and a later success would flip them
  // all back. The singular `platformPostUrl` / `errorMessage` fields say these
  // deliveries are per-platform. When the payload names an account or platform
  // we narrow to it; when it names neither the event really is about the whole
  // post, and updating every leg is then correct.
  //
  // ⚠ ONLY THE THREE OUTCOMES (audit SOC-15). Every other `post.*` type —
  // scheduled, created, updated, anything Zernio adds — used to mark the legs
  // POSTED. And `post.partial` says only that some legs failed, so it is
  // settled from Zernio's own record of the post, leg by leg. A leg already
  // posted is never moved back by a late or replayed event.
  if (type.startsWith("post.")) {
    if (type !== "post.published" && type !== "post.failed" && type !== "post.partial") {
      return NextResponse.json({ ok: true, ignored: type });
    }
    const postId = String(data.postId ?? data.id ?? "");
    if (!postId) return NextResponse.json({ ok: true, ignored: "no post id" });
    const target = await db.socialPostTarget.findFirst({
      where: { providerPostId: postId },
      select: { postId: true, post: { select: { workspaceId: true } } },
    });
    if (!target) return NextResponse.json({ ok: true, ignored: "unknown post" });
    if (!allowed(target.post.workspaceId)) return NextResponse.json({ ok: true, ignored: "signed for another workspace" });

    // ⚠ ONCE PER EVENT (SOC-15). Zernio redelivers after a timeout or a 5xx; a
    // second post.published moved the leg's posted time to the redelivery, and a
    // second post.failed told people about the same failure again. Recorded
    // before the work, and taken back if the work fails, so a redelivery after
    // our own error is handled rather than skipped.
    const eventId = String(event.id ?? data.eventId ?? "").slice(0, 200);
    if (eventId) {
      const fresh = await db.webhookReceipt.create({ data: { source: "zernio", eventId } }).then(() => true, (e: { code?: string }) => {
        if (e?.code === "P2002") return false;
        throw e;
      });
      if (!fresh) return NextResponse.json({ ok: true, ignored: "already handled" });
      if (Math.random() < 0.02) {
        void db.webhookReceipt.deleteMany({ where: { receivedAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } }).catch(() => {});
      }
    }
    // ⚠ IN ORDER, per leg (SOC-15): an event older than the last one applied to
    // a leg is about an earlier state of it, and is skipped for that leg. No
    // timestamp in the payload = arrival order, as before.
    const atRaw = event.timestamp ?? data.timestamp ?? data.updatedAt;
    const at = typeof atRaw === "string" && !Number.isNaN(Date.parse(atRaw)) ? new Date(atRaw) : null;
    const inOrder = at ? { OR: [{ providerEventAt: null }, { providerEventAt: { lte: at } }] } : {};
    const stamp = at ? { providerEventAt: at } : {};

    try {
      let count = 0;
      if (type === "post.partial") {
        const { settleLegsFromZernio } = await import("@/lib/social/publish");
        count = await settleLegsFromZernio(postId, target.post.workspaceId);
      } else {
        const url = typeof data.platformPostUrl === "string" ? data.platformPostUrl : null;
        const failed = type === "post.failed";
        const accountId = typeof data.accountId === "string" ? data.accountId : null;
        const platform = typeof data.platform === "string" ? data.platform.toLowerCase() : null;
        const scope = accountId ? { accountId } : platform ? { provider: platform } : {};
        if (failed) {
          const why = String(data.errorMessage ?? "Zernio reported the post failed");
          const where = { providerPostId: postId, ...scope, status: { not: "posted" }, ...inOrder };
          // A thread that failed partway left its first posts up, and its reason says so (roadmap step 4).
          const { threadLeg } = await import("@/lib/social/publish");
          const { legFailure } = await import("@/lib/social/unknown-outcome");
          const legs = await db.socialPostTarget.findMany({ where, select: { id: true, provider: true, text: true, options: true, post: { select: { text: true } } } });
          for (const l of legs) {
            count += (await db.socialPostTarget.updateMany({
              where: { ...where, id: l.id },
              data: { status: "failed", error: legFailure(why, threadLeg(l, l.post.text)), ...stamp },
            })).count;
          }
        } else {
          // A leg becomes posted once: its posted time is when it first went out,
          // never moved by a later event. One already posted only learns its URL.
          ({ count } = await db.socialPostTarget.updateMany({
            where: { providerPostId: postId, ...scope, status: { not: "posted" }, ...inOrder },
            data: { status: "posted", postedAt: new Date(), error: null, ...(url ? { platformPostUrl: url } : {}), ...stamp },
          }));
          if (url) {
            await db.socialPostTarget.updateMany({
              where: { providerPostId: postId, ...scope, status: "posted", platformPostUrl: null },
              data: { platformPostUrl: url },
            });
          }
        }
      }

      // Re-roll the parent post from its targets, so a per-leg event moves the
      // post between posted / partial / failed instead of leaving whatever the
      // send-time roll-up wrote.
      // ⚠ One rule, shared with the send and the reconcile pass
      // (`rollUpPostStatus`): while a leg is still in flight the post is
      // "publishing", not "partial" — nothing has failed yet.
      const all = await db.socialPostTarget.findMany({ where: { postId: target.postId } });
      const posted = all.filter((t) => t.status === "posted").length;
      const { rollUpPostStatus } = await import("@/lib/social/leg-outcome");
      const rolled = rollUpPostStatus(all);
      await db.socialPost.update({
        where: { id: target.postId },
        data: {
          status: rolled,
          ...(posted > 0 ? {} : { publishedAt: null }),
        },
      });
      // A leg Zernio reports failed is told at once (E-SOC-22; once a day per post).
      if (rolled === "failed" || rolled === "partial") {
        const { alertSendFailure } = await import("@/lib/social/send-alerts");
        await alertSendFailure(target.postId);
      }
      const { tellPostSettled } = await import("@/lib/outgoing/send");
      await tellPostSettled(target.postId);
      return NextResponse.json({ ok: true, updated: count });
    } catch (e) {
      if (eventId) await db.webhookReceipt.deleteMany({ where: { source: "zernio", eventId } }).catch(() => {});
      throw e;
    }
  }

  // Everything else (inbox, ads, calls) is acknowledged and ignored.
  return NextResponse.json({ ok: true, ignored: type || "unknown" });
}

/** Zernio may probe the URL; answer 200 so it validates. */
export async function GET() {
  return NextResponse.json({ ok: true, service: "zernio-webhook" });
}
