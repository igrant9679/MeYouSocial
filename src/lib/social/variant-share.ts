/**
 * Where one of an article's Social variants stands (2026-12-12, the owner's "Yes, fix it"). Pressing Post now on a
 * `SocialVariant` makes it a `SocialPost`. The two weren't linked, so a variant whose send got no answer, or failed and
 * was then retried under Sent, offered Post now again — and that made a second post. The social post now carries the
 * variant's key in `externalId` (unique per workspace), and the variant reads its state from that post.
 * (The automatic Article Social Share is another feature: `article-share.ts`, one post per article.)
 *
 * Pure: the queries are in `variant-share-data.ts`. `npm run eval:variant-share`.
 */
import { isInFlight } from "@/lib/social/leg-outcome";
import { networkFor } from "@/lib/social/networks";
import { mayHavePosted } from "@/lib/social/unknown-outcome";

export type ShareLeg = { provider: string; status: string; error: string | null; providerPostId: string | null };
export type SharePost = { id: string; status: string; text: string; externalId: string | null; targets: ShareLeg[] };
export type ShareVariant = { id: string; platform: string; content: string; status: string };

/**
 * draft · approved (ready to post) · scheduled (its post waits for its time) · sending (a network is still taking it
 * in) · unknown (no answer: it may be live) · failed (refused, nothing went out) · posted.
 */
export type ShareState = "draft" | "approved" | "scheduled" | "sending" | "unknown" | "failed" | "posted";
export type Share = { state: ShareState; post: SharePost | null };

export const shareKey = (variantId: string) => `social-variant:${variantId}`;
export const shareText = (content: string, publishedUrl: string) => content.replaceAll("{{URL}}", publishedUrl);
/** The share's own platform label ("x") as the network's slug ("twitter"). */
export const shareProvider = (platform: string) => networkFor(platform)?.provider ?? platform.toLowerCase();

/** ⚠ Post now only where nothing can be out or on its way: everything else is a second post on a real feed. */
export const canPost = (s: ShareState) => s === "approved" || s === "failed";
/** A person says it is out: they posted it themselves, or looked at the network. */
export const canMarkPosted = (s: ShareState) => canPost(s) || s === "unknown";
/** Regenerate writes new copy; what is out, on its way or may be out stays on the article. */
export const keptOnRegenerate = (s: ShareState) => s === "posted" || s === "sending" || s === "unknown" || s === "scheduled";

/** `status` is the share's own column: "posting" means handed over — the post says the rest. */
export function shareState(status: string, post: Pick<SharePost, "status" | "targets"> | null): ShareState {
  if (status === "posted") return "posted";
  if (!post) return status === "posting" ? "unknown" : status === "approved" ? "approved" : "draft";
  if (post.targets.some((t) => t.status === "posted")) return "posted";
  if (post.status === "publishing" || post.targets.some(isInFlight)) return "sending";
  if (post.targets.some((t) => t.status === "failed" && mayHavePosted(t.error))) return "unknown";
  if (post.status === "scheduled") return "scheduled";
  return post.status === "failed" || post.status === "partial" ? "failed" : "approved";
}

const CERTAIN_FIRST: ShareState[] = ["posted", "sending", "unknown", "failed"];

/**
 * Each share with its post. A share sent before the key existed is found by its words: a post to that one network with
 * exactly the same text. ⚠ Only a post that was really sent counts there — a draft with the same words is somebody's own.
 */
export function matchShares(variants: ShareVariant[], posts: SharePost[], publishedUrl: string | null): Map<string, Share> {
  return new Map(variants.map((v): [string, Share] => {
    const own = posts.find((p) => p.externalId === shareKey(v.id));
    if (own) return [v.id, { state: shareState(v.status, own), post: own }];
    if (publishedUrl && v.status !== "draft") {
      const text = shareText(v.content, publishedUrl);
      const before = posts
        .filter((p) => !p.externalId && p.text === text && p.targets.length === 1 && p.targets[0].provider.toLowerCase() === shareProvider(v.platform))
        .map((post) => ({ state: shareState(v.status, post), post }))
        .filter((s) => s.post.status !== "draft" && s.post.status !== "scheduled")
        .sort((a, b) => CERTAIN_FIRST.indexOf(a.state) - CERTAIN_FIRST.indexOf(b.state))[0];
      if (before) return [v.id, before];
    }
    return [v.id, { state: shareState(v.status, null), post: null }];
  }));
}

export const SHARE_LABEL: Record<ShareState, string> = {
  draft: "draft", approved: "approved", scheduled: "scheduled", sending: "being sent", unknown: "may have posted", failed: "not posted", posted: "posted",
};

/** The line under a share that can't simply be posted, or that just failed. Null when the label says it all. */
export function shareNote(share: Share): string | null {
  if (share.state === "sending") return "Still being sent. It's marked posted or not posted when the network answers.";
  if (share.state === "scheduled") return "Its post is scheduled and goes out by itself.";
  if (share.state === "unknown") {
    return share.post
      ? "No answer came back, so it may have posted anyway. Open the post and press Ask Zernio, or look at the network, before anything is sent again."
      : "It was being sent when something stopped, and its post is gone. Look at the network: press Mark posted if it's there, or Delete if it isn't.";
  }
  if (share.state === "failed") return share.post?.targets.find((t) => t.error)?.error ?? "The network refused it and gave no reason.";
  return null;
}
