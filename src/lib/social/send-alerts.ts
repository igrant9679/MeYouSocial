import { db } from "@/lib/db";
import { networkFor } from "@/lib/social/networks";
import { readsLikeLostConnection } from "@/lib/social/reconnect-retry";

/** Each network once, always in the same order: "facebook,x" and "x,facebook" were two notices about one lost connection. */
const networksOf = (legs: { provider: string }[]) => [...new Set(legs.map((t) => t.provider.toLowerCase()))].sort();
/** The reason as a sentence of its own: what to do comes after it. */
const sentence = (s: string, max: number) => `${s.trim().slice(0, max).replace(/[.\s]+$/, "")}.`;
const named = (list: string[]) => new Intl.ListFormat("en").format(list.map((p) => networkFor(p)?.label ?? p));

/**
 * Tell people the moment a social send fails (E-SOC-22). A failed or partly
 * failed post used to wait on the Sent list for someone to look; a dead account
 * waited for the half-hourly health sweep. Called wherever a post's status is
 * rolled up from its legs — the send, the reconciler and the webhook — and
 * de-duplicated per post for a day by notify (`publish_failed`), so a post
 * settled twice says it once.
 *
 * A leg whose error reads like a lost connection also raises `account_broken`
 * at once, pointing at Connections rather than the post.
 */
export async function alertSendFailure(postId: string): Promise<void> {
  try {
    const post = await db.socialPost.findUnique({
      where: { id: postId },
      select: { id: true, workspaceId: true, status: true, text: true, targets: { select: { status: true, error: true, provider: true } } },
    });
    if (!post || (post.status !== "failed" && post.status !== "partial")) return;
    const failed = post.targets.filter((t) => t.status === "failed");
    if (!failed.length) return;
    const networks = named(networksOf(failed));
    const first = failed.find((t) => t.error)?.error ?? "No reason was given.";
    const { notify } = await import("@/lib/notify");
    await notify({
      workspaceId: post.workspaceId,
      kind: "publish_failed",
      title: post.status === "partial" ? `A social post went out, but not on ${networks}` : `A social post didn't go out on ${networks}`,
      body: `“${post.text.slice(0, 80)}${post.text.length > 80 ? "…" : ""}” — ${sentence(first, 240)} Open it to retry.`,
      path: `/social/${post.id}/edit`,
      entityType: "social_post",
      entityId: post.id,
    });
    // One rule with "Reconnect and retry" (social/reconnect-retry.ts).
    const lost = failed.filter((t) => readsLikeLostConnection(t.error));
    if (lost.length) {
      const nets = networksOf(lost);
      await notify({
        workspaceId: post.workspaceId,
        kind: "account_broken",
        title: `${named(nets)} ${nets.length === 1 ? "needs" : "need"} reconnecting`,
        body: `A send just failed with: ${sentence(lost[0].error!, 200)} Reconnect ${nets.length === 1 ? "the account" : "the accounts"}, then retry the post.`,
        path: "/setup/connections",
        // per network, so a run of failing posts says it once a day (DEDUPE_HOURS)
        entityType: "social_account",
        entityId: `${post.workspaceId}:${nets.join(",")}`,
      });
    }
  } catch (e) {
    // An alert must never break the send it reports on.
    console.warn("[social] failure alert not sent:", e instanceof Error ? e.message : e);
  }
}
