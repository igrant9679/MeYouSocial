import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { splitCommentId } from "@/lib/zernio/v2-shapes";

/**
 * Zernio's version 2 notices, read (2026-12-26). They come to the same address as version 1's, signed another way, from
 * a webhook of their own — so both can arrive while a workspace moves over, and `notices-apply.ts` lets each thing that
 * happened count once. No network and no database here (`npm run eval:zernio-v2`).
 *
 * Signature ("Standard Webhooks"): `webhook-signature` holds one or more `v1,<base64>`, each the HMAC-SHA256 of
 * `{webhook-id}.{webhook-timestamp}.{raw body}`, keyed with the bytes the secret's `whsec_` part encodes — or with the
 * secret's own characters when it isn't of that form.
 */
export const NOTICE_SECRET_KEY = "zernio_v2:webhook_secret";
export const LAST_NOTICE_KEY = "zernio_v2:last_notice";
/** What the webhook is asked for: the events the version 1 one was. */
export const NOTICE_EVENTS = [
  "account.connected", "account.disconnected", "comment.received", "message.received", "conversation.started", "review.new",
  "post.published", "post.failed", "post.partial",
] as const;
const TOLERANCE_SEC = 300;

type HeadersLike = { get(name: string): string | null };
export const isV2Notice = (h: HeadersLike): boolean => !!h.get("webhook-signature") && !!h.get("webhook-id");

export const newNoticeSecret = (): string => `whsec_${randomBytes(32).toString("base64")}`;

function keyOf(secret: string): Buffer {
  const b64 = secret.startsWith("whsec_") ? secret.slice(6) : "";
  if (b64 && /^[A-Za-z0-9+/]+={0,2}$/.test(b64) && b64.length % 4 === 0) return Buffer.from(b64, "base64");
  return Buffer.from(secret, "utf8");
}

export function noticeSignature(secret: string, id: string, timestamp: string, raw: string): string {
  return `v1,${createHmac("sha256", keyOf(secret)).update(`${id}.${timestamp}.${raw}`, "utf8").digest("base64")}`;
}

export function verifyNotice(raw: string, h: HeadersLike, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const id = h.get("webhook-id") ?? "", t = h.get("webhook-timestamp") ?? "", given = h.get("webhook-signature") ?? "";
  if (!secret || !id || !/^\d{9,12}$/.test(t) || Math.abs(nowSec - Number(t)) > TOLERANCE_SEC) return false;
  const want = Buffer.from(noticeSignature(secret, id, t, raw), "utf8");
  return given.split(" ").some((g) => {
    const b = Buffer.from(g, "utf8");
    return b.length === want.length && timingSafeEqual(b, want);
  });
}

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export type InboxNotice = {
  kind: "comment" | "message" | "conversation" | "review";
  platform: string | null;
  accountId: string;
  threadId: string | null;
  authorName: string | null;
  preview: string | null;
};
export type Notice =
  | { kind: "test" }
  | { kind: "ignored"; why: string }
  | { kind: "account"; connected: boolean; accountId: string; profileId: string; object: Rec; intentionalAt: Date | null; truncated: boolean }
  | { kind: "inbox"; accountId: string; event: InboxNotice }
  /** `object` is the whole post, or null when it was too large to send. */
  | { kind: "post"; postId: string; externalId: string | null; object: Rec | null };

const stars = (n: number) => { const r = Math.max(0, Math.min(5, Math.round(n))); return `${"★".repeat(r)}${"☆".repeat(5 - r)} ${n}/5`; };
/** A review leads with its rating: one star with no words still needs answering. */
export function reviewPreview(rating: number | null, text: string): string {
  return [rating !== null ? stars(rating) : null, text.trim() || "(no written review)"].filter(Boolean).join(" — ");
}

/**
 * Version 1's notice of a message or a comment: the id Engage lists its thread under, who wrote, and whether it was us.
 * ⚠ `conversation.id` and `post.id` are Zernio's own; Engage lists the network's ids. Kept under Zernio's, a thread marked
 * read never cleared what had arrived in it (until 31 December 2026). Our own replies come back as comments too.
 */
export function arrivalOfV1(e: { message?: unknown; comment?: unknown; conversation?: unknown; post?: unknown }): { threadId: string | null; authorName: string | null; own: boolean } {
  const m = rec(e.message), c = rec(e.comment), v = rec(e.conversation), p = rec(e.post), author = rec(c.author), sender = rec(m.sender);
  return {
    threadId: str(c.platformPostId) ?? str(p.platformPostId) ?? str(p.id) ?? str(v.platformConversationId) ?? str(v.id) ?? str(m.conversationId),
    authorName: str(author.name) ?? str(author.username) ?? str(c.from) ?? str(m.senderName) ?? str(sender.name) ?? str(sender.username) ?? str(v.participantName) ?? str(v.participantUsername),
    own: author.isOwnAccount === true || m.direction === "outgoing",
  };
}

export function readNotice(payload: unknown): Notice {
  const p = rec(payload), data = rec(p.data), o = rec(data.object);
  const type = String(p.type ?? "").toLowerCase();
  if (p.test === true || type === "webhook.test") return { kind: "test" };
  const truncated = p.dataTruncated === true;
  const id = str(o.id);
  const inbox = (event: InboxNotice): Notice => (event.accountId ? { kind: "inbox", accountId: event.accountId, event } : { kind: "ignored", why: "no account named" });

  switch (type) {
    case "account.connected":
    case "account.disconnected": {
      const connected = type === "account.connected";
      if (!id) return { kind: "ignored", why: "no account named" };
      const at = !connected && rec(data.reason).type === "intentional" ? new Date(String(p.createdAt ?? "")) : null;
      return { kind: "account", connected, accountId: id, profileId: str(o.profileId) ?? "", object: o, intentionalAt: at && !Number.isNaN(at.getTime()) ? at : null, truncated };
    }
    case "comment.received": {
      const from = rec(o.from), post = rec(data.post), parts = splitCommentId(id ?? "");
      // Our own answers come through here too, and are nothing to answer.
      if (from.isOwner === true) return { kind: "ignored", why: "our own comment" };
      return inbox({
        kind: "comment", accountId: parts?.accountId ?? "", platform: str(o.platform),
        // The id Engage's list gives the post, so marking it seen there finds this.
        threadId: str(post.platformPostId) ?? parts?.postId ?? str(post.id),
        authorName: str(from.name) ?? str(from.username), preview: str(o.message),
      });
    }
    case "message.received": {
      if (o.direction === "outgoing") return { kind: "ignored", why: "our own message" };
      const c = rec(data.conversation);
      return inbox({
        kind: "message", accountId: str(o.accountId) ?? "", platform: str(o.platform),
        threadId: str(c.platformConversationId) ?? str(c.id) ?? str(o.conversationId), authorName: str(o.senderName), preview: str(o.message),
      });
    }
    case "conversation.started":
      return inbox({
        kind: "conversation", accountId: str(o.accountId) ?? "", platform: str(o.platform),
        threadId: str(o.platformConversationId) ?? id, authorName: str(o.participantName) ?? str(o.participantUsername), preview: str(o.lastMessage),
      });
    case "review.new":
      return inbox({
        kind: "review", accountId: str(o.accountId) ?? (id ?? "").split(":")[0], platform: str(o.platform),
        threadId: str(o.name) ?? id, authorName: str(rec(o.reviewer).name),
        preview: truncated ? null : reviewPreview(typeof o.rating === "number" ? o.rating : null, String(o.text ?? "")),
      });
    case "post.published":
    case "post.failed":
    case "post.partial":
    case "post.platform.published":
    case "post.platform.failed":
      return id ? { kind: "post", postId: id, externalId: str(o.externalId), object: !truncated && Array.isArray(o.platforms) ? o : null } : { kind: "ignored", why: "no post id" };
    default:
      return { kind: "ignored", why: type || "unknown" };
  }
}
